"""Phase 1 tests: Complaint normalization columns, infrastructure topology, and issue clusters."""

import uuid
from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models.complaint import (
    Complaint,
    ComplaintCategory,
    ComplaintNormalizationStatus,
)
from app.models.infrastructure import (
    InfrastructureGroup,
    UnitInfrastructureLink,
)
from app.models.issue_cluster import (
    ClusterVerificationStatus,
    RecurringIssueCluster,
    RecurringIssueClusterComplaint,
)
from app.models.property import ApartmentUnit


def _register_and_login_owner(
    client: TestClient,
    email: str,
    phone: str,
) -> dict[str, str]:
    reg = client.post(
        "/api/auth/register",
        json={
            "full_name": "Infra Owner",
            "email": email,
            "phone_number": phone,
            "password": "StrongPassword123",
            "role": "OWNER",
            "preferred_language": "en",
        },
    )
    assert reg.status_code == 201, reg.text
    login = client.post(
        "/api/auth/login",
        json={"email": email, "password": "StrongPassword123"},
    )
    assert login.status_code == 200, login.text
    return {"Authorization": f"Bearer {login.json()['access_token']}"}


def _create_property_block_units(
    client: TestClient,
    owner_headers: dict[str, str],
    *,
    property_name: str,
    block_name: str = "Tower A",
    unit_numbers: tuple[str, ...] = ("A-101", "A-201"),
) -> tuple[dict[str, object], dict[str, object], list[dict[str, object]]]:
    prop = client.post(
        "/api/properties",
        json={
            "property_name": property_name,
            "property_type": "RESIDENTIAL_COMPLEX",
            "address": "42 Infrastructure Ave",
            "city": "Chennai",
            "state": "Tamil Nadu",
            "postal_code": "600001",
            "total_floors": 6,
        },
        headers=owner_headers,
    ).json()

    block = client.post(
        f"/api/properties/{prop['id']}/blocks",
        json={"block_name": block_name, "total_floors": 6},
        headers=owner_headers,
    ).json()

    units: list[dict[str, object]] = []
    for idx, num in enumerate(unit_numbers, start=1):
        unit = client.post(
            f"/api/properties/{prop['id']}/units",
            json={
                "block_id": block["id"],
                "unit_number": num,
                "floor_number": idx,
                "bedrooms": 2,
                "bathrooms": 2,
                "area_sqft": 1250,
            },
            headers=owner_headers,
        ).json()
        units.append(unit)
    return prop, block, units


def _onboard_tenant_and_create_complaint(
    client: TestClient,
    owner_headers: dict[str, str],
    *,
    unit_id: str,
    tenant_email: str,
    title: str,
    description: str,
    category: str = "DRAINAGE",
) -> tuple[dict[str, object], dict[str, str]]:
    client.post(
        "/api/tenants",
        json={
            "full_name": f"Tenant {tenant_email}",
            "email": tenant_email,
            "preferred_language": "ta",
            "unit_id": unit_id,
            "temporary_password": "TenantPassword123",
        },
        headers=owner_headers,
    )
    login = client.post(
        "/api/auth/login",
        json={"email": tenant_email, "password": "TenantPassword123"},
    )
    assert login.status_code == 200, login.text
    tenant_headers = {"Authorization": f"Bearer {login.json()['access_token']}"}

    complaint = client.post(
        "/api/complaints",
        json={
            "title": title,
            "description": description,
            "category": category,
        },
        headers=tenant_headers,
    )
    assert complaint.status_code == 201, complaint.text
    return complaint.json(), tenant_headers


