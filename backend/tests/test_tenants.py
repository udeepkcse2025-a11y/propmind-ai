"""Automated tests for Phase 3 Task 3A: Tenant Onboarding Backend."""

import io
import uuid
from datetime import date

import pytest
from fastapi.testclient import TestClient
from PIL import Image
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models.attachment import ComplaintAttachment
from app.models.complaint import Complaint
from app.models.tenant import TenantAssignment
from app.models.user import User, UserRole
from app.security import verify_password


def _create_owner_headers(client: TestClient, email: str, full_name: str = "Owner User") -> tuple[dict[str, object], dict[str, str]]:
    reg = client.post(
        "/api/auth/register",
        json={
            "full_name": full_name,
            "email": email,
            "phone_number": "+91-9876501111",
            "password": "StrongPassword123",
            "role": "OWNER",
            "preferred_language": "en",
        },
    )
    assert reg.status_code == 201, reg.text
    login = client.post("/api/auth/login", json={"email": email, "password": "StrongPassword123"})
    assert login.status_code == 200, login.text
    return reg.json(), {"Authorization": f"Bearer {login.json()['access_token']}"}


def _create_property_block_unit(
    client: TestClient,
    headers: dict[str, str],
    *,
    property_name: str = "Palm Grove Residency",
    block_name: str = "Tower A",
    unit_number: str = "A-101",
) -> tuple[dict[str, object], dict[str, object], dict[str, object]]:
    prop = client.post(
        "/api/properties",
        json={
            "property_name": property_name,
            "property_type": "RESIDENTIAL_COMPLEX",
            "address": "100 Garden Street",
            "city": "Bengaluru",
            "state": "Karnataka",
            "postal_code": "560002",
            "total_floors": 8,
            "description": "Residential tower for tenant onboarding tests",
        },
        headers=headers,
    )
    assert prop.status_code == 201, prop.text
    prop_data = prop.json()

    block = client.post(
        f"/api/properties/{prop_data['id']}/blocks",
        json={"block_name": block_name, "total_floors": 8},
        headers=headers,
    )
    assert block.status_code == 201, block.text
    block_data = block.json()

    unit = client.post(
        f"/api/properties/{prop_data['id']}/units",
        json={
            "block_id": block_data["id"],
            "unit_number": unit_number,
            "floor_number": 1,
            "bedrooms": 2,
            "bathrooms": 2,
            "area_sqft": 1200,
        },
        headers=headers,
    )
    assert unit.status_code == 201, unit.text
    return prop_data, block_data, unit.json()


def test_onboard_tenant_with_auto_generated_password_and_login(
    client: TestClient,
    db_session: Session,
) -> None:
    """Owner onboarding creates Argon2-hashed TENANT user, returns one-time password once, and tenant can log in."""
    _, owner_headers = _create_owner_headers(client, "owner.onboard1@propmind.com")
    prop, block, unit = _create_property_block_unit(client, owner_headers)

    res = client.post(
        "/api/tenants",
        json={
            "full_name": "Priya Nair",
            "email": "Priya.Nair@Example.com",
            "phone_number": "+91-9988776655",
            "preferred_language": "hi",
            "unit_id": unit["id"],
            "move_in_date": "2026-12-20",
        },
        headers=owner_headers,
    )
    assert res.status_code == 201, res.text
    body = res.json()

    assert body["email"] == "priya.nair@example.com"
    assert body["role"] == "TENANT"
    assert body["preferred_language"] == "hi"
    assert body["assigned_unit"]["unit_id"] == unit["id"]
    assert body["assigned_unit"]["block_id"] == block["id"]
    assert body["assigned_unit"]["property_id"] == prop["id"]
    assert body["assigned_unit"]["move_in_date"] == "2026-12-20"
    assert "hashed_password" not in body

    temp_pw = body["temporary_password"]
    assert isinstance(temp_pw, str) and len(temp_pw) >= 12

    # Stored password must be an Argon2id hash (never plaintext)
    db_user = db_session.execute(
        select(User).where(User.email == "priya.nair@example.com")
    ).scalar_one()
    assert db_user.hashed_password != temp_pw
    assert db_user.hashed_password.startswith("$argon2id$")
    assert verify_password(temp_pw, db_user.hashed_password)

    # GET endpoints must NEVER expose temporary_password or hashed_password
    list_res = client.get("/api/tenants", headers=owner_headers)
    assert list_res.status_code == 200
    assert len(list_res.json()) == 1
    assert "temporary_password" not in list_res.json()[0]
    assert "hashed_password" not in list_res.json()[0]

    detail_res = client.get(f"/api/tenants/{body['id']}", headers=owner_headers)
    assert detail_res.status_code == 200
    assert "temporary_password" not in detail_res.json()
    assert "hashed_password" not in detail_res.json()

    # Tenant logs in using existing /api/auth/login and calls GET /api/tenant/me
    login_res = client.post(
        "/api/auth/login",
        json={"email": "priya.nair@example.com", "password": temp_pw},
    )
    assert login_res.status_code == 200, login_res.text
    tenant_headers = {"Authorization": f"Bearer {login_res.json()['access_token']}"}

    me_res = client.get("/api/tenant/me", headers=tenant_headers)
    assert me_res.status_code == 200
    me = me_res.json()
    assert me["id"] == body["id"]
    assert me["role"] == "TENANT"
    assert me["preferred_language"] == "hi"
    assert me["assigned_unit"]["unit_number"] == "A-101"
    assert me["assigned_unit"]["block_name"] == "Tower A"
    assert me["assigned_unit"]["property_name"] == "Palm Grove Residency"
    assert "hashed_password" not in me


