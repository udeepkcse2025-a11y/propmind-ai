"""add complaint owner translation fields

Revision ID: e5b1c3d2f4a6
Revises: d4a9b2c1e6f7
Create Date: 2026-12-19 23:52:00.000000

"""
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = 'e5b1c3d2f4a6'
down_revision: str | Sequence[str] | None = 'd4a9b2c1e6f7'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


complaint_translation_status_enum = postgresql.ENUM(
    'PENDING',
    'DONE',
    'SKIPPED',
    'FAILED',
    name='complaint_translation_status',
    create_type=False,
)


def upgrade() -> None:
    """Add nullable owner-language translation columns to complaints."""
    bind = op.get_bind()
    complaint_translation_status_enum.create(bind, checkfirst=True)
    op.add_column('complaints', sa.Column('owner_language_title', sa.String(length=200), nullable=True))
    op.add_column('complaints', sa.Column('owner_language_description', sa.Text(), nullable=True))
    op.add_column('complaints', sa.Column('owner_language_code', sa.String(length=20), nullable=True))
    op.add_column(
        'complaints',
        sa.Column(
            'translation_status',
            complaint_translation_status_enum,
            server_default='PENDING',
            nullable=False,
        ),
    )


def downgrade() -> None:
    """Remove owner-language translation columns and enum type."""
    op.drop_column('complaints', 'translation_status')
    op.drop_column('complaints', 'owner_language_code')
    op.drop_column('complaints', 'owner_language_description')
    op.drop_column('complaints', 'owner_language_title')
    complaint_translation_status_enum.drop(op.get_bind(), checkfirst=True)
