"""Automated tests for Phase 4 Task 3A: Secure Complaint Image Upload Backend."""

import io
import uuid
from collections.abc import Generator
from pathlib import Path
from unittest.mock import patch

import pytest
from fastapi.testclient import TestClient
from PIL import Image
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import Session

from app.main import app
from app.routers.attachments import get_storage
from app.services.storage import LocalPrivateStorage, StorageBackend


def _make_image_bytes(fmt: str, size: tuple[int, int] = (32, 32), color: str = "blue") -> bytes:
    buf = io.BytesIO()
    img = Image.new("RGB", size, color=color)
    img.save(buf, format=fmt)
    return buf.getvalue()


@pytest.fixture
def isolated_storage(tmp_path: Path) -> Generator[LocalPrivateStorage, None, None]:
    """Provide an isolated temporary private storage directory per test."""
    storage = LocalPrivateStorage(tmp_path / "private_complaints")

    def _override_storage() -> StorageBackend:
        return storage

    app.dependency_overrides[get_storage] = _override_storage
    try:
        yield storage
    finally:
        app.dependency_overrides.pop(get_storage, None)


def _create_owner_and_headers(client: TestClient, email: str) -> dict[str, str]:
    reg = client.post(
        "/api/auth/register",
        json={
            "full_name": "Attachment Owner",
            "email": email,
            "phone_number": "+91-9876500111",
            "password": "StrongPassword123",
            "role": "OWNER",
            "preferred_language": "en",
        },
    )
    assert reg.status_code == 201, reg.text
    login = client.post("/api/auth/login", json={"email": email, "password": "StrongPassword123"})
    assert login.status_code == 200, login.text
    return {"Authorization": f"Bearer {login.json()['access_token']}"}


def _setup_complaint(
    client: TestClient,
    owner_headers: dict[str, str],
    *,
    property_name: str = "Cedar Residency",
    unit_number: str = "C-101",
    tenant_email: str = "att.tenant@example.com",
) -> tuple[dict[str, object], dict[str, str]]:
    prop = client.post(
        "/api/properties",
        json={
            "property_name": property_name,
            "property_type": "APARTMENT",
            "address": "10 Main St",
            "city": "Bengaluru",
            "state": "Karnataka",
            "postal_code": "560001",
            "total_floors": 5,
        },
        headers=owner_headers,
    ).json()

    unit = client.post(
        f"/api/properties/{prop['id']}/units",
        json={
            "unit_number": unit_number,
            "floor_number": 1,
            "bedrooms": 2,
            "bathrooms": 2,
            "area_sqft": 1100,
        },
        headers=owner_headers,
    ).json()

    client.post(
        "/api/tenants",
        json={
            "full_name": f"Tenant {unit_number}",
            "email": tenant_email,
            "preferred_language": "en",
            "unit_id": unit["id"],
            "temporary_password": "TenantPassword123",
        },
        headers=owner_headers,
    )
    t_login = client.post(
        "/api/auth/login",
        json={"email": tenant_email, "password": "TenantPassword123"},
    )
    tenant_headers = {"Authorization": f"Bearer {t_login.json()['access_token']}"}

    complaint = client.post(
        "/api/complaints",
        json={
            "title": "Water leak photo evidence",
            "description": "Attaching photos showing pipe leakage under sink.",
            "category": "PLUMBING",
        },
        headers=tenant_headers,
    )
    assert complaint.status_code == 201, complaint.text
    return complaint.json(), tenant_headers


def test_upload_valid_jpeg_png_webp_and_sanitize_filename(
    client: TestClient,
    isolated_storage: LocalPrivateStorage,
) -> None:
    """1, 2 & 3. Valid JPEG, PNG, and WebP upload cleanly with sanitized metadata and UUID storage keys."""
    owner_headers = _create_owner_and_headers(client, "att.owner.valid@propmind.com")
    complaint, tenant_headers = _setup_complaint(client, owner_headers)
    cid = complaint["id"]

    cases = [
        ("JPEG", "../../evil/leak.jpg", "image/jpeg", ".jpg"),
        ("PNG", "sink_photo.png", "image/png", ".png"),
        ("WEBP", "pipe.webp", "image/webp", ".webp"),
    ]

    for fmt, raw_name, expected_mime, expected_ext in cases:
        content = _make_image_bytes(fmt)
        res = client.post(
            f"/api/complaints/{cid}/attachments",
            files={"file": (raw_name, content, expected_mime)},
            headers=tenant_headers,
        )
        assert res.status_code == 201, res.text
        meta = res.json()
        assert uuid.UUID(meta["id"])
        assert meta["complaint_id"] == cid
        assert meta["mime_type"] == expected_mime
        assert meta["file_size_bytes"] == len(content)
        # Never expose storage keys or filesystem paths
        assert "storage_key" not in meta
        assert "path" not in meta
        assert ".." not in meta["original_filename"]
        assert "/" not in meta["original_filename"]

    stored_files = list(isolated_storage.base_dir.iterdir())
    assert len(stored_files) == 3
    for stored_file in stored_files:
        assert stored_file.suffix in {".jpg", ".png", ".webp"}
        assert "leak" not in stored_file.name
        assert "sink_photo" not in stored_file.name


