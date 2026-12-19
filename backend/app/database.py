"""PostgreSQL database connection setup using SQLAlchemy."""

import logging
from collections.abc import Generator
from typing import Any

from sqlalchemy import Engine, create_engine, text
from sqlalchemy.exc import ArgumentError, OperationalError, SQLAlchemyError
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from app.config import settings

logger = logging.getLogger(__name__)


class Base(DeclarativeBase):
    """Declarative base class for future SQLAlchemy ORM models."""


def _build_engine(database_url: str) -> Engine | None:
    """Create a SQLAlchemy engine safely without crashing app startup on bad config."""
    if not database_url:
        logger.warning("DATABASE_URL is not configured; database engine disabled.")
        return None

    connect_args: dict[str, Any] = {}
    if database_url.startswith(("postgresql://", "postgresql+")):
        connect_args["connect_timeout"] = 2

    try:
        return create_engine(
            database_url,
            pool_pre_ping=True,
            future=True,
            connect_args=connect_args,
        )
    except (ArgumentError, ModuleNotFoundError, SQLAlchemyError) as exc:
        logger.error("Failed to initialize SQLAlchemy engine: %s", type(exc).__name__)
        return None


engine: Engine | None = _build_engine(settings.database_url)

SessionLocal: sessionmaker[Session] | None = (
    sessionmaker(autocommit=False, autoflush=False, bind=engine, future=True)
    if engine is not None
    else None
)


def get_db() -> Generator[Session, None, None]:
    """FastAPI dependency that yields a database session and ensures cleanup."""
    if SessionLocal is None:
        raise RuntimeError(
            "Database is not initialized. Check DATABASE_URL and PostgreSQL driver configuration."
        )

    db = SessionLocal()
    try:
        yield db
    except SQLAlchemyError:
        db.rollback()
        raise
    finally:
        db.close()


def check_database_connection() -> dict[str, Any]:
    """Verify live PostgreSQL connectivity without exposing sensitive credentials."""
    if engine is None:
        return {
            "status": "unconfigured",
            "connected": False,
            "detail": "Database engine is not initialized. Verify DATABASE_URL configuration.",
        }

    try:
        with engine.connect() as connection:
            connection.execute(text("SELECT 1"))
        return {
            "status": "connected",
            "connected": True,
            "detail": "PostgreSQL connection verified.",
        }
    except OperationalError as exc:
        logger.warning("PostgreSQL is unreachable during health check: %s", type(exc).__name__)
        return {
            "status": "unavailable",
            "connected": False,
            "detail": "Unable to connect to PostgreSQL. Ensure the database server is running and DATABASE_URL is valid.",
        }
    except SQLAlchemyError as exc:
        logger.error("SQLAlchemy error during health check: %s", type(exc).__name__)
        return {
            "status": "error",
            "connected": False,
            "detail": "A database error occurred while verifying connectivity.",
        }
