"""Owner-scoped property, building block, and apartment unit endpoints."""

import uuid

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, selectinload

from app.database import get_db
from app.dependencies import require_role
from app.models.property import ApartmentUnit, BuildingBlock, Property
from app.models.user import User, UserRole
from app.schemas.property import (
    ApartmentUnitCreate,
    ApartmentUnitResponse,
    BuildingBlockCreate,
    BuildingBlockResponse,
    PropertyCreate,
    PropertyDetailResponse,
    PropertyResponse,
    PropertyUpdate,
)

router = APIRouter(prefix="/properties", tags=["Properties"])

require_owner = require_role(UserRole.OWNER)


def _get_owned_property(
    db: Session,
    property_id: uuid.UUID,
    owner_id: uuid.UUID,
    *,
    load_children: bool = False,
) -> Property:
    """Fetch a property owned by `owner_id` or return 404 to prevent leakage."""
    stmt = select(Property).where(
        Property.id == property_id,
        Property.owner_id == owner_id,
    )
    if load_children:
        stmt = stmt.options(
            selectinload(Property.blocks),
            selectinload(Property.units),
        )

    prop = db.execute(stmt).scalar_one_or_none()
    if prop is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Property not found.",
        )
    return prop


@router.post(
    "",
    response_model=PropertyResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Create a new property for the authenticated owner",
)
def create_property(
    payload: PropertyCreate,
    current_owner: User = Depends(require_owner),
    db: Session = Depends(get_db),
) -> Property:
    """Create a residential property owned by the authenticated OWNER."""
    prop = Property(
        owner_id=current_owner.id,
        property_name=payload.property_name,
        property_type=payload.property_type,
        address=payload.address,
        city=payload.city,
        state=payload.state,
        postal_code=payload.postal_code,
        total_floors=payload.total_floors,
        description=payload.description,
    )
    db.add(prop)
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Unable to create property with the provided data.",
        ) from exc

    db.refresh(prop)
    return prop


@router.get(
    "",
    response_model=list[PropertyResponse],
    status_code=status.HTTP_200_OK,
    summary="List properties owned by the authenticated owner",
)
def list_properties(
    current_owner: User = Depends(require_owner),
    db: Session = Depends(get_db),
) -> list[Property]:
    """Return all properties belonging to the authenticated OWNER."""
    stmt = (
        select(Property)
        .where(Property.owner_id == current_owner.id)
        .order_by(Property.created_at.desc())
    )
    return list(db.execute(stmt).scalars().all())


@router.get(
    "/{property_id}",
    response_model=PropertyDetailResponse,
    status_code=status.HTTP_200_OK,
    summary="Get property details including blocks and units",
)
def get_property(
    property_id: uuid.UUID,
    current_owner: User = Depends(require_owner),
    db: Session = Depends(get_db),
) -> Property:
    """Return a single property with its building blocks and apartment units."""
    return _get_owned_property(db, property_id, current_owner.id, load_children=True)


@router.patch(
    "/{property_id}",
    response_model=PropertyResponse,
    status_code=status.HTTP_200_OK,
    summary="Update a property owned by the authenticated owner",
)
def update_property(
    property_id: uuid.UUID,
    payload: PropertyUpdate,
    current_owner: User = Depends(require_owner),
    db: Session = Depends(get_db),
) -> Property:
    """Partially update an existing property owned by the authenticated OWNER."""
    prop = _get_owned_property(db, property_id, current_owner.id)
    updates = payload.model_dump(exclude_unset=True)

    for field, value in updates.items():
        setattr(prop, field, value)

    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Unable to update property with the provided data.",
        ) from exc

    db.refresh(prop)
    return prop


