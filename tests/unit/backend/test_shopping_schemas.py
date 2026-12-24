"""TC-SHOP-U: strict contract validation, no database mock."""
import pytest
from pydantic import ValidationError
from backend.schemas.shopping import QuantityInput, CartItemInput, AddressInput


@pytest.mark.parametrize("value", [0, -2, True, 1.1, "2", 1_000_001])
def test_quantity_strict_tc_shop_u01(value):
    """Test Case ID: TC-SHOP-U01. Quantity is a bounded positive integer."""
    with pytest.raises(ValidationError): QuantityInput(quantity=value)


@pytest.mark.parametrize("field", ["price", "subtotal", "stock_quantity", "total_amount"])
def test_client_money_forbidden_tc_shop_u02(field):
    """Test Case ID: TC-SHOP-U02. Business values cannot enter the add-item payload."""
    with pytest.raises(ValidationError): CartItemInput.model_validate(dict(variant_id="id", quantity=1, **{field: 1}))


@pytest.mark.parametrize("phone", ["0912345678", "+84912345678"])
def test_phone_normal_forms_tc_shop_u03(phone):
    """Test Case ID: TC-SHOP-U03. Vietnamese mobile local and international forms accepted without location-provider dependency."""
    row = AddressInput(recipient_name=" Test ", phone=phone, province="Test", district="Test", ward="Test", address_detail="Test")
    assert row.recipient_name == "Test"
