"""SQLAlchemy model for private complaint image attachment metadata."""

import uuid
from datetime import datetime
from typing import TYPE_CHECKING

from sqlalchemy import (
    UUID,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base

if TYPE_CHECKING:
    from app.models.complaint import Complaint


class ComplaintAttachment(Base):
    """Metadata record for a private image attached to a Complaint.

    Binary image content is NEVER stored in PostgreSQL; files live in private
    storage referenced solely by the server-generated `storage_key`.
    """

    __tablename__ = "complaint_attachments"
    __table_args__ = (
        CheckConstraint(
            "char_length(trim(original_filename)) > 0",
            name="ck_complaint_attachments_filename_nonempty",
        ),
        CheckConstraint(
            "char_length(trim(storage_key)) > 0",
            name="ck_complaint_attachments_storage_key_nonempty",
        ),
        CheckConstraint(
            "mime_type IN ('image/jpeg', 'image/png', 'image/webp')",
            name="ck_complaint_attachments_mime_allowed",
        ),
        CheckConstraint(
            "file_size_bytes > 0 AND file_size_bytes <= 5242880",
            name="ck_complaint_attachments_size_valid",
        ),
        Index(
            "ix_complaint_attachments_complaint_uploaded",
            "complaint_id",
            "uploaded_at",
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
    )
    complaint_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("complaints.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    original_filename: Mapped[str] = mapped_column(String(255), nullable=False)
    storage_key: Mapped[str] = mapped_column(
        String(255),
        nullable=False,
        unique=True,
        index=True,
    )
    mime_type: Mapped[str] = mapped_column(String(50), nullable=False)
    file_size_bytes: Mapped[int] = mapped_column(Integer, nullable=False)
    uploaded_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )

    complaint: Mapped["Complaint"] = relationship(
        "Complaint",
        back_populates="attachments",
    )

    def __repr__(self) -> str:
        return (
            f"<ComplaintAttachment id={self.id} complaint={self.complaint_id} "
            f"mime={self.mime_type} size={self.file_size_bytes}>"
        )
