"""FastAPI entry point for the PropMind AI backend."""

import logging
from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.config import settings
from app.database import check_database_connection, engine
from app.routers import (
    ai,
    attachments,
    auth,
    complaints,
    health,
    infrastructure,
    insights,
    invitations,
    properties,
    tenants,
)

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s | %(levelname)s | %(name)s | %(message)s",
)
logger = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncGenerator[None, None]:
    """Log startup database status and dispose the engine cleanly on shutdown."""
    db_status = check_database_connection()
    if db_status["connected"]:
        logger.info("Connected to PostgreSQL successfully.")
    else:
        logger.warning("Starting API without an active PostgreSQL connection: %s", db_status["detail"])
    yield
    if engine is not None:
        engine.dispose()
        logger.info("Database engine disposed.")


def create_app() -> FastAPI:
    """Create and configure the FastAPI application instance."""
    application = FastAPI(
        title=settings.app_name,
        version=settings.app_version,
        description="REST API foundation for PropMind AI — multilingual property management platform.",
        lifespan=lifespan,
    )

    application.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins_list,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    application.include_router(health.router, prefix=settings.api_prefix)
    application.include_router(auth.router, prefix=settings.api_prefix)
    application.include_router(properties.router, prefix=settings.api_prefix)
    application.include_router(infrastructure.router, prefix=settings.api_prefix)
    application.include_router(insights.router, prefix=settings.api_prefix)
    application.include_router(invitations.owner_router, prefix=settings.api_prefix)
    application.include_router(invitations.public_router, prefix=settings.api_prefix)
    application.include_router(tenants.owner_router, prefix=settings.api_prefix)
    application.include_router(tenants.tenant_router, prefix=settings.api_prefix)
    application.include_router(complaints.tenant_router, prefix=settings.api_prefix)
    application.include_router(complaints.owner_router, prefix=settings.api_prefix)
    application.include_router(attachments.router, prefix=settings.api_prefix)
    application.include_router(attachments.owner_router, prefix=settings.api_prefix)
    application.include_router(ai.router, prefix=settings.api_prefix)
    return application


app = create_app()