def test_unsupported_fake_and_oversized_files_are_rejected(
    client: TestClient,
    isolated_storage: LocalPrivateStorage,
) -> None:
    """4, 5 & 6. Rejects SVG, executable, fake/corrupt image, MIME mismatch, and >5 MB files."""
    owner_headers = _create_owner_and_headers(client, "att.owner.reject@propmind.com")
    complaint, tenant_headers = _setup_complaint(client, owner_headers, tenant_email="att.t.reject@example.com")
    cid = complaint["id"]

    # SVG rejected
    svg_res = client.post(
        f"/api/complaints/{cid}/attachments",
        files={"file": ("vector.svg", b"<svg xmlns='http://www.w3.org/2000/svg'></svg>", "image/svg+xml")},
        headers=tenant_headers,
    )
    assert svg_res.status_code == 400

    # Executable rejected
    exe_res = client.post(
        f"/api/complaints/{cid}/attachments",
        files={"file": ("malware.exe", b"MZ\x90\x00fake", "application/octet-stream")},
        headers=tenant_headers,
    )
    assert exe_res.status_code == 400

    # Fake image content disguised as JPEG
    fake_res = client.post(
        f"/api/complaints/{cid}/attachments",
        files={"file": ("fake.jpg", b"not actually a jpeg image at all", "image/jpeg")},
        headers=tenant_headers,
    )
    assert fake_res.status_code == 400

    # Valid PNG bytes disguised with .jpg extension
    png_bytes = _make_image_bytes("PNG")
    mismatch_res = client.post(
        f"/api/complaints/{cid}/attachments",
        files={"file": ("wrong.jpg", png_bytes, "image/jpeg")},
        headers=tenant_headers,
    )
    assert mismatch_res.status_code == 400

    # Truncated/corrupt PNG magic header
    corrupt_png = client.post(
        f"/api/complaints/{cid}/attachments",
        files={"file": ("corrupt.png", b"\x89PNG\r\n\x1a\nCORRUPT", "image/png")},
        headers=tenant_headers,
    )
    assert corrupt_png.status_code == 400

    # Oversized file (> 5 MB) rejected with 413
    oversized = b"\xff\xd8\xff" + (b"\x00" * (5 * 1024 * 1024 + 1024))
    big_res = client.post(
        f"/api/complaints/{cid}/attachments",
        files={"file": ("huge.jpg", oversized, "image/jpeg")},
        headers=tenant_headers,
    )
    assert big_res.status_code == 413

    # Ensure no partial/temp files were left behind
    assert list(isolated_storage.base_dir.glob("*")) == []


def test_max_five_attachments_per_complaint_enforced(
    client: TestClient,
    isolated_storage: LocalPrivateStorage,
) -> None:
    """7. Uploading a 6th image to the same complaint is rejected with 409."""
    owner_headers = _create_owner_and_headers(client, "att.owner.limit@propmind.com")
    complaint, tenant_headers = _setup_complaint(client, owner_headers, tenant_email="att.t.limit@example.com")
    cid = complaint["id"]
    jpeg_bytes = _make_image_bytes("JPEG")

    for i in range(5):
        res = client.post(
            f"/api/complaints/{cid}/attachments",
            files={"file": (f"photo_{i}.jpg", jpeg_bytes, "image/jpeg")},
            headers=tenant_headers,
        )
        assert res.status_code == 201, res.text

    sixth = client.post(
        f"/api/complaints/{cid}/attachments",
        files={"file": ("photo_6.jpg", jpeg_bytes, "image/jpeg")},
        headers=tenant_headers,
    )
    assert sixth.status_code == 409
    assert len(list(isolated_storage.base_dir.iterdir())) == 5


