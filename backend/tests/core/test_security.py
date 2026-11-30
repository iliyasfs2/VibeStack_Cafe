import uuid
from datetime import UTC, datetime, timedelta

import jwt
import pytest

from app.core.config import Settings
from app.core.enums import TokenType, UserRole
from app.core.exceptions import UnauthorizedError
from app.core.security import (
    create_access_token,
    create_refresh_token,
    decode_token,
    hash_password,
    verify_password,
)


def test_password_hash_and_verify() -> None:
    raw = "StrongPass123!"
    hashed = hash_password(raw)

    assert hashed != raw
    assert verify_password(raw, hashed) is True
    assert verify_password("WrongPass123!", hashed) is False


def test_access_and_refresh_tokens_roundtrip(test_settings: Settings) -> None:
    user_id = str(uuid.uuid4())
    access = create_access_token(user_id, UserRole.ADMIN, test_settings)
    refresh = create_refresh_token(user_id, UserRole.ADMIN, test_settings)

    access_payload = decode_token(access, TokenType.ACCESS, test_settings)
    refresh_payload = decode_token(refresh, TokenType.REFRESH, test_settings)

    assert access_payload.sub == user_id
    assert access_payload.role == UserRole.ADMIN
    assert access_payload.token_type == TokenType.ACCESS

    assert refresh_payload.sub == user_id
    assert refresh_payload.token_type == TokenType.REFRESH


def test_refresh_token_rejected_when_access_expected(test_settings: Settings) -> None:
    refresh = create_refresh_token(str(uuid.uuid4()), UserRole.CUSTOMER, test_settings)

    with pytest.raises(UnauthorizedError):
        decode_token(refresh, TokenType.ACCESS, test_settings)


def test_expired_token_raises_unauthorized(test_settings: Settings) -> None:
    expired_time = datetime.now(UTC) - timedelta(minutes=5)
    raw_payload = {
        "sub": str(uuid.uuid4()),
        "role": UserRole.CUSTOMER.value,
        "token_type": TokenType.ACCESS.value,
        "jti": str(uuid.uuid4()),
        "iat": int((expired_time - timedelta(minutes=15)).timestamp()),
        "exp": int(expired_time.timestamp()),
    }
    expired_token = jwt.encode(
        raw_payload,
        test_settings.JWT_SECRET_KEY,
        algorithm=test_settings.JWT_ALGORITHM,
    )

    with pytest.raises(UnauthorizedError):
        decode_token(expired_token, TokenType.ACCESS, test_settings)
