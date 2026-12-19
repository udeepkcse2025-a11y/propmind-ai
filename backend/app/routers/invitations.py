"""Owner-controlled tenant invitation lifecycle and public OTP activation endpoints."""

import logging
import secrets
import uuid
from datetime import UTC, datetime, timedelta

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from sqlalchemy.orm import Session, joinedload
from sqlalchemy.sql.base import ExecutableOption

from app.config import settings
from app.database import get_db
from app.dependencies import require_role
from app.models.invitation import InvitationOTP, InvitationStatus, TenantInvitation
from app.models.property import ApartmentUnit, Property
from app.models.tenant import TenantAssignment
from app.models.user import User, UserRole
from app.schemas.invitation import (
    OTPStatusResponse,
    OTPVerifyRequest,
    PublicInvitationPreviewResponse,
    TenantInvitationActivateRequest,
    TenantInvitationActivateResponse,
    TenantInvitationCreateRequest,
    TenantInvitationResponse,
    TenantInvitationWithLinkResponse,
)
from app.security import create_access_token, hash_password, verify_password
from app.services.invitation_templates import build_whatsapp_share_payload
from app.services.otp_provider import (
    DevelopmentOTPProvider,
    OTPDeliveryError,
    OTPProvider,
    OTPProviderUnavailableError,
    generate_invitation_token,
    generate_otp_code,
    get_otp_provider,
    hash_invitation_token,
    hash_otp,
    is_development_environment,
    verify_otp_hash,
)
from app.services.phone import mask_phone_number

logger = logging.getLogger(__name__)

owner_router = APIRouter(prefix="/tenants/invitations", tags=["Tenant Invitations (Owner)"])
public_router = APIRouter(prefix="/tenant-invitations", tags=["Tenant Invitations (Public)"])

require_owner = require_role(UserRole.OWNER)


def _utcnow() -> datetime:
    return datetime.now(UTC)


def _invitation_load_options() -> tuple[ExecutableOption, ...]:
    return (
        joinedload(TenantInvitation.property),
        joinedload(TenantInvitation.unit).joinedload(ApartmentUnit.block),
    )


def _build_invitation_url(raw_token: str) -> str:
    base = settings.frontend_base_url.rstrip("/")
    return f"{base}/invite/{raw_token}"


def _effective_status(invitation: TenantInvitation, now: datetime) -> InvitationStatus:
    if invitation.invitation_status == InvitationStatus.INVITED and invitation.expires_at <= now:
        return InvitationStatus.EXPIRED
    return invitation.invitation_status


def _serialize_invitation(
    invitation: TenantInvitation,
    now: datetime | None = None,
) -> TenantInvitationResponse:
    ts = now or _utcnow()
    unit = invitation.unit
    block = unit.block
    return TenantInvitationResponse(
        id=invitation.id,
        property_id=invitation.property_id,
        property_name=invitation.property.property_name,
        block_name=block.block_name if block is not None else None,
        unit_id=invitation.unit_id,
        unit_number=unit.unit_number,
        floor_number=unit.floor_number,
        tenant_name=invitation.tenant_name,
        tenant_phone=invitation.tenant_phone,
        tenant_email=invitation.tenant_email,
        preferred_language=invitation.preferred_language,
        invitation_status=_effective_status(invitation, ts),
        rent_amount=float(invitation.rent_amount) if invitation.rent_amount is not None else None,
        lease_start_date=invitation.lease_start_date,
        lease_end_date=invitation.lease_end_date,
        resend_count=invitation.resend_count,
        last_sent_at=invitation.last_sent_at,
        expires_at=invitation.expires_at,
        accepted_at=invitation.accepted_at,
        revoked_at=invitation.revoked_at,
        created_at=invitation.created_at,
        updated_at=invitation.updated_at,
    )


def _serialize_invitation_with_link(
    invitation: TenantInvitation,
    raw_token: str,
) -> TenantInvitationWithLinkResponse:
    base = _serialize_invitation(invitation)
    invitation_url = _build_invitation_url(raw_token)
    expiry_date = invitation.expires_at.date().isoformat()
    wa_message, wa_url = build_whatsapp_share_payload(
        tenant_name=invitation.tenant_name,
        tenant_phone=invitation.tenant_phone,
        property_name=invitation.property.property_name,
        block_name=invitation.unit.block.block_name if invitation.unit.block else None,
        unit_number=invitation.unit.unit_number,
        preferred_language=invitation.preferred_language,
        invitation_url=invitation_url,
        expiry_date=expiry_date,
    )
    return TenantInvitationWithLinkResponse(
        **base.model_dump(),
        invitation_url=invitation_url,
        whatsapp_share_message=wa_message,
        whatsapp_share_url=wa_url,
    )


