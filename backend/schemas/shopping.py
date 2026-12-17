"""Strict authenticated shopping input contracts; money is server-owned."""
from pydantic import BaseModel, ConfigDict, Field


class QuantityInput(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    quantity: int = Field(strict=True, ge=1, le=1_000_000)


class CartItemInput(QuantityInput):
    variant_id: str = Field(min_length=1, max_length=36)


class AddressInput(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    recipient_name: str = Field(min_length=1, max_length=120)
    phone: str = Field(pattern=r"^(?:0|\+84)[35789][0-9]{8}$")
    province: str = Field(min_length=1, max_length=120)
    district: str = Field(min_length=1, max_length=120)
    ward: str = Field(min_length=1, max_length=120)
    address_detail: str = Field(min_length=1, max_length=500)
    is_default: bool = Field(default=False, strict=True)
