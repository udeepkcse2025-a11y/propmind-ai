"""Deterministic automated tests for Phase 5 Task 2A: Backend Vision AI Draft Service."""

import io
import json
from collections.abc import Generator
from pathlib import Path
from unittest.mock import AsyncMock, patch

import httpx
import pytest
from fastapi.testclient import TestClient
from PIL import Image
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.config import settings
from app.main import app
from app.models.attachment import ComplaintAttachment
from app.models.complaint import Complaint, ComplaintCategory
from app.models.user import User, UserRole
from app.routers.ai import get_vision_ai_provider
from app.security import create_access_token, hash_password
from app.services.ai_provider import (
    GEMINI_INTERACTIONS_ENDPOINT,
    AIMalformedOutputError,
    AIProviderError,
    AITimeoutError,
    DisabledVisionAIProvider,
    GeminiVisionAIProvider,
    VisionDraft,
)


def _make_image_bytes(
    fmt: str,
    size: tuple[int, int] = (64, 64),
    color: str = "navy",
    *,
    with_exif: bool = False,
) -> bytes:
    buf = io.BytesIO()
    img = Image.new("RGB", size, color=color)
    save_kwargs: dict[str, object] = {}
    if with_exif and fmt == "JPEG":
        exif = img.getexif()
        exif[270] = "SensitiveCameraNote"
        exif[306] = "2026:12:19 10:00:00"
        save_kwargs["exif"] = exif.tobytes()
    img.save(buf, format=fmt, **save_kwargs)
    return buf.getvalue()


def _create_owner_headers(client: TestClient, email: str) -> dict[str, str]:
    reg = client.post(
        "/api/auth/register",
        json={
            "full_name": "AI Test Owner",
            "email": email,
            "phone_number": "+91-9876500222",
            "password": "StrongPassword123",
            "role": "OWNER",
            "preferred_language": "en",
        },
    )
    assert reg.status_code == 201, reg.text
    login = client.post("/api/auth/login", json={"email": email, "password": "StrongPassword123"})
    assert login.status_code == 200, login.text
    return {"Authorization": f"Bearer {login.json()['access_token']}"}


def _setup_assigned_tenant(
    client: TestClient,
    owner_headers: dict[str, str],
    *,
    tenant_email: str,
    preferred_language: str = "hi",
) -> dict[str, str]:
    prop = client.post(
        "/api/properties",
        json={
            "property_name": "AI Test Towers",
            "property_type": "APARTMENT",
            "address": "12 Vision Street",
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
            "unit_number": "V-101",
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
            "full_name": "Vision Tenant",
            "email": tenant_email,
            "preferred_language": preferred_language,
            "unit_id": unit["id"],
            "temporary_password": "TenantPassword123",
        },
        headers=owner_headers,
    )
    login = client.post(
        "/api/auth/login",
        json={"email": tenant_email, "password": "TenantPassword123"},
    )
    assert login.status_code == 200, login.text
    return {"Authorization": f"Bearer {login.json()['access_token']}"}


class _CapturingFakeProvider:
    """Records inputs passed from the router to verify downscaling and EXIF stripping."""

    def __init__(self, draft: VisionDraft | Exception) -> None:
        self._draft = draft
        self.calls: list[dict[str, object]] = []

    async def analyze_complaint_image(
        self,
        *,
        image_bytes: bytes,
        mime_type: str,
        target_language: str,
    ) -> VisionDraft:
        self.calls.append(
            {
                "image_bytes": image_bytes,
                "mime_type": mime_type,
                "target_language": target_language,
            }
        )
        if isinstance(self._draft, Exception):
            raise self._draft
        return self._draft


@pytest.fixture
def override_storage_empty_check(tmp_path: Path) -> Generator[Path, None, None]:
    """Point upload storage dir at a clean temp directory to confirm zero disk writes."""
    storage_dir = tmp_path / "ai_storage_check"
    storage_dir.mkdir(parents=True, exist_ok=True)
    with patch.object(settings, "upload_storage_dir", str(storage_dir)):
        yield storage_dir


