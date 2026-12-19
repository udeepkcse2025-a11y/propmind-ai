"""Automated tests for Phase 4 Task 2A: Complaint Management Backend Foundation."""

import uuid

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models.complaint import (
    Complaint,
    ComplaintCategory,
    ComplaintPriority,
    ComplaintStatus,
)
from app.models.user import User, UserRole
from app.security import create_access_token, hash_password


def _create_owner_headers(client: TestClient, email: str) -> tuple[dict[str, object], dict[str, str]]:
    reg = client.post(
        "/api/auth/register",
        json={
            "full_name": "Owner User",
            "email": email,
            "phone_number": "+91-9876500001",
            "password": "StrongPassword123",
            "role": "OWNER",
            "preferred_language": "en",
        },
    )
    assert reg.status_code == 201, reg.text
    login = client.post("/api/auth/login", json={"email": email, "password": "StrongPassword123"})
    assert login.status_code == 200, login.text
    return reg.json(), {"Authorization": f"Bearer {login.json()['access_token']}"}


def _setup_property_unit_and_tenant(
    client: TestClient,
    owner_headers: dict[str, str],
    *,
    property_name: str,
    unit_number: str,
    tenant_email: str,
    tenant_language: str = "hi",
    block_name: str = "Tower A",
) -> tuple[dict[str, object], dict[str, object], dict[str, object], dict[str, str]]:
    prop = client.post(
        "/api/properties",
        json={
            "property_name": property_name,
            "property_type": "RESIDENTIAL_COMPLEX",
            "address": "10 Main Road",
            "city": "Bengaluru",
            "state": "Karnataka",
            "postal_code": "560001",
            "total_floors": 10,
        },
        headers=owner_headers,
    ).json()

    block = client.post(
        f"/api/properties/{prop['id']}/blocks",
        json={"block_name": block_name, "total_floors": 10},
        headers=owner_headers,
    ).json()

    unit = client.post(
        f"/api/properties/{prop['id']}/units",
        json={
            "block_id": block["id"],
            "unit_number": unit_number,
            "floor_number": 2,
            "bedrooms": 2,
            "bathrooms": 2,
            "area_sqft": 1200,
        },
        headers=owner_headers,
    ).json()

    tenant = client.post(
        "/api/tenants",
        json={
            "full_name": f"Tenant {unit_number}",
            "email": tenant_email,
            "phone_number": f"+91-9900{abs(hash(tenant_email)) % 1000000:06d}",
            "preferred_language": tenant_language,
            "unit_id": unit["id"],
            "temporary_password": "TenantPassword123",
        },
        headers=owner_headers,
    ).json()

    login = client.post(
        "/api/auth/login",
        json={"email": tenant_email, "password": "TenantPassword123"},
    )
    assert login.status_code == 200, login.text
    tenant_headers = {"Authorization": f"Bearer {login.json()['access_token']}"}
    return prop, unit, tenant, tenant_headers


def test_tenant_creates_complaint_linked_to_active_unit(client: TestClient) -> None:
    """1 & 2. Tenant complaint uses active assignment and enforces defaults and forbidden fields."""
    _, owner_headers = _create_owner_headers(client, "cmp.owner1@propmind.com")
    prop, unit, tenant, tenant_headers = _setup_property_unit_and_tenant(
        client,
        owner_headers,
        property_name="Green Acres",
        unit_number="A-201",
        tenant_email="cmp.tenant1@propmind.com",
        tenant_language="ta",
    )

    res = client.post(
        "/api/complaints",
        json={
            "title": "Kitchen sink leaking",
            "description": "Water is dripping steadily beneath the kitchen sink pipe.",
            "category": "PLUMBING",
        },
        headers=tenant_headers,
    )
    assert res.status_code == 201, res.text
    body = res.json()

    assert uuid.UUID(body["id"])
    assert body["tenant_user_id"] == tenant["id"]
    assert body["property_id"] == prop["id"]
    assert body["property_name"] == "Green Acres"
    assert body["unit_id"] == unit["id"]
    assert body["unit_number"] == "A-201"
    assert body["block_name"] == "Tower A"
    assert body["category"] == "PLUMBING"
    assert body["priority"] == "MEDIUM"
    assert body["status"] == "OPEN"
    assert body["preferred_language"] == "ta"  # Inherited from tenant profile

    # Client-supplied override fields are rejected (extra="forbid")
    for forbidden in (
        {"property_id": str(uuid.uuid4())},
        {"unit_id": str(uuid.uuid4())},
        {"tenant_id": str(uuid.uuid4())},
        {"owner_id": str(uuid.uuid4())},
        {"status": "RESOLVED"},
        {"priority": "CRITICAL"},
    ):
        bad = client.post(
            "/api/complaints",
            json={
                "title": "Valid title",
                "description": "Valid description text.",
                "category": "OTHER",
                **forbidden,
            },
            headers=tenant_headers,
        )
        assert bad.status_code == 422