def test_onboard_tenant_with_supplied_password_does_not_echo_password(client: TestClient) -> None:
    """Owner-provided temporary password is not echoed back in response and works for login."""
    _, owner_headers = _create_owner_headers(client, "owner.onboard2@propmind.com")
    _, _, unit = _create_property_block_unit(client, owner_headers)

    supplied_pw = "TenantPass2026"
    res = client.post(
        "/api/tenants",
        json={
            "full_name": "Rohan Verma",
            "email": "rohan.verma@example.com",
            "preferred_language": "en",
            "unit_id": unit["id"],
            "temporary_password": supplied_pw,
        },
        headers=owner_headers,
    )
    assert res.status_code == 201, res.text
    assert res.json()["temporary_password"] is None

    login_res = client.post(
        "/api/auth/login",
        json={"email": "rohan.verma@example.com", "password": supplied_pw},
    )
    assert login_res.status_code == 200


def test_duplicate_email_and_occupied_unit_are_rejected_atomically(
    client: TestClient,
    db_session: Session,
) -> None:
    """Rejects duplicate email and duplicate active tenant per unit with zero orphan users."""
    _, owner_headers = _create_owner_headers(client, "owner.conflicts@propmind.com")
    prop, _, unit_1 = _create_property_block_unit(client, owner_headers, unit_number="A-101")
    unit_2 = client.post(
        f"/api/properties/{prop['id']}/units",
        json={
            "unit_number": "A-102",
            "floor_number": 1,
            "bedrooms": 2,
            "bathrooms": 2,
            "area_sqft": 1200,
        },
        headers=owner_headers,
    ).json()

    first = client.post(
        "/api/tenants",
        json={
            "full_name": "First Tenant",
            "email": "first.tenant@example.com",
            "unit_id": unit_1["id"],
        },
        headers=owner_headers,
    )
    assert first.status_code == 201

    # Second active tenant in same unit -> 409 and no orphan user row
    dup_unit = client.post(
        "/api/tenants",
        json={
            "full_name": "Second Tenant",
            "email": "second.tenant@example.com",
            "unit_id": unit_1["id"],
        },
        headers=owner_headers,
    )
    assert dup_unit.status_code == 409
    assert (
        db_session.execute(select(User).where(User.email == "second.tenant@example.com")).scalar_one_or_none()
        is None
    )

    # Duplicate email on another vacant unit -> 409
    dup_email = client.post(
        "/api/tenants",
        json={
            "full_name": "Duplicate Email",
            "email": "FIRST.TENANT@example.com",
            "unit_id": unit_2["id"],
        },
        headers=owner_headers,
    )
    assert dup_email.status_code == 409


def test_invalid_unit_and_cross_owner_assignment_rejected(
    client: TestClient,
    db_session: Session,
) -> None:
    """Rejects nonexistent unit and Owner A assigning a tenant to Owner B's unit with 404."""
    _, owner_a_headers = _create_owner_headers(client, "owner.a.tenant@propmind.com")
    _, owner_b_headers = _create_owner_headers(client, "owner.b.tenant@propmind.com")
    _, _, unit_b = _create_property_block_unit(client, owner_b_headers, property_name="Owner B Complex")

    # Nonexistent unit UUID
    res_missing = client.post(
        "/api/tenants",
        json={
            "full_name": "Ghost Tenant",
            "email": "ghost@example.com",
            "unit_id": str(uuid.uuid4()),
        },
        headers=owner_a_headers,
    )
    assert res_missing.status_code == 404
    assert db_session.execute(select(User).where(User.email == "ghost@example.com")).scalar_one_or_none() is None

    # Cross-owner unit assignment blocked (404, no existence leak)
    res_cross = client.post(
        "/api/tenants",
        json={
            "full_name": "Unauthorized Tenant",
            "email": "unauth.tenant@example.com",
            "unit_id": unit_b["id"],
        },
        headers=owner_a_headers,
    )
    assert res_cross.status_code == 404
    assert (
        db_session.execute(select(User).where(User.email == "unauth.tenant@example.com")).scalar_one_or_none()
        is None
    )