def test_valid_image_analysis_downscales_strips_exif_and_persists_nothing(
    client: TestClient,
    db_session: Session,
    override_storage_empty_check: Path,
) -> None:
    """Valid JPEG/PNG/WebP analysis returns draft in tenant language with no DB/disk side effects."""
    owner_headers = _create_owner_headers(client, "ai.owner.valid@propmind.com")
    tenant_headers = _setup_assigned_tenant(
        client,
        owner_headers,
        tenant_email="ai.tenant.valid@example.com",
        preferred_language="hi",
    )

    fake_provider = _CapturingFakeProvider(
        VisionDraft(
            suggested_title="रसोई सिंक के नीचे पानी का रिसाव",
            suggested_category=ComplaintCategory.PLUMBING,
            suggested_description="सिंक के नीचे पाइप के पास नमी और पानी की बूंदें दिख रही हैं।",
            language="hi",
            is_uncertain=False,
            uncertainty_reason=None,
            provider_notice="AI-generated draft using gemini-3.5-flash-lite. Please review and edit before submitting.",
        )
    )
    app.dependency_overrides[get_vision_ai_provider] = lambda: fake_provider
    try:
        complaints_before = db_session.execute(select(func.count()).select_from(Complaint)).scalar_one()
        attachments_before = db_session.execute(select(func.count()).select_from(ComplaintAttachment)).scalar_one()

        # Oversized dimensions (1600x1200) with EXIF metadata must be downscaled & stripped
        large_jpeg = _make_image_bytes("JPEG", size=(1600, 1200), with_exif=True)
        res = client.post(
            "/api/ai/analyze-complaint-image",
            files={"file": ("leak.jpg", large_jpeg, "image/jpeg")},
            headers=tenant_headers,
        )
        assert res.status_code == 200, res.text
        data = res.json()

        assert data["suggested_category"] == "PLUMBING"
        assert data["language"] == "hi"
        assert data["is_uncertain"] is False
        assert data["needs_review"] is True
        assert "priority" not in data
        assert "confidence" not in data
        assert "thought" not in data
        assert "signature" not in data

        # Verify provider received downscaled, EXIF-stripped image in tenant's preferred language
        assert len(fake_provider.calls) == 1
        call = fake_provider.calls[0]
        assert call["target_language"] == "hi"
        assert call["mime_type"] == "image/jpeg"
        sent_bytes = call["image_bytes"]
        assert isinstance(sent_bytes, bytes)
        with Image.open(io.BytesIO(sent_bytes)) as sent_img:
            assert max(sent_img.size) <= settings.ai_max_image_dimension
            assert len(sent_img.getexif()) == 0

        # PNG and WebP also succeed
        for fmt, fname, mime in (
            ("PNG", "crack.png", "image/png"),
            ("WEBP", "drain.webp", "image/webp"),
        ):
            r = client.post(
                "/api/ai/analyze-complaint-image",
                files={"file": (fname, _make_image_bytes(fmt), mime)},
                headers=tenant_headers,
            )
            assert r.status_code == 200, r.text

        # Zero DB rows and zero disk files created
        assert db_session.execute(select(func.count()).select_from(Complaint)).scalar_one() == complaints_before
        assert db_session.execute(select(func.count()).select_from(ComplaintAttachment)).scalar_one() == attachments_before
        assert list(override_storage_empty_check.glob("*")) == []
    finally:
        app.dependency_overrides.pop(get_vision_ai_provider, None)


def test_missing_api_key_returns_503(client: TestClient) -> None:
    """When GEMINI_API_KEY is missing/blank, endpoint returns safe 503."""
    owner_headers = _create_owner_headers(client, "ai.owner.nokey@propmind.com")
    tenant_headers = _setup_assigned_tenant(
        client,
        owner_headers,
        tenant_email="ai.tenant.nokey@example.com",
    )

    app.dependency_overrides[get_vision_ai_provider] = lambda: DisabledVisionAIProvider()
    try:
        res = client.post(
            "/api/ai/analyze-complaint-image",
            files={"file": ("leak.png", _make_image_bytes("PNG"), "image/png")},
            headers=tenant_headers,
        )
        assert res.status_code == 503
        assert "not configured" in res.json()["detail"].lower()
    finally:
        app.dependency_overrides.pop(get_vision_ai_provider, None)


