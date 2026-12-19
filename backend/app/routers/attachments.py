"""Private complaint image attachment upload and retrieval endpoints."""

import logging
import uuid

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile, status
from fastapi.responses import FileResponse
from sqlalchemy import func, select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.config import settings
from app.database import get_db
from app.dependencies import get_current_user, require_role
from app.models.attachment import ComplaintAttachment
from app.models.complaint import Complaint
from app.models.property import Property
from app.models.user import User, UserRole
from app.schemas.attachment import ComplaintAttachmentResponse
from app.services.storage import (
    InvalidImageError,
    LocalPrivateStorage,
    PayloadTooLargeError,
    StorageBackend,
    StorageError,
)

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/complaints", tags=["Complaint Attachments"])
owner_router = APIRouter(prefix="/owner/complaints", tags=["Complaint Attachments (Owner)"])

require_tenant = require_role(UserRole.TENANT)
require_owner = require_role(UserRole.OWNER)


def get_storage() -> StorageBackend:
    """FastAPI dependency returning the configured private storage backend."""
    return LocalPrivateStorage(settings.upload_storage_dir)


def _get_tenant_complaint(
    db: Session,
    complaint_id: uuid.UUID,
    tenant_id: uuid.UUID,
    *,
    for_update: bool = False,
) -> Complaint:
    stmt = select(Complaint).where(
        Complaint.id == complaint_id,
        Complaint.tenant_user_id == tenant_id,
    )
    if for_update:
        stmt = stmt.with_for_update()

    complaint = db.execute(stmt).scalar_one_or_none()
    if complaint is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Complaint not found.",
        )
    return complaint


def _get_authorized_complaint_for_read(
    db: Session,
    complaint_id: uuid.UUID,
    user: User,
) -> Complaint:
    """Authorize read access for the submitting tenant OR the property owner."""
    if user.role == UserRole.TENANT:
        complaint = db.execute(
            select(Complaint).where(
                Complaint.id == complaint_id,
                Complaint.tenant_user_id == user.id,
            )
        ).scalar_one_or_none()
    elif user.role == UserRole.OWNER:
        complaint = db.execute(
            select(Complaint)
            .join(Property, Complaint.property_id == Property.id)
            .where(
                Complaint.id == complaint_id,
                Property.owner_id == user.id,
            )
        ).scalar_one_or_none()
    else:
        complaint = None

    if complaint is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Attachment not found.",
        )
    return complaint


@router.post(
    "/{complaint_id}/attachments",
    response_model=ComplaintAttachmentResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Upload a private image attachment to an owned complaint (TENANT only)",
)
async def upload_complaint_attachment(
    complaint_id: uuid.UUID,
    file: UploadFile = File(...),
    current_tenant: User = Depends(require_tenant),
    db: Session = Depends(get_db),
    storage: StorageBackend = Depends(get_storage),
) -> ComplaintAttachment:
    """Validate and privately store a JPEG, PNG, or WebP complaint attachment."""
    try:
        complaint = _get_tenant_complaint(
            db,
            complaint_id,
            current_tenant.id,
            for_update=True,
        )

        existing_count = db.execute(
            select(func.count())
            .select_from(ComplaintAttachment)
            .where(ComplaintAttachment.complaint_id == complaint.id)
        ).scalar_one()

        if existing_count >= settings.max_attachments_per_complaint:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=(
                    f"Maximum of {settings.max_attachments_per_complaint} "
                    "image attachments allowed per complaint."
                ),
            )

        try:
            stored = await storage.save_validated_image(
                file,
                max_size_bytes=settings.max_attachment_size_bytes,
            )
        except PayloadTooLargeError as exc:
            raise HTTPException(
                status_code=status.HTTP_413_CONTENT_TOO_LARGE,
                detail=str(exc),
            ) from exc
        except InvalidImageError as exc:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=str(exc),
            ) from exc
        except StorageError as exc:
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail=str(exc),
            ) from exc

        attachment = ComplaintAttachment(
            complaint_id=complaint.id,
            original_filename=stored.display_filename,
            storage_key=stored.storage_key,
            mime_type=stored.mime_type,
            file_size_bytes=stored.file_size_bytes,
        )
        db.add(attachment)

        try:
            db.commit()
        except SQLAlchemyError as exc:
            db.rollback()
            storage.delete(stored.storage_key)
            logger.error("Database failure saving attachment metadata: %s", type(exc).__name__)
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail="Failed to save attachment metadata.",
            ) from exc

        db.refresh(attachment)
        return attachment
    finally:
        await file.close()


