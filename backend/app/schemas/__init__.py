"""Pydantic schemas for request validation and API responses."""

from app.schemas.ai import VisionComplaintSuggestionResponse
from app.schemas.attachment import ComplaintAttachmentResponse
from app.schemas.auth import (
    LoginRequest,
    RegisterRequest,
    TokenResponse,
    UserResponse,
)
from app.schemas.complaint import (
    ComplaintCreateRequest,
    ComplaintResponse,
    ComplaintStatusUpdateRequest,
    OwnerComplaintResponse,
)
from app.schemas.invitation import (
    OTPStatusResponse,
    OTPVerifyRequest,
    PublicInvitationPreviewResponse,
    TenantInvitationActivateRequest,
    TenantInvitationActivateResponse,
    TenantInvitationCreateRequest,
    TenantInvitationResponse,
    TenantInvitationWithLinkResponse,
)
from app.schemas.property import (
    ApartmentUnitCreate,
    ApartmentUnitResponse,
    BuildingBlockCreate,
    BuildingBlockResponse,
    PropertyCreate,
    PropertyDetailResponse,
    PropertyResponse,
    PropertyUpdate,
)
from app.schemas.tenant import (
    AssignedUnitResponse,
    TenantDetailResponse,
    TenantMoveOutRequest,
    TenantMoveOutResponse,
    TenantOnboardRequest,
    TenantOnboardResponse,
    TenantReassignRequest,
    TenantReassignResponse,
    TenantSelfResponse,
    TenantSummaryResponse,
)

__all__ = [
    "ApartmentUnitCreate",
    "ApartmentUnitResponse",
    "AssignedUnitResponse",
    "BuildingBlockCreate",
    "BuildingBlockResponse",
    "ComplaintAttachmentResponse",
    "ComplaintCreateRequest",
    "ComplaintResponse",
    "ComplaintStatusUpdateRequest",
    "LoginRequest",
    "OTPStatusResponse",
    "OTPVerifyRequest",
    "OwnerComplaintResponse",
    "PropertyCreate",
    "PropertyDetailResponse",
    "PropertyResponse",
    "PropertyUpdate",
    "PublicInvitationPreviewResponse",
    "RegisterRequest",
    "TenantDetailResponse",
    "TenantInvitationActivateRequest",
    "TenantInvitationActivateResponse",
    "TenantInvitationCreateRequest",
    "TenantInvitationResponse",
    "TenantInvitationWithLinkResponse",
    "TenantMoveOutRequest",
    "TenantMoveOutResponse",
    "TenantOnboardRequest",
    "TenantOnboardResponse",
    "TenantReassignRequest",
    "TenantReassignResponse",
    "TenantSelfResponse",
    "TenantSummaryResponse",
    "TokenResponse",
    "UserResponse",
    "VisionComplaintSuggestionResponse",
]
