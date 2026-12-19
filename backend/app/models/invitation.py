"""SQLAlchemy models for secure tenant invitations and phone OTP verification."""

import enum
import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import TYPE_CHECKING

from sqlalchemy import (
    UUID,
    CheckConstraint,
    Date,
    DateTime,
    Enum,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Integer,
    Numeric,
    String,
    func,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base

if TYPE_CHECKING:
    from app.models.property import ApartmentUnit, Property
    from app.models.tenant import TenantAssignment
    from app.models.user import User


class InvitationStatus(str, enum.Enum):
    """Lifecycle states for an owner-issued tenant invitation."""

    INVITED = "INVITED"
    ACTIVE = "ACTIVE"
    EXPIRED = "EXPIRED"
    REVOKED = "REVOKED"
    CANCELLED = "CANCELLED"


class TenantInvitation(Base):
    """Single-use, hashed-token invitation linking a future tenant to an owned unit."""

    __tablename__ = "tenant_invitations"
    __table_args__ = (
        ForeignKeyConstraint(
            ["unit_id", "property_id"],
            ["apartment_units.id", "apartment_units.property_id"],
            name="fk_tenant_invitations_unit_property",
        ),
        Index(
            "uq_active_invitation_phone_unit",
            "tenant_phone",
            "unit_id",
            unique=True,
            postgresql_where=text("invitation_status = 'INVITED'"),
        ),
        Index("ix_tenant_invitations_owner_status", "owner_id", "invitation_status"),
        Index("ix_tenant_invitations_property_status", "property_id", "invitation_status"),
        CheckConstraint("char_length(trim(tenant_name)) > 0", name="ck_tenant_invitations_name_nonempty"),
        CheckConstraint("char_length(trim(tenant_phone)) > 0", name="ck_tenant_invitations_phone_nonempty"),
        CheckConstraint(
            "tenant_email IS NULL OR tenant_email = lower(tenant_email)",
            name="ck_tenant_invitations_email_lowercase",
        ),
        CheckConstraint(
            "char_length(trim(preferred_language)) > 0",
            name="ck_tenant_invitations_language_nonempty",
        ),
        CheckConstraint(
            "char_length(trim(invitation_token_hash)) > 0",
            name="ck_tenant_invitations_token_hash_nonempty",
        ),
        CheckConstraint(
            "rent_amount IS NULL OR rent_amount >= 0",
            name="ck_tenant_invitations_rent_nonnegative",
        ),
        CheckConstraint(
            "lease_end_date IS NULL OR lease_start_date IS NULL OR lease_end_date >= lease_start_date",
            name="ck_tenant_invitations_lease_dates_valid",
        ),
        CheckConstraint("resend_count >= 0", name="ck_tenant_invitations_resend_nonnegative"),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
    )
    owner_id: Mapped[uuid.UUID] = mapped_column(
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
    activated_user_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    activated_assignment_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("tenant_assignments.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    tenant_name: Mapped[str] = mapped_column(String(150), nullable=False)
    tenant_phone: Mapped[str] = mapped_column(String(20), nullable=False, index=True)
    tenant_email: Mapped[str | None] = mapped_column(String(255), nullable=True)
    preferred_language: Mapped[str] = mapped_column(
        String(20),
        nullable=False,
        default="en",
        server_default="en",
    )
    # SHA-256 hex digest of the cryptographically random invitation token (never raw)
    invitation_token_hash: Mapped[str] = mapped_column(
        String(64),
        unique=True,
        index=True,
        nullable=False,
    )
    invitation_status: Mapped[InvitationStatus] = mapped_column(
        Enum(InvitationStatus, name="invitation_status", create_constraint=True),
        nullable=False,
        default=InvitationStatus.INVITED,
        server_default="INVITED",
    )
    rent_amount: Mapped[Decimal | None] = mapped_column(Numeric(12, 2), nullable=True)
    lease_start_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    lease_end_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    resend_count: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
        default=0,
        server_default=text("0"),
    )
    last_sent_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    accepted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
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

    owner: Mapped["User"] = relationship("User", foreign_keys=[owner_id])
    activated_user: Mapped["User | None"] = relationship("User", foreign_keys=[activated_user_id])
    activated_assignment: Mapped["TenantAssignment | None"] = relationship(
        "TenantAssignment",
        foreign_keys=[activated_assignment_id],
    )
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
    otps: Mapped[list["InvitationOTP"]] = relationship(
        "InvitationOTP",
        back_populates="invitation",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )

    def __repr__(self) -> str:
        return (
            f"<TenantInvitation id={self.id} unit={self.unit_id} "
            f"status={self.invitation_status.value}>"
        )


class InvitationOTP(Base):
    """Hashed, rate-limited, single-use phone OTP bound to a single invitation."""

    __tablename__ = "invitation_otps"
    __table_args__ = (
        Index("ix_invitation_otps_invitation_created", "invitation_id", "created_at"),
        CheckConstraint("attempt_count >= 0", name="ck_invitation_otps_attempt_nonnegative"),
        CheckConstraint("max_attempts >= 1", name="ck_invitation_otps_max_attempts_positive"),
        CheckConstraint("char_length(trim(otp_hash)) > 0", name="ck_invitation_otps_hash_nonempty"),
        CheckConstraint("char_length(trim(phone_number)) > 0", name="ck_invitation_otps_phone_nonempty"),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
    )
    invitation_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("tenant_invitations.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    phone_number: Mapped[str] = mapped_column(String(20), nullable=False)
    # HMAC-SHA256 hex digest bound to invitation_id + phone_number + otp_code
    otp_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    attempt_count: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
        default=0,
        server_default=text("0"),
    )
    max_attempts: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
        default=5,
        server_default=text("5"),
    )
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    verified_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    invalidated_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )

    invitation: Mapped["TenantInvitation"] = relationship(
        "TenantInvitation",
        back_populates="otps",
    )

    def __repr__(self) -> str:
        return f"<InvitationOTP id={self.id} invitation={self.invitation_id}>"