def test_create_list_and_link_infrastructure_groups(client: TestClient) -> None:
    """Owner creates stacks, links units (including multiple groups per unit), and deduplicates."""
    owner_headers = _register_and_login_owner(
        client, "infra.owner1@propmind.com", "+91-9876511001"
    )
    prop, block, units = _create_property_block_units(
        client,
        owner_headers,
        property_name="Lotus Residency",
        unit_numbers=("A-101", "A-201", "A-301"),
    )

    # Create DRAINAGE_STACK scoped to block
    g1_res = client.post(
        f"/api/owner/properties/{prop['id']}/infrastructure",
        json={
            "name": "Stack D-1",
            "group_type": "DRAINAGE_STACK",
            "block_id": block["id"],
            "notes": "Master bathroom vertical drainage line",
        },
        headers=owner_headers,
    )
    assert g1_res.status_code == 201, g1_res.text
    g1 = g1_res.json()
    assert g1["name"] == "Stack D-1"
    assert g1["group_type"] == "DRAINAGE_STACK"
    assert g1["block_name"] == "Tower A"
    assert g1["unit_ids"] == []

    # Create second group (WATER_RISER, no block)
    g2_res = client.post(
        f"/api/owner/properties/{prop['id']}/infrastructure",
        json={
            "name": "Riser W-1",
            "group_type": "WATER_RISER",
        },
        headers=owner_headers,
    )
    assert g2_res.status_code == 201, g2_res.text
    g2 = g2_res.json()

    # Duplicate name (case-insensitive) -> 409
    dup = client.post(
        f"/api/owner/properties/{prop['id']}/infrastructure",
        json={"name": "stack d-1", "group_type": "OTHER"},
        headers=owner_headers,
    )
    assert dup.status_code == 409

    # Link units A-101 and A-201 (with duplicates in payload -> deduplicated)
    u1, u2, u3 = units
    link_res = client.put(
        f"/api/owner/properties/{prop['id']}/infrastructure/{g1['id']}/units",
        json={"unit_ids": [u1["id"], u2["id"], u1["id"]]},
        headers=owner_headers,
    )
    assert link_res.status_code == 200, link_res.text
    assert set(link_res.json()["unit_ids"]) == {u1["id"], u2["id"]}

    # Unit A-101 can ALSO belong to Riser W-1 (multiple groups per unit)
    link_g2 = client.put(
        f"/api/owner/properties/{prop['id']}/infrastructure/{g2['id']}/units",
        json={"unit_ids": [u1["id"], u3["id"]]},
        headers=owner_headers,
    )
    assert link_g2.status_code == 200, link_g2.text
    assert set(link_g2.json()["unit_ids"]) == {u1["id"], u3["id"]}

    # List returns both groups with their linked unit_ids
    list_res = client.get(
        f"/api/owner/properties/{prop['id']}/infrastructure",
        headers=owner_headers,
    )
    assert list_res.status_code == 200
    assert [g["name"] for g in list_res.json()] == ["Riser W-1", "Stack D-1"]

    # Reject extra/blank fields
    assert (
        client.post(
            f"/api/owner/properties/{prop['id']}/infrastructure",
            json={"name": "   ", "group_type": "DRAINAGE_STACK"},
            headers=owner_headers,
        ).status_code
        == 422
    )
    assert (
        client.post(
            f"/api/owner/properties/{prop['id']}/infrastructure",
            json={
                "name": "Bad Group",
                "group_type": "DRAINAGE_STACK",
                "property_id": str(uuid.uuid4()),
            },
            headers=owner_headers,
        ).status_code
        == 422
    )


