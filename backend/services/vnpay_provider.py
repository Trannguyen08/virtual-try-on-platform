"""Sandbox-only VNPay PAY v2.1.0 request and callback parsing.

No routes or database mutations are registered here. Callback currency absent from
merchant payloads requires an independently confirmed merchant contract before
it can be treated as verified payment evidence.
"""
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
import ipaddress
import re
from urllib.parse import urlsplit
from backend.services.vnpay_signature import canonical_query, sign_fields, verify_fields

SANDBOX_PAYMENT_URL = 'https://sandbox.vnpayment.vn/paymentv2/vpcpay.html'
_VN_TIMEZONE = timezone(timedelta(hours=7))


@dataclass(frozen=True, repr=False)
class VNPaySandboxConfig:
    merchant: str
    secret: str
    return_url: str
    payment_url: str = SANDBOX_PAYMENT_URL

    def __post_init__(self):
        if not re.fullmatch(r'[A-Za-z0-9]{8}', self.merchant) or not self.secret:
            raise ValueError('Invalid sandbox merchant configuration')
        if self.payment_url != SANDBOX_PAYMENT_URL:
            raise ValueError('VNPay payment endpoint must be sandbox')
        url = urlsplit(self.return_url)
        if url.scheme != 'https' or not url.hostname or url.username or url.password or url.fragment or len(self.return_url) > 255:
            raise ValueError('VNPay return URL must be an HTTPS URL')


class VNPaySandboxProvider:
    def __init__(self, config: VNPaySandboxConfig):
        self.config = config

    def payment_url(self, *, reference: str, amount_vnd: int, ip_address: str,
                    created_at: datetime, expires_at: datetime) -> str:
        if not re.fullmatch(r'[A-Za-z0-9]{1,64}', reference):
            raise ValueError('Invalid transaction reference')
        if type(amount_vnd) is not int or not 5000 <= amount_vnd <= 9_999_999_999:
            raise ValueError('VNPay amount is outside the supported sandbox range')
        ipaddress.ip_address(ip_address)
        if created_at.tzinfo is None or expires_at.tzinfo is None or expires_at <= created_at:
            raise ValueError('Timezone-aware expiry after creation is required')
        fields = {
            'vnp_Version': '2.1.0', 'vnp_Command': 'pay', 'vnp_TmnCode': self.config.merchant,
            'vnp_Amount': str(amount_vnd * 100), 'vnp_CurrCode': 'VND', 'vnp_TxnRef': reference,
            'vnp_OrderInfo': 'Thanh toan don hang ' + reference, 'vnp_OrderType': 'other',
            'vnp_Locale': 'vn', 'vnp_ReturnUrl': self.config.return_url, 'vnp_IpAddr': ip_address,
            'vnp_CreateDate': created_at.astimezone(_VN_TIMEZONE).strftime('%Y%m%d%H%M%S'),
            'vnp_ExpireDate': expires_at.astimezone(_VN_TIMEZONE).strftime('%Y%m%d%H%M%S'),
        }
        pairs = list(fields.items())
        return self.config.payment_url + '?' + canonical_query(pairs) + '&vnp_SecureHash=' + sign_fields(pairs, self.config.secret)

    def parse_callback(self, fields):
        """Parse verified callback data without updating payment/order state."""
        pairs = list(fields)
        if not verify_fields(pairs, self.config.secret):
            raise ValueError('Invalid callback signature')
        data = dict(pairs)
        if data.get('vnp_TmnCode') != self.config.merchant:
            raise ValueError('Invalid merchant')
        reference = data.get('vnp_TxnRef', '')
        amount = data.get('vnp_Amount', '')
        if not re.fullmatch(r'[A-Za-z0-9]{1,64}', reference) or not re.fullmatch(r'[0-9]{1,12}', amount):
            raise ValueError('Invalid reference or amount')
        if int(amount) % 100 or int(amount) == 0:
            raise ValueError('Invalid VND amount')
        currency = data.get('vnp_CurrCode')
        if currency is not None and currency != 'VND':
            raise ValueError('Invalid currency')
        response = data.get('vnp_ResponseCode', '')
        status = data.get('vnp_TransactionStatus', '')
        if not re.fullmatch(r'[0-9]{2}', response) or not re.fullmatch(r'[0-9]{2}', status):
            raise ValueError('Invalid result status')
        transaction_id = data.get('vnp_TransactionNo', '')
        if response == '00' and status == '00' and (not re.fullmatch(r'[0-9]{1,15}', transaction_id) or int(transaction_id) == 0):
            raise ValueError('Missing provider transaction')
        return {'reference': reference, 'amount_vnd': int(amount) // 100, 'currency': currency,
                'currency_verified': currency == 'VND', 'transaction_id': transaction_id,
                'response_code': response, 'transaction_status': status}
