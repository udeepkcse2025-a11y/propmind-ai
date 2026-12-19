"""Pydantic schemas for owner-managed property infrastructure topology."""

import uuid
from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.models.infrastructure import InfrastructureGroupType


class InfrastructureGroupCreate(BaseModel):
    """Payload to create a shared infrastructure group within an owned property."""

    model_config = ConfigDict(extra="forbid")

    name: str = Field(..., min_length=1, max_length=100)
    group_type: InfrastructureGroupType
    block_id: uuid.UUID | None = None
    notes: str | None = Field(default=None, max_length=2000)

    @field_validator("name")
    @classmethod
    def clean_name(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Infrastructure group name cannot be blank.")
        return cleaned

    @field_validator("notes")
    @classmethod
    def clean_notes(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        return cleaned or None


class InfrastructureGroupUnitsUpdate(BaseModel):
    """Payload replacing the explicit set of apartment units linked to a group."""

    model_config = ConfigDict(extra="forbid")

    unit_ids: list[uuid.UUID] = Field(default_factory=list)


class InfrastructureGroupResponse(BaseModel):
    """Infrastructure group summary including explicitly linked unit IDs."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    property_id: uuid.UUID
    block_id: uuid.UUID | None
    block_name: str | None = None
    name: str
    group_type: InfrastructureGroupType
    notes: str | None
    unit_ids: list[uuid.UUID] = Field(default_factory=list)
    created_at: datetime