def test_strict_owner_and_tenant_data_isolation_and_rbac(client: TestClient) -> None:
    """Enforces owner-to-owner isolation, tenant-only /tenant/me, and blocks tenant self-registration."""
    _, owner_a_headers = _create_owner_headers(client, "iso.owner.a@propmind.com")
    _, owner_b_headers = _create_owner_headers(client, "iso.owner.b@propmind.com")

    prop_a, _, unit_a = _create_property_block_unit(client, owner_a_headers, property_name="Alpha Homes")
    prop_b, _, unit_b = _create_property_block_unit(client, owner_b_headers, property_name="Beta Homes")

    tenant_a = client.post(
        "/api/tenants",
        json={
            "full_name": "Tenant Alpha",
            "email": "tenant.alpha@example.com",
            "unit_id": unit_a["id"],
            "temporary_password": "TenantAlpha123",
        },
        headers=owner_a_headers,
    ).json()

    tenant_b = client.post(
        "/api/tenants",
        json={
            "full_name": "Tenant Beta",
            "email": "tenant.beta@example.com",
            "unit_id": unit_b["id"],
            "temporary_password": "TenantBeta123",
        },
        headers=owner_b_headers,
    ).json()

    # Owner A sees ONLY Tenant Alpha
    list_a = client.get("/api/tenants", headers=owner_a_headers)
    assert list_a.status_code == 200
    assert [t["id"] for t in list_a.json()] == [tenant_a["id"]]

    # Owner A cannot inspect Tenant Beta or filter by Owner B's property/unit
    assert client.get(f"/api/tenants/{tenant_b['id']}", headers=owner_a_headers).status_code == 404
    assert client.get(f"/api/tenants?property_id={prop_b['id']}", headers=owner_a_headers).status_code == 404
    assert client.get(f"/api/tenants?unit_id={unit_b['id']}", headers=owner_a_headers).status_code == 404

    # Owner A can filter their own property
    filtered_a = client.get(f"/api/tenants?property_id={prop_a['id']}", headers=owner_a_headers)
    assert filtered_a.status_code == 200
    assert len(filtered_a.json()) == 1

    # Owner cannot access tenant-only endpoint
    assert client.get("/api/tenant/me", headers=owner_a_headers).status_code == 403

    # Tenant JWT cannot access owner endpoints or other tenants
    tenant_a_token = client.post(
        "/api/auth/login",
        json={"email": "tenant.alpha@example.com", "password": "TenantAlpha123"},
    ).json()["access_token"]
    tenant_a_headers = {"Authorization": f"Bearer {tenant_a_token}"}

    assert client.get("/api/tenants", headers=tenant_a_headers).status_code == 403
    assert client.get(f"/api/tenants/{tenant_b['id']}", headers=tenant_a_headers).status_code == 403
    assert client.post(
        "/api/tenants",
        json={"full_name": "Self Escalate", "email": "esc@example.com", "unit_id": unit_a["id"]},
        headers=tenant_a_headers,
    ).status_code == 403
    assert client.get("/api/properties", headers=tenant_a_headers).status_code == 403

    # Unauthenticated calls rejected with 401
    assert client.get("/api/tenants").status_code == 401
    assert client.get("/api/tenant/me").status_code == 401

    # Tenant self-registration remains blocked
    self_reg = client.post(
        "/api/auth/register",
        json={
            "full_name": "Open Tenant",
            "email": "open.tenant@example.com",
            "password": "StrongPassword123",
            "role": "TENANT",
            "preferred_language": "en",
        },
    )
    assert self_reg.status_code == 403


def test_forbidden_fields_and_weak_password_rejected(client: TestClient) -> None:
    """Rejects client-supplied owner_id/property_id/role and weak temporary passwords."""
    _, owner_headers = _create_owner_headers(client, "owner.validation@propmind.com")
    _, _, unit = _create_property_block_unit(client, owner_headers)

    for forbidden in ({"owner_id": str(uuid.uuid4())}, {"property_id": str(uuid.uuid4())}, {"role": "OWNER"}):
        res = client.post(
            "/api/tenants",
            json={
                "full_name": "Bad Payload",
                "email": "bad@example.com",
                "unit_id": unit["id"],
                **forbidden,
            },
            headers=owner_headers,
        )
        assert res.status_code == 422

    weak_res = client.post(
        "/api/tenants",
        json={
            "full_name": "Weak Pass",
            "email": "weak.tenant@example.com",
            "unit_id": unit["id"],
            "temporary_password": "onlyletters",
        },
        headers=owner_headers,
    )
    assert weak_res.status_code == 422


