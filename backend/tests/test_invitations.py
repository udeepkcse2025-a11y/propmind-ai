"""Comprehensive PostgreSQL-backed tests for Phase 6 Task 1: Tenant Invitations & Phone OTP."""

import io
import uuid
from datetime import UTC, datetime, timedelta
from unittest.mock import patch

import pytest
from fastapi.testclient import TestClient
from PIL import Image
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.config import settings
from app.main import app
from app.models.attachment import ComplaintAttachment
from app.models.complaint import Complaint
from app.models.invitation import InvitationOTP, TenantInvitation
from app.models.tenant import TenantAssignment
from app.models.user import User, UserRole
from app.routers.invitations import get_otp_provider
from app.security import verify_password
from app.services.otp_provider import hash_invitation_token


class _FakeOTPProvider:
    """Deterministic in-memory OTP provider used strictly in automated tests."""

    def __init__(self) -> None:
        self.sent: list[tuple[str, str, str]] = []

    async def send_otp(
        self,
        *,
        phone_number: str,
        otp_code: str,
        language: str,
    ) -> None:
        self.sent.append((phone_number, otp_code, language))

    @property
    def last_otp(self) -> str:
        assert self.sent, "No OTP was sent"
        return self.sent[-1][1]


def _create_owner_headers(
    client: TestClient,
    email: str,
    full_name: str = "Invite Owner",
) -> tuple[dict[str, object], dict[str, str]]:
    reg = client.post(
        "/api/auth/register",
        json={
            "full_name": full_name,
            "email": email,
            "phone_number": "+91-9876509999",
            "password": "StrongPassword123",
            "role": "OWNER",
            "preferred_language": "en",
        },
    )
    assert reg.status_code == 201, reg.text
    login = client.post("/api/auth/login", json={"email": email, "password": "StrongPassword123"})
    assert login.status_code == 200, login.text
    return reg.json(), {"Authorization": f"Bearer {login.json()['access_token']}"}


def _create_property_and_unit(
    client: TestClient,
    headers: dict[str, str],
    *,
    property_name: str = "Emerald Heights",
    unit_number: str = "E-101",
) -> tuple[dict[str, object], dict[str, object]]:
    prop = client.post(
        "/api/properties",
        json={
            "property_name": property_name,
            "property_type": "APARTMENT",
            "address": "12 Green Park",
            "city": "Chennai",
            "state": "Tamil Nadu",
            "postal_code": "600001",
            "total_floors": 5,
        },
        headers=headers,
    )
    assert prop.status_code == 201, prop.text
    prop_data = prop.json()

    block = client.post(
        f"/api/properties/{prop_data['id']}/blocks",
        json={"block_name": "Block A", "total_floors": 5},
        headers=headers,
    )
    assert block.status_code == 201, block.text

    unit = client.post(
        f"/api/properties/{prop_data['id']}/units",
        json={
            "block_id": block.json()["id"],
            "unit_number": unit_number,
            "floor_number": 1,
            "bedrooms": 2,
            "bathrooms": 2,
            "area_sqft": 1150,
        },
        headers=headers,
    )
    assert unit.status_code == 201, unit.text
    return prop_data, unit.json()


def _extract_token(invitation_url: str) -> str:
    return invitation_url.rstrip("/").split("/")[-1]