def test_tenant_without_active_assignment_cannot_submit(
    client: TestClient,
    db_session: Session,
) -> None:
    """3. Tenant without an active assignment receives 403 on complaint submission."""
    unassigned_tenant = User(
        full_name="Unassigned Resident",
        email="unassigned.tenant@propmind.com",
        hashed_password=hash_password("StrongPassword123"),
        role=UserRole.TENANT,
        preferred_language="en",
        is_active=True,
    )
    db_session.add(unassigned_tenant)
    db_session.commit()

    token, _ = create_access_token(subject=str(unassigned_tenant.id), role=UserRole.TENANT)
    headers = {"Authorization": f"Bearer {token}"}

    res = client.post(
        "/api/complaints",
        json={
            "title": "Hallway light out",
            "description": "Corridor light near staircase is not turning on.",
            "category": "ELECTRICAL",
        },
        headers=headers,
    )
    assert res.status_code == 403
    assert "active apartment assignment" in res.json()["detail"].lower()


def test_tenant_isolation_list_and_detail(client: TestClient) -> None:
    """4 & 5. Tenants only see and retrieve their own complaints."""
    _, owner_headers = _create_owner_headers(client, "cmp.owner.iso@propmind.com")
    prop, _, _, tenant_a_headers = _setup_property_unit_and_tenant(
        client,
        owner_headers,
        property_name="Vista Towers",
        unit_number="A-201",
        tenant_email="cmp.tenant.a@propmind.com",
    )
    unit_b = client.post(
        f"/api/properties/{prop['id']}/units",
        json={
            "unit_number": "A-202",
            "floor_number": 2,
            "bedrooms": 2,
            "bathrooms": 2,
            "area_sqft": 1200,
        },
        headers=owner_headers,
    ).json()
    client.post(
        "/api/tenants",
        json={
            "full_name": "Tenant B",
            "email": "cmp.tenant.b@propmind.com",
            "unit_id": unit_b["id"],
            "temporary_password": "TenantPassword123",
        },
        headers=owner_headers,
    )
    tenant_b_token = client.post(
        "/api/auth/login",
        json={"email": "cmp.tenant.b@propmind.com", "password": "TenantPassword123"},
    ).json()["access_token"]
    tenant_b_headers = {"Authorization": f"Bearer {tenant_b_token}"}

    c_a = client.post(
        "/api/complaints",
        json={
            "title": "Bathroom tap issue",
            "description": "Low water pressure in the main bathroom tap.",
            "category": "PLUMBING",
            "preferred_language": "en",
        },
        headers=tenant_a_headers,
    ).json()
    c_b = client.post(
        "/api/complaints",
        json={
            "title": "Elevator shudder",
            "description": "Lift vibrates noticeably between floors 2 and 4.",
            "category": "LIFT",
        },
        headers=tenant_b_headers,
    ).json()

    # List isolation
    my_a = client.get("/api/complaints/my", headers=tenant_a_headers)
    assert my_a.status_code == 200
    assert [item["id"] for item in my_a.json()] == [c_a["id"]]

    # Detail access
    assert client.get(f"/api/complaints/{c_a['id']}", headers=tenant_a_headers).status_code == 200
    assert client.get(f"/api/complaints/{c_b['id']}", headers=tenant_a_headers).status_code == 404