def test_db_constraints_enforce_single_active_tenant_and_unit_property_match(
    client: TestClient,
    db_session: Session,
) -> None:
    """Direct DB constraints enforce partial unique active tenant and composite unit/property FK."""
    _, owner_headers = _create_owner_headers(client, "owner.dbcheck@propmind.com")
    prop_1, _, unit_1 = _create_property_block_unit(client, owner_headers, property_name="DB Prop One")
    prop_2, _, _ = _create_property_block_unit(client, owner_headers, property_name="DB Prop Two")

    # Onboard first tenant
    first = client.post(
        "/api/tenants",
        json={
            "full_name": "DB Tenant One",
            "email": "db.tenant1@example.com",
            "unit_id": unit_1["id"],
        },
        headers=owner_headers,
    )
    assert first.status_code == 201

    # Add a second TENANT user directly to test DB constraint on tenant_assignments
    second_user = User(
        full_name="DB Tenant Two",
        email="db.tenant2@example.com",
        hashed_password="placeholder-argon2-hash",
        role=UserRole.TENANT,
        preferred_language="en",
        is_active=True,
    )
    db_session.add(second_user)
    db_session.flush()

    # 1) Partial unique index blocks second ACTIVE tenant in same unit
    db_session.add(
        TenantAssignment(
            tenant_user_id=second_user.id,
            property_id=uuid.UUID(prop_1["id"]),
            unit_id=uuid.UUID(unit_1["id"]),
            is_active=True,
        )
    )
    with pytest.raises(IntegrityError):
        db_session.flush()
    db_session.rollback()

    # Re-fetch after rollback & verify inactive historical assignment IS allowed
    second_user = User(
        full_name="DB Tenant Historic",
        email="db.tenant.historic@example.com",
        hashed_password="placeholder-argon2-hash",
        role=UserRole.TENANT,
        preferred_language="en",
        is_active=True,
    )
    db_session.add(second_user)
    db_session.flush()

    db_session.add(
        TenantAssignment(
            tenant_user_id=second_user.id,
            property_id=uuid.UUID(prop_1["id"]),
            unit_id=uuid.UUID(unit_1["id"]),
            move_in_date=date(2024, 1, 1),
            move_out_date=date(2024, 12, 31),
            is_active=False,
        )
    )
    db_session.flush()

    # 2) Composite FK blocks mismatched (unit_id, property_id)
    third_user = User(
        full_name="DB Tenant Mismatch",
        email="db.tenant.mismatch@example.com",
        hashed_password="placeholder-argon2-hash",
        role=UserRole.TENANT,
        preferred_language="en",
        is_active=True,
    )
    db_session.add(third_user)
    db_session.flush()

    db_session.add(
        TenantAssignment(
            tenant_user_id=third_user.id,
            property_id=uuid.UUID(prop_2["id"]),  # WRONG property!
            unit_id=uuid.UUID(unit_1["id"]),
            is_active=False,
        )
    )
    with pytest.raises(IntegrityError):
        db_session.flush()
    db_session.rollback()


# ---------------------------------------------------------------------------
# Tenant Move-Out Tests
# ---------------------------------------------------------------------------


