"""TC-VNPAY: sandbox URL and parsing; no real transaction is performed."""
from datetime import datetime,timedelta,timezone
from urllib.parse import parse_qsl,urlsplit
import pytest
from backend.services.vnpay_provider import VNPaySandboxConfig,VNPaySandboxProvider,SANDBOX_PAYMENT_URL
from backend.services.vnpay_signature import sign_fields


def provider(): return VNPaySandboxProvider(VNPaySandboxConfig('TEST1234','synthetic-only-key','https://merchant.example.com/payment/return'))


def test_sandbox_url_tc_vnp_01():
    """TC-VNP-01: amount scaling, reference, local timestamp and sandbox restriction."""
    now=datetime(2026,12,11,2,0,tzinfo=timezone.utc)
    url=provider().payment_url(reference='ABC123',amount_vnd=199000,ip_address='127.0.0.1',created_at=now,expires_at=now+timedelta(minutes=15))
    assert url.startswith(SANDBOX_PAYMENT_URL+'?')
    data=dict(parse_qsl(urlsplit(url).query))
    assert data['vnp_Amount']=='19900000' and data['vnp_CurrCode']=='VND'
    assert data['vnp_CreateDate']=='20261211090000' and data['vnp_ExpireDate']=='20261211091500'
    assert data['vnp_TxnRef']=='ABC123' and len(data['vnp_SecureHash'])==128
    with pytest.raises(ValueError): VNPaySandboxConfig('TEST1234','secret','https://merchant.example.com/return',payment_url='https://production.example.com/pay')
    with pytest.raises(ValueError): provider().payment_url(reference='ABC',amount_vnd=1,ip_address='127.0.0.1',created_at=now,expires_at=now+timedelta(minutes=1))


def test_callback_parsing_tc_vnp_02():
    """TC-VNP-02: signature, merchant and amount checks; absent currency is not claimed verified."""
    v=provider();fields=[('vnp_TmnCode','TEST1234'),('vnp_TxnRef','ABC123'),('vnp_Amount','19900000'),('vnp_ResponseCode','00'),('vnp_TransactionStatus','00'),('vnp_TransactionNo','12345')]
    signed=fields+[('vnp_SecureHash',sign_fields(fields,'synthetic-only-key'))]
    result=v.parse_callback(signed)
    assert result['amount_vnd']==199000 and result['currency'] is None and not result['currency_verified']
    with pytest.raises(ValueError): v.parse_callback(signed+[('vnp_Amount','1')])
    altered=[(k, '19900001' if k=='vnp_Amount' else x) for k,x in signed]
    with pytest.raises(ValueError): v.parse_callback(altered)
    wrong=[(k, 'WRONG123' if k=='vnp_TmnCode' else x) for k,x in fields]
    with pytest.raises(ValueError): v.parse_callback(wrong+[('vnp_SecureHash',sign_fields(wrong,'synthetic-only-key'))])
    usd=fields+[('vnp_CurrCode','USD')]
    with pytest.raises(ValueError): v.parse_callback(usd+[('vnp_SecureHash',sign_fields(usd,'synthetic-only-key'))])
    zero=[(k, '0' if k=='vnp_TransactionNo' else x) for k,x in fields]
    with pytest.raises(ValueError): v.parse_callback(zero+[('vnp_SecureHash',sign_fields(zero,'synthetic-only-key'))])
