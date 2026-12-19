"""Automated tests for Phase 2 Task 1: Authentication Backend Foundation."""

import uuid
from datetime import timedelta

import jwt
from fastapi import Depends
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import settings
from app.dependencies import require_role
from app.main import app
from app.models.user import User, UserRole
from app.security import create_access_token, decode_access_token, verify_password

OWNER_PAYLOAD = {
    "full_name": "Alex Morgan",
    "email": "Owner.Test@Example.com",
    "phone_number": "+1-555-010-9999",
    "password": "StrongPassword123",
    "role": "OWNER",
    "preferred_language": "en",
}


def _register_owner(client: TestClient, payload: dict[str, object] | None = None) -> dict[str, object]:
    response = client.post("/api/auth/register", json=payload or OWNER_PAYLOAD)
    assert response.status_code == 201, response.text
    return response.json()


def test_owner_registration_stores_argon2_hash_and_returns_safe_profile(
    client: TestClient,
    db_session: Session,
) -> None:
    """1. Owner registration creates a normalized user with Argon2 hash and safe response."""
    data = _register_owner(client)

    assert uuid.UUID(data["id"])
    assert data["full_name"] == "Alex Morgan"
    assert data["email"] == "owner.test@example.com"
    assert data["phone_number"] == "+1-555-010-9999"
    assert data["role"] == "OWNER"
    assert data["preferred_language"] == "en"
    assert data["is_active"] is True
    assert "created_at" in data
    assert "updated_at" in data
    assert "hashed_password" not in data
    assert "password" not in data

    # Confirm stored record is hashed with Argon2id (never plain text)
    db_user = db_session.execute(
        select(User).where(User.email == "owner.test@example.com")
    ).scalar_one()
    assert db_user.hashed_password != OWNER_PAYLOAD["password"]
    assert db_user.hashed_password.startswith("$argon2id$")
    assert verify_password(OWNER_PAYLOAD["password"], db_user.hashed_password)


def test_duplicate_email_registration_is_rejected(client: TestClient) -> None:
    """2. Duplicate email registration is rejected case-insensitively with 409 Conflict."""
    _register_owner(client)

    duplicate_payload = {**OWNER_PAYLOAD, "email": "owner.test@example.com"}
    response = client.post("/api/auth/register", json=duplicate_payload)

    assert response.status_code == 409
    assert "already exists" in response.json()["detail"].lower()


def test_successful_login_returns_jwt_and_safe_user(client: TestClient) -> None:
    """3. Successful login returns a signed Bearer JWT and safe user profile."""
    registered = _register_owner(client)

    response = client.post(
        "/api/auth/login",
        json={"email": "OWNER.TEST@example.com", "password": OWNER_PAYLOAD["password"]},
    )

    assert response.status_code == 200
    body = response.json()
    assert body["token_type"] == "bearer"
    assert body["expires_in"] == settings.access_token_expire_minutes * 60
    assert isinstance(body["access_token"], str) and body["access_token"]
    assert body["user"]["id"] == registered["id"]
    assert body["user"]["email"] == "owner.test@example.com"
    assert "hashed_password" not in body["user"]


def test_incorrect_password_and_unknown_email_are_rejected(client: TestClient) -> None:
    """4. Incorrect password and unknown email both return 401 with a generic message."""
    _register_owner(client)

    wrong_pw_response = client.post(
        "/api/auth/login",
        json={"email": "owner.test@example.com", "password": "WrongPassword999"},
    )
    unknown_email_response = client.post(
        "/api/auth/login",
        json={"email": "nobody@example.com", "password": "WrongPassword999"},
    )

    assert wrong_pw_response.status_code == 401
    assert unknown_email_response.status_code == 401
    assert wrong_pw_response.json()["detail"] == unknown_email_response.json()["detail"]


def test_valid_jwt_claims_and_decoding(client: TestClient) -> None:
    """5. Issued JWT contains required claims and passes strict validation."""
    registered = _register_owner(client)
    login = client.post(
        "/api/auth/login",
        json={"email": "owner.test@example.com", "password": OWNER_PAYLOAD["password"]},
    )
    token = login.json()["access_token"]

    claims = decode_access_token(token)
    assert claims["sub"] == registered["id"]
    assert claims["role"] == "OWNER"
    assert claims["type"] == "access"
    assert "exp" in claims
    assert "iat" in claims
    assert "jti" in claims


