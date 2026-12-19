"""Automated tests for Phase 3 Task 1: Property Management Backend Foundation."""

import uuid
from decimal import Decimal

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models.property import ApartmentUnit, BuildingBlock, Property
from app.models.user import User, UserRole
from app.security import create_access_token, hash_password

PROPERTY_PAYLOAD = {
    "property_name": "Harbor View Residency",
    "property_type": "RESIDENTIAL_COMPLEX",
    "address": "42 Marina Boulevard",
    "city": "Bengaluru",
    "state": "Karnataka",
    "postal_code": "560001",
    "total_floors": 12,
    "description": "Multi-block residential complex near the lake.",
}


def _create_owner_and_headers(
    client: TestClient,
    *,
    email: str,
    full_name: str = "Owner User",
) -> tuple[dict[str, object], dict[str, str]]:
    reg = client.post(
        "/api/auth/register",
        json={
            "full_name": full_name,
            "email": email,
            "phone_number": "+91-9876543210",
            "password": "StrongPassword123",
            "role": "OWNER",
            "preferred_language": "en",
        },
    )
    assert reg.status_code == 201, reg.text
    owner = reg.json()

    login = client.post(
        "/api/auth/login",
        json={"email": email, "password": "StrongPassword123"},
    )
    assert login.status_code == 200, login.text
    token = login.json()["access_token"]
    return owner, {"Authorization": f"Bearer {token}"}


def _create_property(
    client: TestClient,
    headers: dict[str, str],
    overrides: dict[str, object] | None = None,
) -> dict[str, object]:
    payload = {**PROPERTY_PAYLOAD, **(overrides or {})}
    response = client.post("/api/properties", json=payload, headers=headers)
    assert response.status_code == 201, response.text
    return response.json()


def test_create_property_derives_owner_from_jwt_and_rejects_body_owner_id(
    client: TestClient,
) -> None:
    """Property creation binds owner_id from JWT and rejects client-supplied owner_id."""
    owner, headers = _create_owner_and_headers(client, email="owner.create@propmind.com")

    created = _create_property(client, headers)
    assert uuid.UUID(created["id"])
    assert created["owner_id"] == owner["id"]
    assert created["property_name"] == PROPERTY_PAYLOAD["property_name"]
    assert created["property_type"] == "RESIDENTIAL_COMPLEX"
    assert created["total_floors"] == 12

    # Explicitly attempting to pass owner_id in body is rejected (extra="forbid")
    bad_payload = {**PROPERTY_PAYLOAD, "owner_id": str(uuid.uuid4())}
    bad_res = client.post("/api/properties", json=bad_payload, headers=headers)
    assert bad_res.status_code == 422


def test_list_multiple_properties_for_owner(client: TestClient) -> None:
    """Listing returns all properties belonging to the authenticated owner."""
    _, headers = _create_owner_and_headers(client, email="owner.list@propmind.com")

    p1 = _create_property(client, headers, {"property_name": "Sunrise Apartments", "property_type": "APARTMENT"})
    p2 = _create_property(client, headers, {"property_name": "Oakwood Villa", "property_type": "INDEPENDENT_HOUSE", "total_floors": 2})

    res = client.get("/api/properties", headers=headers)
    assert res.status_code == 200
    items = res.json()
    assert len(items) == 2
    assert {item["id"] for item in items} == {p1["id"], p2["id"]}


def test_property_detail_includes_blocks_and_units(client: TestClient) -> None:
    """GET /api/properties/{id} returns property details with nested blocks and units."""
    _, headers = _create_owner_and_headers(client, email="owner.detail@propmind.com")
    prop = _create_property(client, headers)

    block_res = client.post(
        f"/api/properties/{prop['id']}/blocks",
        json={"block_name": "Tower A", "total_floors": 10},
        headers=headers,
    )
    assert block_res.status_code == 201
    block = block_res.json()

    unit_res = client.post(
        f"/api/properties/{prop['id']}/units",
        json={
            "block_id": block["id"],
            "unit_number": "A-101",
            "floor_number": 1,
            "bedrooms": 2,
            "bathrooms": 2.5,
            "area_sqft": 1245.5,
        },
        headers=headers,
    )
    assert unit_res.status_code == 201

    detail_res = client.get(f"/api/properties/{prop['id']}", headers=headers)
    assert detail_res.status_code == 200
    detail = detail_res.json()
    assert detail["id"] == prop["id"]
    assert len(detail["blocks"]) == 1
    assert detail["blocks"][0]["block_name"] == "Tower A"
    assert len(detail["units"]) == 1
    assert detail["units"][0]["unit_number"] == "A-101"
    assert detail["units"][0]["bathrooms"] == 2.5
    assert detail["units"][0]["area_sqft"] == 1245.5