def _make_tiny_png() -> bytes:
    img = Image.new("RGB", (24, 24), color=(20, 90, 200))
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def test_create_list_multilingual_whatsapp_and_cross_owner_isolation(
    client: TestClient,
    db_session: Session,
) -> None:
    """Owner creates invitations with hashed tokens, 7-day expiry, multilingual wa.me URL, and strict isolation."""
    _, owner_a_headers = _create_owner_headers(client, "inv.owner.a@propmind.com")
    _, owner_b_headers = _create_owner_headers(client, "inv.owner.b@propmind.com")
    prop_a, unit_a = _create_property_and_unit(client, owner_a_headers, property_name="A Residency", unit_number="A-101")
    _, unit_a2 = _create_property_and_unit(client, owner_a_headers, property_name="A Residency 2", unit_number="A-202")

    # Supported languages: en, ta, te, hi, ml
    res = client.post(
        "/api/tenants/invitations",
        json={
            "tenant_name": "Karthik Raj",
            "tenant_phone": "98765 43210",
            "property_id": prop_a["id"],
            "unit_id": unit_a["id"],
            "preferred_language": "ta",
            "rent_amount": 18500.00,
            "lease_start_date": "2027-01-01",
            "lease_end_date": "2027-12-31",
        },
        headers=owner_a_headers,
    )
    assert res.status_code == 201, res.text
    body = res.json()
    raw_token = _extract_token(body["invitation_url"])

    assert body["tenant_phone"] == "+919876543210"
    assert body["tenant_email"] is None
    assert body["preferred_language"] == "ta"
    assert body["invitation_status"] == "INVITED"
    assert "wa.me/919876543210?text=" in body["whatsapp_share_url"]
    assert "வணக்கம்" in body["whatsapp_share_message"]
    assert "temporary_password" not in body
    assert "invitation_token_hash" not in body

    # Raw token is NOT stored in PostgreSQL — only SHA-256 hash
    row = db_session.get(TenantInvitation, uuid.UUID(body["id"]))
    assert row is not None
    assert row.invitation_token_hash != raw_token
    assert row.invitation_token_hash == hash_invitation_token(raw_token)
    # Expiry is ~7 days from creation
    delta_days = (row.expires_at - row.created_at).total_seconds() / 86400
    assert 6.99 <= delta_days <= 7.01

    # Duplicate active invitation for same phone + unit rejected (409)
    dup = client.post(
        "/api/tenants/invitations",
        json={
            "tenant_name": "Karthik Duplicate",
            "tenant_phone": "+919876543210",
            "property_id": prop_a["id"],
            "unit_id": unit_a["id"],
            "preferred_language": "en",
        },
        headers=owner_a_headers,
    )
    assert dup.status_code == 409

    # Cross-owner invite / list / resend / cancel blocked (404)
    assert client.post(
        "/api/tenants/invitations",
        json={
            "tenant_name": "Unauthorized",
            "tenant_phone": "9876500001",
            "property_id": prop_a["id"],
            "unit_id": unit_a["id"],
        },
        headers=owner_b_headers,
    ).status_code == 404
    assert client.get("/api/tenants/invitations", headers=owner_b_headers).json() == []
    assert client.get(f"/api/tenants/invitations?property_id={prop_a['id']}", headers=owner_b_headers).status_code == 404
    assert client.post(f"/api/tenants/invitations/{body['id']}/resend", headers=owner_b_headers).status_code == 404
    assert client.post(f"/api/tenants/invitations/{body['id']}/cancel", headers=owner_b_headers).status_code == 404

    # Occupied unit invitation rejected (409)
    occ_prop_id = unit_a2["property_id"]
    client.post(
        "/api/tenants",
        json={
            "full_name": "Already Living",
            "email": "occupied.unit@example.com",
            "unit_id": unit_a2["id"],
        },
        headers=owner_a_headers,
    )
    assert client.post(
        "/api/tenants/invitations",
        json={
            "tenant_name": "New Invite",
            "tenant_phone": "9876500002",
            "property_id": occ_prop_id,
            "unit_id": unit_a2["id"],
        },
        headers=owner_a_headers,
    ).status_code == 409

    # Owner A lists their invitation (never exposes raw token or hash)
    listed = client.get("/api/tenants/invitations?status=INVITED", headers=owner_a_headers)
    assert listed.status_code == 200 and len(listed.json()) == 1
    assert "invitation_url" not in listed.json()[0]
    assert "invitation_token_hash" not in listed.json()[0]


