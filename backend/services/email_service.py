"""SMTP email service for OTP and e-commerce order notifications with safe test outbox support."""

from __future__ import annotations

import html
import logging
import smtplib
from dataclasses import dataclass
from email.message import EmailMessage
from email.utils import formataddr
from typing import Any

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


ORDER_STATUS_EMAIL_META: dict[str, tuple[str, str, str, str]] = {
    "pending": ("Chờ xác nhận", "#d97706", "#fffbeb", "Đơn hàng của bạn đã được tiếp nhận và đang chờ cửa hàng xác nhận."),
    "confirmed": ("Đã xác nhận", "#2563eb", "#eff6ff", "Cửa hàng đã xác nhận đơn hàng và sẽ sớm tiến hành đóng gói."),
    "packing": ("Đang đóng gói", "#4f46e5", "#eef2ff", "Sản phẩm của bạn đang được kiểm tra kỹ lưỡng và đóng gói cẩn thận."),
    "shipping": ("Đang giao hàng", "#0284c7", "#f0f9ff", "Đơn hàng đã được bàn giao cho đơn vị vận chuyển và đang trên đường đến bạn."),
    "delivered": ("Đã giao thành công", "#059669", "#ecfdf5", "Đơn hàng đã được giao thành công! Bạn có thể đánh giá sản phẩm trong mục Hồ sơ → Đơn hàng."),
    "cancelled": ("Đã hủy", "#e11d48", "#fff1f2", "Đơn hàng này đã được hủy. Nếu cần hỗ trợ đặt lại, bạn có thể liên hệ bất cứ lúc nào."),
}


def _fmt_vnd(raw: Any) -> str:
    try:
        amount = int(str(raw).strip())
    except Exception:
        return f"{raw} đ"
    return f"{amount:,}".replace(",", ".") + " đ"


def _esc(val: Any) -> str:
    return html.escape(str(val if val is not None else ""))


def _render_email_shell(*, title: str, badge_text: str, badge_color: str, badge_bg: str, content_html: str, orders_url: str) -> str:
    return f"""<!DOCTYPE html>
<html lang="vi">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1.0"></head>
<body style="margin:0;padding:0;background-color:#f1f5f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Inter,Arial,sans-serif;color:#0f172a;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#f1f5f9;padding:28px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;background-color:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #e2e8f0;box-shadow:0 4px 20px rgba(15,23,42,0.06);">
          <!-- Header -->
          <tr>
            <td style="background-color:#0f172a;padding:24px 28px;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
                <tr>
                  <td>
                    <span style="display:inline-block;width:30px;height:30px;line-height:30px;text-align:center;border-radius:8px;background-color:#2563eb;color:#ffffff;font-weight:800;font-size:15px;vertical-align:middle;margin-right:10px;">V</span>
                    <span style="color:#ffffff;font-size:18px;font-weight:800;letter-spacing:0.5px;vertical-align:middle;">AI TRY-ON</span>
                  </td>
                  <td align="right">
                    <span style="display:inline-block;padding:5px 12px;border-radius:999px;background-color:{badge_bg};color:{badge_color};font-size:12px;font-weight:700;">
                      {_esc(badge_text)}
                    </span>
                  </td>
                </tr>
              </table>
              <h1 style="margin:16px 0 0;color:#ffffff;font-size:20px;font-weight:700;line-height:1.35;">{_esc(title)}</h1>
            </td>
          </tr>
          <!-- Body -->
          <tr>
            <td style="padding:26px 28px;">
              {content_html}
              <div style="text-align:center;margin-top:26px;">
                <a href="{_esc(orders_url)}" style="display:inline-block;padding:12px 26px;background-color:#0f172a;color:#ffffff;text-decoration:none;border-radius:10px;font-size:14px;font-weight:700;">
                  Xem đơn hàng của tôi &rarr;
                </a>
              </div>
            </td>
          </tr>
          <!-- Footer -->
          <tr>
            <td style="background-color:#f8fafc;padding:18px 28px;border-top:1px solid #e2e8f0;text-align:center;font-size:12px;color:#64748b;line-height:1.6;">
              Cảm ơn bạn đã mua sắm tại <strong>AI TRY-ON</strong>.<br/>
              Email này được gửi tự động từ hệ thống, vui lòng không trả lời trực tiếp.
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>"""


