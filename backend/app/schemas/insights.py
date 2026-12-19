"""Pydantic schemas for recurring infrastructure issue detection and clusters."""

import uuid
from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.models.complaint import (
    ComplaintCategory,
    ComplaintNormalizationStatus,
    ComplaintStatus,
)
from app.models.issue_cluster import ClusterVerificationStatus


class DetectIssuesRequest(BaseModel):
    """Payload to run recurring issue detection for an owned property."""

    model_config = ConfigDict(extra="forbid")

    property_id: uuid.UUID
    window_days: int = Field(default=30, ge=1, le=365)


class DetectIssuesResponse(BaseModel):
    """Summary returned after running detection on a property."""

    property_id: uuid.UUID
    window_days: int
    complaints_evaluated: int
    normalized_count: int
    normalization_skipped_count: int
    normalization_failed_count: int
    clusters_created: int
    clusters_updated: int
    cluster_ids: list[uuid.UUID]


class ClusterVerifyRequest(BaseModel):
    """Owner verification action on a detected recurring issue cluster."""

    model_config = ConfigDict(extra="forbid")

    verification_status: ClusterVerificationStatus
    owner_notes: str | None = Field(default=None, max_length=2000)

    @field_validator("owner_notes")
    @classmethod
    def clean_notes(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        return cleaned or None


class ClusterEvidenceComplaint(BaseModel):
    """Evidence complaint record preserving original text alongside normalized English."""

    id: uuid.UUID
    unit_id: uuid.UUID
    unit_number: str
    floor_number: int
    block_name: str | None
    title: str
    description: str
    preferred_language: str
    original_language: str | None
    normalized_title: str | None
    normalized_description: str | None
    normalized_symptoms: dict[str, object] | None
    normalization_status: ComplaintNormalizationStatus
    category: ComplaintCategory
    status: ComplaintStatus
    is_demo_data: bool
    created_at: datetime


class ClusterEvidenceSignal(BaseModel):
    """Structured evidence signal supporting or weakening a cluster."""

    key: str
    label: str
    matched: bool
    detail: str


class RecurringIssueClusterSummary(BaseModel):
    """Evidence-backed cluster summary with zero fabricated confidence percentages.

    `attention_level` (HIGH / MEDIUM / LOW) is a rule-based heuristic, NOT a probability.
    """

    id: uuid.UUID
    property_id: uuid.UUID
    property_name: str
    block_id: uuid.UUID | None
    block_name: str | None
    infrastructure_group_id: uuid.UUID | None
    infrastructure_group_name: str | None
    infrastructure_connection_verified: bool
    category: ComplaintCategory
    cluster_key: str
    title: str
    common_symptoms: list[str]
    grouping_reasons: list[str]
    evidence_signals: list[ClusterEvidenceSignal] = Field(default_factory=list)
    attention_level: str = "LOW"
    complaint_ids: list[uuid.UUID]
    affected_unit_ids: list[uuid.UUID]
    affected_unit_numbers: list[str]
    affected_floors: list[int]
    first_complaint_at: datetime
    last_complaint_at: datetime
    verification_status: ClusterVerificationStatus
    verified_by_owner_id: uuid.UUID | None
    verified_at: datetime | None
    owner_notes: str | None
    is_demo_data: bool
    created_at: datetime
    updated_at: datetime


class RecurringIssueClusterDetail(RecurringIssueClusterSummary):
    """Cluster summary enriched with full complaint evidence records."""

    complaints: list[ClusterEvidenceComplaint]
