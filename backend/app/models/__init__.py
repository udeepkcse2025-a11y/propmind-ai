"""SQLAlchemy ORM models for the PropMind AI backend."""

from app.database import Base
from app.models.attachment import ComplaintAttachment
from app.models.complaint import (
    ALLOWED_STATUS_TRANSITIONS,
    Complaint,
    ComplaintCategory,
    ComplaintNormalizationStatus,
    ComplaintPriority,
    ComplaintStatus,
    ComplaintTranslationStatus,
)
from app.models.infrastructure import (
    InfrastructureGroup,
    InfrastructureGroupType,
    UnitInfrastructureLink,
)
from app.models.invitation import InvitationOTP, InvitationStatus, TenantInvitation
from app.models.issue_cluster import (
    ClusterVerificationStatus,
    RecurringIssueCluster,
    RecurringIssueClusterComplaint,
)
from app.models.property import (
    ApartmentUnit,
    BuildingBlock,
    Property,
    PropertyType,
)
from app.models.tenant import TenantAssignment
from app.models.user import User, UserRole

__all__ = [
    "ALLOWED_STATUS_TRANSITIONS",
    "ApartmentUnit",
    "Base",
    "BuildingBlock",
    "ClusterVerificationStatus",
    "Complaint",
    "ComplaintAttachment",
    "ComplaintCategory",
    "ComplaintNormalizationStatus",
    "ComplaintPriority",
    "ComplaintStatus",
    "ComplaintTranslationStatus",
    "InfrastructureGroup",
    "InfrastructureGroupType",
    "InvitationOTP",
    "InvitationStatus",
    "Property",
    "PropertyType",
    "RecurringIssueCluster",
    "RecurringIssueClusterComplaint",
    "TenantAssignment",
    "TenantInvitation",
    "UnitInfrastructureLink",
    "User",
    "UserRole",
]