def _render_items_table(order: dict) -> str:
    items = order.get("items") or []
    rows_html = []
    for it in items:
        name = _esc(it.get("product_name_snapshot", "Sản phẩm"))
        size = _esc(it.get("size_snapshot", ""))
        color = _esc(it.get("color_snapshot", ""))
        qty = int(it.get("quantity", 1))
        subtotal = _fmt_vnd(it.get("subtotal", 0))
        rows_html.append(f"""
          <tr>
            <td style="padding:10px 0;border-bottom:1px solid #f1f5f9;">
              <div style="font-size:14px;font-weight:600;color:#0f172a;">{name}</div>
              <div style="font-size:12px;color:#64748b;margin-top:2px;">Size {size} &middot; {color} &times; {qty}</div>
            </td>
            <td align="right" style="padding:10px 0;border-bottom:1px solid #f1f5f9;font-size:14px;font-weight:600;color:#0f172a;white-space:nowrap;">
              {subtotal}
            </td>
          </tr>
        """)
    subtotal_str = _fmt_vnd(order.get("subtotal", 0))
    ship_str = _fmt_vnd(order.get("shipping_fee", 0))
    disc_str = _fmt_vnd(order.get("discount_amount", 0))
    total_str = _fmt_vnd(order.get("total_amount", 0))

    return f"""
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin-top:16px;border-collapse:collapse;">
        <tr>
          <th align="left" style="padding:8px 0;border-bottom:2px solid #e2e8f0;font-size:12px;text-transform:uppercase;color:#64748b;">Sản phẩm</th>
          <th align="right" style="padding:8px 0;border-bottom:2px solid #e2e8f0;font-size:12px;text-transform:uppercase;color:#64748b;">Thành tiền</th>
        </tr>
        {''.join(rows_html)}
        <tr>
          <td style="padding:10px 0 4px;font-size:13px;color:#64748b;">Tạm tính</td>
          <td align="right" style="padding:10px 0 4px;font-size:13px;color:#334155;">{subtotal_str}</td>
        </tr>
        <tr>
          <td style="padding:4px 0;font-size:13px;color:#64748b;">Phí giao hàng</td>
          <td align="right" style="padding:4px 0;font-size:13px;color:#334155;">{ship_str}</td>
        </tr>
        <tr>
          <td style="padding:4px 0 10px;font-size:13px;color:#64748b;">Giảm giá</td>
          <td align="right" style="padding:4px 0 10px;font-size:13px;color:#059669;">-{disc_str}</td>
        </tr>
        <tr>
          <td style="padding:12px 0 0;border-top:2px solid #0f172a;font-size:15px;font-weight:700;color:#0f172a;">Tổng thanh toán</td>
          <td align="right" style="padding:12px 0 0;border-top:2px solid #0f172a;font-size:17px;font-weight:800;color:#2563eb;">{total_str}</td>
        </tr>
      </table>
    """


def _render_address_card(order: dict) -> str:
    addr = order.get("shipping_address_snapshot") or {}
    if not addr:
        return ""
    recipient = _esc(addr.get("recipient_name", ""))
    phone = _esc(addr.get("phone", ""))
    full_addr = _esc(
        f"{addr.get('address_detail', '')}, {addr.get('ward', '')}, {addr.get('district', '')}, {addr.get('province', '')}"
    )
    return f"""
      <div style="margin-top:18px;padding:14px 16px;border-radius:12px;background-color:#f8fafc;border:1px solid #e2e8f0;font-size:13px;line-height:1.6;color:#334155;">
        <div style="font-size:12px;font-weight:700;text-transform:uppercase;color:#64748b;margin-bottom:4px;">Địa chỉ giao hàng</div>
        <strong style="color:#0f172a;">{recipient}</strong> &middot; {phone}<br/>
        {full_addr}
      </div>
    """