def test_owner_isolation_filters_and_status_transitions(client: TestClient) -> None:
    """6, 7, 8 & 9. Owner scoping, filters, valid transitions, and invalid transition rejection."""
    _, owner_a_headers = _create_owner_headers(client, "cmp.owner.a@propmind.com")
    _, owner_b_headers = _create_owner_headers(client, "cmp.owner.b@propmind.com")

    prop_a, _, _, tenant_a_headers = _setup_property_unit_and_tenant(
        client,
        owner_a_headers,
        property_name="Alpha Estate",
        unit_number="A-101",
        tenant_email="cmp.alpha.t@propmind.com",
    )
    prop_b, _, _, tenant_b_headers = _setup_property_unit_and_tenant(
        client,
        owner_b_headers,
        property_name="Beta Estate",
        unit_number="B-101",
        tenant_email="cmp.beta.t@propmind.com",
    )

    c_a1 = client.post(
        "/api/complaints",
        json={
            "title": "Drainage clog",
            "description": "Balcony drain is blocked after rainfall.",
            "category": "DRAINAGE",
        },
        headers=tenant_a_headers,
    ).json()
    client.post(
        "/api/complaints",
        json={
            "title": "Main gate lock",
            "description": "Security latch on side gate does not close tightly.",
            "category": "SECURITY",
        },
        headers=tenant_a_headers,
    )
    c_b = client.post(
        "/api/complaints",
        json={
            "title": "Private Beta issue",
            "description": "Electrical outlet sparking inside study room.",
            "category": "ELECTRICAL",
        },
        headers=tenant_b_headers,
    ).json()

    # Owner A sees ONLY their 2 complaints (with safe tenant metadata, no passwords)
    all_a = client.get("/api/owner/complaints", headers=owner_a_headers)
    assert all_a.status_code == 200
    assert len(all_a.json()) == 2
    assert all(item["property_id"] == prop_a["id"] for item in all_a.json())
    assert "tenant_email" in all_a.json()[0]
    assert "hashed_password" not in all_a.json()[0]

    # Filtering works
    filtered = client.get(
        f"/api/owner/complaints?property_id={prop_a['id']}&category=DRAINAGE&priority=MEDIUM&status=OPEN",
        headers=owner_a_headers,
    )
    assert filtered.status_code == 200
    assert [item["id"] for item in filtered.json()] == [c_a1["id"]]

    # Cross-owner isolation -> 404
    assert client.get(f"/api/owner/complaints/{c_b['id']}", headers=owner_a_headers).status_code == 404
    assert (
        client.get(
            f"/api/owner/complaints?property_id={prop_b['id']}",
            headers=owner_a_headers,
        ).status_code
        == 404
    )
    assert (
        client.patch(
            f"/api/owner/complaints/{c_b['id']}/status",
            json={"status": "ACKNOWLEDGED"},
            headers=owner_a_headers,
        ).status_code
        == 404
    )

    # Invalid transition: OPEN -> RESOLVED (skipping acknowledgment/progress)
    bad_transition = client.patch(
        f"/api/owner/complaints/{c_a1['id']}/status",
        json={"status": "RESOLVED"},
        headers=owner_a_headers,
    )
    assert bad_transition.status_code == 409

    # Valid lifecycle: OPEN -> ACKNOWLEDGED -> IN_PROGRESS -> RESOLVED -> CLOSED
    for next_status in ("ACKNOWLEDGED", "IN_PROGRESS", "RESOLVED", "CLOSED"):
        upd = client.patch(
            f"/api/owner/complaints/{c_a1['id']}/status",
            json={"status": next_status},
            headers=owner_a_headers,
        )
        assert upd.status_code == 200, upd.text
        assert upd.json()["status"] == next_status

    # Terminal state: CLOSED -> OPEN rejected
    reopen_closed = client.patch(
        f"/api/owner/complaints/{c_a1['id']}/status",
        json={"status": "OPEN"},
        headers=owner_a_headers,
    )
    assert reopen_closed.status_code == 409

    # Arbitrary status string rejected by Pydantic
    invalid_enum = client.patch(
        f"/api/owner/complaints/{c_a1['id']}/status",
        json={"status": "INVALID_STATE"},
        headers=owner_a_headers,
    )
    assert invalid_enum.status_code == 422


