"""Unit tests for backend/services/email_service.py (TC-EMAIL-01..02)."""

from __future__ import annotations

import smtplib
from unittest.mock import MagicMock, patch

import pytest

from backend.core.config import Settings
from backend.core.errors import AppException
from backend.services.email_service import EmailService, _fmt_vnd, _render_address_card


def test_email_order_html_templates_and_xss_escape_tc_email_01() -> None:
    """TC-EMAIL-01: Render HTML order/status/payment emails with XSS escaping."""
    settings = Settings(smtp_host="", smtp_user="", smtp_password="", frontend_url="http://localhost:5173")
    svc = EmailService(settings, capture_outbox=True)
    order = {
        "order_number": "ORD-UNIT-001",
        "payment_method": "online",
        "subtotal": "700000",
        "shipping_fee": "30000",
        "discount_amount": "50000",
        "total_amount": "680000",
        "shipping_address_snapshot": {
            "recipient_name": "Trần <script>alert(1)</script>",
            "phone": "0909000111",
            "address_detail": "12 Hai Bà Trưng",
            "ward": "P1",
            "district": "Q1",
            "province": "HCM",
        },
        "items": [
            {
                "product_name_snapshot": "Áo Sơ Mi <b>Test</b>",
                "size_snapshot": "L",
                "color_snapshot": "Trắng",
                "quantity": 2,
                "subtotal": "700000",
            }
        ],
    }

    svc.send_order_created_email(to_email="buyer@example.com", full_name="<b>Buyer</b>", order=order)
    svc.send_order_status_email(
        to_email="buyer@example.com",
        full_name="Buyer",
        order=order,
        new_status="shipping",
        note="GHN123456",
    )
    svc.send_payment_success_email(
        to_email="buyer@example.com",
        full_name="Buyer",
        order=order,
        provider_label="PayOS (VietQR)",
        transaction_ref="170000123",
    )

    assert len(svc.outbox) == 3
    created, status_mail, paid_mail = svc.outbox

    assert created.purpose == "order_created"
    assert "680.000 đ" in created.body_html
    assert "<script>" not in created.body_html
    assert "&lt;script&gt;" in created.body_html
    assert "http://localhost:5173/profile/orders" in created.body_html

    assert status_mail.purpose == "order_status_shipping"
    assert "Đang giao hàng" in status_mail.body_html
    assert "GHN123456" in status_mail.body_html

    assert paid_mail.purpose == "payment_succeeded"
    assert "170000123" in paid_mail.body_html
    assert "Đã thanh toán" in paid_mail.body_html


def test_email_smtp_transport_errors_and_background_tc_email_02() -> None:
    """TC-EMAIL-02: SMTP TLS/SSL transport, invalid addresses, OTP & background error handling."""
    assert _fmt_vnd("not-a-number") == "not-a-number đ"
    assert _render_address_card({}) == ""

    svc_local = EmailService(Settings(smtp_host="", smtp_user="", smtp_password=""), capture_outbox=True)
    with pytest.raises(AppException) as exc:
        svc_local.send_otp_email(to_email="bad-email", full_name="A", otp_code="123456", purpose="verify_email")
    assert exc.value.status_code == 400
    svc_local.send_order_created_email(to_email="bad-email", full_name="A", order={"order_number": "ORD-1"})
    assert len(svc_local.outbox) == 0

    svc_local.send_otp_email(to_email="u@example.com", full_name="Tester", otp_code="654321", purpose="reset_password")
    svc_local.send_otp_email_background(to_email="u@example.com", full_name="Tester", otp_code="111222", purpose="verify_email")
    svc_local.send_otp_email_background(to_email="bad", full_name="Tester", otp_code="111222", purpose="verify_email")
    assert len(svc_local.outbox) == 2

    smtp_tls = Settings(smtp_host="smtp.test.local", smtp_port=587, smtp_use_tls=True, smtp_user="m@t.local", smtp_password="pw")
    svc_tls = EmailService(smtp_tls, capture_outbox=False)
    mock_server = MagicMock()
    mock_server.__enter__.return_value = mock_server
    with patch("smtplib.SMTP", return_value=mock_server) as smtp_cls:
        svc_tls.send_otp_email(to_email="ok@example.com", full_name="TLS", otp_code="999999", purpose="verify_email")
        smtp_cls.assert_called_once()
        mock_server.starttls.assert_called_once()
        mock_server.login.assert_called_once()
        mock_server.send_message.assert_called_once()

    smtp_ssl = Settings(smtp_host="smtp.test.local", smtp_port=465, smtp_use_tls=False, smtp_user="m@t.local", smtp_password="pw")
    svc_ssl = EmailService(smtp_ssl, capture_outbox=False)
    with patch("smtplib.SMTP_SSL", return_value=mock_server) as ssl_cls:
        svc_ssl.send_otp_email(to_email="ssl@example.com", full_name="SSL", otp_code="888888", purpose="verify_email")
        ssl_cls.assert_called_once()

    with patch("smtplib.SMTP", side_effect=smtplib.SMTPException("conn failed")):
        with pytest.raises(AppException) as err:
            svc_tls.send_otp_email(to_email="fail@example.com", full_name="Fail", otp_code="000000", purpose="verify_email")
        assert err.value.status_code == 502
        svc_tls.send_order_created_email(to_email="fail@example.com", full_name="Fail", order={"order_number": "ORD-X"})

    with patch.object(svc_local, "send_order_created_email", side_effect=RuntimeError("boom")):
        svc_local.send_order_created_email_background(to_email="a@b.com", full_name="A", order={"order_number": "1"})

    # Refund transferred email with XSS escaping & background exception guard
    svc_local.send_refund_transferred_email(
        to_email="buyer@example.com",
        full_name="<b>Khách</b>",
        order_number="VF261223001",
        refund_amount=389000,
        bank_info="Vietcombank · 1029384756",
        confirm_url="http://127.0.0.1:5173/returns/confirm-refund?token=abc123",
    )
    assert svc_local.outbox[-1].purpose == "refund_transferred"
    assert "389.000 đ" in svc_local.outbox[-1].body_html
    assert "http://127.0.0.1:5173/returns/confirm-refund?token=abc123" in svc_local.outbox[-1].body_html
    svc_local.send_refund_transferred_email_background(
        to_email="buyer@example.com",
        full_name="Khách",
        order_number="VF261223001",
        refund_amount=150000,
        bank_info="MB Bank",
        confirm_url="http://127.0.0.1:5173/returns/confirm-refund?token=xyz",
    )
    with patch.object(svc_local, "send_refund_transferred_email", side_effect=RuntimeError("smtp")):
        svc_local.send_refund_transferred_email_background(
            to_email="buyer@example.com",
            full_name="Khách",
            order_number="VF261223001",
            refund_amount=150000,
            bank_info="MB Bank",
            confirm_url="http://127.0.0.1:5173/returns/confirm-refund?token=xyz",
        )
    with patch.object(svc_local, "send_order_status_email", side_effect=RuntimeError("boom")):
        svc_local.send_order_status_email_background(to_email="a@b.com", full_name="A", order={"order_number": "1"}, new_status="confirmed")
    with patch.object(svc_local, "send_payment_success_email", side_effect=RuntimeError("boom")):
        svc_local.send_payment_success_email_background(to_email="a@b.com", full_name="A", order={"order_number": "1"})
