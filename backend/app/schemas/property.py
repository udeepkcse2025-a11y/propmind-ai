"""Pydantic schemas for properties, building blocks, and apartment units."""

import uuid
from datetime import datetime
from decimal import Decimal

from pydantic import BaseModel, ConfigDict, Field, field_serializer, field_validator

from app.models.property import PropertyType


def _strip_required(value: str, field_label: str) -> str:
    cleaned = value.strip()
    if not cleaned:
        raise ValueError(f"{field_label} cannot be blank.")
    return cleaned


def _strip_optional(value: str | None) -> str | None:
    if value is None:
        return None
    cleaned = value.strip()
    return cleaned or None


class BuildingBlockCreate(BaseModel):
    """Payload to create a building block inside a property."""

    model_config = ConfigDict(extra="forbid")

    block_name: str = Field(..., min_length=1, max_length=100)
    total_floors: int = Field(..., ge=1, le=200)

    @field_validator("block_name")
    @classmethod
    def clean_block_name(cls, value: str) -> str:
        return _strip_required(value, "Block name")


class BuildingBlockResponse(BaseModel):
    """Building block API response."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    property_id: uuid.UUID
    block_name: str
    total_floors: int


class ApartmentUnitCreate(BaseModel):
    """Payload to create an apartment unit inside a property."""

    model_config = ConfigDict(extra="forbid")

    block_id: uuid.UUID | None = None
    unit_number: str = Field(..., min_length=1, max_length=50)
    floor_number: int = Field(..., ge=0, le=200)
    bedrooms: int = Field(..., ge=0, le=50)
    bathrooms: Decimal = Field(..., gt=0, le=50)
    area_sqft: Decimal = Field(..., gt=0, le=100000)

    @field_validator("unit_number")
    @classmethod
    def clean_unit_number(cls, value: str) -> str:
        return _strip_required(value, "Unit number")


class ApartmentUnitResponse(BaseModel):
    """Apartment unit API response."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    property_id: uuid.UUID
    block_id: uuid.UUID | None
    unit_number: str
    floor_number: int
    bedrooms: int
    bathrooms: Decimal
    area_sqft: Decimal
    created_at: datetime
    updated_at: datetime

    @field_serializer("bathrooms", "area_sqft")
    def serialize_decimal(self, value: Decimal) -> float:
        return float(value)


class PropertyCreate(BaseModel):
    """Payload to create a property (owner_id is always derived from JWT)."""

    model_config = ConfigDict(extra="forbid")

    property_name: str = Field(..., min_length=1, max_length=200)
    property_type: PropertyType
    address: str = Field(..., min_length=1, max_length=500)
    city: str = Field(..., min_length=1, max_length=120)
    state: str = Field(..., min_length=1, max_length=120)
    postal_code: str = Field(..., min_length=1, max_length=20)
    total_floors: int = Field(..., ge=1, le=200)
    description: str | None = Field(default=None, max_length=2000)

    @field_validator("property_name")
    @classmethod
    def clean_name(cls, value: str) -> str:
        return _strip_required(value, "Property name")

    @field_validator("address")
    @classmethod
    def clean_address(cls, value: str) -> str:
        return _strip_required(value, "Address")

    @field_validator("city")
    @classmethod
    def clean_city(cls, value: str) -> str:
        return _strip_required(value, "City")

    @field_validator("state")
    @classmethod
    def clean_state(cls, value: str) -> str:
        return _strip_required(value, "State")

    @field_validator("postal_code")
    @classmethod
    def clean_postal_code(cls, value: str) -> str:
        return _strip_required(value, "Postal code")

    @field_validator("description")
    @classmethod
    def clean_description(cls, value: str | None) -> str | None:
        return _strip_optional(value)


class PropertyUpdate(BaseModel):
    """Partial update payload for a property (owner_id cannot be changed)."""

    model_config = ConfigDict(extra="forbid")

    property_name: str | None = Field(default=None, min_length=1, max_length=200)
    property_type: PropertyType | None = None
    address: str | None = Field(default=None, min_length=1, max_length=500)
    city: str | None = Field(default=None, min_length=1, max_length=120)
    state: str | None = Field(default=None, min_length=1, max_length=120)
    postal_code: str | None = Field(default=None, min_length=1, max_length=20)
    total_floors: int | None = Field(default=None, ge=1, le=200)
    description: str | None = Field(default=None, max_length=2000)

    @field_validator("property_name", "address", "city", "state", "postal_code")
    @classmethod
    def clean_nonblank_if_provided(cls, value: str | None) -> str | None:
        if value is None:
            return None
        return _strip_required(value, "Field")

    @field_validator("description")
    @classmethod
    def clean_description(cls, value: str | None) -> str | None:
        return _strip_optional(value)


class PropertyResponse(BaseModel):
    """Property summary API response."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    owner_id: uuid.UUID
    property_name: str
    property_type: PropertyType
    address: str
    city: str
    state: str
    postal_code: str
    total_floors: int
    description: str | None
    created_at: datetime
    updated_at: datetime


class PropertyDetailResponse(PropertyResponse):
    """Detailed property response including its building blocks and units."""

    blocks: list[BuildingBlockResponse] = []
    units: list[ApartmentUnitResponse] = []