def test_cross_property_and_duplicate_links_rejected(
    client: TestClient,
    db_session: Session,
) -> None:
    """Reject cross-property unit/block/group links at both API and PostgreSQL constraint layers."""
    owner_headers = _register_and_login_owner(
        client, "infra.owner.cross@propmind.com", "+91-9876511002"
    )
    prop_a, block_a, units_a = _create_property_block_units(
        client, owner_headers, property_name="Alpha Towers", unit_numbers=("A-101",)
    )
    _prop_b, block_b, units_b = _create_property_block_units(
        client, owner_headers, property_name="Beta Towers", unit_numbers=("B-101",)
    )

    # Creating group in prop_a with block_b -> 404
    bad_block = client.post(
        f"/api/owner/properties/{prop_a['id']}/infrastructure",
        json={
            "name": "Wrong Block Stack",
            "group_type": "DRAINAGE_STACK",
            "block_id": block_b["id"],
        },
        headers=owner_headers,
    )
    assert bad_block.status_code == 404

    group_a = client.post(
        f"/api/owner/properties/{prop_a['id']}/infrastructure",
        json={
            "name": "Alpha Stack 1",
            "group_type": "DRAINAGE_STACK",
            "block_id": block_a["id"],
        },
        headers=owner_headers,
    ).json()

    # Linking unit from prop_b to group in prop_a -> 404
    bad_unit_link = client.put(
        f"/api/owner/properties/{prop_a['id']}/infrastructure/{group_a['id']}/units",
        json={"unit_ids": [units_b[0]["id"]]},
        headers=owner_headers,
    )
    assert bad_unit_link.status_code == 404

    # DB-level composite FK rejects cross-property UnitInfrastructureLink
    db_bad_link = UnitInfrastructureLink(
        property_id=uuid.UUID(prop_a["id"]),
        unit_id=uuid.UUID(units_b[0]["id"]),  # WRONG property!
        group_id=uuid.UUID(group_a["id"]),
    )
    db_session.add(db_bad_link)
    with pytest.raises(IntegrityError):
        db_session.flush()
    db_session.rollback()

    # DB-level unique constraint rejects duplicate (unit_id, group_id)
    link_1 = UnitInfrastructureLink(
        property_id=uuid.UUID(prop_a["id"]),
        unit_id=uuid.UUID(units_a[0]["id"]),
        group_id=uuid.UUID(group_a["id"]),
    )
    link_2 = UnitInfrastructureLink(
        property_id=uuid.UUID(prop_a["id"]),
        unit_id=uuid.UUID(units_a[0]["id"]),
        group_id=uuid.UUID(group_a["id"]),
    )
    db_session.add(link_1)
    db_session.flush()
    db_session.add(link_2)
    with pytest.raises(IntegrityError):
        db_session.flush()
    db_session.rollback()


def test_delete_group_preserves_units_complaints_and_clusters(
    client: TestClient,
    db_session: Session,
) -> None:
    """Deleting an infrastructure group cascades links only; units, complaints, and clusters remain."""
    owner_headers = _register_and_login_owner(
        client, "infra.owner.del@propmind.com", "+91-9876511003"
    )
    prop, block, units = _create_property_block_units(
        client, owner_headers, property_name="Green Park", unit_numbers=("G-101",)
    )
    unit_id = units[0]["id"]

    complaint_json, _ = _onboard_tenant_and_create_complaint(
        client,
        owner_headers,
        unit_id=unit_id,
        tenant_email="infra.del.tenant@propmind.com",
        title="Slow bathroom drain",
        description="Water drains very slowly in the bathroom.",
        category="DRAINAGE",
    )

    # Verify additive Complaint Phase 1 defaults
    complaint_row = db_session.execute(
        select(Complaint).where(Complaint.id == uuid.UUID(complaint_json["id"]))
    ).scalar_one()
    assert complaint_row.original_language is None
    assert complaint_row.normalized_title is None
    assert complaint_row.normalized_description is None
    assert complaint_row.normalized_symptoms is None
    assert complaint_row.normalization_status == ComplaintNormalizationStatus.PENDING
    assert complaint_row.is_demo_data is False

    group = client.post(
        f"/api/owner/properties/{prop['id']}/infrastructure",
        json={
            "name": "Stack D-Temp",
            "group_type": "DRAINAGE_STACK",
            "block_id": block["id"],
        },
        headers=owner_headers,
    ).json()
    client.put(
        f"/api/owner/properties/{prop['id']}/infrastructure/{group['id']}/units",
        json={"unit_ids": [unit_id]},
        headers=owner_headers,
    )

    now = datetime.now(UTC)
    cluster = RecurringIssueCluster(
        property_id=uuid.UUID(prop["id"]),
        block_id=uuid.UUID(block["id"]),
        infrastructure_group_id=uuid.UUID(group["id"]),
        category=ComplaintCategory.DRAINAGE,
        cluster_key="drainage-stack-d-temp-2026-12",
        title="Possible shared drainage slowdown",
        common_symptoms=["slow_drainage"],
        grouping_reasons=["Linked to Stack D-Temp"],
        first_complaint_at=now - timedelta(days=1),
        last_complaint_at=now,
    )
    db_session.add(cluster)
    db_session.commit()

    del_res = client.delete(
        f"/api/owner/properties/{prop['id']}/infrastructure/{group['id']}",
        headers=owner_headers,
    )
    assert del_res.status_code == 204

    db_session.expire_all()
    assert (
        db_session.execute(
            select(InfrastructureGroup).where(InfrastructureGroup.id == uuid.UUID(group["id"]))
        ).scalar_one_or_none()
        is None
    )
    assert (
        db_session.execute(
            select(ApartmentUnit).where(ApartmentUnit.id == uuid.UUID(unit_id))
        ).scalar_one_or_none()
        is not None
    )
    assert (
        db_session.execute(
            select(Complaint).where(Complaint.id == uuid.UUID(complaint_json["id"]))
        ).scalar_one_or_none()
        is not None
    )
    persisted_cluster = db_session.execute(
        select(RecurringIssueCluster).where(RecurringIssueCluster.id == cluster.id)
    ).scalar_one()
    assert persisted_cluster.infrastructure_group_id is None
    assert persisted_cluster.verification_status == ClusterVerificationStatus.POSSIBLE_SHARED_ISSUE


