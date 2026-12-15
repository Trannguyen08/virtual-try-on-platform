"""TC-MONEY-32: reject values outside existing storage boundaries."""
from uuid import uuid4
import pytest
from backend.core.money import money_string, MAX_MONEY
from backend.core.errors import AppException
from backend.db.models import UserRecord
from tests.phase0_helpers import authenticate


def test_variant_price_integer_boundary_tc_money32_01(client):
    """TC-MONEY32-01: numeric JSON input is rejected; prices must be decimal strings."""
    uid = 'admin-' + uuid4().hex
    authenticate(client, uid)
    with client.app.state.sessions.begin() as db:
        db.get(UserRecord, uid).role = 'admin'
    data = {'sku': 'TEST-SKU', 'size': 'M', 'color': 'Black', 'price_override': 2_147_483_648, 'is_active': True}
    response = client.post('/api/v1/admin/products/coolmate-compact-tee/variants', json=data)
    assert response.status_code == 422


@pytest.mark.parametrize('invalid', ['', '-1', '1e9', '1.5', 'abc', '9223372036854775808', 1.5, 10])
def test_invalid_price_tc_money32a_03(client, invalid):
    """TC-MONEY32A-03: invalid and out-of-range admin prices are rejected."""
    uid = 'admin-' + uuid4().hex
    authenticate(client, uid)
    with client.app.state.sessions.begin() as db:
        db.get(UserRecord, uid).role = 'admin'
    data = {'sku': 'BAD-PRICE', 'size': 'M', 'color': 'Black', 'price_override': invalid, 'is_active': True}
    assert client.post('/api/v1/admin/products/coolmate-compact-tee/variants', json=data).status_code == 422


def test_money_range_tc_money32a_04():
    """TC-MONEY32A-04: bigint boundaries serialize exactly without floats."""
    assert money_string(MAX_MONEY) == '9223372036854775807'
    assert money_string(0) == '0'
    for invalid in (-1, MAX_MONEY + 1, 1.5, True):
        with pytest.raises(AppException):
            money_string(invalid)
