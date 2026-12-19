"""normalize empty-string emails to NULL

Revision ID: d4a9b2c1e6f7
Revises: c3f8a1e2d4b5
Create Date: 2026-12-19 22:22:00.000000

"""
from collections.abc import Sequence

from alembic import op

# revision identifiers, used by Alembic.
revision: str = 'd4a9b2c1e6f7'
down_revision: str | Sequence[str] | None = 'c3f8a1e2d4b5'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Convert empty or whitespace-only email values to NULL."""
    op.execute(
        "UPDATE users SET email = NULL "
        "WHERE email IS NOT NULL AND length(trim(email)) = 0"
    )
    op.execute(
        "UPDATE tenant_invitations SET tenant_email = NULL "
        "WHERE tenant_email IS NOT NULL AND length(trim(tenant_email)) = 0"
    )


def downgrade() -> None:
    """No-op: NULL emails are valid and empty strings should not be restored."""
