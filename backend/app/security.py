"""Password hashing (Argon2id) and JWT access token utilities."""

import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError, VerifyMismatchError
from jwt import InvalidTokenError

from app.config import settings
from app.models.user import UserRole

_password_hasher = PasswordHasher()
_MIN_SECRET_LENGTH = 32


class TokenValidationError(Exception):
    """Raised when a JWT access token is invalid, expired, or malformed."""


def _get_jwt_secret() -> str:
    """Return the configured JWT signing secret or fail safely if misconfigured."""
    secret = settings.jwt_secret_key.strip()
    if len(secret) < _MIN_SECRET_LENGTH:
        raise RuntimeError(
            "JWT_SECRET_KEY is missing or shorter than 32 characters. Configure it in backend/.env."
        )
    return secret


def hash_password(plain_password: str) -> str:
    """Hash a plain-text password using Argon2id."""
    return _password_hasher.hash(plain_password)


def verify_password(plain_password: str, hashed_password: str) -> bool:
    """Verify a plain-text password against an Argon2id hash."""
    if not plain_password or not hashed_password:
        return False
    try:
        return _password_hasher.verify(hashed_password, plain_password)
    except (VerifyMismatchError, VerificationError, InvalidHashError):
        return False


def create_access_token(
    subject: str,
    role: UserRole | str,
    expires_delta: timedelta | None = None,
) -> tuple[str, int]:
    """Generate a signed JWT access token and return (token, expires_in_seconds)."""
    role_value = role.value if isinstance(role, UserRole) else UserRole(role).value
    expire_delta = (
        expires_delta
        if expires_delta is not None
        else timedelta(minutes=settings.access_token_expire_minutes)
    )
    now = datetime.now(UTC)
    expires_at = now + expire_delta

    payload: dict[str, Any] = {
        "sub": subject,
        "role": role_value,
        "type": "access",
        "jti": str(uuid.uuid4()),
        "iat": now,
        "exp": expires_at,
    }
    token = jwt.encode(payload, _get_jwt_secret(), algorithm=settings.jwt_algorithm)
    return token, max(int(expire_delta.total_seconds()), 0)


def decode_access_token(token: str) -> dict[str, Any]:
    """Validate and decode a JWT access token strictly."""
    if not token or not token.strip():
        raise TokenValidationError("Access token is missing.")

    try:
        payload = jwt.decode(
            token,
            _get_jwt_secret(),
            algorithms=[settings.jwt_algorithm],
            options={"require": ["sub", "role", "exp", "type"]},
        )
    except InvalidTokenError as exc:
        raise TokenValidationError("Invalid or expired access token.") from exc

    if payload.get("type") != "access":
        raise TokenValidationError("Invalid token type.")

    try:
        UserRole(payload.get("role"))
    except ValueError as exc:
        raise TokenValidationError("Invalid role claim in token.") from exc

    return payload