def _invalidate_pending_otps(db: Session, invitation_id: uuid.UUID, now: datetime) -> None:
    pending = db.execute(
        select(InvitationOTP).where(
            InvitationOTP.invitation_id == invitation_id,
            InvitationOTP.invalidated_at.is_(None),
        )
    ).scalars().all()
    for otp in pending:
        otp.invalidated_at = now


def _load_valid_invitation_by_token(
    db: Session,
    raw_token: str,
    *,
    for_update: bool = False,
) -> TenantInvitation | None:
    if not raw_token or len(raw_token) < 16 or len(raw_token) > 256:
        return None
    token_hash = hash_invitation_token(raw_token)
    stmt = (
        select(TenantInvitation)
        .where(TenantInvitation.invitation_token_hash == token_hash)
    )
    if for_update:
        stmt = stmt.with_for_update()
    else:
        stmt = stmt.options(*_invitation_load_options())
    return db.execute(stmt).scalar_one_or_none()


def _has_verified_otp(db: Session, invitation: TenantInvitation, now: datetime) -> bool:
    verified = db.execute(
        select(InvitationOTP.id).where(
            InvitationOTP.invitation_id == invitation.id,
            InvitationOTP.phone_number == invitation.tenant_phone,
            InvitationOTP.verified_at.is_not(None),
            InvitationOTP.invalidated_at.is_(None),
            InvitationOTP.expires_at > now,
        )
    ).scalar_one_or_none()
    return verified is not None


# ---------------------------------------------------------------------------
# Owner Invitation Lifecycle Endpoints
# ---------------------------------------------------------------------------


@owner_router.post(
    "",
    response_model=TenantInvitationWithLinkResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Create a secure tenant invitation with a one-time shareable link (OWNER only)",
)
def create_invitation(
    payload: TenantInvitationCreateRequest,
    current_owner: User = Depends(require_owner),
    db: Session = Depends(get_db),
) -> TenantInvitationWithLinkResponse:
    """Create a 7-day single-use invitation for a vacant apartment unit owned by the caller."""
    prop = db.execute(
        select(Property).where(
            Property.id == payload.property_id,
            Property.owner_id == current_owner.id,
        )
    ).scalar_one_or_none()
    if prop is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Property not found.",
        )

    unit = db.execute(
        select(ApartmentUnit)
        .where(
            ApartmentUnit.id == payload.unit_id,
            ApartmentUnit.property_id == prop.id,
        )
        .with_for_update()
    ).scalar_one_or_none()
    if unit is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Apartment unit not found in the selected property.",
        )

    # Check active assignment occupancy
    occupied = db.execute(
        select(TenantAssignment.id).where(
            TenantAssignment.unit_id == unit.id,
            TenantAssignment.is_active.is_(True),
        )
    ).scalar_one_or_none()
    if occupied is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This apartment unit already has an active tenant assigned.",
        )

    now = _utcnow()

    # Check for conflicting active (unexpired) invitation for the same phone & unit
    existing_invite = db.execute(
        select(TenantInvitation).where(
            TenantInvitation.tenant_phone == payload.tenant_phone,
            TenantInvitation.unit_id == unit.id,
            TenantInvitation.invitation_status == InvitationStatus.INVITED,
        )
    ).scalar_one_or_none()
    if existing_invite is not None:
        if existing_invite.expires_at > now:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="An active invitation already exists for this phone number and unit.",
            )
        # Transition stale expired invitation so a fresh one can be issued safely
        existing_invite.invitation_status = InvitationStatus.EXPIRED
        existing_invite.revoked_at = now
        existing_invite.invitation_token_hash = hash_invitation_token(
            f"expired:{existing_invite.id}:{secrets.token_urlsafe(24)}"
        )
        db.flush()

    raw_token = generate_invitation_token()
    token_hash = hash_invitation_token(raw_token)
    expires_at = now + timedelta(days=settings.invitation_expiry_days)

    invitation = TenantInvitation(
        owner_id=current_owner.id,
        property_id=prop.id,
        unit_id=unit.id,
        tenant_name=payload.tenant_name,
        tenant_phone=payload.tenant_phone,
        tenant_email=payload.tenant_email,
        preferred_language=payload.preferred_language,
        invitation_token_hash=token_hash,
        invitation_status=InvitationStatus.INVITED,
        rent_amount=payload.rent_amount,
        lease_start_date=payload.lease_start_date,
        lease_end_date=payload.lease_end_date,
        resend_count=0,
        last_sent_at=now,
        expires_at=expires_at,
    )
    db.add(invitation)

    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An active invitation already exists for this phone number and unit.",
        ) from exc

    loaded = db.execute(
        select(TenantInvitation)
        .options(*_invitation_load_options())
        .where(TenantInvitation.id == invitation.id)
    ).scalar_one()

    return _serialize_invitation_with_link(loaded, raw_token)


