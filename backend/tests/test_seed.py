"""Idempotency and invariant test for the demo seed script."""

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models.complaint import Complaint, ComplaintCategory
from app.models.issue_cluster import (
    ClusterVerificationStatus,
    RecurringIssueCluster,
    RecurringIssueClusterComplaint,
)
from app.models.property import ApartmentUnit, BuildingBlock, Property
from app.models.user import User
from app.seed import DEMO_OWNER_EMAIL, seed_demo_data


def test_seed_is_idempotent_and_creates_expected_cluster(db_session: Session) -> None:
    """Running seed_demo_data twice produces 1 cluster, 3 linked complaints, and unlinked negative cases."""
    seed_demo_data(db_session)
    seed_demo_data(db_session)

    owner = db_session.execute(
        select(User).where(User.email == DEMO_OWNER_EMAIL)
    ).scalar_one()
    prop = db_session.execute(
        select(Property).where(Property.owner_id == owner.id)
    ).scalar_one()

    tower_a = db_session.execute(
        select(BuildingBlock).where(
            BuildingBlock.property_id == prop.id,
            BuildingBlock.block_name == "Tower A",
        )
    ).scalar_one()
    tower_a_units = db_session.execute(
        select(func.count(ApartmentUnit.id)).where(
            ApartmentUnit.property_id == prop.id,
            ApartmentUnit.block_id == tower_a.id,
        )
    ).scalar_one()
    assert tower_a_units >= 16

    clusters = list(
        db_session.execute(
            select(RecurringIssueCluster).where(
                RecurringIssueCluster.property_id == prop.id
            )
        )
        .scalars()
        .all()
    )
    assert len(clusters) == 1
    cluster = clusters[0]
    assert cluster.verification_status == ClusterVerificationStatus.POSSIBLE_SHARED_ISSUE
    assert cluster.is_demo_data is True

    linked_complaints = list(
        db_session.execute(
            select(Complaint)
            .join(
                RecurringIssueClusterComplaint,
                RecurringIssueClusterComplaint.complaint_id == Complaint.id,
            )
            .where(RecurringIssueClusterComplaint.cluster_id == cluster.id)
        )
        .scalars()
        .all()
    )
    assert len(linked_complaints) == 3

    linked_unit_nums = {
        db_session.get(ApartmentUnit, c.unit_id).unit_number  # type: ignore[union-attr]
        for c in linked_complaints
    }
    assert linked_unit_nums == {"A-101", "A-201", "A-301"}

    # Ensure negative cases (A-102 electrical and B-203 drainage) are unlinked
    linked_ids = {c.id for c in linked_complaints}
    elec_neg = db_session.execute(
        select(Complaint)
        .join(ApartmentUnit, Complaint.unit_id == ApartmentUnit.id)
        .where(
            Complaint.property_id == prop.id,
            ApartmentUnit.unit_number == "A-102",
            Complaint.category == ComplaintCategory.ELECTRICAL,
        )
    ).scalar_one()
    tower_b_neg = db_session.execute(
        select(Complaint)
        .join(ApartmentUnit, Complaint.unit_id == ApartmentUnit.id)
        .where(
            Complaint.property_id == prop.id,
            ApartmentUnit.unit_number == "B-203",
            Complaint.category == ComplaintCategory.DRAINAGE,
        )
    ).scalar_one()
    assert elec_neg.id not in linked_ids
    assert tower_b_neg.id not in linked_ids
