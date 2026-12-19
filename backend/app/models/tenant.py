"""SQLAlchemy model for owner-controlled tenant-to-unit assignments."""

import uuid
from datetime import date, datetime
from typing import TYPE_CHECKING

from sqlalchemy import (
    UUID,
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    func,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base

if TYPE_CHECKING:
    from app.models.property import ApartmentUnit, Property
    from app.models.user import User


class TenantAssignment(Base):
    """Links a TENANT user account to a specific ApartmentUnit within a Property.

    Database constraints guarantee:
    - `property_id` always matches the unit's actual property (composite FK).
    - At most one ACTIVE tenant can be assigned to a given unit.
    - At most one ACTIVE unit assignment exists per tenant user.
    """

    __tablename__ = "tenant_assignments"
    __table_args__ = (
        # Composite FK ensures property_id always matches apartment_units.property_id
        ForeignKeyConstraint(
            ["unit_id", "property_id"],
            ["apartment_units.id", "apartment_units.property_id"],
            name="fk_tenant_assignments_unit_property",
        ),
        # Partial unique index: at most one active tenant per unit
        Index(
            "uq_active_tenant_per_unit",
            "unit_id",
            unique=True,
            postgresql_where=text("is_active = true"),
        ),
        # Partial unique index: at most one active unit assignment per tenant user
        Index(
            "uq_active_unit_per_tenant",
            "tenant_user_id",
            unique=True,
            postgresql_where=text("is_active = true"),
        ),
        Index("ix_tenant_assignments_property_active", "property_id", "is_active"),
        CheckConstraint(
            "move_out_date IS NULL OR move_in_date IS NULL OR move_out_date >= move_in_date",
            name="ck_tenant_assignments_dates_valid",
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
    onboarded_by_owner_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    move_in_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    move_out_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    is_active: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=True,
        server_default=text("true"),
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

    tenant_user: Mapped["User"] = relationship(
        "User",
        foreign_keys=[tenant_user_id],
        back_populates="tenant_assignments",
    )
    onboarded_by_owner: Mapped["User | None"] = relationship(
        "User",
        foreign_keys=[onboarded_by_owner_id],
    )
    property: Mapped["Property"] = relationship(
        "Property",
        foreign_keys=[property_id],
        overlaps="unit,tenant_assignments",
    )
    unit: Mapped["ApartmentUnit"] = relationship(
        "ApartmentUnit",
        foreign_keys=[unit_id],
        back_populates="tenant_assignments",
        overlaps="property",
    )

    def __repr__(self) -> str:
        return (
            f"<TenantAssignment id={self.id} tenant={self.tenant_user_id} "
            f"unit={self.unit_id} active={self.is_active}>"
        )