class EmailService:
    """Sends real OTP & order emails via SMTP when configured; captures outbox in dev/test."""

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

    def _deliver(
        self,
        *,
        to_email: str,
        subject: str,
        purpose: str,
        body_text: str,
        body_html: str,
        otp_code: str = "",
        raise_on_smtp_error: bool = True,
    ) -> None:
        clean_to = sanitize_header_value(to_email)
        if not clean_to or "@" not in clean_to:
            if raise_on_smtp_error:
                raise AppException(400, "INVALID_EMAIL", "Địa chỉ email không hợp lệ")
            return
        clean_subject = sanitize_header_value(subject)

        if self.capture_outbox:
            self.outbox.append(SentEmail(
                to_email=clean_to,
                subject=clean_subject,
                purpose=purpose,
                otp_code=otp_code,
                body_text=body_text,
                body_html=body_html,
            ))

        if not self.is_smtp_configured():
            logger.info("SMTP not configured; email queued in local outbox for %s (%s)", clean_to, purpose)
            return

        msg = EmailMessage()
        msg["Subject"] = clean_subject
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
            logger.error("SMTP delivery failed for %s (%s): %s", clean_to, purpose, type(exc).__name__)
            if raise_on_smtp_error:
                raise AppException(
                    502,
                    "EMAIL_DELIVERY_FAILED",
                    "Không thể gửi email qua máy chủ SMTP. Vui lòng kiểm tra cấu hình SMTP hoặc thử lại sau.",
                ) from exc

    def send_otp_email(self, *, to_email: str, full_name: str, otp_code: str, purpose: str) -> None:
        clean_name = sanitize_header_value(full_name) or "Bạn"
        is_reset = purpose == "reset_password"
        action_label = "đặt lại mật khẩu" if is_reset else "xác thực tài khoản"
        subject = f"[AI TRY-ON] Mã OTP {action_label} của bạn"
        expire_minutes = self.settings.otp_expire_minutes

        body_text = (
            f"Xin chào {clean_name},\n\n"
            f"Mã OTP để {action_label} trên AI TRY-ON là: {otp_code}\n"
            f"Mã có hiệu lực trong {expire_minutes} phút.\n\n"
            "Không chia sẻ mã này cho bất kỳ ai. Nếu bạn không yêu cầu thao tác này, hãy bỏ qua email."
        )
        body_html = f"""
        <div style="font-family:Inter,Arial,sans-serif;background:#f1f5f9;padding:24px;color:#0f172a;">
          <div style="max-width:480px;margin:0 auto;background:#ffffff;border-radius:16px;padding:28px;border:1px solid #e2e8f0;">
            <div style="font-weight:800;font-size:18px;color:#0f172a;margin-bottom:8px;">AI TRY-ON</div>
            <p style="margin:0 0 12px;">Xin chào <strong>{_esc(clean_name)}</strong>,</p>
            <p style="margin:0 0 16px;">Mã OTP để <strong>{action_label}</strong> của bạn là:</p>
            <div style="background:#eff6ff;border:1px solid #bfdbfe;border-radius:12px;padding:16px;text-align:center;font-size:28px;font-weight:800;letter-spacing:8px;color:#1d4ed8;">
              {_esc(otp_code)}
            </div>
            <p style="margin:16px 0 0;font-size:13px;color:#64748b;">
              Mã có hiệu lực trong <strong>{expire_minutes} phút</strong>. Tuyệt đối không chia sẻ mã này với người khác.
            </p>
          </div>
        </div>
        """.strip()

        self._deliver(
            to_email=to_email,
            subject=subject,
            purpose=purpose,
            otp_code=otp_code,
            body_text=body_text,
            body_html=body_html,
            raise_on_smtp_error=True,
        )

    def send_otp_email_background(
        self,
        *,
        to_email: str,
        full_name: str,
        otp_code: str,
        purpose: str,
    ) -> None:
        try:
            self.send_otp_email(to_email=to_email, full_name=full_name, otp_code=otp_code, purpose=purpose)
        except Exception as exc:
            logger.error("Background OTP email dispatch failed for %s: %s", to_email, type(exc).__name__)

    def send_order_created_email(self, *, to_email: str, full_name: str, order: dict) -> None:
        clean_name = sanitize_header_value(full_name) or "Bạn"
        order_num = order.get("order_number", "")
        pay_method = "Thanh toán online (PayOS)" if order.get("payment_method") == "online" else "Thanh toán khi nhận hàng (COD)"
        orders_url = f"{self.settings.frontend_url.rstrip('/')}/profile/orders"
        subject = f"[AI TRY-ON] Xác nhận đặt hàng thành công #{order_num}"

        body_text = (
            f"Xin chào {clean_name},\n\n"
            f"Cảm ơn bạn đã đặt hàng tại AI TRY-ON!\n"
            f"Mã đơn hàng: {order_num}\n"
            f"Phương thức thanh toán: {pay_method}\n"
            f"Tổng thanh toán: {_fmt_vnd(order.get('total_amount', 0))}\n"
            f"Theo dõi đơn hàng tại: {orders_url}\n"
        )
        content_html = f"""
          <p style="margin:0 0 12px;font-size:14px;line-height:1.6;">Xin chào <strong>{_esc(clean_name)}</strong>,</p>
          <p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#334155;">
            Đơn hàng <strong>#{_esc(order_num)}</strong> của bạn đã được tạo thành công trên hệ thống AI TRY-ON.
          </p>
          <div style="padding:12px 16px;border-radius:10px;background-color:#f8fafc;border:1px solid #e2e8f0;font-size:13px;color:#334155;">
            <strong>Mã đơn:</strong> {_esc(order_num)}<br/>
            <strong>Phương thức:</strong> {_esc(pay_method)}
          </div>
          {_render_items_table(order)}
          {_render_address_card(order)}
        """
        body_html = _render_email_shell(
            title=f"Đặt hàng thành công #{order_num}",
            badge_text="Đơn hàng mới",
            badge_color="#047857",
            badge_bg="#d1fae5",
            content_html=content_html,
            orders_url=orders_url,
        )
        self._deliver(
            to_email=to_email,
            subject=subject,
            purpose="order_created",
            body_text=body_text,
            body_html=body_html,
            raise_on_smtp_error=False,
        )

    def send_order_status_email(
        self,
        *,
        to_email: str,
        full_name: str,
        order: dict,
        new_status: str,
        note: str | None = None,
    ) -> None:
        clean_name = sanitize_header_value(full_name) or "Bạn"
        order_num = order.get("order_number", "")
        label, accent, bg, desc = ORDER_STATUS_EMAIL_META.get(
            new_status,
            (new_status, "#2563eb", "#eff6ff", "Trạng thái đơn hàng của bạn vừa được cập nhật."),
        )
        orders_url = f"{self.settings.frontend_url.rstrip('/')}/profile/orders"
        subject = f"[AI TRY-ON] Cập nhật đơn #{order_num}: {label}"

        note_html = (
            f'<div style="margin-top:12px;padding:10px 14px;border-radius:8px;background-color:#f8fafc;border-left:3px solid {accent};font-size:13px;color:#334155;"><strong>Ghi chú:</strong> {_esc(note)}</div>'
            if note
            else ""
        )
        body_text = (
            f"Xin chào {clean_name},\n\n"
            f"Đơn hàng #{order_num} của bạn vừa chuyển sang trạng thái: {label}.\n"
            f"{desc}\n"
            + (f"Ghi chú: {note}\n" if note else "")
            + f"Theo dõi đơn hàng tại: {orders_url}\n"
        )
        content_html = f"""
          <p style="margin:0 0 12px;font-size:14px;line-height:1.6;">Xin chào <strong>{_esc(clean_name)}</strong>,</p>
          <div style="padding:16px;border-radius:12px;background-color:{bg};border:1px solid {accent}33;margin-bottom:14px;">
            <div style="font-size:12px;font-weight:700;text-transform:uppercase;color:{accent};">Trạng thái hiện tại</div>
            <div style="font-size:18px;font-weight:800;color:#0f172a;margin-top:4px;">{_esc(label)}</div>
            <p style="margin:6px 0 0;font-size:13px;color:#334155;line-height:1.55;">{_esc(desc)}</p>
          </div>
          {note_html}
          {_render_items_table(order)}
        """
        body_html = _render_email_shell(
            title=f"Đơn #{order_num} — {label}",
            badge_text=label,
            badge_color=accent,
            badge_bg=bg,
            content_html=content_html,
            orders_url=orders_url,
        )
        self._deliver(
            to_email=to_email,
            subject=subject,
            purpose=f"order_status_{new_status}",
            body_text=body_text,
            body_html=body_html,
            raise_on_smtp_error=False,
        )

    def send_payment_success_email(
        self,
        *,
        to_email: str,
        full_name: str,
        order: dict,
        provider_label: str = "PayOS (VietQR)",
        transaction_ref: str | None = None,
    ) -> None:
        clean_name = sanitize_header_value(full_name) or "Bạn"
        order_num = order.get("order_number", "")
        total_str = _fmt_vnd(order.get("total_amount", 0))
        orders_url = f"{self.settings.frontend_url.rstrip('/')}/profile/orders"
        subject = f"[AI TRY-ON] Thanh toán thành công đơn #{order_num}"

        body_text = (
            f"Xin chào {clean_name},\n\n"
            f"Hệ thống đã xác nhận thanh toán thành công cho đơn hàng #{order_num}.\n"
            f"Số tiền đã thanh toán: {total_str}\n"
            f"Phương thức: {provider_label}\n"
            + (f"Mã giao dịch: {transaction_ref}\n" if transaction_ref else "")
            + f"Xem chi tiết đơn hàng tại: {orders_url}\n"
        )
        tx_line = f"<br/><strong>Mã giao dịch:</strong> {_esc(transaction_ref)}" if transaction_ref else ""
        content_html = f"""
          <p style="margin:0 0 14px;font-size:14px;line-height:1.6;">Xin chào <strong>{_esc(clean_name)}</strong>,</p>
          <div style="padding:20px;border-radius:14px;background-color:#ecfdf5;border:1px solid #a7f3d0;text-align:center;margin-bottom:18px;">
            <div style="font-size:12px;font-weight:700;text-transform:uppercase;color:#047857;">Đã ghi nhận thanh toán</div>
            <div style="font-size:26px;font-weight:800;color:#065f46;margin:6px 0;">{total_str}</div>
            <div style="font-size:13px;color:#047857;">Đơn hàng <strong>#{_esc(order_num)}</strong></div>
          </div>
          <div style="padding:12px 16px;border-radius:10px;background-color:#f8fafc;border:1px solid #e2e8f0;font-size:13px;line-height:1.65;color:#334155;">
            <strong>Phương thức thanh toán:</strong> {_esc(provider_label)}{tx_line}<br/>
            <strong>Trạng thái:</strong> <span style="color:#059669;font-weight:700;">Đã thanh toán</span>
          </div>
          {_render_items_table(order)}
        """
        body_html = _render_email_shell(
            title=f"Thanh toán thành công #{order_num}",
            badge_text="Đã thanh toán",
            badge_color="#047857",
            badge_bg="#d1fae5",
            content_html=content_html,
            orders_url=orders_url,
        )
        self._deliver(
            to_email=to_email,
            subject=subject,
            purpose="payment_succeeded",
            body_text=body_text,
            body_html=body_html,
            raise_on_smtp_error=False,
        )

    def send_order_created_email_background(self, *, to_email: str, full_name: str, order: dict) -> None:
        try:
            self.send_order_created_email(to_email=to_email, full_name=full_name, order=order)
        except Exception as exc:
            logger.error("Background order_created email failed for %s: %s", to_email, type(exc).__name__)

    def send_order_status_email_background(
        self,
        *,
        to_email: str,
        full_name: str,
        order: dict,
        new_status: str,
        note: str | None = None,
    ) -> None:
        try:
            self.send_order_status_email(
                to_email=to_email,
                full_name=full_name,
                order=order,
                new_status=new_status,
                note=note,
            )
        except Exception as exc:
            logger.error("Background order_status email failed for %s: %s", to_email, type(exc).__name__)

    def send_payment_success_email_background(
        self,
        *,
        to_email: str,
        full_name: str,
        order: dict,
        provider_label: str = "PayOS (VietQR)",
        transaction_ref: str | None = None,
    ) -> None:
        try:
            self.send_payment_success_email(
                to_email=to_email,
                full_name=full_name,
                order=order,
                provider_label=provider_label,
                transaction_ref=transaction_ref,
            )
        except Exception as exc:
            logger.error("Background payment_success email failed for %s: %s", to_email, type(exc).__name__)

    def send_refund_transferred_email(
        self,
        *,
        to_email: str,
        full_name: str,
        order_number: str,
        refund_amount: int,
        bank_info: str,
        confirm_url: str,
    ) -> None:
        clean_name = (full_name or "Khách hàng").strip()
        amt_str = _fmt_vnd(refund_amount)
        safe_bank = _esc(bank_info or "Tài khoản ngân hàng đã đăng ký")
        safe_url = _esc(confirm_url)
        from_label = getattr(self.settings, "smtp_from_name", "AI TRY-ON") or "AI TRY-ON"
        subject = f"[{from_label}] Đã chuyển hoàn tiền {amt_str} cho đơn hàng #{order_number}"
        body_text = (
            f"Xin chào {clean_name},\n\n"
            f"Shop đã chuyển khoản hoàn tiền {amt_str} cho đơn hàng #{order_number} ({bank_info}).\n"
            f"Vui lòng xác nhận đã nhận được tiền bằng cách bấm vào đường dẫn sau:\n{confirm_url}\n\n"
            f"Hoặc đăng nhập vào mục Đơn hàng trên hệ thống để bấm xác nhận.\n"
        )
        content_html = f"""
          <p style="margin:0 0 14px;font-size:14px;line-height:1.6;">Xin chào <strong>{_esc(clean_name)}</strong>,</p>
          <div style="padding:20px;border-radius:14px;background-color:#ecfdf5;border:1px solid #a7f3d0;text-align:center;margin-bottom:18px;">
            <div style="font-size:12px;font-weight:700;text-transform:uppercase;color:#047857;">Đã chuyển khoản hoàn tiền</div>
            <div style="font-size:26px;font-weight:800;color:#065f46;margin:6px 0;">{amt_str}</div>
            <div style="font-size:13px;color:#047857;">Đơn hàng <strong>#{_esc(order_number)}</strong></div>
          </div>
          <div style="padding:12px 16px;border-radius:10px;background-color:#f8fafc;border:1px solid #e2e8f0;font-size:13px;line-height:1.65;color:#334155;margin-bottom:16px;">
            <strong>Tài khoản nhận:</strong> {safe_bank}
          </div>
          <p style="margin:0 0 18px;font-size:14px;line-height:1.6;color:#475569;">
            Vui lòng kiểm tra tài khoản ngân hàng của bạn và bấm nút bên dưới để xác nhận đã nhận đủ tiền hoàn (hoặc xác nhận trực tiếp trong mục Đơn hàng trên website):
          </p>
          <div style="text-align:center;margin:18px 0;">
            <a href="{safe_url}" style="display:inline-block;background:#059669;color:#ffffff;text-decoration:none;font-weight:700;font-size:14px;padding:13px 26px;border-radius:10px;">
              Xác nhận đã nhận tiền hoàn
            </a>
          </div>
        """
        body_html = _render_email_shell(
            title=f"Đã chuyển hoàn {amt_str} (#{order_number})",
            badge_text="Hoàn tiền thành công",
            badge_color="#047857",
            badge_bg="#d1fae5",
            content_html=content_html,
            orders_url=confirm_url,
        )
        self._deliver(
            to_email=to_email,
            subject=subject,
            purpose="refund_transferred",
            body_text=body_text,
            body_html=body_html,
            raise_on_smtp_error=False,
        )

    def send_refund_transferred_email_background(
        self,
        *,
        to_email: str,
        full_name: str,
        order_number: str,
        refund_amount: int,
        bank_info: str,
        confirm_url: str,
    ) -> None:
        try:
            self.send_refund_transferred_email(
                to_email=to_email,
                full_name=full_name,
                order_number=order_number,
                refund_amount=refund_amount,
                bank_info=bank_info,
                confirm_url=confirm_url,
            )
        except Exception as exc:
            logger.error("Background refund_transferred email failed for %s: %s", to_email, type(exc).__name__)