@owner_router.get(
    "",
    response_model=list[TenantInvitationResponse],
    status_code=status.HTTP_200_OK,
    summary="List tenant invitations owned by the authenticated owner",
)
def list_invitations(
    status_filter: InvitationStatus | None = Query(default=None, alias="status"),
    property_id: uuid.UUID | None = Query(default=None),
    current_owner: User = Depends(require_owner),
    db: Session = Depends(get_db),
) -> list[TenantInvitationResponse]:
    """Return owner-scoped tenant invitations without exposing tokens or hashes."""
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
        select(TenantInvitation)
        .options(*_invitation_load_options())
        .where(TenantInvitation.owner_id == current_owner.id)
        .order_by(TenantInvitation.created_at.desc())
    )
    if property_id is not None:
        stmt = stmt.where(TenantInvitation.property_id == property_id)

    rows = db.execute(stmt).scalars().all()
    now = _utcnow()
    results = [_serialize_invitation(row, now) for row in rows]
    if status_filter is not None:
        results = [item for item in results if item.invitation_status == status_filter]
    return results


@owner_router.post(
    "/{invitation_id}/resend",
    response_model=TenantInvitationWithLinkResponse,
    status_code=status.HTTP_200_OK,
    summary="Revoke previous token and issue a fresh 7-day invitation link (OWNER only)",
)
def resend_invitation(
    invitation_id: uuid.UUID,
    current_owner: User = Depends(require_owner),
    db: Session = Depends(get_db),
) -> TenantInvitationWithLinkResponse:
    """Rotate the invitation token hash, invalidate old OTPs, and reset expiry to 7 days."""
    invitation = db.execute(
        select(TenantInvitation)
        .where(
            TenantInvitation.id == invitation_id,
            TenantInvitation.owner_id == current_owner.id,
        )
        .with_for_update()
    ).scalar_one_or_none()
    if invitation is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Invitation not found.",
        )

    if invitation.invitation_status in (InvitationStatus.ACTIVE, InvitationStatus.CANCELLED):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Cannot resend an invitation with status {invitation.invitation_status.value}.",
        )

    # Confirm the unit is still unoccupied before issuing a new link
    occupied = db.execute(
        select(TenantAssignment.id).where(
            TenantAssignment.unit_id == invitation.unit_id,
            TenantAssignment.is_active.is_(True),
        )
    ).scalar_one_or_none()
    if occupied is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This apartment unit is no longer available.",
        )

    now = _utcnow()
    raw_token = generate_invitation_token()
    invitation.invitation_token_hash = hash_invitation_token(raw_token)
    invitation.invitation_status = InvitationStatus.INVITED
    invitation.resend_count += 1
    invitation.last_sent_at = now
    invitation.expires_at = now + timedelta(days=settings.invitation_expiry_days)
    invitation.revoked_at = None

    _invalidate_pending_otps(db, invitation.id, now)

    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An active invitation already exists for this phone number and unit.",
        ) from exc

    loaded = db.execute(
        select(TenantInvitation)
        .options(*_invitation_load_options())
        .where(TenantInvitation.id == invitation.id)
    ).scalar_one()

    return _serialize_invitation_with_link(loaded, raw_token)


