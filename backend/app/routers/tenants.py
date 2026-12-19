"""Owner-controlled tenant onboarding endpoints and tenant self-profile endpoint."""

import secrets
import uuid
from datetime import date

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from sqlalchemy.orm import Session, joinedload
from sqlalchemy.sql.base import ExecutableOption

from app.database import get_db
from app.dependencies import require_role
from app.models.property import ApartmentUnit, Property
from app.models.tenant import TenantAssignment
from app.models.user import User, UserRole
from app.schemas.tenant import (
    AssignedUnitResponse,
    TenantDetailResponse,
    TenantMoveOutRequest,
    TenantMoveOutResponse,
    TenantOnboardRequest,
    TenantOnboardResponse,
    TenantReassignRequest,
    TenantReassignResponse,
    TenantSelfResponse,
    TenantSummaryResponse,
)
from app.security import hash_password

owner_router = APIRouter(prefix="/tenants", tags=["Tenants (Owner)"])
tenant_router = APIRouter(prefix="/tenant", tags=["Tenant Self"])

require_owner = require_role(UserRole.OWNER)
require_tenant = require_role(UserRole.TENANT)


def _generate_temporary_password() -> str:
    """Generate a strong random one-time password containing letters and digits."""
    # Guaranteed mix of uppercase, lowercase, digits, and URL-safe entropy
    return f"Pm{secrets.token_urlsafe(12)}9"


def _build_assigned_unit_response(assignment: TenantAssignment) -> AssignedUnitResponse:
    unit = assignment.unit
    prop = assignment.property
    block = unit.block
    return AssignedUnitResponse(
        assignment_id=assignment.id,
        property_id=prop.id,
        property_name=prop.property_name,
        property_type=prop.property_type,
        address=prop.address,
        city=prop.city,
        state=prop.state,
        postal_code=prop.postal_code,
        block_id=block.id if block is not None else None,
        block_name=block.block_name if block is not None else None,
        unit_id=unit.id,
        unit_number=unit.unit_number,
        floor_number=unit.floor_number,
        bedrooms=unit.bedrooms,
        bathrooms=float(unit.bathrooms),
        area_sqft=float(unit.area_sqft),
        move_in_date=assignment.move_in_date,
        move_out_date=assignment.move_out_date,
        assignment_active=assignment.is_active,
    )


def _build_tenant_summary(assignment: TenantAssignment) -> TenantSummaryResponse:
    user = assignment.tenant_user
    return TenantSummaryResponse(
        id=user.id,
        full_name=user.full_name,
        email=user.email,
        phone_number=user.phone_number,
        role=user.role,
        preferred_language=user.preferred_language,
        is_active=user.is_active,
        created_at=user.created_at,
        updated_at=user.updated_at,
        assigned_unit=_build_assigned_unit_response(assignment),
    )


def _build_tenant_detail(assignment: TenantAssignment) -> TenantDetailResponse:
    summary = _build_tenant_summary(assignment)
    return TenantDetailResponse(
        **summary.model_dump(),
        onboarded_at=assignment.created_at,
    )


def _assignment_load_options() -> tuple[ExecutableOption, ...]:
    return (
        joinedload(TenantAssignment.tenant_user),
        joinedload(TenantAssignment.property),
        joinedload(TenantAssignment.unit).joinedload(ApartmentUnit.block),
    )