def _make_tiny_png() -> bytes:
    img = Image.new("RGB", (32, 32), color=(40, 110, 200))
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def test_owner_moves_out_tenant_preserves_history_and_frees_unit(
    client: TestClient,
    db_session: Session,
) -> None:
    """Move-out deactivates the assignment, keeps user/assignment/complaints/attachments intact,
    revokes active-unit tenant actions, and frees the unit for a new tenant.
    """
    _, owner_headers = _create_owner_headers(client, "owner.moveout1@propmind.com")
    prop, _, unit = _create_property_block_unit(client, owner_headers, unit_number="M-101")

    supplied_pw = "MoveOutPass2026"
    onboard_res = client.post(
        "/api/tenants",
        json={
            "full_name": "Kavya Menon",
            "email": "kavya.menon@example.com",
            "phone_number": "+91-9876543210",
            "preferred_language": "en",
            "unit_id": unit["id"],
            "move_in_date": "2026-01-15",
            "temporary_password": supplied_pw,
        },
        headers=owner_headers,
    )
    assert onboard_res.status_code == 201, onboard_res.text
    tenant_id = onboard_res.json()["id"]
    assignment_id = onboard_res.json()["assigned_unit"]["assignment_id"]

    # Tenant logs in, submits a complaint, and attaches a photo
    tenant_token = client.post(
        "/api/auth/login",
        json={"email": "kavya.menon@example.com", "password": supplied_pw},
    ).json()["access_token"]
    tenant_headers = {"Authorization": f"Bearer {tenant_token}"}

    comp_res = client.post(
        "/api/complaints",
        json={
            "title": "Bathroom tap dripping",
            "description": "Cold water tap drips continuously in master bathroom.",
            "category": "PLUMBING",
        },
        headers=tenant_headers,
    )
    assert comp_res.status_code == 201, comp_res.text
    complaint_id = comp_res.json()["id"]

    png_bytes = _make_tiny_png()
    att_res = client.post(
        f"/api/complaints/{complaint_id}/attachments",
        files={"file": ("tap.png", png_bytes, "image/png")},
        headers=tenant_headers,
    )
    assert att_res.status_code == 201, att_res.text
    attachment_id = att_res.json()["id"]

    # Owner moves out the tenant with default date (no JSON body)
    move_out_res = client.post(
        f"/api/tenants/{tenant_id}/move-out",
        headers=owner_headers,
    )
    assert move_out_res.status_code == 200, move_out_res.text
    moved = move_out_res.json()

    assert moved["id"] == tenant_id
    assert moved["is_active"] is True  # User account stays intact
    assert moved["assigned_unit"]["unit_id"] == unit["id"]
    assert moved["assigned_unit"]["property_id"] == prop["id"]
    assert moved["assigned_unit"]["assignment_id"] == assignment_id
    assert moved["assigned_unit"]["assignment_active"] is False
    assert moved["assigned_unit"]["move_in_date"] == "2026-01-15"
    assert moved["assigned_unit"]["move_out_date"] == date.today().isoformat()
    assert "M-101" in moved["message"]
    assert "hashed_password" not in moved

    # 2 & 3. Assignment history and User account remain in PostgreSQL
    db_assignment = db_session.execute(
        select(TenantAssignment).where(TenantAssignment.id == uuid.UUID(assignment_id))
    ).scalar_one_or_none()
    assert db_assignment is not None
    assert db_assignment.is_active is False
    assert db_assignment.move_out_date == date.today()

    db_user = db_session.execute(
        select(User).where(User.id == uuid.UUID(tenant_id))
    ).scalar_one_or_none()
    assert db_user is not None
    assert db_user.is_active is True

    # 5. Historical complaint & attachment remain in DB and accessible to owner
    db_comp = db_session.execute(
        select(Complaint).where(Complaint.id == uuid.UUID(complaint_id))
    ).scalar_one_or_none()
    assert db_comp is not None
    db_att = db_session.execute(
        select(ComplaintAttachment).where(ComplaintAttachment.id == uuid.UUID(attachment_id))
    ).scalar_one_or_none()
    assert db_att is not None

    owner_comp = client.get(f"/api/owner/complaints/{complaint_id}", headers=owner_headers)
    assert owner_comp.status_code == 200
    owner_atts = client.get(
        f"/api/owner/complaints/{complaint_id}/attachments",
        headers=owner_headers,
    )
    assert owner_atts.status_code == 200 and len(owner_atts.json()) == 1
    owner_img = client.get(
        f"/api/complaints/{complaint_id}/attachments/{attachment_id}",
        headers=owner_headers,
    )
    assert owner_img.status_code == 200 and owner_img.content == png_bytes

    # Active tenant listing excludes moved-out tenant; active_only=false includes history
    assert client.get("/api/tenants?active_only=true", headers=owner_headers).json() == []
    hist_list = client.get("/api/tenants?active_only=false", headers=owner_headers).json()
    assert len(hist_list) == 1
    assert hist_list[0]["id"] == tenant_id
    assert hist_list[0]["assigned_unit"]["assignment_active"] is False

    # Tenant loses active-assignment capabilities
    me_after = client.get("/api/tenant/me", headers=tenant_headers)
    assert me_after.status_code == 200
    assert me_after.json()["assigned_unit"] is None

    blocked_complaint = client.post(
        "/api/complaints",
        json={
            "title": "Post move-out complaint",
            "description": "Should be blocked because assignment is inactive.",
            "category": "OTHER",
        },
        headers=tenant_headers,
    )
    assert blocked_complaint.status_code == 403

    blocked_ai = client.post(
        "/api/ai/analyze-complaint-image",
        files={"file": ("tap.png", png_bytes, "image/png")},
        headers=tenant_headers,
    )
    assert blocked_ai.status_code == 403

    # 9. Moving out an already moved-out tenant is rejected with 409
    repeat_res = client.post(f"/api/tenants/{tenant_id}/move-out", headers=owner_headers)
    assert repeat_res.status_code == 409

    # 4. Previous unit is now available for onboarding a new active tenant
    new_tenant_res = client.post(
        "/api/tenants",
        json={
            "full_name": "Arjun Rao",
            "email": "arjun.rao@example.com",
            "preferred_language": "en",
            "unit_id": unit["id"],
            "move_in_date": date.today().isoformat(),
        },
        headers=owner_headers,
    )
    assert new_tenant_res.status_code == 201, new_tenant_res.text
    assert new_tenant_res.json()["assigned_unit"]["unit_id"] == unit["id"]
    assert new_tenant_res.json()["assigned_unit"]["assignment_active"] is True

    # Historical row for Kavya still intact alongside Arjun's active row
    all_rows = db_session.execute(
        select(TenantAssignment).where(TenantAssignment.unit_id == uuid.UUID(unit["id"]))
    ).scalars().all()
    assert len(all_rows) == 2
    assert sum(1 for row in all_rows if row.is_active) == 1


def test_move_out_authorization_isolation_and_date_validation(client: TestClient) -> None:
    """Enforces cross-owner isolation, RBAC, 401/404 handling, and move-out date validation."""
    _, owner_a_headers = _create_owner_headers(client, "moveout.owner.a@propmind.com")
    _, owner_b_headers = _create_owner_headers(client, "moveout.owner.b@propmind.com")
    _, _, unit_a = _create_property_block_unit(client, owner_a_headers, property_name="Owner A Towers")

    supplied_pw = "TenantAuth2026"
    tenant_a = client.post(
        "/api/tenants",
        json={
            "full_name": "Meera Iyer",
            "email": "meera.iyer@example.com",
            "unit_id": unit_a["id"],
            "move_in_date": "2026-06-01",
            "temporary_password": supplied_pw,
        },
        headers=owner_a_headers,
    ).json()
    tenant_a_id = tenant_a["id"]

    # 8. Unauthenticated request -> 401
    assert client.post(f"/api/tenants/{tenant_a_id}/move-out").status_code == 401

    # 7. Tenant cannot invoke owner move-out endpoint -> 403
    tenant_token = client.post(
        "/api/auth/login",
        json={"email": "meera.iyer@example.com", "password": supplied_pw},
    ).json()["access_token"]
    tenant_headers = {"Authorization": f"Bearer {tenant_token}"}
    assert client.post(f"/api/tenants/{tenant_a_id}/move-out", headers=tenant_headers).status_code == 403

    # 6. Another owner cannot move out Owner A's tenant -> 404 (no existence leak)
    cross_owner = client.post(f"/api/tenants/{tenant_a_id}/move-out", headers=owner_b_headers)
    assert cross_owner.status_code == 404

    # 10. Nonexistent tenant UUID -> 404
    missing = client.post(f"/api/tenants/{uuid.uuid4()}/move-out", headers=owner_a_headers)
    assert missing.status_code == 404

    # Extra forbidden field -> 422
    extra_field = client.post(
        f"/api/tenants/{tenant_a_id}/move-out",
        json={"is_active": False},
        headers=owner_a_headers,
    )
    assert extra_field.status_code == 422

    # Move-out date earlier than move-in date -> 400
    invalid_date = client.post(
        f"/api/tenants/{tenant_a_id}/move-out",
        json={"move_out_date": "2026-05-01"},
        headers=owner_a_headers,
    )
    assert invalid_date.status_code == 400

    # Verify tenant remained active after all rejected attempts
    still_active = client.get(f"/api/tenants/{tenant_a_id}", headers=owner_a_headers)
    assert still_active.status_code == 200
    assert still_active.json()["assigned_unit"]["assignment_active"] is True

    # Valid explicit move-out date succeeds
    ok = client.post(
        f"/api/tenants/{tenant_a_id}/move-out",
        json={"move_out_date": "2026-12-18"},
        headers=owner_a_headers,
    )
    assert ok.status_code == 200, ok.text
    assert ok.json()["assigned_unit"]["move_out_date"] == "2026-12-18"
    assert ok.json()["assigned_unit"]["assignment_active"] is False