@owner_router.post(
    "/{invitation_id}/cancel",
    response_model=TenantInvitationResponse,
    status_code=status.HTTP_200_OK,
    summary="Cancel an unaccepted invitation and invalidate its token immediately (OWNER only)",
)
def cancel_invitation(
    invitation_id: uuid.UUID,
    current_owner: User = Depends(require_owner),
    db: Session = Depends(get_db),
) -> TenantInvitationResponse:
    """Cancel a pending invitation without deleting any tenant or property records."""
    invitation = db.execute(
        select(TenantInvitation)
        .where(
            TenantInvitation.id == invitation_id,
            TenantInvitation.owner_id == current_owner.id,
        )
        .with_for_update()
    ).scalar_one_or_none()
    if invitation is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Invitation not found.",
        )

    if invitation.invitation_status == InvitationStatus.ACTIVE:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An activated invitation cannot be cancelled.",
        )

    if invitation.invitation_status == InvitationStatus.CANCELLED:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This invitation has already been cancelled.",
        )

    now = _utcnow()
    invitation.invitation_status = InvitationStatus.CANCELLED
    invitation.revoked_at = now
    # Replace stored hash with an unrecoverable digest so the old token fails immediately
    invitation.invitation_token_hash = hash_invitation_token(
        f"cancelled:{invitation.id}:{secrets.token_urlsafe(24)}"
    )
    _invalidate_pending_otps(db, invitation.id, now)
    db.commit()

    loaded = db.execute(
        select(TenantInvitation)
        .options(*_invitation_load_options())
        .where(TenantInvitation.id == invitation.id)
    ).scalar_one()

    return _serialize_invitation(loaded, now)


# ---------------------------------------------------------------------------
# Public Invitation Validation, Phone OTP & Account Activation Endpoints
# ---------------------------------------------------------------------------


@public_router.get(
    "/{token}",
    response_model=PublicInvitationPreviewResponse,
    status_code=status.HTTP_200_OK,
    summary="Validate a tenant invitation link and return minimal safe details",
)
def preview_invitation(
    token: str,
    db: Session = Depends(get_db),
) -> PublicInvitationPreviewResponse:
    """Validate an invitation token without activating any account or exposing secrets."""
    invitation = _load_valid_invitation_by_token(db, token, for_update=False)
    if invitation is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="This invitation link is invalid or has been replaced.",
        )

    now = _utcnow()
    eff_status = _effective_status(invitation, now)

    if eff_status == InvitationStatus.EXPIRED:
        return PublicInvitationPreviewResponse(
            invitation_status=InvitationStatus.EXPIRED,
            expires_at=invitation.expires_at,
            message="This invitation link has expired. Ask your property owner to resend a new link.",
        )
    if eff_status == InvitationStatus.REVOKED:
        return PublicInvitationPreviewResponse(
            invitation_status=InvitationStatus.REVOKED,
            message="This invitation link has been revoked.",
        )
    if eff_status == InvitationStatus.CANCELLED:
        return PublicInvitationPreviewResponse(
            invitation_status=InvitationStatus.CANCELLED,
            message="This invitation has been cancelled by the property owner.",
        )
    if eff_status == InvitationStatus.ACTIVE:
        return PublicInvitationPreviewResponse(
            invitation_status=InvitationStatus.ACTIVE,
            message="This invitation has already been activated. Please sign in to your account.",
        )

    existing_tenant = db.execute(
        select(User.id).where(
            User.phone_number == invitation.tenant_phone,
            User.role == UserRole.TENANT,
        )
    ).scalar_one_or_none()

    unit = invitation.unit
    block = unit.block
    return PublicInvitationPreviewResponse(
        invitation_status=InvitationStatus.INVITED,
        tenant_name=invitation.tenant_name,
        masked_phone=mask_phone_number(invitation.tenant_phone),
        preferred_language=invitation.preferred_language,
        property_name=invitation.property.property_name,
        block_name=block.block_name if block is not None else None,
        unit_number=unit.unit_number,
        floor_number=unit.floor_number,
        rent_amount=float(invitation.rent_amount) if invitation.rent_amount is not None else None,
        lease_start_date=invitation.lease_start_date,
        lease_end_date=invitation.lease_end_date,
        expires_at=invitation.expires_at,
        otp_required=settings.otp_required,
        otp_verified=_has_verified_otp(db, invitation, now),
        existing_account_detected=existing_tenant is not None,
        message=(
            "Invitation is valid. Verify your phone number with OTP to continue."
            if settings.otp_required
            else "Invitation is valid. Set your password to activate your account."
        ),
    )