def test_resend_cancel_expiry_and_invalid_token_lifecycle(
    client: TestClient,
    db_session: Session,
) -> None:
    """Tests resend rotating old token, cancel invalidating link, expiry enforcement, and invalid token 404."""
    _, owner_headers = _create_owner_headers(client, "inv.lifecycle@propmind.com")
    prop, unit = _create_property_and_unit(client, owner_headers)

    # Invalid token rejected (404)
    assert client.get(f"/api/tenant-invitations/{'x' * 43}").status_code == 404

    create_res = client.post(
        "/api/tenants/invitations",
        json={
            "tenant_name": "Divya Nair",
            "tenant_phone": "9845012345",
            "property_id": prop["id"],
            "unit_id": unit["id"],
            "preferred_language": "ml",
        },
        headers=owner_headers,
    )
    assert create_res.status_code == 201
    inv_id = create_res.json()["id"]
    token_1 = _extract_token(create_res.json()["invitation_url"])
    assert "നമസ്കാരം" in create_res.json()["whatsapp_share_message"]

    # Public preview works safely
    prev_1 = client.get(f"/api/tenant-invitations/{token_1}")
    assert prev_1.status_code == 200
    assert prev_1.json()["invitation_status"] == "INVITED"
    assert prev_1.json()["masked_phone"] == "+91******2345"
    assert prev_1.json()["property_name"] == prop["property_name"]
    assert "owner_id" not in prev_1.json()

    # Force expiry in DB and confirm preview returns EXPIRED and send-otp/activate reject (410)
    inv_row = db_session.get(TenantInvitation, uuid.UUID(inv_id))
    assert inv_row is not None
    inv_row.expires_at = datetime.now(UTC) - timedelta(minutes=5)
    db_session.commit()

    exp_prev = client.get(f"/api/tenant-invitations/{token_1}")
    assert exp_prev.status_code == 200
    assert exp_prev.json()["invitation_status"] == "EXPIRED"
    assert client.post(f"/api/tenant-invitations/{token_1}/send-otp").status_code == 410
    assert client.post(
        f"/api/tenant-invitations/{token_1}/activate",
        json={"confirm_apartment": True, "password": "MyPassword123"},
    ).status_code == 410

    # Resend revokes old token, resets expiry to 7 days, increments resend_count
    resend_res = client.post(f"/api/tenants/invitations/{inv_id}/resend", headers=owner_headers)
    assert resend_res.status_code == 200, resend_res.text
    token_2 = _extract_token(resend_res.json()["invitation_url"])
    assert token_2 != token_1
    assert resend_res.json()["resend_count"] == 1
    assert resend_res.json()["invitation_status"] == "INVITED"

    # Old token immediately rejected (404)
    assert client.get(f"/api/tenant-invitations/{token_1}").status_code == 404
    assert client.get(f"/api/tenant-invitations/{token_2}").status_code == 200

    # Cancel invalidates token_2 immediately
    cancel_res = client.post(f"/api/tenants/invitations/{inv_id}/cancel", headers=owner_headers)
    assert cancel_res.status_code == 200
    assert cancel_res.json()["invitation_status"] == "CANCELLED"
    assert client.get(f"/api/tenant-invitations/{token_2}").status_code == 404
    assert client.post(f"/api/tenants/invitations/{inv_id}/cancel", headers=owner_headers).status_code == 409
    assert client.post(f"/api/tenants/invitations/{inv_id}/resend", headers=owner_headers).status_code == 409


