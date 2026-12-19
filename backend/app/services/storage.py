"""Private complaint image storage abstraction and strict image validation.

Designed behind a minimal `StorageBackend` protocol so local private disk
storage can later be swapped for private object storage (e.g., S3, GCS, Azure
Blob) without changing API handlers.

Future cleanup approach:
When complaint deletion or attachment removal is introduced, record deleted
`storage_key` values in a durable outbox/cleanup queue (or run a periodic
reconciliation sweep comparing storage keys against `complaint_attachments`)
so cascading PostgreSQL deletes never leave orphaned files in storage.
"""

import io
import logging
import os
import re
import uuid
from dataclasses import dataclass
from pathlib import Path
from typing import BinaryIO, Protocol

from fastapi import UploadFile
from PIL import Image, ImageOps, UnidentifiedImageError

logger = logging.getLogger(__name__)

# Protect against image decompression bombs
Image.MAX_IMAGE_PIXELS = 25_000_000

_CHUNK_SIZE = 64 * 1024  # 64 KB streaming chunks
_STORAGE_KEY_PATTERN = re.compile(r"^[a-f0-9]{32}\.(jpg|png|webp)$")
_UNSAFE_FILENAME_CHARS = re.compile(r"[^A-Za-z0-9._ -]+")

# Canonical extension & MIME mappings for allowed formats
ALLOWED_IMAGE_FORMATS: dict[str, tuple[str, str]] = {
    "JPEG": ("jpg", "image/jpeg"),
    "PNG": ("png", "image/png"),
    "WEBP": ("webp", "image/webp"),
}

ALLOWED_EXTENSIONS: dict[str, str] = {
    ".jpg": "JPEG",
    ".jpeg": "JPEG",
    ".png": "PNG",
    ".webp": "WEBP",
}

ALLOWED_MIME_TYPES: dict[str, str] = {
    "image/jpeg": "JPEG",
    "image/jpg": "JPEG",
    "image/png": "PNG",
    "image/webp": "WEBP",
}


class StorageError(Exception):
    """Raised when the storage backend fails to persist or read a file."""


class InvalidImageError(Exception):
    """Raised when an uploaded file fails extension, MIME, magic-byte, or decode checks."""


class PayloadTooLargeError(Exception):
    """Raised when an uploaded file exceeds the configured byte size limit."""


@dataclass(frozen=True)
class StoredImageMetadata:
    """Validated metadata returned by storage after persisting an image."""

    storage_key: str
    display_filename: str
    mime_type: str
    file_size_bytes: int


class StorageBackend(Protocol):
    """Minimal interface allowing future migration to private object storage."""

    async def save_validated_image(
        self,
        upload: UploadFile,
        *,
        max_size_bytes: int,
    ) -> StoredImageMetadata: ...

    def resolve_path(self, storage_key: str) -> Path: ...

    def delete(self, storage_key: str) -> None: ...


def sanitize_display_filename(raw_filename: str | None, canonical_ext: str) -> str:
    """Produce a safe display-only filename (never used for filesystem paths)."""
    if not raw_filename:
        return f"attachment.{canonical_ext}"

    # Strip directory components across both POSIX and Windows separators
    base = raw_filename.replace("\\", "/").split("/")[-1]
    base = _UNSAFE_FILENAME_CHARS.sub("_", base).strip(" ._")
    if not base:
        return f"attachment.{canonical_ext}"

    if len(base) > 200:
        stem, _, ext = base.rpartition(".")
        if stem and ext and len(ext) <= 10:
            base = f"{stem[: 200 - len(ext) - 1]}.{ext}"
        else:
            base = base[:200]
    return base


def _detect_magic_format(header: bytes) -> str | None:
    """Inspect magic bytes at the start of a file to identify JPEG/PNG/WebP."""
    if header.startswith(b"\xff\xd8\xff"):
        return "JPEG"
    if header.startswith(b"\x89PNG\r\n\x1a\n"):
        return "PNG"
    if len(header) >= 12 and header[:4] == b"RIFF" and header[8:12] == b"WEBP":
        return "WEBP"
    return None


