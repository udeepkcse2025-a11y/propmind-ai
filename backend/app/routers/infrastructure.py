"""Owner-scoped infrastructure topology management endpoints."""

import uuid

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy import delete, func, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, selectinload

from app.database import get_db
from app.dependencies import require_role
from app.models.infrastructure import InfrastructureGroup, UnitInfrastructureLink
from app.models.issue_cluster import RecurringIssueCluster
from app.models.property import ApartmentUnit, BuildingBlock, Property
from app.models.user import User, UserRole
from app.schemas.infrastructure import (
    InfrastructureGroupCreate,
    InfrastructureGroupResponse,
    InfrastructureGroupUnitsUpdate,
)

router = APIRouter(
    prefix="/owner/properties/{property_id}/infrastructure",
    tags=["Infrastructure Topology (Owner)"],
)

require_owner = require_role(UserRole.OWNER)


def _get_owned_property(
    db: Session,
    property_id: uuid.UUID,
    owner_id: uuid.UUID,
) -> Property:
    prop = db.execute(
        select(Property).where(
            Property.id == property_id,
            Property.owner_id == owner_id,
        )
    ).scalar_one_or_none()
    if prop is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Property not found.",
        )
    return prop


def _get_owned_group(
    db: Session,
    property_id: uuid.UUID,
    group_id: uuid.UUID,
) -> InfrastructureGroup:
    group = db.execute(
        select(InfrastructureGroup)
        .options(
            selectinload(InfrastructureGroup.block),
            selectinload(InfrastructureGroup.unit_links),
        )
        .where(
            InfrastructureGroup.id == group_id,
            InfrastructureGroup.property_id == property_id,
        )
    ).scalar_one_or_none()
    if group is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Infrastructure group not found.",
        )
    return group


def _serialize_group(group: InfrastructureGroup) -> InfrastructureGroupResponse:
    return InfrastructureGroupResponse(
        id=group.id,
        property_id=group.property_id,
        block_id=group.block_id,
        block_name=group.block.block_name if group.block is not None else None,
        name=group.name,
        group_type=group.group_type,
        notes=group.notes,
        unit_ids=sorted((link.unit_id for link in group.unit_links), key=str),
        created_at=group.created_at,
    )


@router.get(
    "",
    response_model=list[InfrastructureGroupResponse],
    status_code=status.HTTP_200_OK,
    summary="List infrastructure groups and linked units for an owned property",
)
def list_infrastructure_groups(
    property_id: uuid.UUID,
    current_owner: User = Depends(require_owner),
    db: Session = Depends(get_db),
) -> list[InfrastructureGroupResponse]:
    """Return all explicit infrastructure groups for the owner's property."""
    prop = _get_owned_property(db, property_id, current_owner.id)
    stmt = (
        select(InfrastructureGroup)
        .options(
            selectinload(InfrastructureGroup.block),
            selectinload(InfrastructureGroup.unit_links),
        )
        .where(InfrastructureGroup.property_id == prop.id)
        .order_by(InfrastructureGroup.name.asc())
    )
    groups = db.execute(stmt).scalars().unique().all()
    return [_serialize_group(group) for group in groups]


@router.post(
    "",
    response_model=InfrastructureGroupResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Create a shared infrastructure group within an owned property",
)
def create_infrastructure_group(
    property_id: uuid.UUID,
    payload: InfrastructureGroupCreate,
    current_owner: User = Depends(require_owner),
    db: Session = Depends(get_db),
) -> InfrastructureGroupResponse:
    """Create a drainage stack, water riser, shaft, or other group in an owned property."""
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

    duplicate = db.execute(
        select(InfrastructureGroup.id).where(
            InfrastructureGroup.property_id == prop.id,
            func.lower(InfrastructureGroup.name) == payload.name.lower(),
        )
    ).scalar_one_or_none()
    if duplicate is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An infrastructure group with this name already exists in this property.",
        )

    group = InfrastructureGroup(
        property_id=prop.id,
        block_id=payload.block_id,
        name=payload.name,
        group_type=payload.group_type,
        notes=payload.notes,
    )
    db.add(group)
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An infrastructure group with this name already exists in this property.",
        ) from exc

    loaded = _get_owned_group(db, prop.id, group.id)
    return _serialize_group(loaded)


@router.put(
    "/{group_id}/units",
    response_model=InfrastructureGroupResponse,
    status_code=status.HTTP_200_OK,
    summary="Replace apartment units explicitly linked to an infrastructure group",
)
def replace_infrastructure_group_units(
    property_id: uuid.UUID,
    group_id: uuid.UUID,
    payload: InfrastructureGroupUnitsUpdate,
    current_owner: User = Depends(require_owner),
    db: Session = Depends(get_db),
) -> InfrastructureGroupResponse:
    """Explicitly assign apartment units to a group, enforcing same-property ownership."""
    prop = _get_owned_property(db, property_id, current_owner.id)
    group = _get_owned_group(db, prop.id, group_id)

    # Deduplicate while preserving deterministic behavior
    requested_ids = set(payload.unit_ids)
    if requested_ids:
        valid_unit_ids = set(
            db.execute(
                select(ApartmentUnit.id).where(
                    ApartmentUnit.property_id == prop.id,
                    ApartmentUnit.id.in_(requested_ids),
                )
            )
            .scalars()
            .all()
        )
        if valid_unit_ids != requested_ids:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="One or more apartment units were not found in this property.",
            )

    db.execute(
        delete(UnitInfrastructureLink).where(
            UnitInfrastructureLink.property_id == prop.id,
            UnitInfrastructureLink.group_id == group.id,
        )
    )
    for unit_id in sorted(requested_ids, key=str):
        db.add(
            UnitInfrastructureLink(
                property_id=prop.id,
                unit_id=unit_id,
                group_id=group.id,
            )
        )

    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Unable to update infrastructure unit links.",
        ) from exc

    db.expire_all()
    loaded = _get_owned_group(db, prop.id, group.id)
    return _serialize_group(loaded)


@router.delete(
    "/{group_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Delete an infrastructure group without deleting units or complaints",
)
def delete_infrastructure_group(
    property_id: uuid.UUID,
    group_id: uuid.UUID,
    current_owner: User = Depends(require_owner),
    db: Session = Depends(get_db),
) -> Response:
    """Delete a group and its unit links; units, complaints, and clusters are preserved."""
    prop = _get_owned_property(db, property_id, current_owner.id)
    group = _get_owned_group(db, prop.id, group_id)

    # Detach any recurring issue clusters pointing at this group before deletion
    db.execute(
        update(RecurringIssueCluster)
        .where(
            RecurringIssueCluster.property_id == prop.id,
            RecurringIssueCluster.infrastructure_group_id == group.id,
        )
        .values(infrastructure_group_id=None)
    )

    db.delete(group)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
