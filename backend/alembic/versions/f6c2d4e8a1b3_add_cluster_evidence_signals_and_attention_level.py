"""add cluster evidence_signals and attention_level

Revision ID: f6c2d4e8a1b3
Revises: e5b1c3d2f4a6
Create Date: 2026-12-19 23:56:00.000000

"""
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = 'f6c2d4e8a1b3'
down_revision: str | Sequence[str] | None = 'e5b1c3d2f4a6'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Add structured evidence_signals JSONB and rule-based attention_level to clusters."""
    op.add_column(
        'recurring_issue_clusters',
        sa.Column(
            'evidence_signals',
            postgresql.JSONB(astext_type=sa.Text()),
            server_default=sa.text("'[]'::jsonb"),
            nullable=False,
        ),
    )
    op.add_column(
        'recurring_issue_clusters',
        sa.Column(
            'attention_level',
            sa.String(length=10),
            server_default='LOW',
            nullable=False,
        ),
    )


def downgrade() -> None:
    """Remove evidence_signals and attention_level from clusters."""
    op.drop_column('recurring_issue_clusters', 'attention_level')
    op.drop_column('recurring_issue_clusters', 'evidence_signals')
