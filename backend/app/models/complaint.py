"""SQLAlchemy model, enums, and status transition rules for tenant complaints."""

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

if TYPE_CHECKING:
    from app.models.attachment import ComplaintAttachment
    from app.models.property import ApartmentUnit, Property
    from app.models.user import User


class ComplaintCategory(str, enum.Enum):
    """Supported maintenance/infrastructure complaint categories."""

    PLUMBING = "PLUMBING"
    ELECTRICAL = "ELECTRICAL"
    CLEANING = "CLEANING"
    STRUCTURAL = "STRUCTURAL"
    SECURITY = "SECURITY"
    LIFT = "LIFT"
    DRAINAGE = "DRAINAGE"
    OTHER = "OTHER"


class ComplaintPriority(str, enum.Enum):
    """Complaint severity/priority levels."""

    LOW = "LOW"
    MEDIUM = "MEDIUM"
    HIGH = "HIGH"
    CRITICAL = "CRITICAL"


class ComplaintStatus(str, enum.Enum):
    """Complaint lifecycle statuses."""

    OPEN = "OPEN"
    ACKNOWLEDGED = "ACKNOWLEDGED"
    IN_PROGRESS = "IN_PROGRESS"
    RESOLVED = "RESOLVED"
    CLOSED = "CLOSED"


class ComplaintNormalizationStatus(str, enum.Enum):
    """Status of multilingual normalization for a complaint."""

    PENDING = "PENDING"
    NORMALIZED = "NORMALIZED"
    SKIPPED = "SKIPPED"
    FAILED = "FAILED"


class ComplaintTranslationStatus(str, enum.Enum):
    """Status of translating a tenant complaint into the owner's preferred language."""

    PENDING = "PENDING"
    DONE = "DONE"
    SKIPPED = "SKIPPED"
    FAILED = "FAILED"


# Allowed owner-controlled lifecycle transitions
ALLOWED_STATUS_TRANSITIONS: dict[ComplaintStatus, frozenset[ComplaintStatus]] = {
    ComplaintStatus.OPEN: frozenset({
        ComplaintStatus.ACKNOWLEDGED,
        ComplaintStatus.IN_PROGRESS,
        ComplaintStatus.CLOSED,
    }),
    ComplaintStatus.ACKNOWLEDGED: frozenset({
        ComplaintStatus.IN_PROGRESS,
        ComplaintStatus.RESOLVED,
        ComplaintStatus.CLOSED,
    }),
    ComplaintStatus.IN_PROGRESS: frozenset({
        ComplaintStatus.RESOLVED,
        ComplaintStatus.CLOSED,
    }),
    ComplaintStatus.RESOLVED: frozenset({
        ComplaintStatus.CLOSED,
        ComplaintStatus.IN_PROGRESS,
    }),
    ComplaintStatus.CLOSED: frozenset(),
}


class Complaint(Base):
    """Maintenance complaint submitted by an assigned tenant for their unit."""

    __tablename__ = "complaints"
    __table_args__ = (
        # Composite FK guarantees property_id always matches apartment_units.property_id
        ForeignKeyConstraint(
            ["unit_id", "property_id"],
            ["apartment_units.id", "apartment_units.property_id"],
            name="fk_complaints_unit_property",
        ),
        CheckConstraint("char_length(trim(title)) > 0", name="ck_complaints_title_nonempty"),
        CheckConstraint(
            "char_length(trim(description)) > 0",
            name="ck_complaints_description_nonempty",
        ),
        CheckConstraint(
            "char_length(trim(preferred_language)) > 0",
            name="ck_complaints_preferred_language_nonempty",
        ),
        UniqueConstraint("id", "property_id", name="uq_complaints_id_property"),
        Index("ix_complaints_property_status", "property_id", "status"),
        Index("ix_complaints_property_created", "property_id", "created_at"),
        Index(
            "ix_complaints_property_category_created",
            "property_id",
            "category",
            "created_at",
        ),
        Index("ix_complaints_tenant_created", "tenant_user_id", "created_at"),
        Index(
            "ix_complaints_property_category_priority",
            "property_id",
            "category",
            "priority",
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
    )
    tenant_user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    property_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("properties.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    unit_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("apartment_units.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False)
    category: Mapped[ComplaintCategory] = mapped_column(
        Enum(ComplaintCategory, name="complaint_category", create_constraint=True),
        nullable=False,
        index=True,
    )
    priority: Mapped[ComplaintPriority] = mapped_column(
        Enum(ComplaintPriority, name="complaint_priority", create_constraint=True),
        nullable=False,
        default=ComplaintPriority.MEDIUM,
        server_default="MEDIUM",
        index=True,
    )
    status: Mapped[ComplaintStatus] = mapped_column(
        Enum(ComplaintStatus, name="complaint_status", create_constraint=True),
        nullable=False,
        default=ComplaintStatus.OPEN,
        server_default="OPEN",
        index=True,
    )
    preferred_language: Mapped[str] = mapped_column(
        String(20),
        nullable=False,
        default="en",
        server_default="en",
    )
    original_language: Mapped[str | None] = mapped_column(
        String(20),
        nullable=True,
    )
    normalized_title: Mapped[str | None] = mapped_column(
        String(200),
        nullable=True,
    )
    normalized_description: Mapped[str | None] = mapped_column(
        Text,
        nullable=True,
    )
    normalized_symptoms: Mapped[dict[str, object] | None] = mapped_column(
        JSONB,
        nullable=True,
    )
    normalization_status: Mapped[ComplaintNormalizationStatus] = mapped_column(
        Enum(
            ComplaintNormalizationStatus,
            name="complaint_normalization_status",
            create_constraint=True,
        ),
        nullable=False,
        default=ComplaintNormalizationStatus.PENDING,
        server_default="PENDING",
        index=True,
    )
    is_demo_data: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=False,
        server_default=text("false"),
    )
    assigned_worker_name: Mapped[str | None] = mapped_column(
        String(120),
        nullable=True,
    )
    assigned_worker_phone: Mapped[str | None] = mapped_column(
        String(30),
        nullable=True,
    )
    assigned_worker_role: Mapped[str | None] = mapped_column(
        String(50),
        nullable=True,
    )
    scheduled_visit_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    owner_language_title: Mapped[str | None] = mapped_column(
        String(200),
        nullable=True,
    )
    owner_language_description: Mapped[str | None] = mapped_column(
        Text,
        nullable=True,
    )
    owner_language_code: Mapped[str | None] = mapped_column(
        String(20),
        nullable=True,
    )
    translation_status: Mapped[ComplaintTranslationStatus] = mapped_column(
        Enum(
            ComplaintTranslationStatus,
            name="complaint_translation_status",
            create_constraint=True,
        ),
        nullable=False,
        default=ComplaintTranslationStatus.PENDING,
        server_default="PENDING",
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

    tenant_user: Mapped["User"] = relationship("User", foreign_keys=[tenant_user_id])
    property: Mapped["Property"] = relationship(
        "Property",
        foreign_keys=[property_id],
        overlaps="unit",
    )
    unit: Mapped["ApartmentUnit"] = relationship(
        "ApartmentUnit",
        foreign_keys=[unit_id],
        overlaps="property",
    )
    attachments: Mapped[list["ComplaintAttachment"]] = relationship(
        "ComplaintAttachment",
        back_populates="complaint",
        cascade="all, delete-orphan",
        passive_deletes=True,
        order_by="ComplaintAttachment.uploaded_at",
    )

    def __repr__(self) -> str:
        return (
            f"<Complaint id={self.id} category={self.category.value} "
            f"status={self.status.value} unit={self.unit_id}>"
        )