# ---------------------------------------------------------------------------
# Tenant Reassignment / Unit Transfer Tests
# ---------------------------------------------------------------------------


def test_reassign_moved_out_tenant_reuses_account_and_preserves_history(
    client: TestClient,
    db_session: Session,
) -> None:
    """Reassigning a moved-out tenant reuses the same User row, keeps old assignment/complaints/attachments intact, and activates the new assignment."""
    _, owner_headers = _create_owner_headers(client, "owner.reassign1@propmind.com")
    prop, _, unit_1 = _create_property_block_unit(client, owner_headers, unit_number="R-101")
    unit_2 = client.post(
        f"/api/properties/{prop['id']}/units",
        json={
            "unit_number": "R-102",
            "floor_number": 2,
            "bedrooms": 3,
            "bathrooms": 2,
            "area_sqft": 1450,
        },
        headers=owner_headers,
    ).json()

    supplied_pw = "ReassignPass2026"
    onboard = client.post(
        "/api/tenants",
        json={
            "full_name": "Ananya Joshi",
            "email": "ananya.joshi@example.com",
            "phone_number": "+91-9811122233",
            "preferred_language": "hi",
            "unit_id": unit_1["id"],
            "move_in_date": "2026-01-10",
            "temporary_password": supplied_pw,
        },
        headers=owner_headers,
    )
    assert onboard.status_code == 201, onboard.text
    tenant_id = onboard.json()["id"]
    old_assignment_id = onboard.json()["assigned_unit"]["assignment_id"]

    # Tenant creates complaint + attachment while in unit_1
    tenant_token = client.post(
        "/api/auth/login",
        json={"email": "ananya.joshi@example.com", "password": supplied_pw},
    ).json()["access_token"]
    tenant_headers = {"Authorization": f"Bearer {tenant_token}"}

    comp = client.post(
        "/api/complaints",
        json={
            "title": "Old unit fan issue",
            "description": "Bedroom ceiling fan wobbles at high speed.",
            "category": "ELECTRICAL",
        },
        headers=tenant_headers,
    )
    assert comp.status_code == 201
    complaint_id = comp.json()["id"]

    png_bytes = _make_tiny_png()
    att = client.post(
        f"/api/complaints/{complaint_id}/attachments",
        files={"file": ("fan.png", png_bytes, "image/png")},
        headers=tenant_headers,
    )
    assert att.status_code == 201
    attachment_id = att.json()["id"]

    # Move out tenant first
    mo = client.post(
        f"/api/tenants/{tenant_id}/move-out",
        json={"move_out_date": "2026-06-30"},
        headers=owner_headers,
    )
    assert mo.status_code == 200

    # Reject move-in date earlier than previous move-out date
    bad_date = client.post(
        f"/api/tenants/{tenant_id}/reassign",
        json={
            "property_id": prop["id"],
            "unit_id": unit_2["id"],
            "move_in_date": "2026-06-01",
        },
        headers=owner_headers,
    )
    assert bad_date.status_code == 400

    user_count_before = len(db_session.execute(select(User)).scalars().all())

    # Reassign moved-out tenant into R-102
    res = client.post(
        f"/api/tenants/{tenant_id}/reassign",
        json={
            "property_id": prop["id"],
            "unit_id": unit_2["id"],
            "move_in_date": "2026-07-01",
        },
        headers=owner_headers,
    )
    assert res.status_code == 200, res.text
    body = res.json()

    # Same user account & preserved preferences; no password leaked
    assert body["id"] == tenant_id
    assert body["email"] == "ananya.joshi@example.com"
    assert body["preferred_language"] == "hi"
    assert "hashed_password" not in body
    assert body["assigned_unit"]["unit_id"] == unit_2["id"]
    assert body["assigned_unit"]["assignment_active"] is True
    assert body["assigned_unit"]["move_in_date"] == "2026-07-01"
    assert body["previous_assignment"]["assignment_id"] == old_assignment_id
    assert body["previous_assignment"]["unit_id"] == unit_1["id"]
    assert body["previous_assignment"]["assignment_active"] is False
    assert body["previous_assignment"]["move_out_date"] == "2026-06-30"

    # No duplicate User created
    user_count_after = len(db_session.execute(select(User)).scalars().all())
    assert user_count_after == user_count_before

    # Both TenantAssignment rows exist in PostgreSQL (1 inactive, 1 active)
    rows = db_session.execute(
        select(TenantAssignment).where(TenantAssignment.tenant_user_id == uuid.UUID(tenant_id))
    ).scalars().all()
    assert len(rows) == 2
    assert sum(1 for r in rows if r.is_active) == 1
    assert sum(1 for r in rows if not r.is_active) == 1

    # Tenant self-profile & complaints reflect new active unit; old complaint/attachment intact
    me = client.get("/api/tenant/me", headers=tenant_headers)
    assert me.status_code == 200
    assert me.json()["assigned_unit"]["unit_id"] == unit_2["id"]

    assert db_session.execute(
        select(Complaint).where(Complaint.id == uuid.UUID(complaint_id))
    ).scalar_one_or_none() is not None
    assert db_session.execute(
        select(ComplaintAttachment).where(ComplaintAttachment.id == uuid.UUID(attachment_id))
    ).scalar_one_or_none() is not None
    assert client.get(
        f"/api/complaints/{complaint_id}/attachments/{attachment_id}",
        headers=owner_headers,
    ).content == png_bytes