@public_router.post(
    "/{token}/send-otp",
    response_model=OTPStatusResponse,
    response_model_exclude_none=True,
    status_code=status.HTTP_200_OK,
    summary="Send a 6-digit verification OTP to the invited tenant's phone number",
)
async def send_invitation_otp(
    token: str,
    db: Session = Depends(get_db),
    otp_provider: OTPProvider = Depends(get_otp_provider),
) -> OTPStatusResponse:
    """Generate a hashed OTP bound to this invitation + phone and deliver via configured SMS provider."""
    invitation = _load_valid_invitation_by_token(db, token, for_update=True)
    if invitation is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="This invitation link is invalid or has been replaced.",
        )

    now = _utcnow()
    eff_status = _effective_status(invitation, now)
    if eff_status == InvitationStatus.EXPIRED:
        raise HTTPException(
            status_code=status.HTTP_410_GONE,
            detail="This invitation link has expired.",
        )
    if eff_status != InvitationStatus.INVITED:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Cannot send OTP for an invitation with status {eff_status.value}.",
        )

    # Enforce resend cooldown
    latest_otp = db.execute(
        select(InvitationOTP)
        .where(InvitationOTP.invitation_id == invitation.id)
        .order_by(InvitationOTP.created_at.desc())
        .limit(1)
    ).scalar_one_or_none()
    if latest_otp is not None:
        elapsed = (now - latest_otp.created_at).total_seconds()
        if elapsed < settings.otp_resend_cooldown_seconds:
            wait = max(int(settings.otp_resend_cooldown_seconds - elapsed), 1)
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail=f"Please wait {wait} seconds before requesting another OTP.",
            )

    # Enforce hourly send rate limit per invitation
    one_hour_ago = now - timedelta(hours=1)
    recent_count = db.execute(
        select(func.count(InvitationOTP.id)).where(
            InvitationOTP.invitation_id == invitation.id,
            InvitationOTP.created_at >= one_hour_ago,
        )
    ).scalar_one()
    if recent_count >= settings.otp_max_sends_per_hour:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Maximum OTP send limit reached for this hour. Please try again later.",
        )

    # Invalidate previous OTPs before creating a new one
    _invalidate_pending_otps(db, invitation.id, now)

    try:
        otp_code = generate_otp_code()
        otp_hash_value = hash_otp(
            invitation_id=invitation.id,
            phone_number=invitation.tenant_phone,
            otp_code=otp_code,
        )
    except RuntimeError as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="OTP verification service is misconfigured.",
        ) from exc

    otp_row = InvitationOTP(
        invitation_id=invitation.id,
        phone_number=invitation.tenant_phone,
        otp_hash=otp_hash_value,
        attempt_count=0,
        max_attempts=settings.otp_max_attempts,
        expires_at=now + timedelta(minutes=settings.otp_expiry_minutes),
    )
    db.add(otp_row)
    db.flush()

    try:
        await otp_provider.send_otp(
            phone_number=invitation.tenant_phone,
            otp_code=otp_code,
            language=invitation.preferred_language,
        )
    except OTPProviderUnavailableError as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=str(exc),
        ) from exc
    except OTPDeliveryError as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=str(exc),
        ) from exc

    db.commit()

    is_dev_provider = (
        isinstance(otp_provider, DevelopmentOTPProvider)
        and is_development_environment()
    )
    return OTPStatusResponse(
        message=(
            "Development OTP generated (SMS delivery disabled in development mode)."
            if is_dev_provider
            else "Verification OTP sent to your invited phone number."
        ),
        masked_phone=mask_phone_number(invitation.tenant_phone),
        expires_in_seconds=settings.otp_expiry_minutes * 60,
        resend_after_seconds=settings.otp_resend_cooldown_seconds,
        otp_verified=False,
        development_otp=otp_code if is_dev_provider else None,
    )


