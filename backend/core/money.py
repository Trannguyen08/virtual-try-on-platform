"""Nonnegative signed-BIGINT VND contract."""
from backend.core.errors import AppException

MAX_MONEY = 9_223_372_036_854_775_807


def money_string(value: int) -> str:
    if type(value) is not int or not 0 <= value <= MAX_MONEY:
        raise AppException(409, 'INVALID_MONEY', 'Money exceeds supported VND range')
    return str(value)