def test_recurring_issue_cluster_constraints_and_isolation(
    client: TestClient,
    db_session: Session,
) -> None:
    """Verify cluster defaults, cross-property link rejection, and time-range constraint."""
    owner_headers = _register_and_login_owner(
        client, "infra.owner.cluster@propmind.com", "+91-9876511004"
    )
    prop_a, _, units_a = _create_property_block_units(
        client, owner_headers, property_name="Cluster Prop A", unit_numbers=("C-101",)
    )
    _prop_b, _, units_b = _create_property_block_units(
        client, owner_headers, property_name="Cluster Prop B", unit_numbers=("C-201",)
    )
    c_a, _ = _onboard_tenant_and_create_complaint(
        client,
        owner_headers,
        unit_id=units_a[0]["id"],
        tenant_email="cluster.ta@propmind.com",
        title="Drain backflow",
        description="Water backing up from bathroom floor drain.",
    )
    c_b, _ = _onboard_tenant_and_create_complaint(
        client,
        owner_headers,
        unit_id=units_b[0]["id"],
        tenant_email="cluster.tb@propmind.com",
        title="Drain smell",
        description="Strong sewage smell from drain pipe.",
    )

    now = datetime.now(UTC)
    cluster_a = RecurringIssueCluster(
        property_id=uuid.UUID(prop_a["id"]),
        category=ComplaintCategory.DRAINAGE,
        cluster_key="prop-a-bathroom-drain-w1",
        title="Possible shared bathroom drainage issue",
        common_symptoms=["backflow"],
        grouping_reasons=["Same property and drainage category"],
        first_complaint_at=now - timedelta(days=2),
        last_complaint_at=now,
    )
    db_session.add(cluster_a)
    db_session.flush()

    assert cluster_a.verification_status == ClusterVerificationStatus.POSSIBLE_SHARED_ISSUE
    assert cluster_a.is_demo_data is False
    assert not hasattr(cluster_a, "confidence")
    assert not hasattr(cluster_a, "confidence_score")

    # Valid same-property link succeeds
    valid_link = RecurringIssueClusterComplaint(
        cluster_id=cluster_a.id,
        complaint_id=uuid.UUID(c_a["id"]),
        property_id=uuid.UUID(prop_a["id"]),
    )
    db_session.add(valid_link)
    db_session.flush()

    # Cross-property complaint link -> IntegrityError
    bad_link = RecurringIssueClusterComplaint(
        cluster_id=cluster_a.id,
        complaint_id=uuid.UUID(c_b["id"]),  # Belongs to prop_b!
        property_id=uuid.UUID(prop_a["id"]),
    )
    db_session.add(bad_link)
    with pytest.raises(IntegrityError):
        db_session.flush()
    db_session.rollback()

    # Invalid time range (last < first) -> IntegrityError
    bad_time_cluster = RecurringIssueCluster(
        property_id=uuid.UUID(prop_a["id"]),
        category=ComplaintCategory.PLUMBING,
        cluster_key="bad-time-range",
        title="Invalid range",
        first_complaint_at=now,
        last_complaint_at=now - timedelta(hours=1),
    )
    db_session.add(bad_time_cluster)
    with pytest.raises(IntegrityError):
        db_session.flush()
    db_session.rollback()


