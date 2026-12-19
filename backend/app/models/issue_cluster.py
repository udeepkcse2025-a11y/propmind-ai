"""SQLAlchemy models for recurring infrastructure issue clusters and evidence links."""

import enum
import uuid
from datetime import datetime
from typing import TYPE_CHECKING

from sqlalchemy import (
    UUID,
    Boolean,
    CheckConstraint,
    DateTime,
    Enum,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    String,
    Text,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base
from app.models.complaint import ComplaintCategory

if TYPE_CHECKING:
    from app.models.complaint import Complaint
    from app.models.infrastructure import InfrastructureGroup
    from app.models.property import BuildingBlock, Property
    from app.models.user import User


class ClusterVerificationStatus(str, enum.Enum):
    """Owner verification lifecycle states for a detected shared issue cluster."""

    POSSIBLE_SHARED_ISSUE = "POSSIBLE_SHARED_ISSUE"
    CONFIRMED = "CONFIRMED"
    DISMISSED = "DISMISSED"
    RESOLVED = "RESOLVED"


class RecurringIssueCluster(Base):
    """Evidence-backed grouping of related complaints across different units.

    Never stores fabricated numeric confidence percentages.
    """

    __tablename__ = "recurring_issue_clusters"
    __table_args__ = (
        UniqueConstraint(
            "id",
            "property_id",
            name="uq_recurring_issue_clusters_id_property",
        ),
        UniqueConstraint(
            "property_id",
            "cluster_key",
            name="uq_recurring_issue_clusters_property_key",
        ),
        ForeignKeyConstraint(
            ["block_id", "property_id"],
            ["building_blocks.id", "building_blocks.property_id"],
            name="fk_recurring_clusters_block_property",
        ),
        ForeignKeyConstraint(
            ["infrastructure_group_id", "property_id"],
            ["infrastructure_groups.id", "infrastructure_groups.property_id"],
            name="fk_recurring_clusters_infra_group_property",
        ),
        CheckConstraint(
            "char_length(trim(cluster_key)) > 0",
            name="ck_recurring_clusters_key_nonempty",
        ),
        CheckConstraint(
            "char_length(trim(title)) > 0",
            name="ck_recurring_clusters_title_nonempty",
        ),
        CheckConstraint(
            "last_complaint_at >= first_complaint_at",
            name="ck_recurring_clusters_time_range_valid",
        ),
        Index(
            "ix_recurring_issue_clusters_property_status",
            "property_id",
            "verification_status",
        ),
        Index(
            "ix_recurring_issue_clusters_property_category",
            "property_id",
            "category",
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
    )
    property_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("properties.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    block_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        nullable=True,
        index=True,
    )
    infrastructure_group_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        nullable=True,
        index=True,
    )
    category: Mapped[ComplaintCategory] = mapped_column(
        Enum(
            ComplaintCategory,
            name="complaint_category",
            create_constraint=True,
        ),
        nullable=False,
        index=True,
    )
    cluster_key: Mapped[str] = mapped_column(String(255), nullable=False)
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    common_symptoms: Mapped[list[str] | dict[str, object]] = mapped_column(
        JSONB,
        nullable=False,
        default=list,
        server_default=text("'[]'::jsonb"),
    )
    grouping_reasons: Mapped[list[str]] = mapped_column(
        JSONB,
        nullable=False,
        default=list,
        server_default=text("'[]'::jsonb"),
    )
    evidence_signals: Mapped[list[dict[str, object]]] = mapped_column(
        JSONB,
        nullable=False,
        default=list,
        server_default=text("'[]'::jsonb"),
    )
    # Rule-based heuristic (HIGH / MEDIUM / LOW), NOT a statistical probability.
    attention_level: Mapped[str] = mapped_column(
        String(10),
        nullable=False,
        default="LOW",
        server_default="LOW",
    )
    first_complaint_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
    )
    last_complaint_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
    )
    verification_status: Mapped[ClusterVerificationStatus] = mapped_column(
        Enum(
            ClusterVerificationStatus,
            name="cluster_verification_status",
            create_constraint=True,
        ),
        nullable=False,
        default=ClusterVerificationStatus.POSSIBLE_SHARED_ISSUE,
        server_default="POSSIBLE_SHARED_ISSUE",
        index=True,
    )
    verified_by_owner_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    verified_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    owner_notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    is_demo_data: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=False,
        server_default=text("false"),
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
        onupdate=func.now(),
    )

    property: Mapped["Property"] = relationship(
        "Property",
        foreign_keys=[property_id],
        overlaps="block,infrastructure_group",
    )
    block: Mapped["BuildingBlock | None"] = relationship(
        "BuildingBlock",
        foreign_keys=[block_id],
        primaryjoin=(
            "and_(foreign(RecurringIssueCluster.block_id) == BuildingBlock.id, "
            "foreign(RecurringIssueCluster.property_id) == BuildingBlock.property_id)"
        ),
        overlaps="property,infrastructure_group",
    )
    infrastructure_group: Mapped["InfrastructureGroup | None"] = relationship(
        "InfrastructureGroup",
        foreign_keys=[infrastructure_group_id],
        primaryjoin=(
            "and_(foreign(RecurringIssueCluster.infrastructure_group_id) == InfrastructureGroup.id, "
            "foreign(RecurringIssueCluster.property_id) == InfrastructureGroup.property_id)"
        ),
        overlaps="property,block",
    )
    verified_by_owner: Mapped["User | None"] = relationship(
        "User",
        foreign_keys=[verified_by_owner_id],
    )
    complaint_links: Mapped[list["RecurringIssueClusterComplaint"]] = relationship(
        "RecurringIssueClusterComplaint",
        back_populates="cluster",
        primaryjoin=(
            "and_(RecurringIssueCluster.id == foreign(RecurringIssueClusterComplaint.cluster_id), "
            "RecurringIssueCluster.property_id == foreign(RecurringIssueClusterComplaint.property_id))"
        ),
        cascade="all, delete-orphan",
        passive_deletes=True,
        overlaps="complaint",
    )

    def __repr__(self) -> str:
        return (
            f"<RecurringIssueCluster id={self.id} key={self.cluster_key!r} "
            f"status={self.verification_status.value} property_id={self.property_id}>"
        )


