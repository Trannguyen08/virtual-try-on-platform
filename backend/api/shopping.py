"""Authenticated Cart and Address routes; identity never comes from the payload."""
from fastapi import APIRouter, Depends, Request
from backend.api.dependencies import get_current_user
from backend.db.models import UserRecord
from backend.schemas.common import SuccessResponse
from backend.schemas.shopping import CartItemInput, QuantityInput, AddressInput
from backend.services.shopping import cart_operation, addresses_operation

router = APIRouter(tags=["shopping"])


@router.get("/cart")
def get_cart(request: Request, user: UserRecord = Depends(get_current_user)):
    return SuccessResponse(data=cart_operation(request.app.state.sessions, user.id))


@router.post("/cart/items")
def add_item(payload: CartItemInput, request: Request, user: UserRecord = Depends(get_current_user)):
    return SuccessResponse(data=cart_operation(request.app.state.sessions, user.id, "add", payload=payload))


@router.patch("/cart/items/{item_id}")
def change_item(item_id: str, payload: QuantityInput, request: Request, user: UserRecord = Depends(get_current_user)):
    return SuccessResponse(data=cart_operation(request.app.state.sessions, user.id, "patch", item_id, payload))


@router.delete("/cart/items/{item_id}")
def delete_item(item_id: str, request: Request, user: UserRecord = Depends(get_current_user)):
    return SuccessResponse(data=cart_operation(request.app.state.sessions, user.id, "delete", item_id))


@router.delete("/cart/items")
def clear_cart(request: Request, user: UserRecord = Depends(get_current_user)):
    return SuccessResponse(data=cart_operation(request.app.state.sessions, user.id, "clear"))


@router.get("/addresses")
def list_addresses(request: Request, user: UserRecord = Depends(get_current_user)):
    return SuccessResponse(data=addresses_operation(request.app.state.sessions, user.id))


@router.post("/addresses", status_code=201)
def create_address(payload: AddressInput, request: Request, user: UserRecord = Depends(get_current_user)):
    return SuccessResponse(data=addresses_operation(request.app.state.sessions, user.id, "create", payload=payload))


@router.get("/addresses/{identifier}")
def get_address(identifier: str, request: Request, user: UserRecord = Depends(get_current_user)):
    return SuccessResponse(data=addresses_operation(request.app.state.sessions, user.id, "get", identifier))


@router.put("/addresses/{identifier}")
def edit_address(identifier: str, payload: AddressInput, request: Request, user: UserRecord = Depends(get_current_user)):
    return SuccessResponse(data=addresses_operation(request.app.state.sessions, user.id, "put", identifier, payload))


@router.delete("/addresses/{identifier}")
def delete_address(identifier: str, request: Request, user: UserRecord = Depends(get_current_user)):
    return SuccessResponse(data=addresses_operation(request.app.state.sessions, user.id, "delete", identifier))


@router.patch("/addresses/{identifier}/default")
def set_default(identifier: str, request: Request, user: UserRecord = Depends(get_current_user)):
    return SuccessResponse(data=addresses_operation(request.app.state.sessions, user.id, "default", identifier))