def test_update_property_partial_patch(client: TestClient) -> None:
    """PATCH updates only supplied fields and preserves untouched attributes."""
    _, headers = _create_owner_and_headers(client, email="owner.update@propmind.com")
    prop = _create_property(client, headers)

    patch_res = client.patch(
        f"/api/properties/{prop['id']}",
        json={"property_name": "Harbor View Towers", "total_floors": 15},
        headers=headers,
    )
    assert patch_res.status_code == 200
    updated = patch_res.json()
    assert updated["property_name"] == "Harbor View Towers"
    assert updated["total_floors"] == 15
    assert updated["city"] == prop["city"]
    assert updated["address"] == prop["address"]


def test_delete_property_cascades_blocks_and_units(
    client: TestClient,
    db_session: Session,
) -> None:
    """DELETE removes the property and cascades to its blocks and apartment units."""
    _, headers = _create_owner_and_headers(client, email="owner.delete@propmind.com")
    prop = _create_property(client, headers)
    prop_uuid = uuid.UUID(prop["id"])

    block = client.post(
        f"/api/properties/{prop['id']}/blocks",
        json={"block_name": "Wing North", "total_floors": 5},
        headers=headers,
    ).json()
    client.post(
        f"/api/properties/{prop['id']}/units",
        json={
            "block_id": block["id"],
            "unit_number": "N-201",
            "floor_number": 2,
            "bedrooms": 3,
            "bathrooms": 2,
            "area_sqft": 1600,
        },
        headers=headers,
    )

    del_res = client.delete(f"/api/properties/{prop['id']}", headers=headers)
    assert del_res.status_code == 204

    assert client.get(f"/api/properties/{prop['id']}", headers=headers).status_code == 404
    assert db_session.execute(select(Property).where(Property.id == prop_uuid)).scalar_one_or_none() is None
    assert db_session.execute(select(BuildingBlock).where(BuildingBlock.property_id == prop_uuid)).scalars().all() == []
    assert db_session.execute(select(ApartmentUnit).where(ApartmentUnit.property_id == prop_uuid)).scalars().all() == []


def test_block_and_unit_creation_and_duplicate_rejection(client: TestClient) -> None:
    """Supports block/unit creation, rejects duplicate unit numbers within a property."""
    _, headers = _create_owner_and_headers(client, email="owner.units@propmind.com")
    prop_a = _create_property(client, headers, {"property_name": "Property Alpha"})
    prop_b = _create_property(client, headers, {"property_name": "Property Beta"})

    block_a = client.post(
        f"/api/properties/{prop_a['id']}/blocks",
        json={"block_name": "Block A", "total_floors": 4},
        headers=headers,
    )
    assert block_a.status_code == 201
    dup_block = client.post(
        f"/api/properties/{prop_a['id']}/blocks",
        json={"block_name": "block a", "total_floors": 4},
        headers=headers,
    )
    assert dup_block.status_code == 409

    # Create unit without block_id (nullable) and with block_id
    u1 = client.post(
        f"/api/properties/{prop_a['id']}/units",
        json={
            "block_id": block_a.json()["id"],
            "unit_number": "A-101",
            "floor_number": 1,
            "bedrooms": 2,
            "bathrooms": 2,
            "area_sqft": 1100,
        },
        headers=headers,
    )
    assert u1.status_code == 201

    u2 = client.post(
        f"/api/properties/{prop_a['id']}/units",
        json={
            "unit_number": "G-01",
            "floor_number": 0,
            "bedrooms": 1,
            "bathrooms": 1,
            "area_sqft": 650,
        },
        headers=headers,
    )
    assert u2.status_code == 201
    assert u2.json()["block_id"] is None

    # Duplicate unit number inside same property (case-insensitive) -> 409
    dup_unit = client.post(
        f"/api/properties/{prop_a['id']}/units",
        json={
            "unit_number": "a-101",
            "floor_number": 1,
            "bedrooms": 2,
            "bathrooms": 2,
            "area_sqft": 1100,
        },
        headers=headers,
    )
    assert dup_unit.status_code == 409

    # Same unit number in a DIFFERENT property IS allowed
    u_other = client.post(
        f"/api/properties/{prop_b['id']}/units",
        json={
            "unit_number": "A-101",
            "floor_number": 1,
            "bedrooms": 2,
            "bathrooms": 2,
            "area_sqft": 1150,
        },
        headers=headers,
    )
    assert u_other.status_code == 201

    # Filter units by block_id
    filtered = client.get(
        f"/api/properties/{prop_a['id']}/units?block_id={block_a.json()['id']}",
        headers=headers,
    )
    assert filtered.status_code == 200
    assert [u["unit_number"] for u in filtered.json()] == ["A-101"]

    blocks_list = client.get(f"/api/properties/{prop_a['id']}/blocks", headers=headers)
    assert blocks_list.status_code == 200
    assert len(blocks_list.json()) == 1


