"""Pydantic schemas for tenant invitations, phone OTP verification, and activation."""

import re
import uuid
from datetime import date, datetime
from decimal import Decimal

from pydantic import (
    BaseModel,
    ConfigDict,
    EmailStr,
    Field,
    field_validator,
    model_validator,
)

from app.models.invitation import InvitationStatus
from app.services.phone import normalize_indian_phone

_LANGUAGE_PATTERN = re.compile(r"^[a-z]{2,3}(-[a-z0-9]{2,8})?$")
_OTP_PATTERN = re.compile(r"^\d{6}$")


class TenantInvitationCreateRequest(BaseModel):
    """Owner payload to invite a new tenant to an available owned apartment unit."""

    model_config = ConfigDict(extra="forbid")

    tenant_name: str = Field(..., min_length=2, max_length=150)
    tenant_phone: str = Field(..., min_length=10, max_length=25)
    tenant_email: EmailStr | None = None
    property_id: uuid.UUID
    unit_id: uuid.UUID
    preferred_language: str = Field(default="en", min_length=2, max_length=20)
    rent_amount: Decimal | None = Field(default=None, ge=0, max_digits=12, decimal_places=2)
    lease_start_date: date | None = None
    lease_end_date: date | None = None

    @field_validator("tenant_name")
    @classmethod
    def clean_name(cls, value: str) -> str:
        cleaned = value.strip()
        if len(cleaned) < 2:
            raise ValueError("Tenant name must contain at least 2 non-whitespace characters.")
        return cleaned

    @field_validator("tenant_phone")
    @classmethod
    def clean_phone(cls, value: str) -> str:
        return normalize_indian_phone(value)

    @field_validator("tenant_email", mode="before")
    @classmethod
    def clean_email(cls, value: object) -> str | None:
        if value is None:
            return None
        cleaned = str(value).strip().lower()
        return cleaned or None

    @field_validator("preferred_language")
    @classmethod
    def clean_language(cls, value: str) -> str:
        cleaned = value.strip().lower()
        if not _LANGUAGE_PATTERN.match(cleaned):
            raise ValueError("Preferred language must be a valid language tag (e.g., 'en', 'hi', 'ta', 'te', 'ml').")
        return cleaned

    @model_validator(mode="after")
    def validate_lease_dates(self) -> "TenantInvitationCreateRequest":
        if (
            self.lease_start_date is not None
            and self.lease_end_date is not None
            and self.lease_end_date < self.lease_start_date
        ):
            raise ValueError("Lease end date cannot be earlier than lease start date.")
        return self


class TenantInvitationResponse(BaseModel):
    """Owner-facing summary of a tenant invitation (never exposes tokens or hashes)."""

    id: uuid.UUID
    property_id: uuid.UUID
    property_name: str
    block_name: str | None
    unit_id: uuid.UUID
    unit_number: str
    floor_number: int
    tenant_name: str
    tenant_phone: str
    tenant_email: EmailStr | None
    preferred_language: str
    invitation_status: InvitationStatus
    rent_amount: float | None
    lease_start_date: date | None
    lease_end_date: date | None
    resend_count: int
    last_sent_at: datetime
    expires_at: datetime
    accepted_at: datetime | None
    revoked_at: datetime | None
    created_at: datetime
    updated_at: datetime


class TenantInvitationWithLinkResponse(TenantInvitationResponse):
    """One-time response returned on invitation creation or resend."""

    invitation_url: str
    whatsapp_share_message: str
    whatsapp_share_url: str


class PublicInvitationPreviewResponse(BaseModel):
    """Minimal safe preview returned to an unauthenticated tenant opening an invite link."""

    invitation_status: InvitationStatus
    tenant_name: str | None = None
    masked_phone: str | None = None
    preferred_language: str | None = None
    property_name: str | None = None
    block_name: str | None = None
    unit_number: str | None = None
    floor_number: int | None = None
    rent_amount: float | None = None
    lease_start_date: date | None = None
    lease_end_date: date | None = None
    expires_at: datetime | None = None
    otp_required: bool = False
    otp_verified: bool = False
    existing_account_detected: bool = False
    message: str


class OTPVerifyRequest(BaseModel):
    """Tenant payload to verify a 6-digit SMS OTP for their invitation."""

    model_config = ConfigDict(extra="forbid")

    otp_code: str = Field(..., min_length=6, max_length=6)

    @field_validator("otp_code")
    @classmethod
    def validate_otp_digits(cls, value: str) -> str:
        cleaned = value.strip()
        if not _OTP_PATTERN.match(cleaned):
            raise ValueError("OTP must be a 6-digit numeric code.")
        return cleaned


class OTPStatusResponse(BaseModel):
    """Safe status response for send-otp and verify-otp calls.

    `development_otp` is strictly omitted (`None`, excluded from JSON) unless
    `OTP_PROVIDER=development` is explicitly enabled in a non-production environment.
    """

    message: str
    masked_phone: str
    expires_in_seconds: int | None = None
    resend_after_seconds: int | None = None
    otp_verified: bool = False
    development_otp: str | None = None


class TenantInvitationActivateRequest(BaseModel):
    """Tenant payload to confirm apartment and activate their account."""

    model_config = ConfigDict(extra="forbid")

    confirm_apartment: bool = True
    password: str = Field(..., min_length=8, max_length=128)
    confirm_password: str | None = Field(default=None, min_length=1, max_length=128)
    preferred_language: str | None = Field(default=None, min_length=2, max_length=20)
    tenant_email: EmailStr | None = None

    @field_validator("password")
    @classmethod
    def validate_password_strength(cls, value: str) -> str:
        if not any(ch.isalpha() for ch in value) or not any(ch.isdigit() for ch in value):
            raise ValueError("Password must contain at least one letter and one number.")
        return value

    @model_validator(mode="after")
    def validate_confirm_password(self) -> "TenantInvitationActivateRequest":
        if self.confirm_password is not None and self.confirm_password != self.password:
            raise ValueError("Passwords do not match.")
        return self

    @field_validator("preferred_language")
    @classmethod
    def clean_language(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip().lower()
        if not _LANGUAGE_PATTERN.match(cleaned):
            raise ValueError("Preferred language must be a valid language tag.")
        return cleaned

    @field_validator("tenant_email", mode="before")
    @classmethod
    def clean_email(cls, value: object) -> str | None:
        if value is None:
            return None
        cleaned = str(value).strip().lower()
        return cleaned or None


class TenantInvitationActivateResponse(BaseModel):
    """Safe response returned when a tenant completes invitation activation."""

    message: str
    user_id: uuid.UUID
    assignment_id: uuid.UUID
    property_name: str
    block_name: str | None
    unit_number: str
    preferred_language: str
    invitation_status: InvitationStatus
    reused_existing_account: bool = False
    access_token: str
    token_type: str = "bearer"
    expires_in: int