def test_otp_disabled_returns_503_and_full_otp_security_rules(
    client: TestClient,
    db_session: Session,
) -> None:
    """Verifies disabled provider returns 503, hashed OTP storage, expiry, attempt limit, resend invalidation, and cross-invitation isolation."""
    _, owner_headers = _create_owner_headers(client, "inv.otp@propmind.com")
    prop, unit_1 = _create_property_and_unit(client, owner_headers, unit_number="O-101")
    _, unit_2 = _create_property_and_unit(client, owner_headers, property_name="Other Tower", unit_number="O-202")

    inv_1 = client.post(
        "/api/tenants/invitations",
        json={
            "tenant_name": "OTP User One",
            "tenant_phone": "9810011111",
            "property_id": prop["id"],
            "unit_id": unit_1["id"],
            "preferred_language": "hi",
        },
        headers=owner_headers,
    ).json()
    token_1 = _extract_token(inv_1["invitation_url"])

    inv_2 = client.post(
        "/api/tenants/invitations",
        json={
            "tenant_name": "OTP User Two",
            "tenant_phone": "9810022222",
            "property_id": unit_2["property_id"],
            "unit_id": unit_2["id"],
            "preferred_language": "te",
        },
        headers=owner_headers,
    ).json()
    token_2 = _extract_token(inv_2["invitation_url"])
    assert "नमस्ते" in inv_1["whatsapp_share_message"]
    assert "నమస్కారం" in inv_2["whatsapp_share_message"]

    # Default unconfigured provider fails honestly with HTTP 503
    unconfigured = client.post(f"/api/tenant-invitations/{token_1}/send-otp")
    assert unconfigured.status_code == 503

    # Wire deterministic mock provider
    fake_otp = _FakeOTPProvider()
    app.dependency_overrides[get_otp_provider] = lambda: fake_otp
    try:
        # Send OTP -> never exposed in HTTP response or stored plaintext in DB
        s1 = client.post(f"/api/tenant-invitations/{token_1}/send-otp")
        assert s1.status_code == 200, s1.text
        otp_1 = fake_otp.last_otp
        assert otp_1 not in s1.text

        otp_row = db_session.execute(
            select(InvitationOTP).where(InvitationOTP.invitation_id == uuid.UUID(inv_1["id"]))
        ).scalar_one()
        assert otp_row.otp_hash != otp_1

        # Resend cooldown blocks immediate resend (429)
        assert client.post(f"/api/tenant-invitations/{token_1}/send-otp").status_code == 429

        # Cross-invitation binding: inv_1's OTP cannot verify inv_2
        assert client.post(f"/api/tenant-invitations/{token_2}/send-otp").status_code == 200
        assert client.post(
            f"/api/tenant-invitations/{token_2}/verify-otp",
            json={"otp_code": otp_1},
        ).status_code == 400

        # Push inv_1 OTP created_at back to bypass cooldown and test resend invalidation
        otp_row.created_at = datetime.now(UTC) - timedelta(seconds=120)
        db_session.commit()

        s2 = client.post(f"/api/tenant-invitations/{token_1}/send-otp")
        assert s2.status_code == 200
        otp_2 = fake_otp.last_otp

        # Old OTP (otp_1) no longer works after resend (unless randomly equal)
        if otp_1 != otp_2:
            assert client.post(
                f"/api/tenant-invitations/{token_1}/verify-otp",
                json={"otp_code": otp_1},
            ).status_code == 400

        # Expire otp_2 and verify rejection
        latest_otp = db_session.execute(
            select(InvitationOTP)
            .where(
                InvitationOTP.invitation_id == uuid.UUID(inv_1["id"]),
                InvitationOTP.invalidated_at.is_(None),
            )
        ).scalar_one()
        latest_otp.expires_at = datetime.now(UTC) - timedelta(seconds=10)
        db_session.commit()
        assert client.post(
            f"/api/tenant-invitations/{token_1}/verify-otp",
            json={"otp_code": otp_2},
        ).status_code == 400

        # Issue fresh OTP and test attempt limit (5 wrong attempts -> 429)
        latest_otp.created_at = datetime.now(UTC) - timedelta(seconds=120)
        db_session.commit()
        assert client.post(f"/api/tenant-invitations/{token_1}/send-otp").status_code == 200
        good_otp = fake_otp.last_otp
        wrong_otp = "000000" if good_otp != "000000" else "999999"

        for i in range(4):
            bad = client.post(
                f"/api/tenant-invitations/{token_1}/verify-otp",
                json={"otp_code": wrong_otp},
            )
            assert bad.status_code == 400, f"Attempt {i + 1}: {bad.text}"

        fifth = client.post(
            f"/api/tenant-invitations/{token_1}/verify-otp",
            json={"otp_code": wrong_otp},
        )
        assert fifth.status_code == 429

        # Even the correct OTP fails once attempt limit invalidated the OTP
        assert client.post(
            f"/api/tenant-invitations/{token_1}/verify-otp",
            json={"otp_code": good_otp},
        ).status_code == 400
    finally:
        app.dependency_overrides.pop(get_otp_provider, None)