def test_tenant_only_access_and_unassigned_tenant_rejection(
    client: TestClient,
    db_session: Session,
) -> None:
    """Enforces 401 unauthenticated, 403 OWNER, and 403 unassigned TENANT."""
    png_bytes = _make_image_bytes("PNG")

    # Unauthenticated -> 401
    assert (
        client.post(
            "/api/ai/analyze-complaint-image",
            files={"file": ("a.png", png_bytes, "image/png")},
        ).status_code
        == 401
    )

    # OWNER -> 403
    owner_headers = _create_owner_headers(client, "ai.owner.rbac@propmind.com")
    assert (
        client.post(
            "/api/ai/analyze-complaint-image",
            files={"file": ("a.png", png_bytes, "image/png")},
            headers=owner_headers,
        ).status_code
        == 403
    )

    # Unassigned TENANT -> 403
    unassigned = User(
        full_name="Unassigned Tenant",
        email="ai.unassigned@example.com",
        hashed_password=hash_password("StrongPassword123"),
        role=UserRole.TENANT,
        preferred_language="en",
        is_active=True,
    )
    db_session.add(unassigned)
    db_session.commit()
    token, _ = create_access_token(subject=str(unassigned.id), role=UserRole.TENANT)

    res = client.post(
        "/api/ai/analyze-complaint-image",
        files={"file": ("a.png", png_bytes, "image/png")},
        headers={"Authorization": f"Bearer {token}"},
    )
    assert res.status_code == 403
    assert "active apartment assignment" in res.json()["detail"].lower()


def test_invalid_and_oversized_images_are_rejected(client: TestClient) -> None:
    """Rejects SVG, fake JPEG, MIME mismatch (400), and >5 MB image (413)."""
    owner_headers = _create_owner_headers(client, "ai.owner.badimg@propmind.com")
    tenant_headers = _setup_assigned_tenant(
        client,
        owner_headers,
        tenant_email="ai.tenant.badimg@example.com",
    )

    svg_res = client.post(
        "/api/ai/analyze-complaint-image",
        files={"file": ("bad.svg", b"<svg></svg>", "image/svg+xml")},
        headers=tenant_headers,
    )
    assert svg_res.status_code == 400

    fake_res = client.post(
        "/api/ai/analyze-complaint-image",
        files={"file": ("fake.jpg", b"not real image bytes", "image/jpeg")},
        headers=tenant_headers,
    )
    assert fake_res.status_code == 400

    mismatch_res = client.post(
        "/api/ai/analyze-complaint-image",
        files={"file": ("wrong.jpg", _make_image_bytes("PNG"), "image/jpeg")},
        headers=tenant_headers,
    )
    assert mismatch_res.status_code == 400

    oversized = b"\xff\xd8\xff" + (b"\x00" * (5 * 1024 * 1024 + 512))
    big_res = client.post(
        "/api/ai/analyze-complaint-image",
        files={"file": ("huge.jpg", oversized, "image/jpeg")},
        headers=tenant_headers,
    )
    assert big_res.status_code == 413


def test_provider_errors_map_to_safe_502_and_504(client: TestClient) -> None:
    """Malformed output / invalid category return 502; timeouts return 504."""
    owner_headers = _create_owner_headers(client, "ai.owner.errs@propmind.com")
    tenant_headers = _setup_assigned_tenant(
        client,
        owner_headers,
        tenant_email="ai.tenant.errs@example.com",
    )
    png_bytes = _make_image_bytes("PNG")

    for exc, expected_status in (
        (AIMalformedOutputError("Vision AI returned invalid JSON output."), 502),
        (AIProviderError("Vision AI service could not analyze this image right now."), 502),
        (AITimeoutError("Vision AI analysis timed out."), 504),
    ):
        app.dependency_overrides[get_vision_ai_provider] = lambda e=exc: _CapturingFakeProvider(e)
        try:
            res = client.post(
                "/api/ai/analyze-complaint-image",
                files={"file": ("test.png", png_bytes, "image/png")},
                headers=tenant_headers,
            )
            assert res.status_code == expected_status
        finally:
            app.dependency_overrides.pop(get_vision_ai_provider, None)


