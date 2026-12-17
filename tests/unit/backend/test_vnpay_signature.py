"""VNPay canonical checksum unit tests, using synthetic non-merchant values."""
import pytest
from backend.services.vnpay_signature import canonical_query, sign_fields, verify_fields

FIELDS = [('vnp_TxnRef', 'abc123'), ('vnp_OrderInfo', 'Ao thun: M/L'), ('vnp_Amount', '500000'), ('vnp_TmnCode', 'TEST1234')]
QUERY = 'vnp_Amount=500000&vnp_OrderInfo=Ao+thun%3A+M%2FL&vnp_TmnCode=TEST1234&vnp_TxnRef=abc123'
# Independently calculated using Node.js crypto.createHmac on QUERY.
DIGEST = 'ba0cb4adf4882af4d8be1fc1a9282bf1473d4651a93cef1080dbc125c6df2a9a8385a94f37b087feec5797fcb9fb3be547433d9550d3fec8c39123414531d67c'


def test_vnpay_signature_vector_tc_p42_04():
    """TC-P42-04: canonical order, escaping and HMAC-SHA512 match independent vector."""
    assert canonical_query(FIELDS) == QUERY
    assert canonical_query([('vnp_OrderInfo', '~ áo')]) == 'vnp_OrderInfo=%7E+%C3%A1o'
    assert sign_fields(FIELDS, 'test-only-secret') == DIGEST
    assert verify_fields(FIELDS + [('vnp_SecureHash', DIGEST)], 'test-only-secret')


def test_vnpay_signature_tampering_tc_p42_05():
    """TC-P42-05: tampering, duplicate fields and missing/wrong signatures fail closed."""
    assert not verify_fields(FIELDS, 'test-only-secret')
    assert not verify_fields(FIELDS + [('vnp_SecureHash', DIGEST)], 'wrong-secret')
    assert not verify_fields(FIELDS + [('vnp_Amount', '100'), ('vnp_SecureHash', DIGEST)], 'test-only-secret')
    assert not verify_fields(FIELDS[:-1] + [('vnp_TmnCode', 'OTHER123'), ('vnp_SecureHash', DIGEST)], 'test-only-secret')
    assert not verify_fields(FIELDS + [('vnp_SecureHash', 'bad')], 'test-only-secret')
    with pytest.raises(ValueError): sign_fields(FIELDS, '')
