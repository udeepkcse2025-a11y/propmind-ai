"""Pydantic schemas for owner-controlled tenant onboarding and profiles."""

import re
import uuid
from datetime import date, datetime

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator

from app.models.property import PropertyType
from app.models.user import UserRole

_PHONE_PATTERN = re.compile(r"^\+?[0-9\s\-().]{7,20}$")
_LANGUAGE_PATTERN = re.compile(r"^[a-z]{2,3}(-[a-z0-9]{2,8})?$")


class TenantOnboardRequest(BaseModel):
    """Owner payload to onboard a tenant account and assign them to a unit.

    Note: `owner_id`, `property_id`, and `role` are strictly forbidden here and
    derived server-side from the authenticated owner JWT and target unit.
    """

    model_config = ConfigDict(extra="forbid")

    full_name: str = Field(..., min_length=2, max_length=150)
    email: EmailStr
    phone_number: str | None = Field(default=None, max_length=30)
    preferred_language: str = Field(default="en", min_length=2, max_length=20)
    unit_id: uuid.UUID
    move_in_date: date | None = None
    temporary_password: str | None = Field(default=None, min_length=8, max_length=128)

    @field_validator("full_name")
    @classmethod
    def normalize_full_name(cls, value: str) -> str:
        cleaned = value.strip()
        if len(cleaned) < 2:
            raise ValueError("Full name must contain at least 2 non-whitespace characters.")
        return cleaned

    @field_validator("email")
    @classmethod
    def normalize_email(cls, value: EmailStr) -> str:
        return str(value).strip().lower()

    @field_validator("phone_number")
    @classmethod
    def validate_phone_number(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        if not cleaned:
            return None
        if not _PHONE_PATTERN.match(cleaned):
            raise ValueError("Phone number format is invalid.")
        return cleaned

    @field_validator("preferred_language")
    @classmethod
    def normalize_language(cls, value: str) -> str:
        cleaned = value.strip().lower()
        if not _LANGUAGE_PATTERN.match(cleaned):
            raise ValueError("Preferred language must be a valid language tag (e.g., 'en', 'hi', 'es', 'en-US').")
        return cleaned

    @field_validator("temporary_password")
    @classmethod
    def validate_temporary_password(cls, value: str | None) -> str | None:
        if value is None:
            return None
        if not any(ch.isalpha() for ch in value) or not any(ch.isdigit() for ch in value):
            raise ValueError("Temporary password must contain at least one letter and one number.")
        return value


class AssignedUnitResponse(BaseModel):
    """Safe summary of the apartment unit, block, and property assigned to a tenant."""

    assignment_id: uuid.UUID
    property_id: uuid.UUID
    property_name: str
    property_type: PropertyType
    address: str
    city: str
    state: str
    postal_code: str
    block_id: uuid.UUID | None
    block_name: str | None
    unit_id: uuid.UUID
    unit_number: str
    floor_number: int
    bedrooms: int
    bathrooms: float
    area_sqft: float
    move_in_date: date | None
    move_out_date: date | None
    assignment_active: bool


class TenantSummaryResponse(BaseModel):
    """Safe tenant profile returned to owning property managers (no passwords)."""

    id: uuid.UUID
    full_name: str
    email: EmailStr | None
    phone_number: str | None
    role: UserRole
    preferred_language: str
    is_active: bool
    created_at: datetime
    updated_at: datetime
    assigned_unit: AssignedUnitResponse


class TenantDetailResponse(TenantSummaryResponse):
    """Detailed tenant view for the owning property manager."""

    onboarded_at: datetime


class TenantOnboardResponse(TenantDetailResponse):
    """Response returned once upon onboarding a new tenant.

    `temporary_password` is populated ONLY when the backend auto-generated a
    one-time password (never echoed back if the owner supplied it, and never
    stored in plaintext or returned by any GET endpoint).
    """

    temporary_password: str | None = None
    password_notice: str


class TenantMoveOutRequest(BaseModel):
    """Optional owner payload when moving a tenant out of their active unit."""

    model_config = ConfigDict(extra="forbid")

    move_out_date: date | None = None


class TenantMoveOutResponse(TenantDetailResponse):
    """Response returned when a tenant is moved out of an active assignment.

    `assigned_unit` reflects the previous unit assignment with
    `assignment_active=False` and the recorded `move_out_date`.
    """

    message: str


class TenantReassignRequest(BaseModel):
    """Owner payload to reassign a moved-out tenant or transfer an active tenant."""

    model_config = ConfigDict(extra="forbid")

    property_id: uuid.UUID
    unit_id: uuid.UUID
    move_in_date: date | None = None


class TenantReassignResponse(TenantDetailResponse):
    """Response returned after reassigning or transferring an existing tenant.

    `assigned_unit` contains the newly active assignment.
    `previous_assignment` contains the prior assignment details when applicable.
    """

    previous_assignment: AssignedUnitResponse | None = None
    message: str


class TenantSelfResponse(BaseModel):
    """Safe tenant profile and active unit assignment for GET /api/tenant/me."""

    id: uuid.UUID
    full_name: str
    email: EmailStr | None
    phone_number: str | None
    role: UserRole
    preferred_language: str
    is_active: bool
    created_at: datetime
    updated_at: datetime
    assigned_unit: AssignedUnitResponse | None
