"""Phase 2 tests: Multilingual complaint normalization & recurring issue detection."""

import json
import uuid
from datetime import UTC, datetime, timedelta
from unittest.mock import AsyncMock, patch

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.main import app
from app.models.complaint import (
    Complaint,
    ComplaintCategory,
    ComplaintNormalizationStatus,
)
from app.models.issue_cluster import (
    RecurringIssueCluster,
)
from app.routers.insights import get_complaint_normalizer_provider
from app.services.ai_provider import (
    AIMalformedOutputError,
    AITimeoutError,
)
from app.services.complaint_normalizer import (
    DisabledComplaintNormalizerProvider,
    GeminiComplaintNormalizerProvider,
    NormalizedComplaintResult,
)


class _MappingFakeNormalizer:
    """Deterministic fake normalizer keyed by complaint title."""

    def __init__(
        self,
        mapping: dict[str, NormalizedComplaintResult | Exception],
    ) -> None:
        self._mapping = mapping
        self.calls: list[str] = []

    async def normalize_complaint(
        self,
        *,
        title: str,
        description: str,
        category: ComplaintCategory,
        language_hint: str | None,
    ) -> NormalizedComplaintResult:
        self.calls.append(title)
        outcome = self._mapping.get(title)
        if outcome is None:
            raise AIMalformedOutputError(f"Unexpected test complaint: {title}")
        if isinstance(outcome, Exception):
            raise outcome
        return outcome