def test_transfer_active_tenant_same_and_cross_property_frees_old_unit(
    client: TestClient,
    db_session: Session,
) -> None:
    """Transfers an active tenant within the same property and across two properties owned by the same owner atomically."""
    _, owner_headers = _create_owner_headers(client, "owner.transfer@propmind.com")
    prop_a, _, unit_a1 = _create_property_block_unit(
        client, owner_headers, property_name="North Court", unit_number="N-101"
    )
    unit_a2 = client.post(
        f"/api/properties/{prop_a['id']}/units",
        json={
            "unit_number": "N-102",
            "floor_number": 1,
            "bedrooms": 2,
            "bathrooms": 2,
            "area_sqft": 1100,
        },
        headers=owner_headers,
    ).json()
    prop_b, _, unit_b1 = _create_property_block_unit(
        client, owner_headers, property_name="South Court", unit_number="S-201"
    )

    onboard = client.post(
        "/api/tenants",
        json={
            "full_name": "Vikram Sethi",
            "email": "vikram.sethi@example.com",
            "preferred_language": "en",
            "unit_id": unit_a1["id"],
            "move_in_date": "2026-02-01",
            "temporary_password": "TransferPass2026",
        },
        headers=owner_headers,
    )
    assert onboard.status_code == 201
    tenant_id = onboard.json()["id"]

    # Same-unit transfer rejected -> 409
    same_unit = client.post(
        f"/api/tenants/{tenant_id}/reassign",
        json={"property_id": prop_a["id"], "unit_id": unit_a1["id"]},
        headers=owner_headers,
    )
    assert same_unit.status_code == 409

    # Move-in date earlier than current assignment's move-in date rejected -> 400
    bad_date = client.post(
        f"/api/tenants/{tenant_id}/reassign",
        json={
            "property_id": prop_a["id"],
            "unit_id": unit_a2["id"],
            "move_in_date": "2026-01-15",
        },
        headers=owner_headers,
    )
    assert bad_date.status_code == 400

    # Transfer within same property: N-101 -> N-102
    t1 = client.post(
        f"/api/tenants/{tenant_id}/reassign",
        json={
            "property_id": prop_a["id"],
            "unit_id": unit_a2["id"],
            "move_in_date": "2026-05-01",
        },
        headers=owner_headers,
    )
    assert t1.status_code == 200, t1.text
    assert t1.json()["assigned_unit"]["unit_id"] == unit_a2["id"]
    assert t1.json()["previous_assignment"]["unit_id"] == unit_a1["id"]
    assert t1.json()["previous_assignment"]["assignment_active"] is False
    assert t1.json()["previous_assignment"]["move_out_date"] == "2026-05-01"

    # Old unit N-101 is now available for a new tenant
    new_resident = client.post(
        "/api/tenants",
        json={
            "full_name": "Neha Kapoor",
            "email": "neha.kapoor@example.com",
            "unit_id": unit_a1["id"],
            "move_in_date": "2026-05-02",
        },
        headers=owner_headers,
    )
    assert new_resident.status_code == 201, new_resident.text

    # Occupied target unit N-101 rejected for transfer -> 409
    occupied_transfer = client.post(
        f"/api/tenants/{tenant_id}/reassign",
        json={
            "property_id": prop_a["id"],
            "unit_id": unit_a1["id"],
            "move_in_date": "2026-06-01",
        },
        headers=owner_headers,
    )
    assert occupied_transfer.status_code == 409

    # Cross-property transfer (same owner): North Court N-102 -> South Court S-201
    t2 = client.post(
        f"/api/tenants/{tenant_id}/reassign",
        json={
            "property_id": prop_b["id"],
            "unit_id": unit_b1["id"],
            "move_in_date": "2026-08-01",
        },
        headers=owner_headers,
    )
    assert t2.status_code == 200, t2.text
    assert t2.json()["assigned_unit"]["property_id"] == prop_b["id"]
    assert t2.json()["assigned_unit"]["unit_id"] == unit_b1["id"]
    assert t2.json()["previous_assignment"]["property_id"] == prop_a["id"]
    assert t2.json()["previous_assignment"]["unit_id"] == unit_a2["id"]

    # Exactly 3 assignments exist for Vikram; strictly 1 active
    rows = db_session.execute(
        select(TenantAssignment).where(TenantAssignment.tenant_user_id == uuid.UUID(tenant_id))
    ).scalars().all()
    assert len(rows) == 3
    active_rows = [r for r in rows if r.is_active]
    assert len(active_rows) == 1
    assert active_rows[0].unit_id == uuid.UUID(unit_b1["id"])


