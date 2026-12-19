"""Pydantic schemas for authentication requests and safe user responses."""

import re
import uuid
from datetime import datetime

from pydantic import (
    BaseModel,
    ConfigDict,
    EmailStr,
    Field,
    field_validator,
    model_validator,
)

from app.models.user import UserRole
from app.services.phone import normalize_indian_phone

_PHONE_PATTERN = re.compile(r"^\+?[0-9\s\-().]{7,20}$")
_LANGUAGE_PATTERN = re.compile(r"^[a-z]{2,3}(-[a-z0-9]{2,8})?$")


class RegisterRequest(BaseModel):
    """Payload for account registration (OWNER allowed in Phase 2 Task 1)."""

    model_config = ConfigDict(extra="forbid")

    full_name: str = Field(..., min_length=2, max_length=150)
    email: EmailStr
    phone_number: str | None = Field(default=None, max_length=30)
    password: str = Field(..., min_length=8, max_length=128)
    role: UserRole = Field(default=UserRole.OWNER)
    preferred_language: str = Field(default="en", min_length=2, max_length=20)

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

    @field_validator("password")
    @classmethod
    def validate_password_strength(cls, value: str) -> str:
        if not any(ch.isalpha() for ch in value) or not any(ch.isdigit() for ch in value):
            raise ValueError("Password must contain at least one letter and one number.")
        return value

    @field_validator("preferred_language")
    @classmethod
    def normalize_language(cls, value: str) -> str:
        cleaned = value.strip().lower()
        if not _LANGUAGE_PATTERN.match(cleaned):
            raise ValueError("Preferred language must be a valid language tag (e.g., 'en', 'hi', 'es', 'en-US').")
        return cleaned


class LoginRequest(BaseModel):
    """Credentials payload for JWT login (email+password or phone_number+password)."""

    model_config = ConfigDict(extra="forbid")

    email: EmailStr | None = None
    phone_number: str | None = Field(default=None, min_length=10, max_length=25)
    password: str = Field(..., min_length=1, max_length=128)

    @field_validator("email")
    @classmethod
    def normalize_email(cls, value: EmailStr | None) -> str | None:
        if value is None:
            return None
        return str(value).strip().lower()

    @field_validator("phone_number")
    @classmethod
    def normalize_phone(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        if not cleaned:
            return None
        return normalize_indian_phone(cleaned)

    @model_validator(mode="after")
    def require_one_identifier(self) -> "LoginRequest":
        if bool(self.email) == bool(self.phone_number):
            raise ValueError("Provide either email or phone_number, but not both.")
        return self


class UserResponse(BaseModel):
    """Safe user profile returned by API endpoints (never includes hashed_password)."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    full_name: str
    email: EmailStr | None
    phone_number: str | None
    role: UserRole
    preferred_language: str
    is_active: bool
    created_at: datetime
    updated_at: datetime


class TokenResponse(BaseModel):
    """JWT access token response returned upon successful login."""

    access_token: str
    token_type: str = "bearer"
    expires_in: int
    user: UserResponse