def test_full_phone_only_activation_login_complaints_and_single_use_replay_block(
    client: TestClient,
    db_session: Session,
) -> None:
    """Phone-only tenant activates without fake email, logs in with phone+password, files complaint, and cannot reuse token."""
    _, owner_headers = _create_owner_headers(client, "inv.activate@propmind.com")
    prop, unit = _create_property_and_unit(client, owner_headers, unit_number="P-301")

    inv = client.post(
        "/api/tenants/invitations",
        json={
            "tenant_name": "Suresh Babu",
            "tenant_phone": "9884012345",
            "property_id": prop["id"],
            "unit_id": unit["id"],
            "preferred_language": "ta",
            "lease_start_date": "2026-12-19",
        },
        headers=owner_headers,
    ).json()
    raw_token = _extract_token(inv["invitation_url"])

    # Activation WITHOUT OTP verification rejected (403) when OTP_REQUIRED=true
    with patch.object(settings, "otp_required", True):
        assert client.post(
            f"/api/tenant-invitations/{raw_token}/activate",
            json={"confirm_apartment": True, "password": "TenantOwnPassword123"},
        ).status_code == 403

    fake_otp = _FakeOTPProvider()
    app.dependency_overrides[get_otp_provider] = lambda: fake_otp
    try:
        assert client.post(f"/api/tenant-invitations/{raw_token}/send-otp").status_code == 200
        assert client.post(
            f"/api/tenant-invitations/{raw_token}/verify-otp",
            json={"otp_code": fake_otp.last_otp},
        ).status_code == 200

        # Unconfirmed apartment rejected (400)
        assert client.post(
            f"/api/tenant-invitations/{raw_token}/activate",
            json={"confirm_apartment": False, "password": "TenantOwnPassword123"},
        ).status_code == 400

        # Successful activation creates phone-only User (email=None) + active assignment
        act = client.post(
            f"/api/tenant-invitations/{raw_token}/activate",
            json={"confirm_apartment": True, "password": "TenantOwnPassword123"},
        )
        assert act.status_code == 201, act.text
        act_body = act.json()
        assert act_body["invitation_status"] == "ACTIVE"
        assert act_body["reused_existing_account"] is False
        assert act_body["preferred_language"] == "ta"

        # DB checks: no fake email, Argon2id hash, 1 active assignment
        user = db_session.get(User, uuid.UUID(act_body["user_id"]))
        assert user is not None
        assert user.email is None
        assert user.phone_number == "+919884012345"
        assert user.hashed_password.startswith("$argon2id$")
        assert verify_password("TenantOwnPassword123", user.hashed_password)

        assignments = db_session.execute(
            select(TenantAssignment).where(TenantAssignment.tenant_user_id == user.id)
        ).scalars().all()
        assert len(assignments) == 1 and assignments[0].is_active is True

        # Replay / concurrent re-activation rejected (token hash invalidated)
        assert client.post(
            f"/api/tenant-invitations/{raw_token}/activate",
            json={"confirm_apartment": True, "password": "TenantOwnPassword123"},
        ).status_code == 404

        # Phone-based login works seamlessly
        login_res = client.post(
            "/api/auth/login",
            json={"phone_number": "98840 12345", "password": "TenantOwnPassword123"},
        )
        assert login_res.status_code == 200, login_res.text
        assert login_res.json()["user"]["email"] is None
        tenant_headers = {"Authorization": f"Bearer {login_res.json()['access_token']}"}

        # Tenant self-profile, complaint submission, attachment upload, and owner view work with email=None
        assert client.get("/api/tenant/me", headers=tenant_headers).status_code == 200
        comp = client.post(
            "/api/complaints",
            json={
                "title": "Main door lock stiff",
                "description": "Key turns with difficulty on entry door.",
                "category": "SECURITY",
            },
            headers=tenant_headers,
        )
        assert comp.status_code == 201, comp.text
        cid = comp.json()["id"]

        png_bytes = _make_tiny_png()
        att = client.post(
            f"/api/complaints/{cid}/attachments",
            files={"file": ("door.png", png_bytes, "image/png")},
            headers=tenant_headers,
        )
        assert att.status_code == 201
        att_id = att.json()["id"]

        owner_comp = client.get(f"/api/owner/complaints/{cid}", headers=owner_headers)
        assert owner_comp.status_code == 200
        assert owner_comp.json()["tenant_email"] is None
        assert owner_comp.json()["tenant_phone"] == "+919884012345"
        assert db_session.get(Complaint, uuid.UUID(cid)) is not None
        assert db_session.get(ComplaintAttachment, uuid.UUID(att_id)) is not None

        # Existing email/password login still works
        owner_login = client.post(
            "/api/auth/login",
            json={"email": "inv.activate@propmind.com", "password": "StrongPassword123"},
        )
        assert owner_login.status_code == 200

        # DB unique constraint blocks duplicate TENANT phone number
        db_session.add(
            User(
                full_name="Dup Phone Tenant",
                email=None,
                phone_number="+919884012345",
                hashed_password="placeholder-argon2-hash",
                role=UserRole.TENANT,
                preferred_language="en",
                is_active=True,
            )
        )
        with pytest.raises(IntegrityError):
            db_session.flush()
        db_session.rollback()
    finally:
        app.dependency_overrides.pop(get_otp_provider, None)


