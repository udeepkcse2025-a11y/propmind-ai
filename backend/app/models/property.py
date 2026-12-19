"""SQLAlchemy models for residential properties, building blocks, and apartment units."""

import enum
import uuid
from datetime import datetime
from decimal import Decimal
from typing import TYPE_CHECKING

from sqlalchemy import (
    UUID,
    CheckConstraint,
    DateTime,
    Enum,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Integer,
    Numeric,
    String,
    Text,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base

if TYPE_CHECKING:
    from app.models.tenant import TenantAssignment
    from app.models.user import User


class PropertyType(str, enum.Enum):
    """Supported residential property classifications."""

    APARTMENT = "APARTMENT"
    INDEPENDENT_HOUSE = "INDEPENDENT_HOUSE"
    RESIDENTIAL_COMPLEX = "RESIDENTIAL_COMPLEX"


class Property(Base):
    """Residential property owned and managed by a single OWNER user."""

    __tablename__ = "properties"
    __table_args__ = (
        CheckConstraint("char_length(trim(property_name)) > 0", name="ck_properties_name_nonempty"),
        CheckConstraint("char_length(trim(address)) > 0", name="ck_properties_address_nonempty"),
        CheckConstraint("char_length(trim(city)) > 0", name="ck_properties_city_nonempty"),
        CheckConstraint("char_length(trim(state)) > 0", name="ck_properties_state_nonempty"),
        CheckConstraint("char_length(trim(postal_code)) > 0", name="ck_properties_postal_nonempty"),
        CheckConstraint("total_floors >= 1", name="ck_properties_total_floors_positive"),
        Index("ix_properties_owner_created", "owner_id", "created_at"),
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
    property_name: Mapped[str] = mapped_column(String(200), nullable=False)
    property_type: Mapped[PropertyType] = mapped_column(
        Enum(PropertyType, name="property_type", create_constraint=True),
        nullable=False,
    )
    address: Mapped[str] = mapped_column(String(500), nullable=False)
    city: Mapped[str] = mapped_column(String(120), nullable=False, index=True)
    state: Mapped[str] = mapped_column(String(120), nullable=False)
    postal_code: Mapped[str] = mapped_column(String(20), nullable=False)
    total_floors: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
        default=1,
        server_default=text("1"),
    )
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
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

    owner: Mapped["User"] = relationship("User", back_populates="properties")
    blocks: Mapped[list["BuildingBlock"]] = relationship(
        "BuildingBlock",
        back_populates="property",
        cascade="all, delete-orphan",
        passive_deletes=True,
        order_by="BuildingBlock.block_name",
    )
    units: Mapped[list["ApartmentUnit"]] = relationship(
        "ApartmentUnit",
        back_populates="property",
        cascade="all, delete-orphan",
        passive_deletes=True,
        order_by="ApartmentUnit.floor_number, ApartmentUnit.unit_number",
        overlaps="block,units",
    )

    def __repr__(self) -> str:
        return f"<Property id={self.id} name={self.property_name!r} owner_id={self.owner_id}>"


class BuildingBlock(Base):
    """Optional building block or wing within a property."""

    __tablename__ = "building_blocks"
    __table_args__ = (
        UniqueConstraint("property_id", "block_name", name="uq_building_blocks_property_name"),
        UniqueConstraint("id", "property_id", name="uq_building_blocks_id_property"),
        CheckConstraint("char_length(trim(block_name)) > 0", name="ck_building_blocks_name_nonempty"),
        CheckConstraint("total_floors >= 1", name="ck_building_blocks_total_floors_positive"),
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
    block_name: Mapped[str] = mapped_column(String(100), nullable=False)
    total_floors: Mapped[int] = mapped_column(Integer, nullable=False)

    property: Mapped["Property"] = relationship("Property", back_populates="blocks")
    units: Mapped[list["ApartmentUnit"]] = relationship(
        "ApartmentUnit",
        back_populates="block",
        primaryjoin=(
            "and_(BuildingBlock.id == foreign(ApartmentUnit.block_id), "
            "BuildingBlock.property_id == foreign(ApartmentUnit.property_id))"
        ),
        overlaps="property,units",
    )

    def __repr__(self) -> str:
        return f"<BuildingBlock id={self.id} name={self.block_name!r} property_id={self.property_id}>"


class ApartmentUnit(Base):
    """Individual apartment/unit belonging to a property (and optionally a block)."""

    __tablename__ = "apartment_units"
    __table_args__ = (
        UniqueConstraint(
            "property_id",
            "unit_number",
            name="uq_apartment_units_property_unit_number",
        ),
        UniqueConstraint(
            "id",
            "property_id",
            name="uq_apartment_units_id_property",
        ),
        # Composite FK guarantees a unit's block always belongs to the same property
        ForeignKeyConstraint(
            ["block_id", "property_id"],
            ["building_blocks.id", "building_blocks.property_id"],
            name="fk_apartment_units_block_property",
        ),
        CheckConstraint("char_length(trim(unit_number)) > 0", name="ck_apartment_units_number_nonempty"),
        CheckConstraint("floor_number >= 0", name="ck_apartment_units_floor_nonnegative"),
        CheckConstraint("bedrooms >= 0", name="ck_apartment_units_bedrooms_nonnegative"),
        CheckConstraint("bathrooms > 0", name="ck_apartment_units_bathrooms_positive"),
        CheckConstraint("area_sqft > 0", name="ck_apartment_units_area_positive"),
        Index("ix_apartment_units_property_floor", "property_id", "floor_number"),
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
    unit_number: Mapped[str] = mapped_column(String(50), nullable=False)
    floor_number: Mapped[int] = mapped_column(Integer, nullable=False)
    bedrooms: Mapped[int] = mapped_column(Integer, nullable=False)
    bathrooms: Mapped[Decimal] = mapped_column(Numeric(4, 1), nullable=False)
    area_sqft: Mapped[Decimal] = mapped_column(Numeric(10, 2), nullable=False)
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
        back_populates="units",
        overlaps="block,units",
    )
    block: Mapped["BuildingBlock | None"] = relationship(
        "BuildingBlock",
        back_populates="units",
        primaryjoin=(
            "and_(foreign(ApartmentUnit.block_id) == BuildingBlock.id, "
            "foreign(ApartmentUnit.property_id) == BuildingBlock.property_id)"
        ),
        overlaps="property,units",
    )
    tenant_assignments: Mapped[list["TenantAssignment"]] = relationship(
        "TenantAssignment",
        back_populates="unit",
        foreign_keys="TenantAssignment.unit_id",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )

    def __repr__(self) -> str:
        return (
            f"<ApartmentUnit id={self.id} unit={self.unit_number!r} "
            f"property_id={self.property_id}>"
        )
