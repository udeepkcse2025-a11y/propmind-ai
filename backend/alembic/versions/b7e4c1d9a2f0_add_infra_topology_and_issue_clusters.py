"""add complaint normalization fields, infrastructure topology, and recurring issue clusters

Revision ID: b7e4c1d9a2f0
Revises: add0f2d5feb6
Create Date: 2026-12-19 21:25:00.000000

"""
from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


# revision identifiers, used by Alembic.
revision: str = 'b7e4c1d9a2f0'
down_revision: str | Sequence[str] | None = 'add0f2d5feb6'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


complaint_normalization_status_enum = postgresql.ENUM(
    'PENDING',
    'NORMALIZED',
    'SKIPPED',
    'FAILED',
    name='complaint_normalization_status',
    create_type=False,
)

infrastructure_group_type_enum = postgresql.ENUM(
    'DRAINAGE_STACK',
    'WATER_RISER',
    'ELECTRICAL_SHAFT',
    'LIFT_CORE',
    'COMMON_AREA',
    'OTHER',
    name='infrastructure_group_type',
    create_type=False,
)

cluster_verification_status_enum = postgresql.ENUM(
    'POSSIBLE_SHARED_ISSUE',
    'CONFIRMED',
    'DISMISSED',
    'RESOLVED',
    name='cluster_verification_status',
    create_type=False,
)

# Existing enum created in revision 5d7b5d1eb1b7 — do NOT recreate or drop
existing_complaint_category_enum = postgresql.ENUM(
    'PLUMBING',
    'ELECTRICAL',
    'CLEANING',
    'STRUCTURAL',
    'SECURITY',
    'LIFT',
    'DRAINAGE',
    'OTHER',
    name='complaint_category',
    create_type=False,
)


