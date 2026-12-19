"""Root and health-check endpoints for the PropMind AI REST API."""

from fastapi import APIRouter

from app.config import settings
from app.database import check_database_connection

router = APIRouter(tags=["System"])


@router.get("/")
def api_root() -> dict[str, str]:
    """Return basic API metadata for the PropMind AI service."""
    return {
        "name": settings.app_name,
        "version": settings.app_version,
        "status": "running",
        "docs": "/docs",
        "health": f"{settings.api_prefix}/health",
    }


@router.get("/health")
def health_check() -> dict[str, object]:
    """Return API liveness and real PostgreSQL connectivity status."""
    database_status = check_database_connection()
    return {
        "status": "ok",
        "service": settings.app_name,
        "version": settings.app_version,
        "environment": settings.environment,
        "database": database_status,
    }
