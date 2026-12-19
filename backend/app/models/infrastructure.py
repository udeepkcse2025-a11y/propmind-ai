"""SQLAlchemy models for explicit property infrastructure topology."""

import enum
import uuid
from datetime import datetime
from typing import TYPE_CHECKING

from sqlalchemy import (
    UUID,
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
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base

if TYPE_CHECKING:
    from app.models.property import ApartmentUnit, BuildingBlock, Property


class InfrastructureGroupType(str, enum.Enum):
    """Supported shared infrastructure connection types."""

    DRAINAGE_STACK = "DRAINAGE_STACK"
    WATER_RISER = "WATER_RISER"
    ELECTRICAL_SHAFT = "ELECTRICAL_SHAFT"
    LIFT_CORE = "LIFT_CORE"
    COMMON_AREA = "COMMON_AREA"
    OTHER = "OTHER"


class InfrastructureGroup(Base):
    """Explicit shared infrastructure connection (e.g., drainage stack) in a property."""

    __tablename__ = "infrastructure_groups"
    __table_args__ = (
        UniqueConstraint(
            "property_id",
            "name",
            name="uq_infrastructure_groups_property_name",
        ),
        UniqueConstraint(
            "id",
            "property_id",
            name="uq_infrastructure_groups_id_property",
        ),
        ForeignKeyConstraint(
            ["block_id", "property_id"],
            ["building_blocks.id", "building_blocks.property_id"],
            name="fk_infrastructure_groups_block_property",
        ),
        CheckConstraint(
            "char_length(trim(name)) > 0",
            name="ck_infrastructure_groups_name_nonempty",
        ),
        Index(
            "ix_infrastructure_groups_property_type",
            "property_id",
            "group_type",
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
    name: Mapped[str] = mapped_column(String(100), nullable=False)
    group_type: Mapped[InfrastructureGroupType] = mapped_column(
        Enum(
            InfrastructureGroupType,
            name="infrastructure_group_type",
            create_constraint=True,
        ),
        nullable=False,
    )
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )

    property: Mapped["Property"] = relationship(
        "Property",
        foreign_keys=[property_id],
        overlaps="block",
    )
    block: Mapped["BuildingBlock | None"] = relationship(
        "BuildingBlock",
        foreign_keys=[block_id],
        primaryjoin=(
            "and_(foreign(InfrastructureGroup.block_id) == BuildingBlock.id, "
            "foreign(InfrastructureGroup.property_id) == BuildingBlock.property_id)"
        ),
        overlaps="property",
    )
    unit_links: Mapped[list["UnitInfrastructureLink"]] = relationship(
        "UnitInfrastructureLink",
        back_populates="group",
        primaryjoin=(
            "and_(InfrastructureGroup.id == foreign(UnitInfrastructureLink.group_id), "
            "InfrastructureGroup.property_id == foreign(UnitInfrastructureLink.property_id))"
        ),
        cascade="all, delete-orphan",
        passive_deletes=True,
        overlaps="unit",
    )

    def __repr__(self) -> str:
        return (
            f"<InfrastructureGroup id={self.id} name={self.name!r} "
            f"type={self.group_type.value} property_id={self.property_id}>"
        )


class UnitInfrastructureLink(Base):
    """Explicit owner-assigned link between an ApartmentUnit and an InfrastructureGroup."""

    __tablename__ = "unit_infrastructure_links"
    __table_args__ = (
        UniqueConstraint(
            "unit_id",
            "group_id",
            name="uq_unit_infrastructure_links_unit_group",
        ),
        ForeignKeyConstraint(
            ["unit_id", "property_id"],
            ["apartment_units.id", "apartment_units.property_id"],
            name="fk_unit_infra_links_unit_property",
            ondelete="CASCADE",
        ),
        ForeignKeyConstraint(
            ["group_id", "property_id"],
            ["infrastructure_groups.id", "infrastructure_groups.property_id"],
            name="fk_unit_infra_links_group_property",
            ondelete="CASCADE",
        ),
        Index(
            "ix_unit_infra_links_property_group",
            "property_id",
            "group_id",
        ),
        Index(
            "ix_unit_infra_links_property_unit",
            "property_id",
            "unit_id",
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
    unit_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        nullable=False,
        index=True,
    )
    group_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        nullable=False,
        index=True,
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )

    group: Mapped["InfrastructureGroup"] = relationship(
        "InfrastructureGroup",
        back_populates="unit_links",
        primaryjoin=(
            "and_(foreign(UnitInfrastructureLink.group_id) == InfrastructureGroup.id, "
            "foreign(UnitInfrastructureLink.property_id) == InfrastructureGroup.property_id)"
        ),
        overlaps="unit",
    )
    unit: Mapped["ApartmentUnit"] = relationship(
        "ApartmentUnit",
        primaryjoin=(
            "and_(foreign(UnitInfrastructureLink.unit_id) == ApartmentUnit.id, "
            "foreign(UnitInfrastructureLink.property_id) == ApartmentUnit.property_id)"
        ),
        overlaps="group,unit_links",
    )

    def __repr__(self) -> str:
        return (
            f"<UnitInfrastructureLink unit={self.unit_id} "
            f"group={self.group_id} property_id={self.property_id}>"
        )