def upgrade() -> None:
    """Upgrade schema with additive Phase 1 foundation."""
    bind = op.get_bind()

    # 1. Create new PostgreSQL enum types
    complaint_normalization_status_enum.create(bind, checkfirst=True)
    infrastructure_group_type_enum.create(bind, checkfirst=True)
    cluster_verification_status_enum.create(bind, checkfirst=True)

    # 2. Extend complaints table (strictly additive)
    op.add_column('complaints', sa.Column('original_language', sa.String(length=20), nullable=True))
    op.add_column('complaints', sa.Column('normalized_title', sa.String(length=200), nullable=True))
    op.add_column('complaints', sa.Column('normalized_description', sa.Text(), nullable=True))
    op.add_column('complaints', sa.Column('normalized_symptoms', postgresql.JSONB(astext_type=sa.Text()), nullable=True))
    op.add_column(
        'complaints',
        sa.Column(
            'normalization_status',
            complaint_normalization_status_enum,
            server_default='PENDING',
            nullable=False,
        ),
    )
    op.add_column(
        'complaints',
        sa.Column(
            'is_demo_data',
            sa.Boolean(),
            server_default=sa.text('false'),
            nullable=False,
        ),
    )
    op.create_unique_constraint('uq_complaints_id_property', 'complaints', ['id', 'property_id'])
    op.create_index(op.f('ix_complaints_normalization_status'), 'complaints', ['normalization_status'], unique=False)
    op.create_index('ix_complaints_property_created', 'complaints', ['property_id', 'created_at'], unique=False)
    op.create_index(
        'ix_complaints_property_category_created',
        'complaints',
        ['property_id', 'category', 'created_at'],
        unique=False,
    )

    # 3. Create infrastructure_groups table
    op.create_table(
        'infrastructure_groups',
        sa.Column('id', sa.UUID(), nullable=False),
        sa.Column('property_id', sa.UUID(), nullable=False),
        sa.Column('block_id', sa.UUID(), nullable=True),
        sa.Column('name', sa.String(length=100), nullable=False),
        sa.Column('group_type', infrastructure_group_type_enum, nullable=False),
        sa.Column('notes', sa.Text(), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.CheckConstraint('char_length(trim(name)) > 0', name='ck_infrastructure_groups_name_nonempty'),
        sa.ForeignKeyConstraint(
            ['block_id', 'property_id'],
            ['building_blocks.id', 'building_blocks.property_id'],
            name='fk_infrastructure_groups_block_property',
        ),
        sa.ForeignKeyConstraint(['property_id'], ['properties.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('id', 'property_id', name='uq_infrastructure_groups_id_property'),
        sa.UniqueConstraint('property_id', 'name', name='uq_infrastructure_groups_property_name'),
    )
    op.create_index(op.f('ix_infrastructure_groups_block_id'), 'infrastructure_groups', ['block_id'], unique=False)
    op.create_index(op.f('ix_infrastructure_groups_property_id'), 'infrastructure_groups', ['property_id'], unique=False)
    op.create_index(
        'ix_infrastructure_groups_property_type',
        'infrastructure_groups',
        ['property_id', 'group_type'],
        unique=False,
    )

    # 4. Create unit_infrastructure_links table
    op.create_table(
        'unit_infrastructure_links',
        sa.Column('id', sa.UUID(), nullable=False),
        sa.Column('property_id', sa.UUID(), nullable=False),
        sa.Column('unit_id', sa.UUID(), nullable=False),
        sa.Column('group_id', sa.UUID(), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.ForeignKeyConstraint(
            ['group_id', 'property_id'],
            ['infrastructure_groups.id', 'infrastructure_groups.property_id'],
            name='fk_unit_infra_links_group_property',
            ondelete='CASCADE',
        ),
        sa.ForeignKeyConstraint(['property_id'], ['properties.id'], ondelete='CASCADE'),
        sa.ForeignKeyConstraint(
            ['unit_id', 'property_id'],
            ['apartment_units.id', 'apartment_units.property_id'],
            name='fk_unit_infra_links_unit_property',
            ondelete='CASCADE',
        ),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('unit_id', 'group_id', name='uq_unit_infrastructure_links_unit_group'),
    )
    op.create_index(op.f('ix_unit_infrastructure_links_group_id'), 'unit_infrastructure_links', ['group_id'], unique=False)
    op.create_index(op.f('ix_unit_infrastructure_links_property_id'), 'unit_infrastructure_links', ['property_id'], unique=False)
    op.create_index(op.f('ix_unit_infrastructure_links_unit_id'), 'unit_infrastructure_links', ['unit_id'], unique=False)
    op.create_index(
        'ix_unit_infra_links_property_group',
        'unit_infrastructure_links',
        ['property_id', 'group_id'],
        unique=False,
    )
    op.create_index(
        'ix_unit_infra_links_property_unit',
        'unit_infrastructure_links',
        ['property_id', 'unit_id'],
        unique=False,
    )

    # 5. Create recurring_issue_clusters table
    op.create_table(
        'recurring_issue_clusters',
        sa.Column('id', sa.UUID(), nullable=False),
        sa.Column('property_id', sa.UUID(), nullable=False),
        sa.Column('block_id', sa.UUID(), nullable=True),
        sa.Column('infrastructure_group_id', sa.UUID(), nullable=True),
        sa.Column('category', existing_complaint_category_enum, nullable=False),
        sa.Column('cluster_key', sa.String(length=255), nullable=False),
        sa.Column('title', sa.String(length=200), nullable=False),
        sa.Column(
            'common_symptoms',
            postgresql.JSONB(astext_type=sa.Text()),
            server_default=sa.text("'[]'::jsonb"),
            nullable=False,
        ),
        sa.Column(
            'grouping_reasons',
            postgresql.JSONB(astext_type=sa.Text()),
            server_default=sa.text("'[]'::jsonb"),
            nullable=False,
        ),
        sa.Column('first_complaint_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('last_complaint_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column(
            'verification_status',
            cluster_verification_status_enum,
            server_default='POSSIBLE_SHARED_ISSUE',
            nullable=False,
        ),
        sa.Column('verified_by_owner_id', sa.UUID(), nullable=True),
        sa.Column('verified_at', sa.DateTime(timezone=True), nullable=True),
        sa.Column('owner_notes', sa.Text(), nullable=True),
        sa.Column(
            'is_demo_data',
            sa.Boolean(),
            server_default=sa.text('false'),
            nullable=False,
        ),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.CheckConstraint('char_length(trim(cluster_key)) > 0', name='ck_recurring_clusters_key_nonempty'),
        sa.CheckConstraint('char_length(trim(title)) > 0', name='ck_recurring_clusters_title_nonempty'),
        sa.CheckConstraint('last_complaint_at >= first_complaint_at', name='ck_recurring_clusters_time_range_valid'),
        sa.ForeignKeyConstraint(
            ['block_id', 'property_id'],
            ['building_blocks.id', 'building_blocks.property_id'],
            name='fk_recurring_clusters_block_property',
        ),
        sa.ForeignKeyConstraint(
            ['infrastructure_group_id', 'property_id'],
            ['infrastructure_groups.id', 'infrastructure_groups.property_id'],
            name='fk_recurring_clusters_infra_group_property',
        ),
        sa.ForeignKeyConstraint(['property_id'], ['properties.id'], ondelete='CASCADE'),
        sa.ForeignKeyConstraint(['verified_by_owner_id'], ['users.id'], ondelete='SET NULL'),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('id', 'property_id', name='uq_recurring_issue_clusters_id_property'),
        sa.UniqueConstraint('property_id', 'cluster_key', name='uq_recurring_issue_clusters_property_key'),
    )
    op.create_index(op.f('ix_recurring_issue_clusters_block_id'), 'recurring_issue_clusters', ['block_id'], unique=False)
    op.create_index(op.f('ix_recurring_issue_clusters_category'), 'recurring_issue_clusters', ['category'], unique=False)
    op.create_index(
        op.f('ix_recurring_issue_clusters_infrastructure_group_id'),
        'recurring_issue_clusters',
        ['infrastructure_group_id'],
        unique=False,
    )
    op.create_index(op.f('ix_recurring_issue_clusters_property_id'), 'recurring_issue_clusters', ['property_id'], unique=False)
    op.create_index(
        op.f('ix_recurring_issue_clusters_verification_status'),
        'recurring_issue_clusters',
        ['verification_status'],
        unique=False,
    )
    op.create_index(
        op.f('ix_recurring_issue_clusters_verified_by_owner_id'),
        'recurring_issue_clusters',
        ['verified_by_owner_id'],
        unique=False,
    )
    op.create_index(
        'ix_recurring_issue_clusters_property_status',
        'recurring_issue_clusters',
        ['property_id', 'verification_status'],
        unique=False,
    )
    op.create_index(
        'ix_recurring_issue_clusters_property_category',
        'recurring_issue_clusters',
        ['property_id', 'category'],
        unique=False,
    )

    # 6. Create recurring_issue_cluster_complaints table
    op.create_table(
        'recurring_issue_cluster_complaints',
        sa.Column('cluster_id', sa.UUID(), nullable=False),
        sa.Column('complaint_id', sa.UUID(), nullable=False),
        sa.Column('property_id', sa.UUID(), nullable=False),
        sa.Column('linked_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.ForeignKeyConstraint(
            ['cluster_id', 'property_id'],
            ['recurring_issue_clusters.id', 'recurring_issue_clusters.property_id'],
            name='fk_cluster_complaints_cluster_property',
            ondelete='CASCADE',
        ),
        sa.ForeignKeyConstraint(
            ['complaint_id', 'property_id'],
            ['complaints.id', 'complaints.property_id'],
            name='fk_cluster_complaints_complaint_property',
            ondelete='CASCADE',
        ),
        sa.ForeignKeyConstraint(['property_id'], ['properties.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('cluster_id', 'complaint_id'),
    )
    op.create_index(
        op.f('ix_recurring_issue_cluster_complaints_cluster_id'),
        'recurring_issue_cluster_complaints',
        ['cluster_id'],
        unique=False,
    )
    op.create_index(
        op.f('ix_recurring_issue_cluster_complaints_complaint_id'),
        'recurring_issue_cluster_complaints',
        ['complaint_id'],
        unique=False,
    )
    op.create_index(
        op.f('ix_recurring_issue_cluster_complaints_property_id'),
        'recurring_issue_cluster_complaints',
        ['property_id'],
        unique=False,
    )
    op.create_index(
        'ix_cluster_complaints_property_cluster',
        'recurring_issue_cluster_complaints',
        ['property_id', 'cluster_id'],
        unique=False,
    )
    op.create_index(
        'ix_cluster_complaints_property_complaint',
        'recurring_issue_cluster_complaints',
        ['property_id', 'complaint_id'],
        unique=False,
    )


def downgrade() -> None:
    """Downgrade schema cleanly in reverse dependency order."""
    # 1. Drop recurring_issue_cluster_complaints
    op.drop_index('ix_cluster_complaints_property_complaint', table_name='recurring_issue_cluster_complaints')
    op.drop_index('ix_cluster_complaints_property_cluster', table_name='recurring_issue_cluster_complaints')
    op.drop_index(op.f('ix_recurring_issue_cluster_complaints_property_id'), table_name='recurring_issue_cluster_complaints')
    op.drop_index(op.f('ix_recurring_issue_cluster_complaints_complaint_id'), table_name='recurring_issue_cluster_complaints')
    op.drop_index(op.f('ix_recurring_issue_cluster_complaints_cluster_id'), table_name='recurring_issue_cluster_complaints')
    op.drop_table('recurring_issue_cluster_complaints')

    # 2. Drop recurring_issue_clusters
    op.drop_index('ix_recurring_issue_clusters_property_category', table_name='recurring_issue_clusters')
    op.drop_index('ix_recurring_issue_clusters_property_status', table_name='recurring_issue_clusters')
    op.drop_index(op.f('ix_recurring_issue_clusters_verified_by_owner_id'), table_name='recurring_issue_clusters')
    op.drop_index(op.f('ix_recurring_issue_clusters_verification_status'), table_name='recurring_issue_clusters')
    op.drop_index(op.f('ix_recurring_issue_clusters_property_id'), table_name='recurring_issue_clusters')
    op.drop_index(op.f('ix_recurring_issue_clusters_infrastructure_group_id'), table_name='recurring_issue_clusters')
    op.drop_index(op.f('ix_recurring_issue_clusters_category'), table_name='recurring_issue_clusters')
    op.drop_index(op.f('ix_recurring_issue_clusters_block_id'), table_name='recurring_issue_clusters')
    op.drop_table('recurring_issue_clusters')

    # 3. Drop unit_infrastructure_links
    op.drop_index('ix_unit_infra_links_property_unit', table_name='unit_infrastructure_links')
    op.drop_index('ix_unit_infra_links_property_group', table_name='unit_infrastructure_links')
    op.drop_index(op.f('ix_unit_infrastructure_links_unit_id'), table_name='unit_infrastructure_links')
    op.drop_index(op.f('ix_unit_infrastructure_links_property_id'), table_name='unit_infrastructure_links')
    op.drop_index(op.f('ix_unit_infrastructure_links_group_id'), table_name='unit_infrastructure_links')
    op.drop_table('unit_infrastructure_links')

    # 4. Drop infrastructure_groups
    op.drop_index('ix_infrastructure_groups_property_type', table_name='infrastructure_groups')
    op.drop_index(op.f('ix_infrastructure_groups_property_id'), table_name='infrastructure_groups')
    op.drop_index(op.f('ix_infrastructure_groups_block_id'), table_name='infrastructure_groups')
    op.drop_table('infrastructure_groups')

    # 5. Revert complaints table additions
    op.drop_index('ix_complaints_property_category_created', table_name='complaints')
    op.drop_index('ix_complaints_property_created', table_name='complaints')
    op.drop_index(op.f('ix_complaints_normalization_status'), table_name='complaints')
    op.drop_constraint('uq_complaints_id_property', 'complaints', type_='unique')
    op.drop_column('complaints', 'is_demo_data')
    op.drop_column('complaints', 'normalization_status')
    op.drop_column('complaints', 'normalized_symptoms')
    op.drop_column('complaints', 'normalized_description')
    op.drop_column('complaints', 'normalized_title')
    op.drop_column('complaints', 'original_language')

    # 6. Drop newly created enum types (complaint_category belongs to 5d7b5d1eb1b7)
    bind = op.get_bind()
    cluster_verification_status_enum.drop(bind, checkfirst=True)
    infrastructure_group_type_enum.drop(bind, checkfirst=True)
    complaint_normalization_status_enum.drop(bind, checkfirst=True)