@router.get(
    "/{complaint_id}/attachments",
    response_model=list[ComplaintAttachmentResponse],
    status_code=status.HTTP_200_OK,
    summary="List attachment metadata for a complaint owned by the authenticated tenant",
)
def list_complaint_attachments(
    complaint_id: uuid.UUID,
    current_tenant: User = Depends(require_tenant),
    db: Session = Depends(get_db),
) -> list[ComplaintAttachment]:
    """Return safe attachment metadata only (never storage keys or disk paths)."""
    complaint = _get_tenant_complaint(db, complaint_id, current_tenant.id)
    stmt = (
        select(ComplaintAttachment)
        .where(ComplaintAttachment.complaint_id == complaint.id)
        .order_by(ComplaintAttachment.uploaded_at.asc())
    )
    return list(db.execute(stmt).scalars().all())


@owner_router.get(
    "/{complaint_id}/attachments",
    response_model=list[ComplaintAttachmentResponse],
    status_code=status.HTTP_200_OK,
    summary="List attachment metadata for a complaint under an owned property (OWNER only)",
)
def list_owner_complaint_attachments(
    complaint_id: uuid.UUID,
    current_owner: User = Depends(require_owner),
    db: Session = Depends(get_db),
) -> list[ComplaintAttachment]:
    """Return safe attachment metadata only for complaints in properties owned by the caller."""
    complaint = db.execute(
        select(Complaint)
        .join(Property, Complaint.property_id == Property.id)
        .where(
            Complaint.id == complaint_id,
            Property.owner_id == current_owner.id,
        )
    ).scalar_one_or_none()

    if complaint is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Complaint not found.",
        )

    stmt = (
        select(ComplaintAttachment)
        .where(ComplaintAttachment.complaint_id == complaint.id)
        .order_by(ComplaintAttachment.uploaded_at.asc())
    )
    return list(db.execute(stmt).scalars().all())


@router.get(
    "/{complaint_id}/attachments/{attachment_id}",
    status_code=status.HTTP_200_OK,
    summary="Download a private complaint image (submitting tenant or owning property owner)",
)
def download_complaint_attachment(
    complaint_id: uuid.UUID,
    attachment_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    storage: StorageBackend = Depends(get_storage),
) -> FileResponse:
    """Serve a private attachment securely with hardened response headers."""
    complaint = _get_authorized_complaint_for_read(db, complaint_id, current_user)

    attachment = db.execute(
        select(ComplaintAttachment).where(
            ComplaintAttachment.id == attachment_id,
            ComplaintAttachment.complaint_id == complaint.id,
        )
    ).scalar_one_or_none()

    if attachment is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Attachment not found.",
        )

    try:
        file_path = storage.resolve_path(attachment.storage_key)
    except ValueError as exc:
        logger.error("Invalid attachment storage key encountered for id=%s", attachment.id)
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Attachment not found.",
        ) from exc

    if not file_path.is_file():
        logger.warning("Attachment metadata exists but file is missing for id=%s", attachment.id)
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Attachment not found.",
        )

    safe_download_name = attachment.original_filename.replace('"', "")
    return FileResponse(
        path=file_path,
        media_type=attachment.mime_type,
        headers={
            "Content-Disposition": f'attachment; filename="{safe_download_name}"',
            "X-Content-Type-Options": "nosniff",
            "Cache-Control": "private, no-store",
            "Content-Security-Policy": "default-src 'none'",
        },
    )