def test_infrastructure_rbac_and_owner_isolation(client: TestClient) -> None:
    """Enforce 401 unauthenticated, 403 TENANT, and 404 cross-owner isolation."""
    owner_a = _register_and_login_owner(
        client, "infra.rbac.a@propmind.com", "+91-9876511005"
    )
    owner_b = _register_and_login_owner(
        client, "infra.rbac.b@propmind.com", "+91-9876511006"
    )
    prop_a, _, units_a = _create_property_block_units(
        client, owner_a, property_name="Owner A Prop", unit_numbers=("OA-101",)
    )
    _, tenant_headers = _onboard_tenant_and_create_complaint(
        client,
        owner_a,
        unit_id=units_a[0]["id"],
        tenant_email="infra.rbac.tenant@propmind.com",
        title="Test complaint",
        description="Tenant for RBAC check.",
    )

    group_a = client.post(
        f"/api/owner/properties/{prop_a['id']}/infrastructure",
        json={"name": "OA Stack", "group_type": "DRAINAGE_STACK"},
        headers=owner_a,
    ).json()

    # Unauthenticated -> 401
    assert client.get(f"/api/owner/properties/{prop_a['id']}/infrastructure").status_code == 401
    assert (
        client.post(
            f"/api/owner/properties/{prop_a['id']}/infrastructure",
            json={"name": "X", "group_type": "OTHER"},
        ).status_code
        == 401
    )
    assert (
        client.put(
            f"/api/owner/properties/{prop_a['id']}/infrastructure/{group_a['id']}/units",
            json={"unit_ids": []},
        ).status_code
        == 401
    )
    assert (
        client.delete(
            f"/api/owner/properties/{prop_a['id']}/infrastructure/{group_a['id']}"
        ).status_code
        == 401
    )

    # TENANT -> 403
    assert (
        client.get(
            f"/api/owner/properties/{prop_a['id']}/infrastructure",
            headers=tenant_headers,
        ).status_code
        == 403
    )
    assert (
        client.post(
            f"/api/owner/properties/{prop_a['id']}/infrastructure",
            json={"name": "X", "group_type": "OTHER"},
            headers=tenant_headers,
        ).status_code
        == 403
    )

    # Owner B -> 404 on Owner A's property & group
    assert (
        client.get(
            f"/api/owner/properties/{prop_a['id']}/infrastructure",
            headers=owner_b,
        ).status_code
        == 404
    )
    assert (
        client.post(
            f"/api/owner/properties/{prop_a['id']}/infrastructure",
            json={"name": "Hijack", "group_type": "OTHER"},
            headers=owner_b,
        ).status_code
        == 404
    )
    assert (
        client.put(
            f"/api/owner/properties/{prop_a['id']}/infrastructure/{group_a['id']}/units",
            json={"unit_ids": [units_a[0]["id"]]},
            headers=owner_b,
        ).status_code
        == 404
    )
    assert (
        client.delete(
            f"/api/owner/properties/{prop_a['id']}/infrastructure/{group_a['id']}",
            headers=owner_b,
        ).status_code
        == 404
    )
