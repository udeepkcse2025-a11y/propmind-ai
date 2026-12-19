"""Pydantic schemas for complaint submission, listing, and status updates."""

import re
import uuid
from datetime import datetime

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator

from app.models.complaint import (
    ComplaintCategory,
    ComplaintPriority,
    ComplaintStatus,
    ComplaintTranslationStatus,
)

_LANGUAGE_PATTERN = re.compile(r"^[a-z]{2,3}(-[a-z0-9]{2,8})?$")


class ComplaintCreateRequest(BaseModel):
    """Payload for a tenant submitting a new maintenance complaint.

    `owner_id`, `tenant_id`, `property_id`, `unit_id`, `status`, and `priority`
    are strictly forbidden and always derived server-side.
    """

    model_config = ConfigDict(extra="forbid")

    title: str = Field(..., min_length=3, max_length=200)
    description: str = Field(..., min_length=5, max_length=4000)
    category: ComplaintCategory
    preferred_language: str | None = Field(default=None, min_length=2, max_length=20)

    @field_validator("title")
    @classmethod
    def clean_title(cls, value: str) -> str:
        cleaned = value.strip()
        if len(cleaned) < 3:
            raise ValueError("Title must contain at least 3 non-whitespace characters.")
        return cleaned

    @field_validator("description")
    @classmethod
    def clean_description(cls, value: str) -> str:
        cleaned = value.strip()
        if len(cleaned) < 5:
            raise ValueError("Description must contain at least 5 non-whitespace characters.")
        return cleaned

    @field_validator("preferred_language")
    @classmethod
    def normalize_language(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip().lower()
        if not cleaned:
            return None
        if not _LANGUAGE_PATTERN.match(cleaned):
            raise ValueError("Preferred language must be a valid language tag (e.g., 'en', 'hi', 'ta', 'en-US').")
        return cleaned


class ComplaintStatusUpdateRequest(BaseModel):
    """Owner payload to transition a complaint's lifecycle status."""

    model_config = ConfigDict(extra="forbid")

    status: ComplaintStatus


class ComplaintAssignmentUpdateRequest(BaseModel):
    """Owner payload to assign a maintenance professional and expected visit time."""

    model_config = ConfigDict(extra="forbid")

    assigned_worker_name: str = Field(..., min_length=2, max_length=120)
    assigned_worker_phone: str = Field(..., min_length=5, max_length=30)
    assigned_worker_role: str = Field(..., min_length=2, max_length=50)
    scheduled_visit_at: datetime | None = None

    @field_validator("assigned_worker_name", "assigned_worker_phone", "assigned_worker_role")
    @classmethod
    def clean_required_str(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Field cannot be blank.")
        return cleaned


class ComplaintResolutionConfirmRequest(BaseModel):
    """Tenant payload to confirm resolution or reopen a resolved complaint."""

    model_config = ConfigDict(extra="forbid")

    confirmed: bool


class ComplaintResponse(BaseModel):
    """Safe complaint response returned to tenants."""

    id: uuid.UUID
    tenant_user_id: uuid.UUID
    property_id: uuid.UUID
    property_name: str
    unit_id: uuid.UUID
    unit_number: str
    floor_number: int
    block_name: str | None
    title: str
    description: str
    category: ComplaintCategory
    priority: ComplaintPriority
    status: ComplaintStatus
    preferred_language: str
    assigned_worker_name: str | None = None
    assigned_worker_phone: str | None = None
    assigned_worker_role: str | None = None
    scheduled_visit_at: datetime | None = None
    created_at: datetime
    updated_at: datetime


class OwnerComplaintResponse(ComplaintResponse):
    """Complaint response for owning property managers including safe tenant info."""

    tenant_name: str
    tenant_email: EmailStr | None
    tenant_phone: str | None
    owner_language_title: str | None = None
    owner_language_description: str | None = None
    owner_language_code: str | None = None
    translation_status: ComplaintTranslationStatus = ComplaintTranslationStatus.PENDING
