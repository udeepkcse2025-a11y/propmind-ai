"""Pydantic schemas for Vision AI complaint draft suggestions."""

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from app.models.complaint import ComplaintCategory


class VisionComplaintSuggestionResponse(BaseModel):
    """Untrusted draft suggestion returned by Vision AI for tenant review.

    Security & honesty guarantees:
    - Never includes a complaint priority (server-controlled).
    - Never includes fabricated numerical confidence scores.
    - `needs_review` is always `True` — tenants must review and submit manually.
    """

    model_config = ConfigDict(extra="forbid")

    suggested_title: str = Field(..., min_length=1, max_length=200)
    suggested_category: ComplaintCategory
    suggested_description: str = Field(..., min_length=1, max_length=4000)
    language: str = Field(..., min_length=2, max_length=20)
    is_uncertain: bool
    uncertainty_reason: str | None = Field(default=None, max_length=500)
    needs_review: Literal[True] = True
    provider_notice: str = Field(..., min_length=1, max_length=300)