def _verify_image_stream(stream: BinaryIO) -> str:
    """Verify magic bytes and fully decode an image stream using Pillow."""
    stream.seek(0)
    header = stream.read(32)

    magic_format = _detect_magic_format(header)
    if magic_format not in ALLOWED_IMAGE_FORMATS:
        raise InvalidImageError("Unsupported or unrecognized image format. Allowed: JPEG, PNG, WebP.")

    try:
        # First pass: structural header verification
        stream.seek(0)
        with Image.open(stream) as img:
            detected_format = (img.format or "").upper()
            if detected_format != magic_format or detected_format not in ALLOWED_IMAGE_FORMATS:
                raise InvalidImageError("Image content does not match a supported format (JPEG, PNG, WebP).")
            img.verify()

        # Second pass: full pixel decode to catch truncated or malformed images
        stream.seek(0)
        with Image.open(stream) as img:
            img.load()
            if img.width <= 0 or img.height <= 0:
                raise InvalidImageError("Image dimensions are invalid.")
    except InvalidImageError:
        raise
    except (UnidentifiedImageError, Image.DecompressionBombError, OSError, SyntaxError, ValueError) as exc:
        raise InvalidImageError("Uploaded file is corrupted or not a valid image.") from exc

    return magic_format


def _verify_image_file(file_path: Path) -> str:
    """Verify magic bytes and fully decode an image file on disk using Pillow."""
    with file_path.open("rb") as fh:
        return _verify_image_stream(fh)


def read_and_validate_image_in_memory(
    upload: UploadFile,
    *,
    max_size_bytes: int,
    max_dimension: int = 1024,
) -> tuple[bytes, str]:
    """Validate an uploaded image strictly in memory and return a downscaled, EXIF-stripped copy.

    Reuses the exact same extension, MIME, size, magic-byte, decompression-bomb,
    and two-pass Pillow decode rules as private attachment storage without ever
    writing the file to disk.
    """
    ext_format, mime_format = _validate_client_metadata(
        upload.filename,
        upload.content_type,
    )

    buffer = io.BytesIO()
    LocalPrivateStorage._write_stream_chunked(upload.file, buffer, max_size_bytes)
    total_bytes = buffer.tell()
    if total_bytes == 0:
        raise InvalidImageError("Uploaded file is empty.")

    actual_format = _verify_image_stream(buffer)
    if ext_format is not None and ext_format != actual_format:
        raise InvalidImageError("File extension does not match actual image content.")
    if mime_format is not None and mime_format != actual_format:
        raise InvalidImageError("Declared content type does not match actual image content.")

    buffer.seek(0)
    with Image.open(buffer) as img:
        # Apply EXIF orientation to pixels before stripping all metadata
        transposed = ImageOps.exif_transpose(img)
        if transposed.width > max_dimension or transposed.height > max_dimension:
            transposed.thumbnail((max_dimension, max_dimension), Image.Resampling.LANCZOS)

        # Strip EXIF/ICC/text metadata by encoding clean pixel data only
        out = io.BytesIO()
        if actual_format == "JPEG":
            clean_mode = "RGB" if transposed.mode not in ("RGB", "L") else transposed.mode
            clean_img = Image.new(clean_mode, transposed.size)
            clean_img.paste(transposed.convert(clean_mode))
            clean_img.save(out, format="JPEG", quality=85, optimize=True)
            mime_type = "image/jpeg"
        elif actual_format == "PNG":
            clean_mode = "RGBA" if transposed.mode in ("RGBA", "LA", "PA") else "RGB"
            clean_img = Image.new(clean_mode, transposed.size)
            clean_img.paste(transposed.convert(clean_mode))
            clean_img.save(out, format="PNG", optimize=True)
            mime_type = "image/png"
        else:
            clean_mode = "RGBA" if transposed.mode in ("RGBA", "LA", "PA") else "RGB"
            clean_img = Image.new(clean_mode, transposed.size)
            clean_img.paste(transposed.convert(clean_mode))
            clean_img.save(out, format="WEBP", quality=85)
            mime_type = "image/webp"

    return out.getvalue(), mime_type


def _validate_client_metadata(
    raw_filename: str | None,
    declared_content_type: str | None,
) -> tuple[str | None, str | None]:
    """Check client-supplied extension and Content-Type when present."""
    ext_format: str | None = None
    if raw_filename:
        suffix = Path(raw_filename.replace("\\", "/")).suffix.lower()
        if not suffix or suffix not in ALLOWED_EXTENSIONS:
            raise InvalidImageError(
                "Unsupported file extension. Allowed extensions: .jpg, .jpeg, .png, .webp."
            )
        ext_format = ALLOWED_EXTENSIONS[suffix]

    mime_format: str | None = None
    if declared_content_type:
        normalized_mime = declared_content_type.split(";", 1)[0].strip().lower()
        if normalized_mime and normalized_mime != "application/octet-stream":
            if normalized_mime not in ALLOWED_MIME_TYPES:
                raise InvalidImageError(
                    "Unsupported file type. Allowed MIME types: image/jpeg, image/png, image/webp."
                )
            mime_format = ALLOWED_MIME_TYPES[normalized_mime]

    return ext_format, mime_format