def test_authorization_and_private_retrieval(
    client: TestClient,
    isolated_storage: LocalPrivateStorage,
) -> None:
    """8, 9, 10, 11, 12 & 13. Strict upload/download RBAC and cross-user isolation with safe headers."""
    owner_a_headers = _create_owner_and_headers(client, "att.owner.a@propmind.com")
    owner_b_headers = _create_owner_and_headers(client, "att.owner.b@propmind.com")

    complaint_a, tenant_a_headers = _setup_complaint(
        client,
        owner_a_headers,
        property_name="Alpha Tower",
        unit_number="A-101",
        tenant_email="att.tenant.a@example.com",
    )
    _, tenant_b_headers = _setup_complaint(
        client,
        owner_b_headers,
        property_name="Beta Tower",
        unit_number="B-101",
        tenant_email="att.tenant.b@example.com",
    )
    cid = complaint_a["id"]
    png_bytes = _make_image_bytes("PNG", color="green")

    # Owner cannot upload tenant attachments -> 403
    owner_upload = client.post(
        f"/api/complaints/{cid}/attachments",
        files={"file": ("owner.png", png_bytes, "image/png")},
        headers=owner_a_headers,
    )
    assert owner_upload.status_code == 403

    # Other tenant cannot upload to Tenant A's complaint -> 404
    cross_upload = client.post(
        f"/api/complaints/{cid}/attachments",
        files={"file": ("evil.png", png_bytes, "image/png")},
        headers=tenant_b_headers,
    )
    assert cross_upload.status_code == 404

    # Unauthenticated upload -> 401
    assert (
        client.post(
            f"/api/complaints/{cid}/attachments",
            files={"file": ("anon.png", png_bytes, "image/png")},
        ).status_code
        == 401
    )

    # Tenant A uploads valid PNG
    uploaded = client.post(
        f"/api/complaints/{cid}/attachments",
        files={"file": ("evidence.png", png_bytes, "image/png")},
        headers=tenant_a_headers,
    )
    assert uploaded.status_code == 201
    att_id = uploaded.json()["id"]

    # Tenant A lists metadata (no storage_key exposed)
    meta_list = client.get(f"/api/complaints/{cid}/attachments", headers=tenant_a_headers)
    assert meta_list.status_code == 200
    assert len(meta_list.json()) == 1
    assert "storage_key" not in meta_list.json()[0]

    # Tenant A downloads their own attachment with safe headers
    dl_tenant = client.get(f"/api/complaints/{cid}/attachments/{att_id}", headers=tenant_a_headers)
    assert dl_tenant.status_code == 200
    assert dl_tenant.content == png_bytes
    assert dl_tenant.headers["content-type"] == "image/png"
    assert dl_tenant.headers["x-content-type-options"] == "nosniff"
    assert "no-store" in dl_tenant.headers["cache-control"]
    assert "attachment;" in dl_tenant.headers["content-disposition"]
    assert dl_tenant.headers["content-security-policy"] == "default-src 'none'"

    # Owning property owner CAN download the attachment
    dl_owner_a = client.get(f"/api/complaints/{cid}/attachments/{att_id}", headers=owner_a_headers)
    assert dl_owner_a.status_code == 200
    assert dl_owner_a.content == png_bytes

    # Other owner and other tenant get safe 404
    assert client.get(f"/api/complaints/{cid}/attachments/{att_id}", headers=owner_b_headers).status_code == 404
    assert client.get(f"/api/complaints/{cid}/attachments/{att_id}", headers=tenant_b_headers).status_code == 404
    assert client.get(f"/api/complaints/{cid}/attachments", headers=tenant_b_headers).status_code == 404

    # Unauthenticated read rejected -> 401
    assert client.get(f"/api/complaints/{cid}/attachments").status_code == 401
    assert client.get(f"/api/complaints/{cid}/attachments/{att_id}").status_code == 401


def test_storage_failure_and_db_rollback_leave_no_orphaned_files(
    client: TestClient,
    db_session: Session,
    isolated_storage: LocalPrivateStorage,
) -> None:
    """14 & 15. Storage errors clean up .tmp files and DB commit failures remove saved files."""
    owner_headers = _create_owner_and_headers(client, "att.owner.cleanup@propmind.com")
    complaint, tenant_headers = _setup_complaint(client, owner_headers, tenant_email="att.t.cleanup@example.com")
    cid = complaint["id"]
    jpeg_bytes = _make_image_bytes("JPEG")

    # 14) Simulate OS write failure during chunked stream copy
    with patch.object(
        LocalPrivateStorage,
        "_write_stream_chunked",
        side_effect=OSError("Simulated disk full"),
    ):
        fail_storage = client.post(
            f"/api/complaints/{cid}/attachments",
            files={"file": ("diskfail.jpg", jpeg_bytes, "image/jpeg")},
            headers=tenant_headers,
        )
        assert fail_storage.status_code == 500
    assert list(isolated_storage.base_dir.glob("*")) == []

    # 15) Simulate DB commit failure after file is written to disk -> orphaned file removed
    with patch.object(
        db_session,
        "commit",
        side_effect=OperationalError("INSERT", {}, Exception("db failure")),
    ):
        fail_db = client.post(
            f"/api/complaints/{cid}/attachments",
            files={"file": ("dbfail.jpg", jpeg_bytes, "image/jpeg")},
            headers=tenant_headers,
        )
        assert fail_db.status_code == 500
    assert list(isolated_storage.base_dir.glob("*")) == []