class RecurringIssueClusterComplaint(Base):
    """Join table linking a RecurringIssueCluster to its evidence Complaints.

    Composite foreign keys guarantee the cluster and complaint always belong
    to the exact same property.
    """

    __tablename__ = "recurring_issue_cluster_complaints"
    __table_args__ = (
        ForeignKeyConstraint(
            ["cluster_id", "property_id"],
            ["recurring_issue_clusters.id", "recurring_issue_clusters.property_id"],
            name="fk_cluster_complaints_cluster_property",
            ondelete="CASCADE",
        ),
        ForeignKeyConstraint(
            ["complaint_id", "property_id"],
            ["complaints.id", "complaints.property_id"],
            name="fk_cluster_complaints_complaint_property",
            ondelete="CASCADE",
        ),
        Index(
            "ix_cluster_complaints_property_cluster",
            "property_id",
            "cluster_id",
        ),
        Index(
            "ix_cluster_complaints_property_complaint",
            "property_id",
            "complaint_id",
        ),
    )

    cluster_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        primary_key=True,
        index=True,
    )
    complaint_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        primary_key=True,
        index=True,
    )
    property_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("properties.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    linked_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )

    cluster: Mapped["RecurringIssueCluster"] = relationship(
        "RecurringIssueCluster",
        back_populates="complaint_links",
        primaryjoin=(
            "and_(foreign(RecurringIssueClusterComplaint.cluster_id) == RecurringIssueCluster.id, "
            "foreign(RecurringIssueClusterComplaint.property_id) == RecurringIssueCluster.property_id)"
        ),
        overlaps="complaint",
    )
    complaint: Mapped["Complaint"] = relationship(
        "Complaint",
        primaryjoin=(
            "and_(foreign(RecurringIssueClusterComplaint.complaint_id) == Complaint.id, "
            "foreign(RecurringIssueClusterComplaint.property_id) == Complaint.property_id)"
        ),
        overlaps="cluster,complaint_links",
    )

    def __repr__(self) -> str:
        return (
            f"<RecurringIssueClusterComplaint cluster={self.cluster_id} "
            f"complaint={self.complaint_id} property_id={self.property_id}>"
        )