class LocalPrivateStorage:
    """Stores private complaint attachments outside any public web directory."""

    def __init__(self, base_dir: str | Path) -> None:
        self.base_dir = Path(base_dir).resolve()

    def _ensure_base_dir(self) -> None:
        try:
            self.base_dir.mkdir(parents=True, exist_ok=True)
        except OSError as exc:
            logger.error("Failed to initialize private upload storage directory: %s", type(exc).__name__)
            raise StorageError("Upload storage is temporarily unavailable.") from exc

    def resolve_path(self, storage_key: str) -> Path:
        """Strictly validate a server-generated storage key and prevent path traversal."""
        if not _STORAGE_KEY_PATTERN.match(storage_key):
            raise ValueError("Invalid storage key format.")

        resolved = (self.base_dir / storage_key).resolve()
        if not resolved.is_relative_to(self.base_dir):
            raise ValueError("Storage path escapes the private storage directory.")
        return resolved

    async def save_validated_image(
        self,
        upload: UploadFile,
        *,
        max_size_bytes: int,
    ) -> StoredImageMetadata:
        """Stream, enforce size limits, validate actual image content, and store atomically."""
        ext_format, mime_format = _validate_client_metadata(
            upload.filename,
            upload.content_type,
        )

        self._ensure_base_dir()
        tmp_path = (self.base_dir / f"{uuid.uuid4().hex}.tmp").resolve()
        if not tmp_path.is_relative_to(self.base_dir):
            raise StorageError("Invalid temporary storage path.")

        total_bytes = 0
        final_path: Path | None = None
        try:
            # Chunked streaming write enforcing max_size_bytes BEFORE buffering entire file
            with tmp_path.open("wb") as out_file:
                self._write_stream_chunked(upload.file, out_file, max_size_bytes)
                total_bytes = out_file.tell()

            if total_bytes == 0:
                raise InvalidImageError("Uploaded file is empty.")

            # Validate actual magic bytes and decode image fully
            actual_format = _verify_image_file(tmp_path)

            if ext_format is not None and ext_format != actual_format:
                raise InvalidImageError("File extension does not match actual image content.")
            if mime_format is not None and mime_format != actual_format:
                raise InvalidImageError("Declared content type does not match actual image content.")

            canonical_ext, canonical_mime = ALLOWED_IMAGE_FORMATS[actual_format]
            storage_key = f"{uuid.uuid4().hex}.{canonical_ext}"
            final_path = self.resolve_path(storage_key)

            os.replace(tmp_path, final_path)
            display_name = sanitize_display_filename(upload.filename, canonical_ext)
            return StoredImageMetadata(
                storage_key=storage_key,
                display_filename=display_name,
                mime_type=canonical_mime,
                file_size_bytes=total_bytes,
            )
        except (InvalidImageError, PayloadTooLargeError, StorageError):
            self._safe_unlink(tmp_path)
            if final_path is not None:
                self._safe_unlink(final_path)
            raise
        except OSError as exc:
            self._safe_unlink(tmp_path)
            if final_path is not None:
                self._safe_unlink(final_path)
            logger.error("Filesystem failure while saving attachment: %s", type(exc).__name__)
            raise StorageError("Failed to save uploaded image to storage.") from exc

    @staticmethod
    def _write_stream_chunked(
        src: BinaryIO,
        dst: BinaryIO,
        max_size_bytes: int,
    ) -> None:
        """Copy stream in fixed chunks while enforcing the maximum byte limit."""
        written = 0
        src.seek(0)
        while True:
            chunk = src.read(_CHUNK_SIZE)
            if not chunk:
                break
            written += len(chunk)
            if written > max_size_bytes:
                raise PayloadTooLargeError(
                    f"Image exceeds the maximum allowed size of {max_size_bytes // (1024 * 1024)} MB."
                )
            dst.write(chunk)

    def delete(self, storage_key: str) -> None:
        """Safely delete a stored file by key (used for DB rollback cleanup)."""
        try:
            target = self.resolve_path(storage_key)
        except ValueError:
            return
        self._safe_unlink(target)

    @staticmethod
    def _safe_unlink(path: Path) -> None:
        try:
            path.unlink(missing_ok=True)
        except OSError as exc:
            logger.warning("Failed to remove temporary or orphaned file: %s", type(exc).__name__)