@pytest.mark.anyio
async def test_gemini_provider_parses_model_output_and_rejects_bad_json_or_category() -> None:
    """Unit-test GeminiVisionAIProvider against mocked Interactions API HTTP responses."""
    provider = GeminiVisionAIProvider(
        api_key="unit-test-secret-never-logged",
        model="gemini-3.5-flash-lite",
        timeout_seconds=10.0,
    )
    png_bytes = _make_image_bytes("PNG")

    def _mock_response(status_code: int, payload: dict[str, object]) -> httpx.Response:
        return httpx.Response(status_code=status_code, json=payload)

    # 1) Valid response with thought step + signature (must be ignored)
    valid_payload = {
        "status": "completed",
        "model": "gemini-3.5-flash-lite",
        "steps": [
            {"type": "thought", "signature": "SECRET_THOUGHT_SIG"},
            {
                "type": "model_output",
                "content": [
                    {
                        "type": "text",
                        "text": json.dumps(
                            {
                                "suggested_title": "Wall damp patch visible",
                                "suggested_category": "PLUMBING",
                                "suggested_description": "A damp discoloration is visible near the ceiling edge.",
                                "is_uncertain": True,
                                "uncertainty_reason": "Image does not clearly show whether water is actively leaking.",
                            }
                        ),
                    }
                ],
            },
        ],
    }

    with patch("httpx.AsyncClient.post", new_callable=AsyncMock) as mock_post:
        mock_post.return_value = _mock_response(200, valid_payload)
        draft = await provider.analyze_complaint_image(
            image_bytes=png_bytes,
            mime_type="image/png",
            target_language="ta",
        )
        assert draft.suggested_category == ComplaintCategory.PLUMBING
        assert draft.language == "ta"
        assert draft.is_uncertain is True
        assert draft.uncertainty_reason is not None
        assert "SECRET_THOUGHT_SIG" not in draft.suggested_description

        # Verify endpoint & header auth
        call_args = mock_post.call_args
        assert call_args.args[0] == GEMINI_INTERACTIONS_ENDPOINT
        assert call_args.kwargs["headers"]["x-goog-api-key"] == "unit-test-secret-never-logged"

    # 2) Malformed JSON output -> AIMalformedOutputError
    malformed_payload = {
        "steps": [{"type": "model_output", "content": [{"type": "text", "text": "not valid json {"}]}]
    }
    with patch("httpx.AsyncClient.post", new_callable=AsyncMock) as mock_post:
        mock_post.return_value = _mock_response(200, malformed_payload)
        with pytest.raises(AIMalformedOutputError):
            await provider.analyze_complaint_image(
                image_bytes=png_bytes,
                mime_type="image/png",
                target_language="en",
            )

    # 3) Invalid category enum -> AIMalformedOutputError
    bad_cat_payload = {
        "steps": [
            {
                "type": "model_output",
                "content": [
                    {
                        "type": "text",
                        "text": json.dumps(
                            {
                                "suggested_title": "Weird issue",
                                "suggested_category": "MAGIC_PORTAL",
                                "suggested_description": "Something strange.",
                                "is_uncertain": False,
                                "uncertainty_reason": None,
                            }
                        ),
                    }
                ],
            }
        ]
    }
    with patch("httpx.AsyncClient.post", new_callable=AsyncMock) as mock_post:
        mock_post.return_value = _mock_response(200, bad_cat_payload)
        with pytest.raises(AIMalformedOutputError):
            await provider.analyze_complaint_image(
                image_bytes=png_bytes,
                mime_type="image/png",
                target_language="en",
            )

    # 4) Timeout -> AITimeoutError
    with patch(
        "httpx.AsyncClient.post",
        new_callable=AsyncMock,
        side_effect=httpx.ReadTimeout("timed out"),
    ), pytest.raises(AITimeoutError):
        await provider.analyze_complaint_image(
            image_bytes=png_bytes,
            mime_type="image/png",
            target_language="en",
        )

    # 5) Non-200 HTTP response -> sanitized AIProviderError (must NOT contain secret key)
    with patch("httpx.AsyncClient.post", new_callable=AsyncMock) as mock_post:
        mock_post.return_value = _mock_response(503, {"error": {"message": "high demand"}})
        with pytest.raises(AIProviderError) as exc_info:
            await provider.analyze_complaint_image(
                image_bytes=png_bytes,
                mime_type="image/png",
                target_language="en",
            )
        assert "unit-test-secret-never-logged" not in str(exc_info.value)