def test_moved_out_existing_account_reused_safely_without_takeover_or_duplicate(
    client: TestClient,
    db_session: Session,
) -> None:
    """Inviting a previously moved-out tenant's phone requires their existing password and reuses the single User account."""
    _, owner_headers = _create_owner_headers(client, "inv.existing@propmind.com")
    _prop_1, unit_1 = _create_property_and_unit(client, owner_headers, property_name="First Prop", unit_number="F-1")
    prop_2, unit_2 = _create_property_and_unit(client, owner_headers, property_name="Second Prop", unit_number="S-2")

    # Onboard original tenant with normalized phone & known password, then move them out
    orig_pw = "OriginalTenantPass1"
    orig = client.post(
        "/api/tenants",
        json={
            "full_name": "Lakshmi Priya",
            "email": "lakshmi.priya@example.com",
            "phone_number": "+919940012345",
            "preferred_language": "en",
            "unit_id": unit_1["id"],
            "move_in_date": "2026-01-01",
            "temporary_password": orig_pw,
        },
        headers=owner_headers,
    )
    assert orig.status_code == 201
    orig_user_id = orig.json()["id"]

    assert client.post(
        f"/api/tenants/{orig_user_id}/move-out",
        json={"move_out_date": "2026-06-01"},
        headers=owner_headers,
    ).status_code == 200

    # Issue new invitation to the SAME phone number for prop_2/unit_2
    inv = client.post(
        "/api/tenants/invitations",
        json={
            "tenant_name": "Lakshmi Priya",
            "tenant_phone": "9940012345",
            "property_id": prop_2["id"],
            "unit_id": unit_2["id"],
            "preferred_language": "en",
        },
        headers=owner_headers,
    ).json()
    raw_token = _extract_token(inv["invitation_url"])

    preview = client.get(f"/api/tenant-invitations/{raw_token}")
    assert preview.status_code == 200
    assert preview.json()["existing_account_detected"] is True

    fake_otp = _FakeOTPProvider()
    app.dependency_overrides[get_otp_provider] = lambda: fake_otp
    try:
        assert client.post(f"/api/tenant-invitations/{raw_token}/send-otp").status_code == 200
        assert client.post(
            f"/api/tenant-invitations/{raw_token}/verify-otp",
            json={"otp_code": fake_otp.last_otp},
        ).status_code == 200

        # Account takeover prevention: wrong password MUST fail (409)
        wrong_pw = client.post(
            f"/api/tenant-invitations/{raw_token}/activate",
            json={"confirm_apartment": True, "password": "AttackerPassword99"},
        )
        assert wrong_pw.status_code == 409

        # Valid existing password reuses the exact same User account
        ok = client.post(
            f"/api/tenant-invitations/{raw_token}/activate",
            json={"confirm_apartment": True, "password": orig_pw},
        )
        assert ok.status_code == 201, ok.text
        assert ok.json()["user_id"] == orig_user_id
        assert ok.json()["reused_existing_account"] is True

        # Confirm zero duplicate users and 2 assignments (1 inactive history, 1 new active)
        matching_users = db_session.execute(
            select(User).where(User.phone_number == "+919940012345")
        ).scalars().all()
        assert len(matching_users) == 1

        assignments = db_session.execute(
            select(TenantAssignment).where(TenantAssignment.tenant_user_id == uuid.UUID(orig_user_id))
        ).scalars().all()
        assert len(assignments) == 2
        assert sum(1 for a in assignments if a.is_active) == 1
    finally:
        app.dependency_overrides.pop(get_otp_provider, None)