def test_reassign_authorization_isolation_invalid_target_and_constraints(
    client: TestClient,
    db_session: Session,
) -> None:
    """Enforces 401/403/404/409/422 protections and blocks active-unit duplication."""
    _, owner_a_headers = _create_owner_headers(client, "reassign.owner.a@propmind.com")
    _, owner_b_headers = _create_owner_headers(client, "reassign.owner.b@propmind.com")

    prop_a1, _, unit_a1 = _create_property_block_unit(
        client, owner_a_headers, property_name="A Prop 1", unit_number="A-1"
    )
    prop_a2, _, unit_a2 = _create_property_block_unit(
        client, owner_a_headers, property_name="A Prop 2", unit_number="A-2"
    )
    prop_b, _, unit_b = _create_property_block_unit(
        client, owner_b_headers, property_name="B Prop", unit_number="B-1"
    )

    tenant_a_pw = "TenantA2026"
    tenant_a = client.post(
        "/api/tenants",
        json={
            "full_name": "Tenant A",
            "email": "reassign.tenanta@example.com",
            "unit_id": unit_a1["id"],
            "move_in_date": "2026-01-01",
            "temporary_password": tenant_a_pw,
        },
        headers=owner_a_headers,
    ).json()
    tenant_a_id = tenant_a["id"]

    # 11. Unauthenticated -> 401
    assert client.post(
        f"/api/tenants/{tenant_a_id}/reassign",
        json={"property_id": prop_a2["id"], "unit_id": unit_a2["id"]},
    ).status_code == 401

    # 10. Tenant cannot invoke owner reassign endpoint -> 403
    tenant_token = client.post(
        "/api/auth/login",
        json={"email": "reassign.tenanta@example.com", "password": tenant_a_pw},
    ).json()["access_token"]
    tenant_headers = {"Authorization": f"Bearer {tenant_token}"}
    assert client.post(
        f"/api/tenants/{tenant_a_id}/reassign",
        json={"property_id": prop_a2["id"], "unit_id": unit_a2["id"]},
        headers=tenant_headers,
    ).status_code == 403

    # 9. Owner B cannot reassign Owner A's tenant -> 404
    assert client.post(
        f"/api/tenants/{tenant_a_id}/reassign",
        json={"property_id": prop_b["id"], "unit_id": unit_b["id"]},
        headers=owner_b_headers,
    ).status_code == 404

    # Nonexistent tenant -> 404
    assert client.post(
        f"/api/tenants/{uuid.uuid4()}/reassign",
        json={"property_id": prop_a2["id"], "unit_id": unit_a2["id"]},
        headers=owner_a_headers,
    ).status_code == 404

    # Target property belonging to another owner -> 404
    assert client.post(
        f"/api/tenants/{tenant_a_id}/reassign",
        json={"property_id": prop_b["id"], "unit_id": unit_b["id"]},
        headers=owner_a_headers,
    ).status_code == 404

    # 12. Invalid property/unit combination (unit_a2 does not belong to prop_a1) -> 404
    assert client.post(
        f"/api/tenants/{tenant_a_id}/reassign",
        json={"property_id": prop_a1["id"], "unit_id": unit_a2["id"]},
        headers=owner_a_headers,
    ).status_code == 404

    # Forbidden extra field -> 422
    assert client.post(
        f"/api/tenants/{tenant_a_id}/reassign",
        json={"property_id": prop_a2["id"], "unit_id": unit_a2["id"], "owner_id": str(uuid.uuid4())},
        headers=owner_a_headers,
    ).status_code == 422

    # 14. DB partial unique index prevents duplicate active assignment for the same tenant
    db_session.add(
        TenantAssignment(
            tenant_user_id=uuid.UUID(tenant_a_id),
            property_id=uuid.UUID(prop_a2["id"]),
            unit_id=uuid.UUID(unit_a2["id"]),
            is_active=True,
        )
    )
    with pytest.raises(IntegrityError):
        db_session.flush()
    db_session.rollback()

    # Original active assignment remained untouched after all rejected attempts
    detail = client.get(f"/api/tenants/{tenant_a_id}", headers=owner_a_headers)
    assert detail.status_code == 200
    assert detail.json()["assigned_unit"]["unit_id"] == unit_a1["id"]
    assert detail.json()["assigned_unit"]["assignment_active"] is True