@pytest.mark.parametrize(
    ("lang", "title", "description", "expected_prompt_hint"),
    [
        ("ta", "குளியலறை வடிகால் அடைப்பு", "வடிகாலில் தண்ணீர் தேங்கி நிற்கிறது.", "Tamil script"),
        ("te", "బాత్రూమ్ డ్రైన్ జామ్", "డ్రైన్ వద్ద నీరు నిలిచిపోయింది.", "Telugu script"),
        ("hi", "बाथरूम की नाली जाम", "नाली के पास पानी जमा है।", "Devanagari script"),
        ("ml", "കുളിമുറി ഓട അടഞ്ഞു", "ഓടയിൽ വെള്ളം കെട്ടിക്കിടക്കുന്നു.", "Malayalam script"),
        ("en", "Bathroom drain blocked", "Standing water is visible near the drain.", "English"),
    ],
)
@pytest.mark.anyio
async def test_gemini_prompt_and_output_preserve_tenant_language(
    lang: str,
    title: str,
    description: str,
    expected_prompt_hint: str,
) -> None:
    """Prompt explicitly instructs Gemini to respond in tenant language script without translating to English."""
    provider = GeminiVisionAIProvider(
        api_key="test-key-never-logged",
        model="gemini-3.5-flash-lite",
        timeout_seconds=10.0,
    )
    png_bytes = _make_image_bytes("PNG")
    payload = {
        "steps": [
            {
                "type": "model_output",
                "content": [
                    {
                        "type": "text",
                        "text": json.dumps(
                            {
                                "suggested_title": title,
                                "suggested_category": "DRAINAGE",
                                "suggested_description": description,
                                "is_uncertain": False,
                                "uncertainty_reason": None,
                            }
                        ),
                    }
                ],
            }
        ]
    }
    with patch("httpx.AsyncClient.post", new_callable=AsyncMock) as mock_post:
        mock_post.return_value = httpx.Response(status_code=200, json=payload)
        draft = await provider.analyze_complaint_image(
            image_bytes=png_bytes,
            mime_type="image/png",
            target_language=lang,
        )
        sent_prompt = mock_post.call_args.kwargs["json"]["input"][0]["text"]
        assert expected_prompt_hint in sent_prompt
        assert draft.language == lang
        assert draft.suggested_title == title
        assert draft.suggested_description == description
        assert draft.suggested_category == ComplaintCategory.DRAINAGE


def test_analyze_complaint_image_uses_explicit_language_form_field(client: TestClient) -> None:
    """Optional `language` form field overrides tenant default cleanly without English translation."""
    owner_headers = _create_owner_headers(client, "ai.owner.lang@propmind.com")
    tenant_headers = _setup_assigned_tenant(
        client,
        owner_headers,
        tenant_email="ai.tenant.lang@example.com",
        preferred_language="en",
    )
    fake_provider = _CapturingFakeProvider(
        VisionDraft(
            suggested_title="குளியலறை வடிகால் அடைப்பு",
            suggested_category=ComplaintCategory.DRAINAGE,
            suggested_description="குளியலறை வடிகாலில் தண்ணீர் மெதுவாக செல்கிறது.",
            language="ta",
            is_uncertain=False,
            uncertainty_reason=None,
            provider_notice="AI-generated draft using gemini-3.5-flash-lite. Please review and edit before submitting.",
        )
    )
    app.dependency_overrides[get_vision_ai_provider] = lambda: fake_provider
    try:
        res = client.post(
            "/api/ai/analyze-complaint-image",
            files={"file": ("drain.png", _make_image_bytes("PNG"), "image/png")},
            data={"language": "ta"},
            headers=tenant_headers,
        )
        assert res.status_code == 200, res.text
        body = res.json()
        assert body["language"] == "ta"
        assert body["suggested_title"] == "குளியலறை வடிகால் அடைப்பு"
        assert body["suggested_category"] == "DRAINAGE"
        assert fake_provider.calls[0]["target_language"] == "ta"
    finally:
        app.dependency_overrides.pop(get_vision_ai_provider, None)