def test_optional_otp_required_false_and_true_paths(
    client: TestClient,
    db_session: Session,
) -> None:
    """When OTP_REQUIRED=false, activate with password directly and return JWT; when true, require OTP."""
    _, owner_headers = _create_owner_headers(client, "inv.optotp@propmind.com")
    prop_1, unit_1 = _create_property_and_unit(
        client, owner_headers, property_name="Direct Invite Prop", unit_number="D-101"
    )
    prop_2, unit_2 = _create_property_and_unit(
        client, owner_headers, property_name="Strict OTP Prop", unit_number="S-101"
    )

    # 1) Create invitation under OTP_REQUIRED=false (default)
    with patch.object(settings, "otp_required", False):
        inv_res = client.post(
            "/api/tenants/invitations",
            json={
                "tenant_name": "Direct Tenant",
                "tenant_phone": "9876541111",
                "property_id": prop_1["id"],
                "unit_id": unit_1["id"],
                "preferred_language": "en",
            },
            headers=owner_headers,
        )
        assert inv_res.status_code == 201, inv_res.text
        token_direct = inv_res.json()["invitation_url"].rstrip("/").split("/")[-1]

        preview = client.get(f"/api/tenant-invitations/{token_direct}")
        assert preview.status_code == 200
        assert preview.json()["otp_required"] is False

        # Weak password -> 422
        weak = client.post(
            f"/api/tenant-invitations/{token_direct}/activate",
            json={"password": "short", "confirm_password": "short"},
        )
        assert weak.status_code == 422

        # Mismatched confirm_password -> 422
        mismatch = client.post(
            f"/api/tenant-invitations/{token_direct}/activate",
            json={"password": "StrongPassword123", "confirm_password": "OtherPassword123"},
        )
        assert mismatch.status_code == 422

        # Valid activation succeeds WITHOUT OTP and returns login token
        act = client.post(
            f"/api/tenant-invitations/{token_direct}/activate",
            json={"password": "StrongPassword123", "confirm_password": "StrongPassword123"},
        )
        assert act.status_code == 201, act.text
        body = act.json()
        assert body["invitation_status"] == "ACTIVE"
        assert body["access_token"]
        assert body["token_type"] == "bearer"

        # Returned JWT works immediately for /api/auth/me
        me = client.get(
            "/api/auth/me",
            headers={"Authorization": f"Bearer {body['access_token']}"},
        )
        assert me.status_code == 200
        assert me.json()["role"] == "TENANT"

        # Reused token is rejected (single-use)
        reused = client.post(
            f"/api/tenant-invitations/{token_direct}/activate",
            json={"password": "StrongPassword123", "confirm_password": "StrongPassword123"},
        )
        assert reused.status_code == 404

        # Expired token is rejected (410)
        unit_exp = client.post(
            f"/api/properties/{prop_1['id']}/units",
            json={"unit_number": "D-102", "floor_number": 1, "bedrooms": 2, "bathrooms": 2, "area_sqft": 1000},
            headers=owner_headers,
        ).json()
        inv_exp = client.post(
            "/api/tenants/invitations",
            json={
                "tenant_name": "Expired Tenant",
                "tenant_phone": "9876541112",
                "property_id": prop_1["id"],
                "unit_id": unit_exp["id"],
                "preferred_language": "en",
            },
            headers=owner_headers,
        ).json()
        token_exp = inv_exp["invitation_url"].rstrip("/").split("/")[-1]
        exp_row = db_session.execute(
            select(TenantInvitation).where(TenantInvitation.id == uuid.UUID(inv_exp["id"]))
        ).scalar_one()
        exp_row.expires_at = datetime.now(UTC) - timedelta(minutes=5)
        db_session.commit()
        assert (
            client.post(
                f"/api/tenant-invitations/{token_exp}/activate",
                json={"password": "StrongPassword123", "confirm_password": "StrongPassword123"},
            ).status_code
            == 410
        )

    # 2) Under OTP_REQUIRED=true, activation WITHOUT OTP MUST still be blocked with 403
    with patch.object(settings, "otp_required", True):
        inv_strict = client.post(
            "/api/tenants/invitations",
            json={
                "tenant_name": "Strict Tenant",
                "tenant_phone": "9876541113",
                "property_id": prop_2["id"],
                "unit_id": unit_2["id"],
                "preferred_language": "en",
            },
            headers=owner_headers,
        ).json()
        token_strict = inv_strict["invitation_url"].rstrip("/").split("/")[-1]

        preview_strict = client.get(f"/api/tenant-invitations/{token_strict}")
        assert preview_strict.status_code == 200
        assert preview_strict.json()["otp_required"] is True

        blocked = client.post(
            f"/api/tenant-invitations/{token_strict}/activate",
            json={"password": "StrongPassword123", "confirm_password": "StrongPassword123"},
        )
        assert blocked.status_code == 403