def test_unauthenticated_and_wrong_role_requests_are_rejected(client: TestClient) -> None:
    """10 & 11. Enforces 401 unauthenticated and 403 wrong-role responses."""
    fake_id = uuid.uuid4()
    _, owner_headers = _create_owner_headers(client, "cmp.owner.rbac@propmind.com")
    _, _, _, tenant_headers = _setup_property_unit_and_tenant(
        client,
        owner_headers,
        property_name="RBAC Manor",
        unit_number="R-101",
        tenant_email="cmp.tenant.rbac@propmind.com",
    )

    # Unauthenticated -> 401
    assert client.post("/api/complaints", json={"title": "Test", "description": "Testing", "category": "OTHER"}).status_code == 401
    assert client.get("/api/complaints/my").status_code == 401
    assert client.get(f"/api/complaints/{fake_id}").status_code == 401
    assert client.get("/api/owner/complaints").status_code == 401
    assert client.get(f"/api/owner/complaints/{fake_id}").status_code == 401
    assert client.patch(f"/api/owner/complaints/{fake_id}/status", json={"status": "ACKNOWLEDGED"}).status_code == 401

    # OWNER calling tenant endpoints -> 403
    assert client.post(
        "/api/complaints",
        json={"title": "Owner test", "description": "Should fail", "category": "OTHER"},
        headers=owner_headers,
    ).status_code == 403
    assert client.get("/api/complaints/my", headers=owner_headers).status_code == 403
    assert client.get(f"/api/complaints/{fake_id}", headers=owner_headers).status_code == 403

    # TENANT calling owner endpoints -> 403
    assert client.get("/api/owner/complaints", headers=tenant_headers).status_code == 403
    assert client.get(f"/api/owner/complaints/{fake_id}", headers=tenant_headers).status_code == 403
    assert client.patch(
        f"/api/owner/complaints/{fake_id}/status",
        json={"status": "ACKNOWLEDGED"},
        headers=tenant_headers,
    ).status_code == 403


def test_db_constraints_enforce_unit_property_match_and_nonempty_fields(
    client: TestClient,
    db_session: Session,
) -> None:
    """12. Direct PostgreSQL constraints reject mismatched (unit_id, property_id) and blank titles."""
    _, owner_headers = _create_owner_headers(client, "cmp.owner.db@propmind.com")
    prop_1, unit_1, tenant_1, _ = _setup_property_unit_and_tenant(
        client,
        owner_headers,
        property_name="DB One",
        unit_number="D-101",
        tenant_email="cmp.db.t1@propmind.com",
    )
    prop_2 = client.post(
        "/api/properties",
        json={
            "property_name": "DB Two",
            "property_type": "APARTMENT",
            "address": "20 Side Road",
            "city": "Bengaluru",
            "state": "Karnataka",
            "postal_code": "560001",
            "total_floors": 3,
        },
        headers=owner_headers,
    ).json()

    # Composite FK blocks mismatched (unit_id, property_id)
    bad_fk = Complaint(
        tenant_user_id=uuid.UUID(tenant_1["id"]),
        property_id=uuid.UUID(prop_2["id"]),  # WRONG property!
        unit_id=uuid.UUID(unit_1["id"]),
        title="Mismatched FK",
        description="Should fail database composite FK constraint.",
        category=ComplaintCategory.STRUCTURAL,
        priority=ComplaintPriority.HIGH,
        status=ComplaintStatus.OPEN,
        preferred_language="en",
    )
    db_session.add(bad_fk)
    with pytest.raises(IntegrityError):
        db_session.flush()
    db_session.rollback()

    # CheckConstraint blocks blank title
    bad_title = Complaint(
        tenant_user_id=uuid.UUID(tenant_1["id"]),
        property_id=uuid.UUID(prop_1["id"]),
        unit_id=uuid.UUID(unit_1["id"]),
        title="   ",
        description="Should fail nonempty title check constraint.",
        category=ComplaintCategory.CLEANING,
        priority=ComplaintPriority.LOW,
        status=ComplaintStatus.OPEN,
        preferred_language="en",
    )
    db_session.add(bad_title)
    with pytest.raises(IntegrityError):
        db_session.flush()
    db_session.rollback()


