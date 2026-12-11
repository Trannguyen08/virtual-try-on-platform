"""VNPay PAY 2.1.0 checksum primitives; not connected to a payment endpoint.

A checksum only authenticates fields. Callers must also validate merchant,
transaction, amount, status and currency against persisted server-side data.
"""
import hashlib
import hmac
import re
from urllib.parse import quote_plus

_HASH = re.compile(r'^[0-9a-fA-F]{128}$')


def canonical_query(fields):
    """Canonical PAY query, preserving values and rejecting ambiguous keys."""
    items = list(fields)
    seen = set()
    canonical = []
    for key, value in items:
        if not isinstance(key, str) or not isinstance(value, str) or not key.startswith('vnp_'):
            raise ValueError('Invalid VNPay field')
        if key in seen:
            raise ValueError('Duplicate VNPay field')
        seen.add(key)
        if key not in ('vnp_SecureHash', 'vnp_SecureHashType') and value:
            canonical.append((key, value))
    canonical.sort(key=lambda item: item[0])
    # PHP urlencode / Java URLEncoder encode '~', unlike Python quote_plus.
    def encode(value):
        return quote_plus(value, safe='').replace('~', '%7E')
    return '&'.join(f'{encode(key)}={encode(value)}' for key, value in canonical)


def sign_fields(fields, secret):
    if not isinstance(secret, str) or not secret:
        raise ValueError('VNPay secret is required')
    return hmac.new(secret.encode('utf-8'), canonical_query(fields).encode('utf-8'), hashlib.sha512).hexdigest()


def verify_fields(fields, secret):
    pairs = list(fields)
    try:
        canonical_query(pairs)  # also reject duplicate signature keys
        signatures = [value for key, value in pairs if key == 'vnp_SecureHash']
        if len(signatures) != 1 or not _HASH.fullmatch(signatures[0]):
            return False
        return hmac.compare_digest(sign_fields(pairs, secret), signatures[0].lower())
    except (ValueError, TypeError):
        return False
