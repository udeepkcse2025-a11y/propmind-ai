"""Owner-scoped recurring infrastructure issue detection and verification endpoints."""

import uuid
from datetime import UTC, datetime

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.orm import Session, joinedload, selectinload
from sqlalchemy.sql.base import ExecutableOption

from app.config import settings
from app.database import get_db
from app.dependencies import require_role
from app.models.complaint import Complaint, ComplaintCategory
from app.models.issue_cluster import (
    ClusterVerificationStatus,
    RecurringIssueCluster,
    RecurringIssueClusterComplaint,
)
from app.models.property import ApartmentUnit, Property
from app.models.user import User, UserRole
from app.schemas.insights import (
    ClusterEvidenceComplaint,
    ClusterEvidenceSignal,
    ClusterVerifyRequest,
    DetectIssuesRequest,
    DetectIssuesResponse,
    RecurringIssueClusterDetail,
    RecurringIssueClusterSummary,
)
from app.services.complaint_normalizer import (
    ComplaintNormalizerProvider,
    DisabledComplaintNormalizerProvider,
    GeminiComplaintNormalizerProvider,
)
from app.services.issue_detection import run_recurring_issue_detection

router = APIRouter(prefix="/owner/insights", tags=["Infrastructure Insights (Owner)"])

require_owner = require_role(UserRole.OWNER)


def get_complaint_normalizer_provider() -> ComplaintNormalizerProvider:
    """Return configured Gemini complaint normalizer or a safe disabled fallback."""
    secret = settings.gemini_api_key
    api_key = secret.get_secret_value().strip() if secret is not None else ""
    if not api_key:
        return DisabledComplaintNormalizerProvider()

    return GeminiComplaintNormalizerProvider(
        api_key=api_key,
        model=settings.gemini_vision_model,
        timeout_seconds=settings.ai_request_timeout_seconds,
    )


def _cluster_load_options() -> tuple[ExecutableOption, ...]:
    return (
        joinedload(RecurringIssueCluster.property),
        joinedload(RecurringIssueCluster.block),
        joinedload(RecurringIssueCluster.infrastructure_group),
        selectinload(RecurringIssueCluster.complaint_links)
        .joinedload(RecurringIssueClusterComplaint.complaint)
        .joinedload(Complaint.unit)
        .joinedload(ApartmentUnit.block),
    )


def _serialize_cluster_summary(
    cluster: RecurringIssueCluster,
) -> RecurringIssueClusterSummary:
    complaints = sorted(
        (link.complaint for link in cluster.complaint_links if link.complaint is not None),
        key=lambda c: c.created_at,
    )
    symptoms_raw = cluster.common_symptoms
    common_symptoms = (
        [str(item) for item in symptoms_raw]
        if isinstance(symptoms_raw, list)
        else []
    )
    reasons_raw = cluster.grouping_reasons
    grouping_reasons = (
        [str(item) for item in reasons_raw]
        if isinstance(reasons_raw, list)
        else []
    )
    signals_raw = cluster.evidence_signals
    evidence_signals = [
        ClusterEvidenceSignal(
            key=str(item.get("key", "")),
            label=str(item.get("label", "")),
            matched=bool(item.get("matched", False)),
            detail=str(item.get("detail", "")),
        )
        for item in signals_raw
        if isinstance(item, dict)
    ] if isinstance(signals_raw, list) else []

    affected_unit_ids = sorted({c.unit_id for c in complaints}, key=str)
    affected_unit_numbers = sorted({c.unit.unit_number for c in complaints})
    affected_floors = sorted({c.unit.floor_number for c in complaints})

    return RecurringIssueClusterSummary(
        id=cluster.id,
        property_id=cluster.property_id,
        property_name=cluster.property.property_name,
        block_id=cluster.block_id,
        block_name=cluster.block.block_name if cluster.block is not None else None,
        infrastructure_group_id=cluster.infrastructure_group_id,
        infrastructure_group_name=(
            cluster.infrastructure_group.name
            if cluster.infrastructure_group is not None
            else None
        ),
        infrastructure_connection_verified=cluster.infrastructure_group_id is not None,
        category=cluster.category,
        cluster_key=cluster.cluster_key,
        title=cluster.title,
        common_symptoms=common_symptoms,
        grouping_reasons=grouping_reasons,
        evidence_signals=evidence_signals,
        attention_level=cluster.attention_level or "LOW",
        complaint_ids=[c.id for c in complaints],
        affected_unit_ids=affected_unit_ids,
        affected_unit_numbers=affected_unit_numbers,
        affected_floors=affected_floors,
        first_complaint_at=cluster.first_complaint_at,
        last_complaint_at=cluster.last_complaint_at,
        verification_status=cluster.verification_status,
        verified_by_owner_id=cluster.verified_by_owner_id,
        verified_at=cluster.verified_at,
        owner_notes=cluster.owner_notes,
        is_demo_data=cluster.is_demo_data,
        created_at=cluster.created_at,
        updated_at=cluster.updated_at,
    )