def test_owner_assigns_worker_and_tenant_confirms_or_reopens_resolution(client: TestClient) -> None:
    """Maintenance MVP: owner assigns worker, tenant views it, confirms or reopens RESOLVED complaints."""
    _, owner_a_headers = _create_owner_headers(client, "mnt.owner.a@propmind.com")
    _, owner_b_headers = _create_owner_headers(client, "mnt.owner.b@propmind.com")
    _, _, _, tenant_headers = _setup_property_unit_and_tenant(
        client,
        owner_a_headers,
        property_name="Maint Manor",
        unit_number="M-101",
        tenant_email="mnt.tenant@propmind.com",
    )

    c = client.post(
        "/api/complaints",
        json={
            "title": "Bathroom pipe leak",
            "description": "Leaking joint behind washbasin.",
            "category": "PLUMBING",
        },
        headers=tenant_headers,
    ).json()
    cid = c["id"]

    # Initially unassigned
    assert c["assigned_worker_name"] is None
    assert c["scheduled_visit_at"] is None

    # Owner assigns plumber with scheduled visit time
    assign_payload = {
        "assigned_worker_name": "Ramesh Kumar",
        "assigned_worker_phone": "+91-9876543210",
        "assigned_worker_role": "Plumber",
        "scheduled_visit_at": "2026-12-20T10:30:00Z",
    }
    # Authorization: tenant -> 403, foreign owner -> 404
    assert client.patch(f"/api/owner/complaints/{cid}/assignment", json=assign_payload, headers=tenant_headers).status_code == 403
    assert client.patch(f"/api/owner/complaints/{cid}/assignment", json=assign_payload, headers=owner_b_headers).status_code == 404

    assign_res = client.patch(
        f"/api/owner/complaints/{cid}/assignment",
        json=assign_payload,
        headers=owner_a_headers,
    )
    assert assign_res.status_code == 200, assign_res.text

    # Tenant sees assigned professional & visit time
    tenant_view = client.get(f"/api/complaints/{cid}", headers=tenant_headers).json()
    assert tenant_view["assigned_worker_name"] == "Ramesh Kumar"
    assert tenant_view["assigned_worker_phone"] == "+91-9876543210"
    assert tenant_view["assigned_worker_role"] == "Plumber"
    assert tenant_view["scheduled_visit_at"] is not None

    # Cannot confirm while OPEN -> 409
    assert client.post(f"/api/complaints/{cid}/confirm-resolution", json={"confirmed": True}, headers=tenant_headers).status_code == 409

    # Move OPEN -> IN_PROGRESS -> RESOLVED
    assert client.patch(f"/api/owner/complaints/{cid}/status", json={"status": "IN_PROGRESS"}, headers=owner_a_headers).status_code == 200
    assert client.patch(f"/api/owner/complaints/{cid}/status", json={"status": "RESOLVED"}, headers=owner_a_headers).status_code == 200

    # Tenant reports still unresolved -> returns to IN_PROGRESS
    reopen = client.post(
        f"/api/complaints/{cid}/confirm-resolution",
        json={"confirmed": False},
        headers=tenant_headers,
    )
    assert reopen.status_code == 200
    assert reopen.json()["status"] == "IN_PROGRESS"

    # Owner resolves again, tenant confirms -> CLOSED
    assert client.patch(f"/api/owner/complaints/{cid}/status", json={"status": "RESOLVED"}, headers=owner_a_headers).status_code == 200
    confirm = client.post(
        f"/api/complaints/{cid}/confirm-resolution",
        json={"confirmed": True},
        headers=tenant_headers,
    )
    assert confirm.status_code == 200
    assert confirm.json()["status"] == "CLOSED"