@owner_router.post(
    "",
    response_model=TenantOnboardResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Onboard a tenant into a unit owned by the authenticated owner",
)
def onboard_tenant(
    payload: TenantOnboardRequest,
    current_owner: User = Depends(require_owner),
    db: Session = Depends(get_db),
) -> TenantOnboardResponse:
    """Create a TENANT user account and atomically assign them to an owned unit.

    Returns 404 when the unit does not exist or belongs to another owner,
    and 409 when the email is already registered or the unit already has an
    active tenant.
    """
    # Verify unit exists AND belongs to a property owned by the authenticated owner
    owned_unit_row = db.execute(
        select(ApartmentUnit, Property)
        .join(Property, ApartmentUnit.property_id == Property.id)
        .where(
            ApartmentUnit.id == payload.unit_id,
            Property.owner_id == current_owner.id,
        )
    ).first()
    if owned_unit_row is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Apartment unit not found.",
        )

    unit, prop = owned_unit_row

    # Check if unit already has an active tenant
    existing_active = db.execute(
        select(TenantAssignment.id).where(
            TenantAssignment.unit_id == unit.id,
            TenantAssignment.is_active.is_(True),
        )
    ).scalar_one_or_none()
    if existing_active is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This apartment unit already has an active tenant assigned.",
        )

    # Check email uniqueness across all accounts
    existing_email = db.execute(
        select(User.id).where(User.email == payload.email)
    ).scalar_one_or_none()
    if existing_email is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email address already exists.",
        )

    generated_password: str | None = None
    if payload.temporary_password is not None:
        plain_password = payload.temporary_password
        password_notice = (
            "Tenant account created with the provided temporary password. "
            "Share it securely and instruct the tenant to change it once password updates are enabled."
        )
    else:
        generated_password = _generate_temporary_password()
        plain_password = generated_password
        password_notice = (
            "Save this one-time temporary password now and share it securely with the tenant. "
            "It is hashed with Argon2id and will not be shown again."
        )

    tenant_user = User(
        full_name=payload.full_name,
        email=payload.email,
        phone_number=payload.phone_number,
        hashed_password=hash_password(plain_password),
        role=UserRole.TENANT,
        preferred_language=payload.preferred_language,
        is_active=True,
    )
    db.add(tenant_user)
    try:
        db.flush()  # Populate tenant_user.id within the same transaction
    except IntegrityError as exc:
        db.rollback()
        err_text = str(getattr(exc, "orig", exc)).lower()
        if "uq_users_tenant_phone_number" in err_text:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="A tenant account with this phone number already exists.",
            ) from exc
        if "ix_users_email" in err_text or "email" in err_text:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="An account with this email address already exists.",
            ) from exc
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Unable to onboard tenant due to a conflicting record.",
        ) from exc

    assignment = TenantAssignment(
        tenant_user_id=tenant_user.id,
        property_id=prop.id,
        unit_id=unit.id,
        onboarded_by_owner_id=current_owner.id,
        move_in_date=payload.move_in_date,
        is_active=True,
    )
    db.add(assignment)

    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        err_text = str(getattr(exc, "orig", exc)).lower()
        if "uq_active_tenant_per_unit" in err_text:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="This apartment unit already has an active tenant assigned.",
            ) from exc
        if "uq_users_tenant_phone_number" in err_text:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="A tenant account with this phone number already exists.",
            ) from exc
        if "ix_users_email" in err_text or "email" in err_text:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="An account with this email address already exists.",
            ) from exc
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Unable to onboard tenant due to a conflicting record.",
        ) from exc

    loaded_assignment = db.execute(
        select(TenantAssignment)
        .options(*_assignment_load_options())
        .where(TenantAssignment.id == assignment.id)
    ).scalar_one()

    detail = _build_tenant_detail(loaded_assignment)
    return TenantOnboardResponse(
        **detail.model_dump(),
        temporary_password=generated_password,
        password_notice=password_notice,
    )


