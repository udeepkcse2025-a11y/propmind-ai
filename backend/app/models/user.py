"""User SQLAlchemy model and role definitions."""

import enum
import uuid
from datetime import datetime
from typing import TYPE_CHECKING

from sqlalchemy import (
    UUID,
    Boolean,
    CheckConstraint,
    DateTime,
    Enum,
    Index,
    String,
    func,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base

if TYPE_CHECKING:
    from app.models.property import Property
    from app.models.tenant import TenantAssignment


class UserRole(str, enum.Enum):
    """Supported account roles in PropMind AI."""

    OWNER = "OWNER"
    TENANT = "TENANT"


class User(Base):
    """Authenticated user account (OWNER or TENANT)."""

    __tablename__ = "users"
    __table_args__ = (
        CheckConstraint("char_length(trim(full_name)) > 0", name="ck_users_full_name_nonempty"),
        CheckConstraint("email IS NULL OR email = lower(email)", name="ck_users_email_lowercase"),
        CheckConstraint(
            "email IS NOT NULL OR phone_number IS NOT NULL",
            name="ck_users_email_or_phone_present",
        ),
        CheckConstraint(
            "char_length(trim(preferred_language)) > 0",
            name="ck_users_preferred_language_nonempty",
        ),
        Index(
            "uq_users_tenant_phone_number",
            "phone_number",
            unique=True,
            postgresql_where=text("role = 'TENANT' AND phone_number IS NOT NULL"),
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
    )
    full_name: Mapped[str] = mapped_column(String(150), nullable=False)
    email: Mapped[str | None] = mapped_column(
        String(255),
        unique=True,
        index=True,
        nullable=True,
    )
    phone_number: Mapped[str | None] = mapped_column(String(30), nullable=True)
    hashed_password: Mapped[str] = mapped_column(String(255), nullable=False)
    role: Mapped[UserRole] = mapped_column(
        Enum(UserRole, name="user_role", create_constraint=True),
        nullable=False,
    )
    preferred_language: Mapped[str] = mapped_column(
        String(20),
        nullable=False,
        default="en",
        server_default="en",
    )
    is_active: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=True,
        server_default=text("true"),
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
        onupdate=func.now(),
    )

    properties: Mapped[list["Property"]] = relationship(
        "Property",
        back_populates="owner",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )
    tenant_assignments: Mapped[list["TenantAssignment"]] = relationship(
        "TenantAssignment",
        foreign_keys="TenantAssignment.tenant_user_id",
        back_populates="tenant_user",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )

    def __repr__(self) -> str:
        return f"<User id={self.id} email={self.email!r} role={self.role.value}>"
