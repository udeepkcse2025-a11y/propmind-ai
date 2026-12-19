"""Vision AI complaint draft assistant endpoints."""

import uuid

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import settings
from app.database import get_db
from app.dependencies import require_role
from app.models.tenant import TenantAssignment
from app.models.user import User, UserRole
from app.schemas.ai import VisionComplaintSuggestionResponse
from app.services.ai_provider import (
    AIDisabledError,
    AIMalformedOutputError,
    AIProviderError,
    AITimeoutError,
    DisabledVisionAIProvider,
    GeminiVisionAIProvider,
    VisionAIProvider,
)
from app.services.storage import (
    InvalidImageError,
    PayloadTooLargeError,
    read_and_validate_image_in_memory,
)

router = APIRouter(prefix="/ai", tags=["Vision AI"])

require_tenant = require_role(UserRole.TENANT)


def get_vision_ai_provider() -> VisionAIProvider:
    """Return configured Gemini Vision provider or a disabled fallback."""
    secret = settings.gemini_api_key
    api_key = secret.get_secret_value().strip() if secret is not None else ""
    if not api_key:
        return DisabledVisionAIProvider()

    return GeminiVisionAIProvider(
        api_key=api_key,
        model=settings.gemini_vision_model,
        timeout_seconds=settings.ai_request_timeout_seconds,
    )


def _ensure_active_assignment(db: Session, tenant_user_id: uuid.UUID) -> None:
    active_assignment = db.execute(
        select(TenantAssignment.id).where(
            TenantAssignment.tenant_user_id == tenant_user_id,
            TenantAssignment.is_active.is_(True),
        )
    ).scalar_one_or_none()

    if active_assignment is None:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You must have an active apartment assignment to analyze a complaint image.",
        )


@router.post(
    "/analyze-complaint-image",
    response_model=VisionComplaintSuggestionResponse,
    status_code=status.HTTP_200_OK,
    summary="Analyze a complaint photo and return a draft suggestion (TENANT only)",
)
async def analyze_complaint_image(
    file: UploadFile = File(...),
    language: str | None = Form(default=None),
    current_tenant: User = Depends(require_tenant),
    db: Session = Depends(get_db),
    ai_provider: VisionAIProvider = Depends(get_vision_ai_provider),
) -> VisionComplaintSuggestionResponse:
    """Generate a review-required draft complaint from an uploaded image.

    - Never writes the uploaded image to disk or database.
    - Never creates a complaint or attachment record.
    - Always requires explicit tenant review and submission via POST /api/complaints.
    """
    try:
        _ensure_active_assignment(db, current_tenant.id)

        try:
            sanitized_bytes, mime_type = read_and_validate_image_in_memory(
                file,
                max_size_bytes=settings.max_attachment_size_bytes,
                max_dimension=settings.ai_max_image_dimension,
            )
        except PayloadTooLargeError as exc:
            raise HTTPException(
                status_code=status.HTTP_413_CONTENT_TOO_LARGE,
                detail=str(exc),
            ) from exc
        except InvalidImageError as exc:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=str(exc),
            ) from exc

        target_language = (
            language.strip().lower()[:20]
            if language and language.strip()
            else current_tenant.preferred_language
        )

        try:
            draft = await ai_provider.analyze_complaint_image(
                image_bytes=sanitized_bytes,
                mime_type=mime_type,
                target_language=target_language,
            )
        except AIDisabledError as exc:
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail=str(exc),
            ) from exc
        except AITimeoutError as exc:
            raise HTTPException(
                status_code=status.HTTP_504_GATEWAY_TIMEOUT,
                detail=str(exc),
            ) from exc
        except (AIMalformedOutputError, AIProviderError) as exc:
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail=str(exc),
            ) from exc

        return VisionComplaintSuggestionResponse(
            suggested_title=draft.suggested_title,
            suggested_category=draft.suggested_category,
            suggested_description=draft.suggested_description,
            language=draft.language,
            is_uncertain=draft.is_uncertain,
            uncertainty_reason=draft.uncertainty_reason,
            needs_review=True,
            provider_notice=draft.provider_notice,
        )
    finally:
        await file.close()