def _serialize_cluster_detail(
    cluster: RecurringIssueCluster,
) -> RecurringIssueClusterDetail:
    summary = _serialize_cluster_summary(cluster)
    complaints = sorted(
        (link.complaint for link in cluster.complaint_links if link.complaint is not None),
        key=lambda c: c.created_at,
    )
    evidence = [
        ClusterEvidenceComplaint(
            id=c.id,
            unit_id=c.unit_id,
            unit_number=c.unit.unit_number,
            floor_number=c.unit.floor_number,
            block_name=c.unit.block.block_name if c.unit.block is not None else None,
            title=c.title,
            description=c.description,
            preferred_language=c.preferred_language,
            original_language=c.original_language,
            normalized_title=c.normalized_title,
            normalized_description=c.normalized_description,
            normalized_symptoms=c.normalized_symptoms,
            normalization_status=c.normalization_status,
            category=c.category,
            status=c.status,
            is_demo_data=c.is_demo_data,
            created_at=c.created_at,
        )
        for c in complaints
    ]
    return RecurringIssueClusterDetail(**summary.model_dump(), complaints=evidence)


@router.post(
    "/detect",
    response_model=DetectIssuesResponse,
    status_code=status.HTTP_200_OK,
    summary="Run recurring infrastructure issue detection for an owned property",
)
async def detect_recurring_issues(
    payload: DetectIssuesRequest,
    current_owner: User = Depends(require_owner),
    db: Session = Depends(get_db),
    normalizer: ComplaintNormalizerProvider = Depends(get_complaint_normalizer_provider),
) -> DetectIssuesResponse:
    """Normalize pending complaints (best-effort) and detect recurring shared issues."""
    owned_prop = db.execute(
        select(Property.id).where(
            Property.id == payload.property_id,
            Property.owner_id == current_owner.id,
        )
    ).scalar_one_or_none()
    if owned_prop is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Property not found.",
        )

    summary = await run_recurring_issue_detection(
        db=db,
        property_id=payload.property_id,
        normalizer=normalizer,
        window_days=payload.window_days,
    )
    return DetectIssuesResponse(
        property_id=summary.property_id,
        window_days=summary.window_days,
        complaints_evaluated=summary.complaints_evaluated,
        normalized_count=summary.normalized_count,
        normalization_skipped_count=summary.normalization_skipped_count,
        normalization_failed_count=summary.normalization_failed_count,
        clusters_created=summary.clusters_created,
        clusters_updated=summary.clusters_updated,
        cluster_ids=list(summary.cluster_ids),
    )