@public_router.post(
    "/{token}/verify-otp",
    response_model=OTPStatusResponse,
    status_code=status.HTTP_200_OK,
    summary="Verify the phone OTP bound to a tenant invitation",
)
def verify_invitation_otp(
    token: str,
    payload: OTPVerifyRequest,
    db: Session = Depends(get_db),
) -> OTPStatusResponse:
    """Verify a submitted 6-digit OTP code using constant-time HMAC comparison."""
    invitation = _load_valid_invitation_by_token(db, token, for_update=True)
    if invitation is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="This invitation link is invalid or has been replaced.",
        )

    now = _utcnow()
    eff_status = _effective_status(invitation, now)
    if eff_status == InvitationStatus.EXPIRED:
        raise HTTPException(
            status_code=status.HTTP_410_GONE,
            detail="This invitation link has expired.",
        )
    if eff_status != InvitationStatus.INVITED:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Cannot verify OTP for an invitation with status {eff_status.value}.",
        )

    otp_row = db.execute(
        select(InvitationOTP)
        .where(
            InvitationOTP.invitation_id == invitation.id,
            InvitationOTP.phone_number == invitation.tenant_phone,
            InvitationOTP.invalidated_at.is_(None),
        )
        .order_by(InvitationOTP.created_at.desc())
        .limit(1)
        .with_for_update()
    ).scalar_one_or_none()

    if otp_row is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No active OTP found. Please request a new verification code.",
        )

    if otp_row.verified_at is not None and otp_row.expires_at > now:
        return OTPStatusResponse(
            message="Phone number is already verified.",
            masked_phone=mask_phone_number(invitation.tenant_phone),
            otp_verified=True,
        )

    if otp_row.expires_at <= now:
        otp_row.invalidated_at = now
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="OTP has expired. Please request a new verification code.",
        )

    if otp_row.attempt_count >= otp_row.max_attempts:
        otp_row.invalidated_at = now
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Maximum OTP verification attempts exceeded. Please request a new code.",
        )

    is_valid = verify_otp_hash(
        invitation_id=invitation.id,
        phone_number=invitation.tenant_phone,
        otp_code=payload.otp_code,
        expected_hash=otp_row.otp_hash,
    )

    if not is_valid:
        otp_row.attempt_count += 1
        if otp_row.attempt_count >= otp_row.max_attempts:
            otp_row.invalidated_at = now
            db.commit()
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Maximum OTP verification attempts exceeded. Please request a new code.",
            )
        remaining = otp_row.max_attempts - otp_row.attempt_count
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Invalid OTP code. {remaining} attempt(s) remaining.",
        )

    otp_row.verified_at = now
    db.commit()

    return OTPStatusResponse(
        message="Phone number verified successfully.",
        masked_phone=mask_phone_number(invitation.tenant_phone),
        expires_in_seconds=max(int((otp_row.expires_at - now).total_seconds()), 0),
        otp_verified=True,
    )


