"""SMTP email service for real OTP delivery with safe test outbox support."""

from __future__ import annotations

import logging
import smtplib
from dataclasses import dataclass
from email.message import EmailMessage
from email.utils import formataddr

from backend.core.config import Settings
from backend.core.errors import AppException
from backend.core.security import sanitize_header_value

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class SentEmail:
    to_email: str
    subject: str
    purpose: str
    otp_code: str
    body_text: str
    body_html: str


class EmailService:
    """Sends real OTP emails via SMTP when configured; captures outbox in dev/test."""

    def __init__(self, settings: Settings, *, capture_outbox: bool | None = None) -> None:
        self.settings = settings
        self.capture_outbox = (
            capture_outbox
            if capture_outbox is not None
            else not self.is_smtp_configured()
        )
        self.outbox: list[SentEmail] = []

    def is_smtp_configured(self) -> bool:
        return bool(self.settings.smtp_host and self.settings.smtp_user and self.settings.smtp_password)

    def send_otp_email(self, *, to_email: str, full_name: str, otp_code: str, purpose: str) -> None:
        clean_to = sanitize_header_value(to_email)
        if not clean_to or "@" not in clean_to:
            raise AppException(400, "INVALID_EMAIL", "Địa chỉ email không hợp lệ")

        clean_name = sanitize_header_value(full_name) or "Bạn"
        is_reset = purpose == "reset_password"
        action_label = "đặt lại mật khẩu" if is_reset else "xác thực tài khoản"
        subject = sanitize_header_value(
            f"[AI TRY-ON] Mã OTP {action_label} của bạn"
        )
        expire_minutes = self.settings.otp_expire_minutes

        body_text = (
            f"Xin chào {clean_name},\n\n"
            f"Mã OTP để {action_label} trên AI TRY-ON là: {otp_code}\n"
            f"Mã có hiệu lực trong {expire_minutes} phút.\n\n"
            "Không chia sẻ mã này cho bất kỳ ai. Nếu bạn không yêu cầu thao tác này, hãy bỏ qua email."
        )
        body_html = f"""
        <div style="font-family:Inter,Arial,sans-serif;background:#fff7fc;padding:24px;color:#201923;">
          <div style="max-width:480px;margin:0 auto;background:#ffffff;border-radius:16px;padding:28px;border:1px solid #ecdeed;">
            <div style="font-weight:800;font-size:18px;color:#080a61;margin-bottom:8px;">AI TRY-ON</div>
            <p style="margin:0 0 12px;">Xin chào <strong>{clean_name}</strong>,</p>
            <p style="margin:0 0 16px;">Mã OTP để <strong>{action_label}</strong> của bạn là:</p>
            <div style="background:#f7eaf8;border:1px solid #dae3f5;border-radius:12px;padding:16px;text-align:center;font-size:28px;font-weight:800;letter-spacing:8px;color:#080a61;">
              {otp_code}
            </div>
            <p style="margin:16px 0 0;font-size:13px;color:#565f6e;">
              Mã có hiệu lực trong <strong>{expire_minutes} phút</strong>. Tuyệt đối không chia sẻ mã này với người khác.
            </p>
          </div>
        </div>
        """.strip()

        if self.capture_outbox:
            self.outbox.append(SentEmail(
                to_email=clean_to,
                subject=subject,
                purpose=purpose,
                otp_code=otp_code,
                body_text=body_text,
                body_html=body_html,
            ))

        if not self.is_smtp_configured():
            logger.info("SMTP not configured; OTP email queued in local dev/test outbox for %s (%s)", clean_to, purpose)
            return

        msg = EmailMessage()
        msg["Subject"] = subject
        msg["From"] = formataddr((
            sanitize_header_value(self.settings.smtp_from_name),
            sanitize_header_value(self.settings.smtp_from_email),
        ))
        msg["To"] = clean_to
        msg.set_content(body_text)
        msg.add_alternative(body_html, subtype="html")

        try:
            if self.settings.smtp_port == 465 and not self.settings.smtp_use_tls:
                with smtplib.SMTP_SSL(self.settings.smtp_host, self.settings.smtp_port, timeout=15) as server:
                    server.login(self.settings.smtp_user, self.settings.smtp_password)
                    server.send_message(msg)
            else:
                with smtplib.SMTP(self.settings.smtp_host, self.settings.smtp_port, timeout=15) as server:
                    if self.settings.smtp_use_tls:
                        server.starttls()
                    server.login(self.settings.smtp_user, self.settings.smtp_password)
                    server.send_message(msg)
        except smtplib.SMTPException as exc:
            logger.error("SMTP delivery failed for %s: %s", clean_to, type(exc).__name__)
            raise AppException(
                502,
                "EMAIL_DELIVERY_FAILED",
                "Không thể gửi email OTP qua máy chủ SMTP. Vui lòng kiểm tra cấu hình SMTP hoặc thử lại sau.",
            ) from exc

    def send_otp_email_background(
        self,
        *,
        to_email: str,
        full_name: str,
        otp_code: str,
        purpose: str,
    ) -> None:
        """Fire-and-forget wrapper for FastAPI BackgroundTasks; logs failure safely."""
        try:
            self.send_otp_email(
                to_email=to_email,
                full_name=full_name,
                otp_code=otp_code,
                purpose=purpose,
            )
        except Exception as exc:
            logger.error("Background OTP email dispatch failed for %s: %s", to_email, type(exc).__name__)