def test_get_me_returns_authenticated_user_profile(client: TestClient) -> None:
    """6. GET /api/auth/me returns the authenticated user's safe profile."""
    registered = _register_owner(client)
    login = client.post(
        "/api/auth/login",
        json={"email": "owner.test@example.com", "password": OWNER_PAYLOAD["password"]},
    )
    token = login.json()["access_token"]

    response = client.get(
        "/api/auth/me",
        headers={"Authorization": f"Bearer {token}"},
    )

    assert response.status_code == 200
    profile = response.json()
    assert profile["id"] == registered["id"]
    assert profile["email"] == "owner.test@example.com"
    assert profile["role"] == "OWNER"
    assert "hashed_password" not in profile


def test_invalid_missing_and_expired_tokens_are_rejected(client: TestClient) -> None:
    """7. Missing, malformed, wrong-secret, and expired tokens all return 401."""
    registered = _register_owner(client)

    # Missing header
    assert client.get("/api/auth/me").status_code == 401

    # Malformed token
    assert (
        client.get(
            "/api/auth/me",
            headers={"Authorization": "Bearer not-a-valid-jwt"},
        ).status_code
        == 401
    )

    # Wrong signing secret
    forged_token = jwt.encode(
        {"sub": registered["id"], "role": "OWNER", "type": "access", "exp": 9999999999},
        "completely-different-secret-key-at-least-32-chars",
        algorithm="HS256",
    )
    assert (
        client.get(
            "/api/auth/me",
            headers={"Authorization": f"Bearer {forged_token}"},
        ).status_code
        == 401
    )

    # Expired token
    expired_token, _ = create_access_token(
        subject=str(registered["id"]),
        role=UserRole.OWNER,
        expires_delta=timedelta(minutes=-5),
    )
    assert (
        client.get(
            "/api/auth/me",
            headers={"Authorization": f"Bearer {expired_token}"},
        ).status_code
        == 401
    )


def test_tenant_registration_is_restricted(
    client: TestClient,
    db_session: Session,
) -> None:
    """8. Arbitrary TENANT self-registration is rejected with 403 and persists nothing."""
    tenant_payload = {
        **OWNER_PAYLOAD,
        "email": "tenant.blocked@example.com",
        "role": "TENANT",
    }
    response = client.post("/api/auth/register", json=tenant_payload)

    assert response.status_code == 403
    assert "tenant self-registration" in response.json()["detail"].lower()

    stored = db_session.execute(
        select(User).where(User.email == "tenant.blocked@example.com")
    ).scalar_one_or_none()
    assert stored is None


def test_weak_password_is_rejected(client: TestClient) -> None:
    """Validation rejects passwords missing minimum length or complexity."""
    weak_payload = {**OWNER_PAYLOAD, "email": "weak@example.com", "password": "onlyletters"}
    response = client.post("/api/auth/register", json=weak_payload)
    assert response.status_code == 422


def test_role_dependency_enforces_allowed_roles(client: TestClient) -> None:
    """require_role denies mismatched roles with 403 and allows matching roles."""
    owner_route = "/api/__test_owner_only"
    tenant_route = "/api/__test_tenant_only"

    @app.get(owner_route, include_in_schema=False)
    def _owner_only(user: User = Depends(require_role(UserRole.OWNER))) -> dict[str, str]:
        return {"role": user.role.value}

    @app.get(tenant_route, include_in_schema=False)
    def _tenant_only(user: User = Depends(require_role(UserRole.TENANT))) -> dict[str, str]:
        return {"role": user.role.value}

    try:
        _register_owner(client)
        login = client.post(
            "/api/auth/login",
            json={"email": "owner.test@example.com", "password": OWNER_PAYLOAD["password"]},
        )
        headers = {"Authorization": f"Bearer {login.json()['access_token']}"}

        assert client.get(owner_route, headers=headers).status_code == 200
        assert client.get(tenant_route, headers=headers).status_code == 403
    finally:
        app.router.routes = [
            route
            for route in app.router.routes
            if getattr(route, "path", None) not in {owner_route, tenant_route}
        ]