@public_router.post(
    "/{token}/activate",
    response_model=TenantInvitationActivateResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Activate a tenant account and apartment assignment after OTP verification",
)
def activate_invitation(
    token: str,
    payload: TenantInvitationActivateRequest,
    db: Session = Depends(get_db),
) -> TenantInvitationActivateResponse:
    """Atomically activate an invitation, create/link the tenant account, and assign the unit."""
    if not payload.confirm_apartment:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="You must confirm the assigned apartment unit before activating your account.",
        )

    invitation = _load_valid_invitation_by_token(db, token, for_update=True)
    if invitation is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="This invitation link is invalid or has been replaced.",
        )

    now = _utcnow()
    eff_status = _effective_status(invitation, now)
    if eff_status == InvitationStatus.EXPIRED:
        raise HTTPException(
            status_code=status.HTTP_410_GONE,
            detail="This invitation link has expired.",
        )
    if eff_status != InvitationStatus.INVITED:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This invitation can no longer be used.",
        )

    if settings.otp_required and not _has_verified_otp(db, invitation, now):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Phone OTP verification is required before activating your account.",
        )

    # Lock target unit and verify it is still available
    unit = db.execute(
        select(ApartmentUnit)
        .where(
            ApartmentUnit.id == invitation.unit_id,
            ApartmentUnit.property_id == invitation.property_id,
        )
        .with_for_update()
    ).scalar_one_or_none()
    if unit is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Assigned apartment unit is no longer available.",
        )

    occupied = db.execute(
        select(TenantAssignment.id)
        .where(
            TenantAssignment.unit_id == unit.id,
            TenantAssignment.is_active.is_(True),
        )
        .with_for_update()
    ).scalar_one_or_none()
    if occupied is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This apartment unit has already been assigned to another tenant.",
        )

    prop = db.get(Property, invitation.property_id)
    assert prop is not None

    preferred_lang = payload.preferred_language or invitation.preferred_language

    # Check if a TENANT account already exists for this verified phone number
    existing_user = db.execute(
        select(User)
        .where(
            User.phone_number == invitation.tenant_phone,
            User.role == UserRole.TENANT,
        )
        .with_for_update()
    ).scalar_one_or_none()

    reused_existing_account = False
    try:
        if existing_user is not None:
            # Never silently overwrite an existing user's password or allow takeover
            active_elsewhere = db.execute(
                select(TenantAssignment.id).where(
                    TenantAssignment.tenant_user_id == existing_user.id,
                    TenantAssignment.is_active.is_(True),
                )
            ).scalar_one_or_none()
            if active_elsewhere is not None:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail="An active apartment assignment already exists for this phone number.",
                )

            if not verify_password(payload.password, existing_user.hashed_password):
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail=(
                        "An existing tenant account is already registered with this phone number. "
                        "Enter your existing account password to link this new unit, "
                        "or ask your property owner to reassign your existing account."
                    ),
                )

            tenant_user = existing_user
            reused_existing_account = True
        else:
            raw_email = payload.tenant_email or invitation.tenant_email
            final_email = raw_email.strip().lower() or None if raw_email is not None else None
            if final_email is not None:
                dup_stmt = select(User.id).where(User.email == final_email)
                if invitation.activated_user_id is not None:
                    dup_stmt = dup_stmt.where(User.id != invitation.activated_user_id)
                dup_email = db.execute(dup_stmt).scalar_one_or_none()
                if dup_email is not None:
                    raise HTTPException(
                        status_code=status.HTTP_409_CONFLICT,
                        detail="An account with this email address already exists.",
                    )

            tenant_user = User(
                full_name=invitation.tenant_name,
                email=final_email,
                phone_number=invitation.tenant_phone,
                hashed_password=hash_password(payload.password),
                role=UserRole.TENANT,
                preferred_language=preferred_lang,
                is_active=True,
            )
            db.add(tenant_user)
            db.flush()

        assignment = TenantAssignment(
            tenant_user_id=tenant_user.id,
            property_id=invitation.property_id,
            unit_id=invitation.unit_id,
            onboarded_by_owner_id=invitation.owner_id,
            move_in_date=invitation.lease_start_date or now.date(),
            is_active=True,
        )
        db.add(assignment)
        db.flush()

        invitation.invitation_status = InvitationStatus.ACTIVE
        invitation.accepted_at = now
        invitation.activated_user_id = tenant_user.id
        invitation.activated_assignment_id = assignment.id
        # Invalidate token immediately so it can never be replayed
        invitation.invitation_token_hash = hash_invitation_token(
            f"activated:{invitation.id}:{secrets.token_urlsafe(24)}"
        )
        _invalidate_pending_otps(db, invitation.id, now)

        db.commit()
    except HTTPException:
        db.rollback()
        raise
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Unable to activate invitation due to a conflicting account or assignment.",
        ) from exc
    except SQLAlchemyError as exc:
        db.rollback()
        logger.error("Unexpected DB error during invitation activation: %s", type(exc).__name__)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Unable to complete account activation right now. Please try again later.",
        ) from exc

    unit_loaded = db.execute(
        select(ApartmentUnit)
        .options(joinedload(ApartmentUnit.block))
        .where(ApartmentUnit.id == unit.id)
    ).scalar_one()

    access_token, expires_in = create_access_token(
        subject=str(tenant_user.id),
        role=UserRole.TENANT,
    )

    return TenantInvitationActivateResponse(
        message=(
            "Existing tenant account linked to your new apartment unit successfully."
            if reused_existing_account
            else "Your tenant account has been activated. You can now sign in to your dashboard."
        ),
        user_id=tenant_user.id,
        assignment_id=assignment.id,
        property_name=prop.property_name,
        block_name=unit_loaded.block.block_name if unit_loaded.block else None,
        unit_number=unit_loaded.unit_number,
        preferred_language=tenant_user.preferred_language,
        invitation_status=InvitationStatus.ACTIVE,
        reused_existing_account=reused_existing_account,
        access_token=access_token,
        token_type="bearer",
        expires_in=expires_in,
    )