@router.get(
    "/clusters",
    response_model=list[RecurringIssueClusterSummary],
    status_code=status.HTTP_200_OK,
    summary="List recurring issue clusters for properties owned by the authenticated owner",
)
def list_clusters(
    property_id: uuid.UUID | None = Query(default=None),
    verification_status: ClusterVerificationStatus | None = Query(default=None),
    category: ComplaintCategory | None = Query(default=None),
    include_demo: bool = Query(default=True),
    current_owner: User = Depends(require_owner),
    db: Session = Depends(get_db),
) -> list[RecurringIssueClusterSummary]:
    """Return clusters strictly scoped to properties owned by the authenticated owner."""
    if property_id is not None:
        owned_prop = db.execute(
            select(Property.id).where(
                Property.id == property_id,
                Property.owner_id == current_owner.id,
            )
        ).scalar_one_or_none()
        if owned_prop is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Property not found.",
            )

    stmt = (
        select(RecurringIssueCluster)
        .join(Property, RecurringIssueCluster.property_id == Property.id)
        .options(*_cluster_load_options())
        .where(Property.owner_id == current_owner.id)
    )
    if property_id is not None:
        stmt = stmt.where(RecurringIssueCluster.property_id == property_id)
    if verification_status is not None:
        stmt = stmt.where(RecurringIssueCluster.verification_status == verification_status)
    if category is not None:
        stmt = stmt.where(RecurringIssueCluster.category == category)
    if not include_demo:
        stmt = stmt.where(RecurringIssueCluster.is_demo_data.is_(False))

    stmt = stmt.order_by(RecurringIssueCluster.last_complaint_at.desc())
    clusters = db.execute(stmt).scalars().unique().all()
    return [_serialize_cluster_summary(cluster) for cluster in clusters]


@router.get(
    "/clusters/{cluster_id}",
    response_model=RecurringIssueClusterDetail,
    status_code=status.HTTP_200_OK,
    summary="Retrieve detailed evidence for a single recurring issue cluster",
)
def get_cluster_detail(
    cluster_id: uuid.UUID,
    current_owner: User = Depends(require_owner),
    db: Session = Depends(get_db),
) -> RecurringIssueClusterDetail:
    """Return cluster detail only if it belongs to one of the owner's properties."""
    cluster = db.execute(
        select(RecurringIssueCluster)
        .join(Property, RecurringIssueCluster.property_id == Property.id)
        .options(*_cluster_load_options())
        .where(
            RecurringIssueCluster.id == cluster_id,
            Property.owner_id == current_owner.id,
        )
    ).unique().scalar_one_or_none()

    if cluster is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Cluster not found.",
        )
    return _serialize_cluster_detail(cluster)


@router.patch(
    "/clusters/{cluster_id}/verify",
    response_model=RecurringIssueClusterDetail,
    status_code=status.HTTP_200_OK,
    summary="Record owner verification decision for a recurring issue cluster",
)
def verify_cluster(
    cluster_id: uuid.UUID,
    payload: ClusterVerifyRequest,
    current_owner: User = Depends(require_owner),
    db: Session = Depends(get_db),
) -> RecurringIssueClusterDetail:
    """Update owner verification status and audit metadata on an owned property's cluster."""
    cluster = db.execute(
        select(RecurringIssueCluster)
        .join(Property, RecurringIssueCluster.property_id == Property.id)
        .options(*_cluster_load_options())
        .where(
            RecurringIssueCluster.id == cluster_id,
            Property.owner_id == current_owner.id,
        )
    ).unique().scalar_one_or_none()

    if cluster is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Cluster not found.",
        )

    cluster.verification_status = payload.verification_status
    cluster.verified_by_owner_id = current_owner.id
    cluster.verified_at = datetime.now(UTC)
    if payload.owner_notes is not None:
        cluster.owner_notes = payload.owner_notes

    db.commit()
    db.expire_all()
    reloaded = db.execute(
        select(RecurringIssueCluster)
        .options(*_cluster_load_options())
        .where(RecurringIssueCluster.id == cluster_id)
    ).unique().scalar_one()
    return _serialize_cluster_detail(reloaded)