@router.delete(
    "/{property_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Delete a property owned by the authenticated owner",
)
def delete_property(
    property_id: uuid.UUID,
    current_owner: User = Depends(require_owner),
    db: Session = Depends(get_db),
) -> Response:
    """Delete an owned property along with its cascading blocks and units."""
    prop = _get_owned_property(db, property_id, current_owner.id)
    db.delete(prop)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post(
    "/{property_id}/blocks",
    response_model=BuildingBlockResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Create a building block within an owned property",
)
def create_block(
    property_id: uuid.UUID,
    payload: BuildingBlockCreate,
    current_owner: User = Depends(require_owner),
    db: Session = Depends(get_db),
) -> BuildingBlock:
    """Create a building block inside a property owned by the authenticated OWNER."""
    prop = _get_owned_property(db, property_id, current_owner.id)

    duplicate = db.execute(
        select(BuildingBlock.id).where(
            BuildingBlock.property_id == prop.id,
            func.lower(BuildingBlock.block_name) == payload.block_name.lower(),
        )
    ).scalar_one_or_none()
    if duplicate is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A building block with this name already exists in this property.",
        )

    block = BuildingBlock(
        property_id=prop.id,
        block_name=payload.block_name,
        total_floors=payload.total_floors,
    )
    db.add(block)
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A building block with this name already exists in this property.",
        ) from exc

    db.refresh(block)
    return block


@router.get(
    "/{property_id}/blocks",
    response_model=list[BuildingBlockResponse],
    status_code=status.HTTP_200_OK,
    summary="List building blocks for an owned property",
)
def list_blocks(
    property_id: uuid.UUID,
    current_owner: User = Depends(require_owner),
    db: Session = Depends(get_db),
) -> list[BuildingBlock]:
    """Return all building blocks belonging to an owned property."""
    prop = _get_owned_property(db, property_id, current_owner.id)
    stmt = (
        select(BuildingBlock)
        .where(BuildingBlock.property_id == prop.id)
        .order_by(BuildingBlock.block_name.asc())
    )
    return list(db.execute(stmt).scalars().all())


@router.post(
    "/{property_id}/units",
    response_model=ApartmentUnitResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Create an apartment unit within an owned property",
)
def create_unit(
    property_id: uuid.UUID,
    payload: ApartmentUnitCreate,
    current_owner: User = Depends(require_owner),
    db: Session = Depends(get_db),
) -> ApartmentUnit:
    """Create an apartment unit inside an owned property.

    If `block_id` is supplied, the block must belong to the same property
    (returns 404 otherwise to avoid leaking resources from other properties).
    """
    prop = _get_owned_property(db, property_id, current_owner.id)

    if payload.block_id is not None:
        block = db.execute(
            select(BuildingBlock.id).where(
                BuildingBlock.id == payload.block_id,
                BuildingBlock.property_id == prop.id,
            )
        ).scalar_one_or_none()
        if block is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Building block not found in this property.",
            )

    duplicate_unit = db.execute(
        select(ApartmentUnit.id).where(
            ApartmentUnit.property_id == prop.id,
            func.lower(ApartmentUnit.unit_number) == payload.unit_number.lower(),
        )
    ).scalar_one_or_none()
    if duplicate_unit is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A unit with this unit number already exists in this property.",
        )

    unit = ApartmentUnit(
        property_id=prop.id,
        block_id=payload.block_id,
        unit_number=payload.unit_number,
        floor_number=payload.floor_number,
        bedrooms=payload.bedrooms,
        bathrooms=payload.bathrooms,
        area_sqft=payload.area_sqft,
    )
    db.add(unit)
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A unit with this unit number already exists in this property.",
        ) from exc

    db.refresh(unit)
    return unit


@router.get(
    "/{property_id}/units",
    response_model=list[ApartmentUnitResponse],
    status_code=status.HTTP_200_OK,
    summary="List apartment units for an owned property",
)
def list_units(
    property_id: uuid.UUID,
    block_id: uuid.UUID | None = Query(default=None),
    current_owner: User = Depends(require_owner),
    db: Session = Depends(get_db),
) -> list[ApartmentUnit]:
    """Return all apartment units in an owned property (optionally filtered by block)."""
    prop = _get_owned_property(db, property_id, current_owner.id)

    stmt = select(ApartmentUnit).where(ApartmentUnit.property_id == prop.id)

    if block_id is not None:
        owned_block = db.execute(
            select(BuildingBlock.id).where(
                BuildingBlock.id == block_id,
                BuildingBlock.property_id == prop.id,
            )
        ).scalar_one_or_none()
        if owned_block is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Building block not found in this property.",
            )
        stmt = stmt.where(ApartmentUnit.block_id == block_id)

    stmt = stmt.order_by(ApartmentUnit.floor_number.asc(), ApartmentUnit.unit_number.asc())
    return list(db.execute(stmt).scalars().all())