@owner_router.get(
    "",
    response_model=list[TenantSummaryResponse],
    status_code=status.HTTP_200_OK,
    summary="List tenants assigned to properties owned by the authenticated owner",
)
def list_tenants(
    property_id: uuid.UUID | None = Query(default=None),
    unit_id: uuid.UUID | None = Query(default=None),
    active_only: bool = Query(default=True),
    current_owner: User = Depends(require_owner),
    db: Session = Depends(get_db),
) -> list[TenantSummaryResponse]:
    """Return tenants strictly scoped to properties owned by the authenticated owner."""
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

    if unit_id is not None:
        owned_unit = db.execute(
            select(ApartmentUnit.id)
            .join(Property, ApartmentUnit.property_id == Property.id)
            .where(
                ApartmentUnit.id == unit_id,
                Property.owner_id == current_owner.id,
            )
        ).scalar_one_or_none()
        if owned_unit is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Apartment unit not found.",
            )

    stmt = (
        select(TenantAssignment)
        .join(Property, TenantAssignment.property_id == Property.id)
        .options(*_assignment_load_options())
        .where(Property.owner_id == current_owner.id)
    )
    if property_id is not None:
        stmt = stmt.where(TenantAssignment.property_id == property_id)
    if unit_id is not None:
        stmt = stmt.where(TenantAssignment.unit_id == unit_id)
    if active_only:
        stmt = stmt.where(TenantAssignment.is_active.is_(True))

    stmt = stmt.order_by(TenantAssignment.created_at.desc())
    assignments = db.execute(stmt).scalars().unique().all()
    return [_build_tenant_summary(item) for item in assignments]


@owner_router.get(
    "/{tenant_id}",
    response_model=TenantDetailResponse,
    status_code=status.HTTP_200_OK,
    summary="View details for a tenant assigned to an owned property",
)
def get_tenant_detail(
    tenant_id: uuid.UUID,
    current_owner: User = Depends(require_owner),
    db: Session = Depends(get_db),
) -> TenantDetailResponse:
    """Return a tenant's profile and unit assignment if within the owner's scope."""
    assignment = db.execute(
        select(TenantAssignment)
        .join(Property, TenantAssignment.property_id == Property.id)
        .options(*_assignment_load_options())
        .where(
            TenantAssignment.tenant_user_id == tenant_id,
            Property.owner_id == current_owner.id,
        )
        .order_by(TenantAssignment.is_active.desc(), TenantAssignment.created_at.desc())
    ).scalars().first()

    if assignment is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Tenant not found.",
        )

    return _build_tenant_detail(assignment)


@owner_router.post(
    "/{tenant_id}/move-out",
    response_model=TenantMoveOutResponse,
    status_code=status.HTTP_200_OK,
    summary="Move out an active tenant from their assigned apartment unit",
)
def move_out_tenant(
    tenant_id: uuid.UUID,
    payload: TenantMoveOutRequest | None = None,
    current_owner: User = Depends(require_owner),
    db: Session = Depends(get_db),
) -> TenantMoveOutResponse:
    """Deactivate a tenant's active assignment while preserving all historical data.

    - Preserves the tenant User account, TenantAssignment history, complaints, and attachments.
    - Frees the apartment unit for future active tenant assignments.
    - Returns 404 when the tenant does not exist or has no assignment under this owner.
    - Returns 409 when the tenant has already moved out (no active assignment).
    """
    assignments = db.execute(
        select(TenantAssignment)
        .join(Property, TenantAssignment.property_id == Property.id)
        .where(
            TenantAssignment.tenant_user_id == tenant_id,
            Property.owner_id == current_owner.id,
        )
        .order_by(TenantAssignment.is_active.desc(), TenantAssignment.created_at.desc())
        .with_for_update(of=TenantAssignment)
    ).scalars().all()

    if not assignments:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Tenant not found.",
        )

    active_assignment = next((item for item in assignments if item.is_active), None)
    if active_assignment is None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This tenant has already moved out and has no active unit assignment.",
        )

    effective_move_out_date = (
        payload.move_out_date
        if payload is not None and payload.move_out_date is not None
        else date.today()
    )

    if (
        active_assignment.move_in_date is not None
        and effective_move_out_date < active_assignment.move_in_date
    ):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=(
                f"Move-out date cannot be earlier than the move-in date "
                f"({active_assignment.move_in_date.isoformat()})."
            ),
        )

    active_assignment.is_active = False
    active_assignment.move_out_date = effective_move_out_date

    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Unable to complete tenant move-out due to a data constraint.",
        ) from exc

    loaded_assignment = db.execute(
        select(TenantAssignment)
        .options(*_assignment_load_options())
        .where(TenantAssignment.id == active_assignment.id)
    ).scalar_one()

    detail = _build_tenant_detail(loaded_assignment)
    return TenantMoveOutResponse(
        **detail.model_dump(),
        message=(
            f"Tenant moved out of unit {loaded_assignment.unit.unit_number} successfully. "
            "The unit is now available and all historical records have been preserved."
        ),
    )