def test_owner_attachment_metadata_endpoint_and_rbac(
    client: TestClient,
    isolated_storage: LocalPrivateStorage,
) -> None:
    """Task 3C: Owner-only attachment metadata endpoint enforces strict ownership and role isolation."""
    owner_a_headers = _create_owner_and_headers(client, "own.meta.a@propmind.com")
    owner_b_headers = _create_owner_and_headers(client, "own.meta.b@propmind.com")

    complaint_a, tenant_a_headers = _setup_complaint(
        client,
        owner_a_headers,
        property_name="Owner A Residency",
        unit_number="A-101",
        tenant_email="own.meta.ta@example.com",
    )
    cid = complaint_a["id"]

    # 6) Complaint with no attachments returns an empty list for the owning owner
    empty_res = client.get(
        f"/api/owner/complaints/{cid}/attachments",
        headers=owner_a_headers,
    )
    assert empty_res.status_code == 200
    assert empty_res.json() == []

    # Upload 2 real images (JPEG + PNG) as tenant A
    jpeg_bytes = _make_image_bytes("JPEG", color="navy")
    png_bytes = _make_image_bytes("PNG", color="teal")
    up1 = client.post(
        f"/api/complaints/{cid}/attachments",
        files={"file": ("wall_crack.jpg", jpeg_bytes, "image/jpeg")},
        headers=tenant_a_headers,
    )
    up2 = client.post(
        f"/api/complaints/{cid}/attachments",
        files={"file": ("ceiling_stain.png", png_bytes, "image/png")},
        headers=tenant_a_headers,
    )
    assert up1.status_code == 201
    assert up2.status_code == 201
    att1_id = up1.json()["id"]

    # 1) Owning owner can list attachment metadata (never exposing storage_key/paths/URLs)
    owner_list = client.get(
        f"/api/owner/complaints/{cid}/attachments",
        headers=owner_a_headers,
    )
    assert owner_list.status_code == 200
    items = owner_list.json()
    assert len(items) == 2
    assert [i["original_filename"] for i in items] == ["wall_crack.jpg", "ceiling_stain.png"]
    for item in items:
        assert "storage_key" not in item
        assert "path" not in item
        assert "url" not in item
        assert item["mime_type"] in {"image/jpeg", "image/png"}
        assert item["file_size_bytes"] > 0
        assert "uploaded_at" in item

    # 2) Other owner gets safe 404 (no existence leakage)
    other_owner_list = client.get(
        f"/api/owner/complaints/{cid}/attachments",
        headers=owner_b_headers,
    )
    assert other_owner_list.status_code == 404

    # Nonexistent complaint ID also returns 404
    missing_list = client.get(
        f"/api/owner/complaints/{uuid.uuid4()}/attachments",
        headers=owner_a_headers,
    )
    assert missing_list.status_code == 404

    # 3) Tenant cannot access the OWNER-only metadata endpoint -> 403
    tenant_on_owner_ep = client.get(
        f"/api/owner/complaints/{cid}/attachments",
        headers=tenant_a_headers,
    )
    assert tenant_on_owner_ep.status_code == 403

    # Unauthenticated request rejected -> 401
    assert client.get(f"/api/owner/complaints/{cid}/attachments").status_code == 401

    # 4 & 5) Owning owner can download authorized attachment; other owner & unauth blocked
    dl_owner_ok = client.get(
        f"/api/complaints/{cid}/attachments/{att1_id}",
        headers=owner_a_headers,
    )
    assert dl_owner_ok.status_code == 200
    assert dl_owner_ok.content == jpeg_bytes
    assert dl_owner_ok.headers["x-content-type-options"] == "nosniff"
    assert "no-store" in dl_owner_ok.headers["cache-control"]

    assert client.get(f"/api/complaints/{cid}/attachments/{att1_id}", headers=owner_b_headers).status_code == 404
    assert client.get(f"/api/complaints/{cid}/attachments/{att1_id}").status_code == 401

    # 7) Existing TENANT metadata endpoint remains TENANT-only and still works
    assert client.get(f"/api/complaints/{cid}/attachments", headers=owner_a_headers).status_code == 403
    tenant_list = client.get(f"/api/complaints/{cid}/attachments", headers=tenant_a_headers)
    assert tenant_list.status_code == 200
    assert len(tenant_list.json()) == 2