def _register_owner(client: TestClient, email: str, phone: str) -> dict[str, str]:
    reg = client.post(
        "/api/auth/register",
        json={
            "full_name": "Insights Owner",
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


def _setup_property_and_units(
    client: TestClient,
    owner_headers: dict[str, str],
    *,
    property_name: str,
    unit_specs: list[tuple[str, int]],
) -> tuple[dict[str, object], dict[str, object], list[dict[str, object]]]:
    prop = client.post(
        "/api/properties",
        json={
            "property_name": property_name,
            "property_type": "RESIDENTIAL_COMPLEX",
            "address": "100 Intelligence Rd",
            "city": "Bengaluru",
            "state": "Karnataka",
            "postal_code": "560001",
            "total_floors": 8,
        },
        headers=owner_headers,
    ).json()
    block = client.post(
        f"/api/properties/{prop['id']}/blocks",
        json={"block_name": "Tower A", "total_floors": 8},
        headers=owner_headers,
    ).json()
    units: list[dict[str, object]] = []
    for unit_number, floor_number in unit_specs:
        unit = client.post(
            f"/api/properties/{prop['id']}/units",
            json={
                "block_id": block["id"],
                "unit_number": unit_number,
                "floor_number": floor_number,
                "bedrooms": 2,
                "bathrooms": 2,
                "area_sqft": 1200,
            },
            headers=owner_headers,
        ).json()
        units.append(unit)
    return prop, block, units


def _onboard_tenant(
    client: TestClient,
    owner_headers: dict[str, str],
    *,
    unit_id: str,
    email: str,
    language: str = "en",
) -> dict[str, str]:
    client.post(
        "/api/tenants",
        json={
            "full_name": f"Resident {email}",
            "email": email,
            "preferred_language": language,
            "unit_id": unit_id,
            "temporary_password": "TenantPassword123",
        },
        headers=owner_headers,
    )
    login = client.post(
        "/api/auth/login",
        json={"email": email, "password": "TenantPassword123"},
    )
    assert login.status_code == 200, login.text
    return {"Authorization": f"Bearer {login.json()['access_token']}"}


def _file_complaint(
    client: TestClient,
    tenant_headers: dict[str, str],
    *,
    title: str,
    description: str,
    category: str,
    language: str = "en",
) -> dict[str, object]:
    res = client.post(
        "/api/complaints",
        json={
            "title": title,
            "description": description,
            "category": category,
            "preferred_language": language,
        },
        headers=tenant_headers,
    )
    assert res.status_code == 201, res.text
    return res.json()


def test_multilingual_tamil_english_telugu_hindi_malayalam_grouping(
    client: TestClient,
    db_session: Session,
) -> None:
    """1, 2, 3, 4 & 10: Normalize Tamil, English, Telugu, Hindi, Malayalam and group without assuming stack."""
    owner_headers = _register_owner(client, "ins.multi@propmind.com", "+91-9876522001")
    prop, _, units = _setup_property_and_units(
        client,
        owner_headers,
        property_name="Multilingual Residency",
        unit_specs=[
            ("A-201", 2),
            ("A-301", 3),
            ("A-401", 4),
            ("A-501", 5),
            ("A-601", 6),
        ],
    )

    samples = [
        (
            "ta",
            "குளியலறை வடிகால் அடைப்பு",
            "குளியலறை வடிகாலில் தண்ணீர் மெதுவாக செல்கிறது மற்றும் துர்நாற்றம் வீசுகிறது.",
            "DRAINAGE",
            NormalizedComplaintResult(
                original_language="ta",
                normalized_title="Bathroom drain blockage",
                normalized_description="Water drains slowly in the bathroom drain with foul odor.",
                area="bathroom",
                component="drain",
                issue_type="slow_drainage",
                symptoms=("slow_drainage", "foul_odor"),
            ),
        ),
        (
            "en",
            "Bathroom drain backing up",
            "Dirty water is backing up from the bathroom floor drain.",
            "PLUMBING",  # Tests PLUMBING <-> DRAINAGE compatibility
            NormalizedComplaintResult(
                original_language="en",
                normalized_title="Bathroom drain backing up",
                normalized_description="Dirty water is backing up from the bathroom floor drain.",
                area="bathroom",
                component="floor_drain",
                issue_type="sewage_backflow",
                symptoms=("sewage_backflow",),
            ),
        ),
        (
            "te",
            "బాత్రూమ్ డ్రైన్ జామ్",
            "బాత్రూమ్ డ్రైన్ నుండి నీరు తిరిగి వస్తోంది.",
            "DRAINAGE",
            NormalizedComplaintResult(
                original_language="te",
                normalized_title="Bathroom drain blocked",
                normalized_description="Water is backing up from the bathroom drain.",
                area="bathroom",
                component="drain",
                issue_type="drain_blockage",
                symptoms=("drain_blockage", "sewage_backflow"),
            ),
        ),
        (
            "hi",
            "बाथरूम की नाली जाम है",
            "बाथरूम नाली से गंदा पानी धीरे-धीरे निकल रहा है।",
            "DRAINAGE",
            NormalizedComplaintResult(
                original_language="hi",
                normalized_title="Bathroom drain clogged",
                normalized_description="Dirty water drains slowly from the bathroom drain.",
                area="bathroom",
                component="drain",
                issue_type="slow_drainage",
                symptoms=("slow_drainage",),
            ),
        ),
        (
            "ml",
            "കുളിമുറി ഓട അടഞ്ഞു",
            "കുളിമുറി ഡ്രെയിനിൽ വെള്ളം കെട്ടിക്കിടക്കുന്നു.",
            "DRAINAGE",
            NormalizedComplaintResult(
                original_language="ml",
                normalized_title="Bathroom drain blocked",
                normalized_description="Water is stagnating in the bathroom drain.",
                area="bathroom",
                component="drain",
                issue_type="drain_blockage",
                symptoms=("drain_blockage",),
            ),
        ),
    ]

    mapping: dict[str, NormalizedComplaintResult | Exception] = {}
    original_titles: dict[str, str] = {}
    for idx, (lang, title, desc, cat, norm) in enumerate(samples):
        th = _onboard_tenant(
            client,
            owner_headers,
            unit_id=units[idx]["id"],
            email=f"multi.t{idx}@propmind.com",
            language=lang,
        )
        c = _file_complaint(client, th, title=title, description=desc, category=cat, language=lang)
        original_titles[c["id"]] = title
        mapping[title] = norm

    fake = _MappingFakeNormalizer(mapping)
    app.dependency_overrides[get_complaint_normalizer_provider] = lambda: fake
    try:
        detect_res = client.post(
            "/api/owner/insights/detect",
            json={"property_id": prop["id"], "window_days": 30},
            headers=owner_headers,
        )
    finally:
        app.dependency_overrides.pop(get_complaint_normalizer_provider, None)

    assert detect_res.status_code == 200, detect_res.text
    summary = detect_res.json()
    assert summary["complaints_evaluated"] == 5
    assert summary["normalized_count"] == 5
    assert summary["clusters_created"] == 1
    assert summary["clusters_updated"] == 0

    cluster_id = summary["cluster_ids"][0]
    detail_res = client.get(
        f"/api/owner/insights/clusters/{cluster_id}",
        headers=owner_headers,
    )
    assert detail_res.status_code == 200, detail_res.text
    detail = detail_res.json()

    assert detail["verification_status"] == "POSSIBLE_SHARED_ISSUE"
    assert detail["infrastructure_group_id"] is None
    assert detail["infrastructure_connection_verified"] is False
    assert any("unverified" in r.lower() for r in detail["grouping_reasons"])
    assert any("languages" in r.lower() for r in detail["grouping_reasons"])
    assert set(detail["affected_unit_numbers"]) == {"A-201", "A-301", "A-401", "A-501", "A-601"}
    assert detail["affected_floors"] == [2, 3, 4, 5, 6]
    assert "confidence" not in detail
    assert "confidence_score" not in detail

    # Original complaint texts MUST remain preserved verbatim
    for c_ev in detail["complaints"]:
        assert c_ev["title"] == original_titles[c_ev["id"]]
        assert c_ev["normalization_status"] == "NORMALIZED"
        assert c_ev["normalized_title"] is not None

    # Double-check DB flag
    row = db_session.execute(
        select(RecurringIssueCluster).where(RecurringIssueCluster.id == uuid.UUID(cluster_id))
    ).scalar_one()
    assert row.is_demo_data is False


def test_negative_cases_kitchen_tap_vs_bathroom_drain_and_electrical(
    client: TestClient,
) -> None:
    """5 & 6: Kitchen tap leak, bathroom drain blockage, and electrical trip must NOT group."""
    owner_headers = _register_owner(client, "ins.neg@propmind.com", "+91-9876522002")
    prop, _, units = _setup_property_and_units(
        client,
        owner_headers,
        property_name="Negative Case Towers",
        unit_specs=[("N-101", 1), ("N-201", 2), ("N-301", 3)],
    )
    t1 = _onboard_tenant(client, owner_headers, unit_id=units[0]["id"], email="neg.t1@propmind.com")
    t2 = _onboard_tenant(client, owner_headers, unit_id=units[1]["id"], email="neg.t2@propmind.com")
    t3 = _onboard_tenant(client, owner_headers, unit_id=units[2]["id"], email="neg.t3@propmind.com")

    c1 = _file_complaint(
        client, t1,
        title="Kitchen tap water leak",
        description="Water dripping from kitchen tap faucet.",
        category="PLUMBING",
    )
    c2 = _file_complaint(
        client, t2,
        title="Bathroom drain water block",
        description="Water blocked in bathroom floor drain.",
        category="DRAINAGE",
    )
    c3 = _file_complaint(
        client, t3,
        title="MCB power tripping",
        description="Main switchboard trips whenever water heater runs.",
        category="ELECTRICAL",
    )

    fake = _MappingFakeNormalizer(
        {
            c1["title"]: NormalizedComplaintResult(
                original_language="en",
                normalized_title="Kitchen tap leak",
                normalized_description="Water dripping from kitchen tap.",
                area="kitchen",
                component="tap",
                issue_type="tap_leak",
                symptoms=("tap_leak",),
            ),
            c2["title"]: NormalizedComplaintResult(
                original_language="en",
                normalized_title="Bathroom drain blockage",
                normalized_description="Water blocked in bathroom drain.",
                area="bathroom",
                component="drain",
                issue_type="drain_blockage",
                symptoms=("drain_blockage",),
            ),
            c3["title"]: NormalizedComplaintResult(
                original_language="en",
                normalized_title="Switchboard power trip",
                normalized_description="MCB trips when heater runs.",
                area="bathroom",
                component="switchboard",
                issue_type="power_trip",
                symptoms=("power_trip",),
            ),
        }
    )
    app.dependency_overrides[get_complaint_normalizer_provider] = lambda: fake
    try:
        res = client.post(
            "/api/owner/insights/detect",
            json={"property_id": prop["id"]},
            headers=owner_headers,
        )
    finally:
        app.dependency_overrides.pop(get_complaint_normalizer_provider, None)

    assert res.status_code == 200
    assert res.json()["clusters_created"] == 0
    assert res.json()["cluster_ids"] == []


def test_same_apartment_and_outside_window_do_not_cluster(
    client: TestClient,
    db_session: Session,
) -> None:
    """7 & 8: Multiple complaints in same flat or outside 30-day window must NOT create a cluster."""
    owner_headers = _register_owner(client, "ins.win@propmind.com", "+91-9876522003")
    prop, _, units = _setup_property_and_units(
        client,
        owner_headers,
        property_name="Window Check Towers",
        unit_specs=[("W-101", 1), ("W-201", 2)],
    )
    t1 = _onboard_tenant(client, owner_headers, unit_id=units[0]["id"], email="win.t1@propmind.com")
    t2 = _onboard_tenant(client, owner_headers, unit_id=units[1]["id"], email="win.t2@propmind.com")

    # Two complaints from the SAME apartment (W-101)
    c1 = _file_complaint(client, t1, title="First drain block", description="Bathroom drain blocked.", category="DRAINAGE")
    c2 = _file_complaint(client, t1, title="Second drain block", description="Bathroom drain still blocked.", category="DRAINAGE")
    # One complaint from W-201, aged 45 days ago (outside default 30-day window)
    c3 = _file_complaint(client, t2, title="Old drain block", description="Bathroom drain was blocked.", category="DRAINAGE")
    old_row = db_session.execute(
        select(Complaint).where(Complaint.id == uuid.UUID(c3["id"]))
    ).scalar_one()
    old_row.created_at = datetime.now(UTC) - timedelta(days=45)
    db_session.commit()

    norm = NormalizedComplaintResult(
        original_language="en",
        normalized_title="Bathroom drain blockage",
        normalized_description="Bathroom drain is blocked.",
        area="bathroom",
        component="drain",
        issue_type="drain_blockage",
        symptoms=("drain_blockage",),
    )
    fake = _MappingFakeNormalizer({c1["title"]: norm, c2["title"]: norm, c3["title"]: norm})
    app.dependency_overrides[get_complaint_normalizer_provider] = lambda: fake
    try:
        res = client.post(
            "/api/owner/insights/detect",
            json={"property_id": prop["id"], "window_days": 30},
            headers=owner_headers,
        )
    finally:
        app.dependency_overrides.pop(get_complaint_normalizer_provider, None)

    assert res.status_code == 200
    assert res.json()["complaints_evaluated"] == 2
    assert res.json()["clusters_created"] == 0


def test_explicit_topology_idempotency_and_preserve_owner_verification(
    client: TestClient,
) -> None:
    """9 & 11: Explicit stack strengthens evidence; reruns are idempotent and preserve owner verification."""
    owner_headers = _register_owner(client, "ins.topo@propmind.com", "+91-9876522004")
    prop, block, units = _setup_property_and_units(
        client,
        owner_headers,
        property_name="Topology Residency",
        unit_specs=[("T-201", 2), ("T-301", 3), ("T-401", 4)],
    )
    # Create explicit Drainage Stack D-1 linking T-201, T-301, T-401
    stack = client.post(
        f"/api/owner/properties/{prop['id']}/infrastructure",
        json={"name": "Stack D-1", "group_type": "DRAINAGE_STACK", "block_id": block["id"]},
        headers=owner_headers,
    ).json()
    client.put(
        f"/api/owner/properties/{prop['id']}/infrastructure/{stack['id']}/units",
        json={"unit_ids": [u["id"] for u in units]},
        headers=owner_headers,
    )

    t1 = _onboard_tenant(client, owner_headers, unit_id=units[0]["id"], email="topo.t1@propmind.com")
    t2 = _onboard_tenant(client, owner_headers, unit_id=units[1]["id"], email="topo.t2@propmind.com")
    t3 = _onboard_tenant(client, owner_headers, unit_id=units[2]["id"], email="topo.t3@propmind.com")

    c1 = _file_complaint(client, t1, title="Slow bath drain 1", description="Water drains slowly in bathroom.", category="DRAINAGE")
    c2 = _file_complaint(client, t2, title="Slow bath drain 2", description="Water drains slowly in bathroom.", category="DRAINAGE")

    norm = NormalizedComplaintResult(
        original_language="en",
        normalized_title="Bathroom slow drainage",
        normalized_description="Water drains slowly in the bathroom.",
        area="bathroom",
        component="drain",
        issue_type="slow_drainage",
        symptoms=("slow_drainage",),
    )
    fake = _MappingFakeNormalizer(
        {c1["title"]: norm, c2["title"]: norm, "Slow bath drain 3": norm}
    )
    app.dependency_overrides[get_complaint_normalizer_provider] = lambda: fake
    try:
        r1 = client.post(
            "/api/owner/insights/detect",
            json={"property_id": prop["id"]},
            headers=owner_headers,
        )
        assert r1.status_code == 200
        assert r1.json()["clusters_created"] == 1
        cid = r1.json()["cluster_ids"][0]

        detail1 = client.get(f"/api/owner/insights/clusters/{cid}", headers=owner_headers).json()
        assert detail1["infrastructure_group_id"] == stack["id"]
        assert detail1["infrastructure_group_name"] == "Stack D-1"
        assert detail1["infrastructure_connection_verified"] is True
        assert any("Stack D-1" in reason for reason in detail1["grouping_reasons"])

        # Owner verifies cluster as CONFIRMED
        verify_res = client.patch(
            f"/api/owner/insights/clusters/{cid}/verify",
            json={"verification_status": "CONFIRMED", "owner_notes": "Plumber confirmed stack blockage."},
            headers=owner_headers,
        )
        assert verify_res.status_code == 200
        assert verify_res.json()["verification_status"] == "CONFIRMED"

        # Add a 3rd matching complaint and rerun detection
        _file_complaint(client, t3, title="Slow bath drain 3", description="Water drains slowly in bathroom.", category="DRAINAGE")
        r2 = client.post(
            "/api/owner/insights/detect",
            json={"property_id": prop["id"]},
            headers=owner_headers,
        )
        assert r2.status_code == 200
        assert r2.json()["clusters_created"] == 0
        assert r2.json()["clusters_updated"] == 1
        assert r2.json()["cluster_ids"] == [cid]

        # Owner decision MUST remain preserved after rerun
        detail2 = client.get(f"/api/owner/insights/clusters/{cid}", headers=owner_headers).json()
        assert detail2["verification_status"] == "CONFIRMED"
        assert detail2["owner_notes"] == "Plumber confirmed stack blockage."
        assert len(detail2["complaint_ids"]) == 3
    finally:
        app.dependency_overrides.pop(get_complaint_normalizer_provider, None)


def test_provider_disabled_timeout_and_malformed_degrade_gracefully(
    client: TestClient,
    db_session: Session,
) -> None:
    """13: Disabled provider, timeout, and malformed output never crash detection or lose original text."""
    owner_headers = _register_owner(client, "ins.fail@propmind.com", "+91-9876522005")
    prop, _, units = _setup_property_and_units(
        client,
        owner_headers,
        property_name="Resilience Manor",
        unit_specs=[("R-101", 1), ("R-201", 2)],
    )
    t1 = _onboard_tenant(client, owner_headers, unit_id=units[0]["id"], email="res.t1@propmind.com", language="en")
    t2 = _onboard_tenant(client, owner_headers, unit_id=units[1]["id"], email="res.t2@propmind.com", language="en")

    c1 = _file_complaint(
        client, t1,
        title="Bathroom drain blocked",
        description="Water drains slowly from the bathroom floor drain.",
        category="DRAINAGE",
        language="en",
    )
    c2 = _file_complaint(
        client, t2,
        title="Bathroom slow drain",
        description="Bathroom floor drain is blocked since morning.",
        category="DRAINAGE",
        language="en",
    )

    # A. Disabled provider -> marks SKIPPED, English fallback still works safely
    app.dependency_overrides[get_complaint_normalizer_provider] = lambda: DisabledComplaintNormalizerProvider()
    try:
        res_disabled = client.post(
            "/api/owner/insights/detect",
            json={"property_id": prop["id"]},
            headers=owner_headers,
        )
        assert res_disabled.status_code == 200
        assert res_disabled.json()["normalization_skipped_count"] == 2
        assert res_disabled.json()["clusters_created"] == 1
    finally:
        app.dependency_overrides.pop(get_complaint_normalizer_provider, None)

    # B. Timeout and malformed JSON -> mark FAILED, original text preserved
    row1 = db_session.execute(select(Complaint).where(Complaint.id == uuid.UUID(c1["id"]))).scalar_one()
    row2 = db_session.execute(select(Complaint).where(Complaint.id == uuid.UUID(c2["id"]))).scalar_one()
    row1.normalization_status = ComplaintNormalizationStatus.PENDING
    row2.normalization_status = ComplaintNormalizationStatus.PENDING
    db_session.commit()

    failing = _MappingFakeNormalizer(
        {
            c1["title"]: AITimeoutError("timed out"),
            c2["title"]: AIMalformedOutputError("bad json"),
        }
    )
    app.dependency_overrides[get_complaint_normalizer_provider] = lambda: failing
    try:
        res_fail = client.post(
            "/api/owner/insights/detect",
            json={"property_id": prop["id"]},
            headers=owner_headers,
        )
        assert res_fail.status_code == 200
        assert res_fail.json()["normalization_failed_count"] == 2
    finally:
        app.dependency_overrides.pop(get_complaint_normalizer_provider, None)

    db_session.expire_all()
    assert db_session.execute(select(Complaint).where(Complaint.id == uuid.UUID(c1["id"]))).scalar_one().title == "Bathroom drain blocked"
    assert db_session.execute(select(Complaint).where(Complaint.id == uuid.UUID(c2["id"]))).scalar_one().normalization_status == ComplaintNormalizationStatus.FAILED


def test_insights_rbac_and_cross_owner_isolation(client: TestClient) -> None:
    """12: Enforce 401 unauthenticated, 403 TENANT, and 404 cross-owner isolation."""
    owner_a = _register_owner(client, "ins.rbac.a@propmind.com", "+91-9876522006")
    owner_b = _register_owner(client, "ins.rbac.b@propmind.com", "+91-9876522007")
    prop_a, _, units_a = _setup_property_and_units(
        client, owner_a, property_name="Owner A Insights", unit_specs=[("A-1", 1), ("A-2", 2)]
    )
    t1 = _onboard_tenant(client, owner_a, unit_id=units_a[0]["id"], email="ins.rbac.t1@propmind.com")
    t2 = _onboard_tenant(client, owner_a, unit_id=units_a[1]["id"], email="ins.rbac.t2@propmind.com")
    _file_complaint(client, t1, title="Bathroom drain blocked", description="Bathroom drain is clogged.", category="DRAINAGE")
    _file_complaint(client, t2, title="Bathroom drain clogged", description="Bathroom drain is blocked.", category="DRAINAGE")

    app.dependency_overrides[get_complaint_normalizer_provider] = lambda: DisabledComplaintNormalizerProvider()
    try:
        cid = client.post(
            "/api/owner/insights/detect",
            json={"property_id": prop_a["id"]},
            headers=owner_a,
        ).json()["cluster_ids"][0]
    finally:
        app.dependency_overrides.pop(get_complaint_normalizer_provider, None)

    # Unauthenticated -> 401
    assert client.post("/api/owner/insights/detect", json={"property_id": prop_a["id"]}).status_code == 401
    assert client.get("/api/owner/insights/clusters").status_code == 401
    assert client.get(f"/api/owner/insights/clusters/{cid}").status_code == 401
    assert client.patch(f"/api/owner/insights/clusters/{cid}/verify", json={"verification_status": "CONFIRMED"}).status_code == 401

    # TENANT -> 403
    assert client.post("/api/owner/insights/detect", json={"property_id": prop_a["id"]}, headers=t1).status_code == 403
    assert client.get("/api/owner/insights/clusters", headers=t1).status_code == 403

    # Owner B -> 404 on Owner A's property & cluster
    assert client.post("/api/owner/insights/detect", json={"property_id": prop_a["id"]}, headers=owner_b).status_code == 404
    assert client.get(f"/api/owner/insights/clusters?property_id={prop_a['id']}", headers=owner_b).status_code == 404
    assert client.get(f"/api/owner/insights/clusters/{cid}", headers=owner_b).status_code == 404
    assert client.patch(f"/api/owner/insights/clusters/{cid}/verify", json={"verification_status": "DISMISSED"}, headers=owner_b).status_code == 404
    assert client.get("/api/owner/insights/clusters", headers=owner_b).json() == []


@pytest.mark.anyio
async def test_gemini_normalizer_parses_interactions_api_response() -> None:
    """Unit-test GeminiComplaintNormalizerProvider against mocked Interactions API JSON."""
    provider = GeminiComplaintNormalizerProvider(
        api_key="test-key-never-logged",
        model="gemini-3.5-flash-lite",
        timeout_seconds=10.0,
    )
    mock_payload = {
        "steps": [
            {"type": "thought", "signature": "IGNORED_SIG"},
            {
                "type": "model_output",
                "content": [
                    {
                        "type": "text",
                        "text": json.dumps(
                            {
                                "original_language": "ta",
                                "normalized_title": "Bathroom drain blockage",
                                "normalized_description": "Water is draining slowly in the bathroom.",
                                "area": "bathroom",
                                "component": "drain",
                                "issue_type": "slow_drainage",
                                "symptoms": ["slow_drainage", "foul_odor"],
                            }
                        ),
                    }
                ],
            },
        ]
    }
    with patch("httpx.AsyncClient.post", new_callable=AsyncMock) as mock_post:
        mock_post.return_value = httpx.Response(status_code=200, json=mock_payload)
        result = await provider.normalize_complaint(
            title="குளியலறை வடிகால்",
            description="தண்ணீர் மெதுவாக செல்கிறது",
            category=ComplaintCategory.DRAINAGE,
            language_hint="ta",
        )
        assert result.original_language == "ta"
        assert result.area == "bathroom"
        assert result.issue_type == "slow_drainage"
        assert result.symptoms == ("slow_drainage", "foul_odor")


def test_same_area_leak_with_shared_pipe_leak_symptom_clusters_across_units(
    client: TestClient,
) -> None:
    """Regression for live positive-case bug: sink_leak + pipe_leak sharing symptom 'pipe_leak' in kitchen must cluster."""
    owner_headers = _register_owner(client, "ins.livefix@propmind.com", "+91-9876522099")
    prop, _, units = _setup_property_and_units(
        client,
        owner_headers,
        property_name="Live Fix Residency",
        unit_specs=[("A-101", 1), ("A-102", 1)],
    )
    t1 = _onboard_tenant(client, owner_headers, unit_id=units[0]["id"], email="livefix.t1@propmind.com")
    t2 = _onboard_tenant(client, owner_headers, unit_id=units[1]["id"], email="livefix.t2@propmind.com")

    c1 = _file_complaint(
        client,
        t1,
        title="Water leakage near kitchen",
        description="Water is leaking continuously near the kitchen sink. Please arrange a repair.",
        category="PLUMBING",
    )
    c2 = _file_complaint(
        client,
        t2,
        title="Clogged and standing water in kitchen sink",
        description="The kitchen sink basin is filled with standing water and food debris floating around the drain opening.",
        category="DRAINAGE",
    )
    c3 = _file_complaint(
        client,
        t2,
        title="Water leakage in kitchen",
        description="water leaking in kitchen",
        category="PLUMBING",
    )

    fake = _MappingFakeNormalizer(
        {
            c1["title"]: NormalizedComplaintResult(
                original_language="en",
                normalized_title="Water leakage near kitchen sink",
                normalized_description="Water is leaking continuously near the kitchen sink.",
                area="kitchen",
                component="sink",
                issue_type="sink_leak",
                symptoms=("pipe_leak",),
            ),
            c2["title"]: NormalizedComplaintResult(
                original_language="en",
                normalized_title="Clogged kitchen sink with standing water",
                normalized_description="The kitchen sink basin is filled with standing water.",
                area="kitchen",
                component="sink",
                issue_type="drain_blockage",
                symptoms=("slow_drainage",),
            ),
            c3["title"]: NormalizedComplaintResult(
                original_language="en",
                normalized_title="Water leakage in kitchen",
                normalized_description="Water is leaking in the kitchen.",
                area="kitchen",
                component="pipe",
                issue_type="pipe_leak",
                symptoms=("pipe_leak",),
            ),
        }
    )
    app.dependency_overrides[get_complaint_normalizer_provider] = lambda: fake
    try:
        r1 = client.post(
            "/api/owner/insights/detect",
            json={"property_id": prop["id"], "window_days": 30},
            headers=owner_headers,
        )
        assert r1.status_code == 200, r1.text
        assert r1.json()["complaints_evaluated"] == 3
        assert r1.json()["clusters_created"] == 1

        cid = r1.json()["cluster_ids"][0]
        detail = client.get(f"/api/owner/insights/clusters/{cid}", headers=owner_headers).json()
        assert detail["verification_status"] == "POSSIBLE_SHARED_ISSUE"
        assert detail["infrastructure_connection_verified"] is False
        assert set(detail["affected_unit_numbers"]) == {"A-101", "A-102"}
        assert set(detail["complaint_ids"]) == {c1["id"], c3["id"]}
        assert c2["id"] not in detail["complaint_ids"]

        # Repeated detection is idempotent (no duplicate cluster)
        r2 = client.post(
            "/api/owner/insights/detect",
            json={"property_id": prop["id"], "window_days": 30},
            headers=owner_headers,
        )
        assert r2.status_code == 200
        assert r2.json()["clusters_created"] == 0
        assert r2.json()["clusters_updated"] == 1
        assert r2.json()["cluster_ids"] == [cid]
    finally:
        app.dependency_overrides.pop(get_complaint_normalizer_provider, None)


def test_resolved_and_closed_complaints_excluded_and_clusters_auto_resolve_and_reopen(
    client: TestClient,
    db_session: Session,
) -> None:
    """Resolved/closed complaints do not form clusters; active clusters auto-resolve and reopen cleanly."""
    owner_headers = _register_owner(client, "ins.res@propmind.com", "+91-9876522111")
    prop, _, units = _setup_property_and_units(
        client,
        owner_headers,
        property_name="Resolution Lifecycle Towers",
        unit_specs=[("L-101", 1), ("L-201", 2), ("L-301", 3)],
    )
    t1 = _onboard_tenant(client, owner_headers, unit_id=units[0]["id"], email="reslc.t1@propmind.com")
    t2 = _onboard_tenant(client, owner_headers, unit_id=units[1]["id"], email="reslc.t2@propmind.com")
    t3 = _onboard_tenant(client, owner_headers, unit_id=units[2]["id"], email="reslc.t3@propmind.com")

    c1 = _file_complaint(client, t1, title="Bathroom drain blocked", description="Bathroom drain blocked.", category="DRAINAGE")
    c2 = _file_complaint(client, t2, title="Bathroom drain clogged", description="Bathroom drain clogged.", category="DRAINAGE")
    c3 = _file_complaint(client, t3, title="Bathroom drain choked", description="Bathroom drain choked.", category="DRAINAGE")

    # Mark all 3 complaints RESOLVED
    for c in (c1, c2, c3):
        assert client.patch(f"/api/owner/complaints/{c['id']}/status", json={"status": "ACKNOWLEDGED"}, headers=owner_headers).status_code == 200
        assert client.patch(f"/api/owner/complaints/{c['id']}/status", json={"status": "RESOLVED"}, headers=owner_headers).status_code == 200

    app.dependency_overrides[get_complaint_normalizer_provider] = lambda: DisabledComplaintNormalizerProvider()
    try:
        # 1) 3 resolved complaints -> NO cluster created
        r0 = client.post(
            "/api/owner/insights/detect",
            json={"property_id": prop["id"]},
            headers=owner_headers,
        )
        assert r0.status_code == 200
        assert r0.json()["complaints_evaluated"] == 0
        assert r0.json()["clusters_created"] == 0

        # 2) New active complaints in 2 units -> cluster created as POSSIBLE_SHARED_ISSUE
        c4 = _file_complaint(client, t1, title="Bathroom drain blocked again", description="Bathroom drain blocked.", category="DRAINAGE")
        c5 = _file_complaint(client, t2, title="Bathroom drain clogged again", description="Bathroom drain clogged.", category="DRAINAGE")
        r1 = client.post(
            "/api/owner/insights/detect",
            json={"property_id": prop["id"]},
            headers=owner_headers,
        )
        assert r1.status_code == 200
        assert r1.json()["clusters_created"] == 1
        cid = r1.json()["cluster_ids"][0]

        # 3) Resolve both active complaints -> cluster auto-resolves to RESOLVED
        for c in (c4, c5):
            assert client.patch(f"/api/owner/complaints/{c['id']}/status", json={"status": "ACKNOWLEDGED"}, headers=owner_headers).status_code == 200
            assert client.patch(f"/api/owner/complaints/{c['id']}/status", json={"status": "RESOLVED"}, headers=owner_headers).status_code == 200
        r2 = client.post(
            "/api/owner/insights/detect",
            json={"property_id": prop["id"]},
            headers=owner_headers,
        )
        assert r2.status_code == 200
        db_session.expire_all()
        assert client.get(f"/api/owner/insights/clusters/{cid}", headers=owner_headers).json()["verification_status"] == "RESOLVED"

        # 4) 2 new matching active complaints -> RESOLVED cluster reopens as POSSIBLE_SHARED_ISSUE
        _file_complaint(client, t1, title="Bathroom drain blocked 3", description="Bathroom drain blocked.", category="DRAINAGE")
        _file_complaint(client, t3, title="Bathroom drain clogged 3", description="Bathroom drain clogged.", category="DRAINAGE")
        r3 = client.post(
            "/api/owner/insights/detect",
            json={"property_id": prop["id"]},
            headers=owner_headers,
        )
        assert r3.status_code == 200
        assert r3.json()["clusters_updated"] == 1
        assert client.get(f"/api/owner/insights/clusters/{cid}", headers=owner_headers).json()["verification_status"] == "POSSIBLE_SHARED_ISSUE"

        # 5) DISMISSED cluster must never be overwritten by auto-resolve
        assert client.patch(f"/api/owner/insights/clusters/{cid}/verify", json={"verification_status": "DISMISSED"}, headers=owner_headers).status_code == 200
        r4 = client.post(
            "/api/owner/insights/detect",
            json={"property_id": prop["id"]},
            headers=owner_headers,
        )
        assert r4.status_code == 200
        assert client.get(f"/api/owner/insights/clusters/{cid}", headers=owner_headers).json()["verification_status"] == "DISMISSED"
    finally:
        app.dependency_overrides.pop(get_complaint_normalizer_provider, None)


def test_attention_levels_and_historical_recurrence_signals(
    client: TestClient,
    db_session: Session,
) -> None:
    """Verify HIGH/MEDIUM/LOW heuristic levels, neutral title, and historical_recurrence signal."""
    owner_headers = _register_owner(client, "ins.levels@propmind.com", "+91-9876522199")
    prop, block, units = _setup_property_and_units(
        client,
        owner_headers,
        property_name="Signals Towers",
        unit_specs=[("S-101", 1), ("S-201", 2), ("S-301", 3), ("S-102", 1)],
    )
    t1 = _onboard_tenant(client, owner_headers, unit_id=units[0]["id"], email="sig.t1@propmind.com")
    t2 = _onboard_tenant(client, owner_headers, unit_id=units[1]["id"], email="sig.t2@propmind.com")
    t3 = _onboard_tenant(client, owner_headers, unit_id=units[2]["id"], email="sig.t3@propmind.com")
    t4 = _onboard_tenant(client, owner_headers, unit_id=units[3]["id"], email="sig.t4@propmind.com")

    app.dependency_overrides[get_complaint_normalizer_provider] = lambda: DisabledComplaintNormalizerProvider()
    try:
        # 1) LOW: 2 units, NO shared infrastructure link, NO historical recurrence
        _file_complaint(client, t1, title="Bathroom drain blocked", description="Bathroom drain blocked.", category="DRAINAGE")
        _file_complaint(client, t2, title="Bathroom drain clogged", description="Bathroom drain clogged.", category="DRAINAGE")
        r_low = client.post("/api/owner/insights/detect", json={"property_id": prop["id"]}, headers=owner_headers).json()
        cid_low = r_low["cluster_ids"][0]
        d_low = client.get(f"/api/owner/insights/clusters/{cid_low}", headers=owner_headers).json()
        assert d_low["attention_level"] == "LOW"
        assert d_low["title"] == "Possible shared bathroom drainage issue"
        sig_map = {s["key"]: s for s in d_low["evidence_signals"]}
        assert sig_map["shared_infrastructure_link"]["matched"] is False
        assert sig_map["historical_recurrence"]["matched"] is False
        assert sig_map["time_proximity"]["matched"] is True

        # Add an unrelated electrical complaint in S-102 -> level must NOT change
        _file_complaint(client, t4, title="MCB tripping", description="Switchboard breaker tripping.", category="ELECTRICAL")
        client.post("/api/owner/insights/detect", json={"property_id": prop["id"]}, headers=owner_headers)
        assert client.get(f"/api/owner/insights/clusters/{cid_low}", headers=owner_headers).json()["attention_level"] == "LOW"

        # 2) Link S-101, S-201, S-301 to shared stack -> 2 units with stack = MEDIUM
        stack = client.post(
            f"/api/owner/properties/{prop['id']}/infrastructure",
            json={"name": "Stack S-1", "group_type": "DRAINAGE_STACK", "block_id": block["id"]},
            headers=owner_headers,
        ).json()
        client.put(
            f"/api/owner/properties/{prop['id']}/infrastructure/{stack['id']}/units",
            json={"unit_ids": [units[0]["id"], units[1]["id"], units[2]["id"]]},
            headers=owner_headers,
        )
        r_med = client.post("/api/owner/insights/detect", json={"property_id": prop["id"]}, headers=owner_headers).json()
        cid_med = r_med["cluster_ids"][0]
        d_med = client.get(f"/api/owner/insights/clusters/{cid_med}", headers=owner_headers).json()
        assert d_med["attention_level"] == "MEDIUM"

        # 3) Add 3rd unit + 1 older RESOLVED matching complaint (60 days ago) -> HIGH + historical_recurrence matched
        old_c = _file_complaint(client, t1, title="Old bathroom drain block", description="Bathroom drain blocked.", category="DRAINAGE")
        client.patch(f"/api/owner/complaints/{old_c['id']}/status", json={"status": "ACKNOWLEDGED"}, headers=owner_headers)
        client.patch(f"/api/owner/complaints/{old_c['id']}/status", json={"status": "RESOLVED"}, headers=owner_headers)
        old_row = db_session.execute(select(Complaint).where(Complaint.id == uuid.UUID(old_c["id"]))).scalar_one()
        old_row.created_at = datetime.now(UTC) - timedelta(days=60)
        db_session.commit()

        _file_complaint(client, t3, title="Bathroom drain choked", description="Bathroom drain choked.", category="DRAINAGE")
        r_high = client.post("/api/owner/insights/detect", json={"property_id": prop["id"]}, headers=owner_headers).json()
        cid_high = r_high["cluster_ids"][0]
        d_high = client.get(f"/api/owner/insights/clusters/{cid_high}", headers=owner_headers).json()
        assert d_high["attention_level"] == "HIGH"
        sig_high = {s["key"]: s for s in d_high["evidence_signals"]}
        assert sig_high["shared_infrastructure_link"]["matched"] is True
        assert sig_high["historical_recurrence"]["matched"] is True
        assert "1" in sig_high["historical_recurrence"]["detail"]
    finally:
        app.dependency_overrides.pop(get_complaint_normalizer_provider, None)