@owner_router.post(
    "/{tenant_id}/reassign",
    response_model=TenantReassignResponse,
    status_code=status.HTTP_200_OK,
    summary="Reassign a moved-out tenant or transfer an active tenant to another owned unit",
)
def reassign_tenant(
    tenant_id: uuid.UUID,
    payload: TenantReassignRequest,
    current_owner: User = Depends(require_owner),
    db: Session = Depends(get_db),
) -> TenantReassignResponse:
    """Atomically assign an existing TENANT user to a vacant owned apartment unit.

    Supports:
    - Previously moved-out tenants returning to a new unit under the same owner.
    - Active tenants transferring to another unit (same or different owned property).

    Preserves the existing User account, all prior TenantAssignment rows,
    complaints, and attachments.
    """
    # 1. Lock the tenant User row to serialize concurrent reassignments for this tenant
    tenant_user = db.execute(
        select(User)
        .where(User.id == tenant_id, User.role == UserRole.TENANT)
        .with_for_update()
    ).scalar_one_or_none()
    if tenant_user is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Tenant not found.",
        )

    # 2. Verify target property belongs to the authenticated owner
    target_property = db.execute(
        select(Property).where(
            Property.id == payload.property_id,
            Property.owner_id == current_owner.id,
        )
    ).scalar_one_or_none()
    if target_property is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Target property not found.",
        )

    # 3. Lock target unit and verify it belongs to the target property
    target_unit = db.execute(
        select(ApartmentUnit)
        .where(
            ApartmentUnit.id == payload.unit_id,
            ApartmentUnit.property_id == target_property.id,
        )
        .with_for_update()
    ).scalar_one_or_none()
    if target_unit is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Target apartment unit not found in the selected property.",
        )

    # 4. Lock all assignments for this tenant (no outer join so FOR UPDATE is safe)
    all_assignments = db.execute(
        select(TenantAssignment)
        .where(TenantAssignment.tenant_user_id == tenant_user.id)
        .order_by(TenantAssignment.is_active.desc(), TenantAssignment.created_at.desc())
        .with_for_update()
    ).scalars().all()

    owned_property_ids = set(
        db.execute(
            select(Property.id).where(Property.owner_id == current_owner.id)
        ).scalars().all()
    )

    owner_assignments = [
        item for item in all_assignments if item.property_id in owned_property_ids
    ]
    if not owner_assignments:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Tenant not found.",
        )

    active_anywhere = next((item for item in all_assignments if item.is_active), None)
    effective_move_in_date = payload.move_in_date or date.today()
    previous_assignment: TenantAssignment | None = None
    is_transfer = False

    if active_anywhere is not None:
        # Tenant has an active assignment somewhere
        if active_anywhere.property_id not in owned_property_ids:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="This tenant currently has an active assignment under another property owner.",
            )
        if active_anywhere.unit_id == target_unit.id:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="The tenant is already assigned to this apartment unit.",
            )
        if (
            active_anywhere.move_in_date is not None
            and effective_move_in_date < active_anywhere.move_in_date
        ):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=(
                    f"Move-in date cannot be earlier than the current assignment's "
                    f"move-in date ({active_anywhere.move_in_date.isoformat()})."
                ),
            )
        previous_assignment = active_anywhere
        is_transfer = True
    else:
        # Previously moved-out tenant: pick most recent assignment under this owner
        previous_assignment = max(
            owner_assignments,
            key=lambda item: (
                item.move_out_date or date.min,
                item.created_at,
            ),
        )
        if (
            previous_assignment.move_out_date is not None
            and effective_move_in_date < previous_assignment.move_out_date
        ):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=(
                    f"Move-in date cannot be earlier than the previous move-out date "
                    f"({previous_assignment.move_out_date.isoformat()})."
                ),
            )

    # 5. Ensure target unit is vacant (serialized by target_unit row lock + partial unique index)
    occupied_assignment_id = db.execute(
        select(TenantAssignment.id)
        .where(
            TenantAssignment.unit_id == target_unit.id,
            TenantAssignment.is_active.is_(True),
        )
        .with_for_update()
    ).scalar_one_or_none()
    if occupied_assignment_id is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="The target apartment unit already has an active tenant assigned.",
        )

    previous_assignment_id = previous_assignment.id if previous_assignment is not None else None

    # 6. Atomically close old assignment (if active transfer) and insert new active assignment
    try:
        if is_transfer and previous_assignment is not None:
            previous_assignment.is_active = False
            previous_assignment.move_out_date = effective_move_in_date
            # Flush so partial unique index uq_active_unit_per_tenant releases before insert
            db.flush()

        new_assignment = TenantAssignment(
            tenant_user_id=tenant_user.id,
            property_id=target_property.id,
            unit_id=target_unit.id,
            onboarded_by_owner_id=current_owner.id,
            move_in_date=effective_move_in_date,
            is_active=True,
        )
        db.add(new_assignment)
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        err_text = str(getattr(exc, "orig", exc)).lower()
        if "uq_active_tenant_per_unit" in err_text:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="The target apartment unit already has an active tenant assigned.",
            ) from exc
        if "uq_active_unit_per_tenant" in err_text:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="This tenant already has an active apartment assignment.",
            ) from exc
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Unable to reassign tenant due to a conflicting assignment record.",
        ) from exc
    except SQLAlchemyError as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Unable to complete tenant reassignment due to a database error.",
        ) from exc

    # 7. Reload new (and previous) assignments with full related details
    loaded_new = db.execute(
        select(TenantAssignment)
        .options(*_assignment_load_options())
        .where(TenantAssignment.id == new_assignment.id)
    ).scalar_one()

    loaded_previous: AssignedUnitResponse | None = None
    if previous_assignment_id is not None:
        prev_row = db.execute(
            select(TenantAssignment)
            .options(*_assignment_load_options())
            .where(TenantAssignment.id == previous_assignment_id)
        ).scalar_one()
        loaded_previous = _build_assigned_unit_response(prev_row)

    detail = _build_tenant_detail(loaded_new)
    action_label = "transferred" if is_transfer else "reassigned"
    return TenantReassignResponse(
        **detail.model_dump(),
        previous_assignment=loaded_previous,
        message=(
            f"Tenant {action_label} to {loaded_new.property.property_name}, "
            f"Unit {loaded_new.unit.unit_number} successfully. "
            "All historical assignments, complaints, and attachments have been preserved."
        ),
    )


@tenant_router.get(
    "/me",
    response_model=TenantSelfResponse,
    status_code=status.HTTP_200_OK,
    summary="Get the authenticated tenant's own profile and assigned unit",
)
def get_my_tenant_profile(
    current_tenant: User = Depends(require_tenant),
    db: Session = Depends(get_db),
) -> TenantSelfResponse:
    """Return the authenticated tenant's safe profile and active apartment assignment."""
    assignment = db.execute(
        select(TenantAssignment)
        .options(*_assignment_load_options())
        .where(
            TenantAssignment.tenant_user_id == current_tenant.id,
            TenantAssignment.is_active.is_(True),
        )
    ).scalar_one_or_none()

    return TenantSelfResponse(
        id=current_tenant.id,
        full_name=current_tenant.full_name,
        email=current_tenant.email,
        phone_number=current_tenant.phone_number,
        role=current_tenant.role,
        preferred_language=current_tenant.preferred_language,
        is_active=current_tenant.is_active,
        created_at=current_tenant.created_at,
        updated_at=current_tenant.updated_at,
        assigned_unit=(
            _build_assigned_unit_response(assignment)
            if assignment is not None
            else None
        ),
    )
