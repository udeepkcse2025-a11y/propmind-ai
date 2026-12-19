"""add complaint maintenance assignment fields

Revision ID: c3f8a1e2d4b5
Revises: b7e4c1d9a2f0
Create Date: 2026-12-19 21:52:00.000000

"""
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = 'c3f8a1e2d4b5'
down_revision: str | Sequence[str] | None = 'b7e4c1d9a2f0'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Add nullable maintenance worker assignment and visit schedule columns."""
    op.add_column('complaints', sa.Column('assigned_worker_name', sa.String(length=120), nullable=True))
    op.add_column('complaints', sa.Column('assigned_worker_phone', sa.String(length=30), nullable=True))
    op.add_column('complaints', sa.Column('assigned_worker_role', sa.String(length=50), nullable=True))
    op.add_column('complaints', sa.Column('scheduled_visit_at', sa.DateTime(timezone=True), nullable=True))


def downgrade() -> None:
    """Remove maintenance assignment columns."""
    op.drop_column('complaints', 'scheduled_visit_at')
    op.drop_column('complaints', 'assigned_worker_role')
    op.drop_column('complaints', 'assigned_worker_phone')
    op.drop_column('complaints', 'assigned_worker_name')
