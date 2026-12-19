"""Pydantic schemas for safe complaint attachment metadata responses."""

import uuid
from datetime import datetime

from pydantic import BaseModel, ConfigDict


class ComplaintAttachmentResponse(BaseModel):
    """Safe attachment metadata returned by API endpoints.

    Intentionally excludes `storage_key` and any server filesystem paths.
    """

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    complaint_id: uuid.UUID
    original_filename: str
    mime_type: str
    file_size_bytes: int
    uploaded_at: datetime