def test_activate_two_tenants_without_email_and_reject_duplicate_real_email(
    client: TestClient,
    db_session: Session,
) -> None:
    """Empty/omitted/whitespace emails normalize to NULL so multiple tenants succeed; real dup fails."""
    _, owner_headers = _create_owner_headers(client, "inv.emptyemail@propmind.com")
    prop, unit_1 = _create_property_and_unit(
        client, owner_headers, property_name="No Email Prop", unit_number="E-101"
    )
    unit_2 = client.post(
        f"/api/properties/{prop['id']}/units",
        json={"unit_number": "E-102", "floor_number": 1, "bedrooms": 2, "bathrooms": 2, "area_sqft": 1000},
        headers=owner_headers,
    ).json()
    unit_3 = client.post(
        f"/api/properties/{prop['id']}/units",
        json={"unit_number": "E-103", "floor_number": 1, "bedrooms": 2, "bathrooms": 2, "area_sqft": 1000},
        headers=owner_headers,
    ).json()

    with patch.object(settings, "otp_required", False):
        inv_1 = client.post(
            "/api/tenants/invitations",
            json={
                "tenant_name": "Tenant One",
                "tenant_phone": "9876591001",
                "tenant_email": "",
                "property_id": prop["id"],
                "unit_id": unit_1["id"],
                "preferred_language": "en",
            },
            headers=owner_headers,
        ).json()
        tok_1 = _extract_token(inv_1["invitation_url"])
        res_1 = client.post(
            f"/api/tenant-invitations/{tok_1}/activate",
            json={
                "password": "StrongPassword123",
                "confirm_password": "StrongPassword123",
                "tenant_email": "   ",
            },
        )
        assert res_1.status_code == 201, res_1.text

        inv_2 = client.post(
            "/api/tenants/invitations",
            json={
                "tenant_name": "Tenant Two",
                "tenant_phone": "9876591002",
                "property_id": prop["id"],
                "unit_id": unit_2["id"],
                "preferred_language": "en",
            },
            headers=owner_headers,
        ).json()
        tok_2 = _extract_token(inv_2["invitation_url"])
        res_2 = client.post(
            f"/api/tenant-invitations/{tok_2}/activate",
            json={
                "password": "StrongPassword123",
                "confirm_password": "StrongPassword123",
                "tenant_email": "",
            },
        )
        assert res_2.status_code == 201, res_2.text

        u1 = db_session.get(User, uuid.UUID(res_1.json()["user_id"]))
        u2 = db_session.get(User, uuid.UUID(res_2.json()["user_id"]))
        assert u1 is not None and u1.email is None
        assert u2 is not None and u2.email is None

        # Duplicate real email must still fail with friendly 409 message
        inv_3 = client.post(
            "/api/tenants/invitations",
            json={
                "tenant_name": "Tenant Three",
                "tenant_phone": "9876591003",
                "property_id": prop["id"],
                "unit_id": unit_3["id"],
                "preferred_language": "en",
            },
            headers=owner_headers,
        ).json()
        tok_3 = _extract_token(inv_3["invitation_url"])
        dup_res = client.post(
            f"/api/tenant-invitations/{tok_3}/activate",
            json={
                "password": "StrongPassword123",
                "confirm_password": "StrongPassword123",
                "tenant_email": "inv.emptyemail@propmind.com",
            },
        )
        assert dup_res.status_code == 409
        assert dup_res.json()["detail"] == "An account with this email address already exists."