def test_unauthorized_and_tenant_access_are_blocked(
    client: TestClient,
    db_session: Session,
) -> None:
    """Missing JWT returns 401 and TENANT JWT returns 403 on property endpoints."""
    fake_id = uuid.uuid4()
    assert client.get("/api/properties").status_code == 401
    assert client.post("/api/properties", json=PROPERTY_PAYLOAD).status_code == 401
    assert client.get(f"/api/properties/{fake_id}").status_code == 401

    # Insert a TENANT directly in rolled-back DB session to verify role enforcement
    tenant = User(
        full_name="Tenant User",
        email="tenant.check@propmind.com",
        hashed_password=hash_password("StrongPassword123"),
        role=UserRole.TENANT,
        preferred_language="en",
        is_active=True,
    )
    db_session.add(tenant)
    db_session.commit()

    tenant_token, _ = create_access_token(subject=str(tenant.id), role=UserRole.TENANT)
    tenant_headers = {"Authorization": f"Bearer {tenant_token}"}

    assert client.get("/api/properties", headers=tenant_headers).status_code == 403
    assert client.post("/api/properties", json=PROPERTY_PAYLOAD, headers=tenant_headers).status_code == 403


def test_cross_owner_isolation_returns_404(client: TestClient) -> None:
    """Owner A cannot read, modify, delete, or list/create blocks/units on Owner B's property."""
    _, owner_a_headers = _create_owner_and_headers(client, email="owner.alpha@propmind.com")
    _, owner_b_headers = _create_owner_and_headers(client, email="owner.beta@propmind.com")

    prop_b = _create_property(client, owner_b_headers, {"property_name": "Beta Private Tower"})

    # Owner A's list must not include Owner B's property
    list_a = client.get("/api/properties", headers=owner_a_headers)
    assert list_a.status_code == 200
    assert list_a.json() == []

    # Every direct access by Owner A returns 404 (no existence leakage)
    assert client.get(f"/api/properties/{prop_b['id']}", headers=owner_a_headers).status_code == 404
    assert client.patch(f"/api/properties/{prop_b['id']}", json={"property_name": "Hijacked"}, headers=owner_a_headers).status_code == 404
    assert client.delete(f"/api/properties/{prop_b['id']}", headers=owner_a_headers).status_code == 404
    assert client.get(f"/api/properties/{prop_b['id']}/blocks", headers=owner_a_headers).status_code == 404
    assert client.post(
        f"/api/properties/{prop_b['id']}/blocks",
        json={"block_name": "Rogue Block", "total_floors": 3},
        headers=owner_a_headers,
    ).status_code == 404
    assert client.get(f"/api/properties/{prop_b['id']}/units", headers=owner_a_headers).status_code == 404
    assert client.post(
        f"/api/properties/{prop_b['id']}/units",
        json={
            "unit_number": "999",
            "floor_number": 9,
            "bedrooms": 2,
            "bathrooms": 2,
            "area_sqft": 900,
        },
        headers=owner_a_headers,
    ).status_code == 404


def test_block_unit_property_integrity_enforced_at_api_and_db_layers(
    client: TestClient,
    db_session: Session,
) -> None:
    """A unit's block must belong to the exact same property (API returns 404; DB raises IntegrityError)."""
    _, owner_a_headers = _create_owner_and_headers(client, email="owner.integrity.a@propmind.com")
    _, owner_b_headers = _create_owner_and_headers(client, email="owner.integrity.b@propmind.com")

    prop_a1 = _create_property(client, owner_a_headers, {"property_name": "Alpha One"})
    prop_a2 = _create_property(client, owner_a_headers, {"property_name": "Alpha Two"})
    prop_b1 = _create_property(client, owner_b_headers, {"property_name": "Beta One"})

    block_a2 = client.post(
        f"/api/properties/{prop_a2['id']}/blocks",
        json={"block_name": "Block A2", "total_floors": 5},
        headers=owner_a_headers,
    ).json()
    block_b1 = client.post(
        f"/api/properties/{prop_b1['id']}/blocks",
        json={"block_name": "Block B1", "total_floors": 5},
        headers=owner_b_headers,
    ).json()

    # Cross-property (same owner) block assignment blocked -> 404
    cross_prop = client.post(
        f"/api/properties/{prop_a1['id']}/units",
        json={
            "block_id": block_a2["id"],
            "unit_number": "X-101",
            "floor_number": 1,
            "bedrooms": 2,
            "bathrooms": 2,
            "area_sqft": 1000,
        },
        headers=owner_a_headers,
    )
    assert cross_prop.status_code == 404

    # Cross-owner block assignment blocked -> 404
    cross_owner = client.post(
        f"/api/properties/{prop_a1['id']}/units",
        json={
            "block_id": block_b1["id"],
            "unit_number": "Y-101",
            "floor_number": 1,
            "bedrooms": 2,
            "bathrooms": 2,
            "area_sqft": 1000,
        },
        headers=owner_a_headers,
    )
    assert cross_owner.status_code == 404

    # Direct PostgreSQL composite FK enforcement
    invalid_unit = ApartmentUnit(
        property_id=uuid.UUID(prop_a1["id"]),
        block_id=uuid.UUID(block_a2["id"]),
        unit_number="DB-999",
        floor_number=1,
        bedrooms=2,
        bathrooms=Decimal("2.0"),
        area_sqft=Decimal("1000.00"),
    )
    db_session.add(invalid_unit)
    with pytest.raises(IntegrityError):
        db_session.flush()
    db_session.rollback()
