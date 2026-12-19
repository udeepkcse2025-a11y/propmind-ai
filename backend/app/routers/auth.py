"""Authentication endpoints: registration, login, and current user profile."""

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.database import get_db
from app.dependencies import get_current_user
from app.models.user import User, UserRole
from app.schemas.auth import LoginRequest, RegisterRequest, TokenResponse, UserResponse
from app.security import create_access_token, hash_password, verify_password

router = APIRouter(prefix="/auth", tags=["Authentication"])


@router.post(
    "/register",
    response_model=UserResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Register a new OWNER account",
)
def register_user(
    payload: RegisterRequest,
    db: Session = Depends(get_db),
) -> User:
    """Register a new property OWNER account.

    Direct TENANT self-registration is intentionally disabled until the
    property invitation and assignment flow is implemented in a later phase.
    """
    if payload.role == UserRole.TENANT:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=(
                "Tenant self-registration is not enabled yet. "
                "Tenants must be onboarded through a property invitation or assignment flow."
            ),
        )

    existing_user = db.execute(
        select(User.id).where(User.email == payload.email)
    ).scalar_one_or_none()
    if existing_user is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email address already exists.",
        )

    new_user = User(
        full_name=payload.full_name,
        email=payload.email,
        phone_number=payload.phone_number,
        hashed_password=hash_password(payload.password),
        role=UserRole.OWNER,
        preferred_language=payload.preferred_language,
        is_active=True,
    )

    db.add(new_user)
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email address already exists.",
        ) from exc

    db.refresh(new_user)
    return new_user


@router.post(
    "/login",
    response_model=TokenResponse,
    status_code=status.HTTP_200_OK,
    summary="Authenticate and receive a JWT access token",
)
def login_user(
    payload: LoginRequest,
    db: Session = Depends(get_db),
) -> TokenResponse:
    """Verify email/password (or phone_number/password) credentials and return a signed JWT."""
    if payload.email is not None:
        user = db.execute(
            select(User).where(User.email == payload.email)
        ).scalar_one_or_none()
        invalid_detail = "Invalid email or password."
    else:
        # Phone login matches normalized phone numbers (prefer TENANT identity if unique)
        user = db.execute(
            select(User)
            .where(User.phone_number == payload.phone_number, User.role == UserRole.TENANT)
        ).scalar_one_or_none()
        invalid_detail = "Invalid phone number or password."

    if user is None or not verify_password(payload.password, user.hashed_password):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=invalid_detail,
            headers={"WWW-Authenticate": "Bearer"},
        )

    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="This user account is inactive.",
        )

    try:
        access_token, expires_in = create_access_token(
            subject=str(user.id),
            role=user.role,
        )
    except RuntimeError as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Authentication service is misconfigured.",
        ) from exc

    return TokenResponse(
        access_token=access_token,
        token_type="bearer",
        expires_in=expires_in,
        user=UserResponse.model_validate(user),
    )


@router.get(
    "/me",
    response_model=UserResponse,
    status_code=status.HTTP_200_OK,
    summary="Get the currently authenticated user profile",
)
def get_me(
    current_user: User = Depends(get_current_user),
) -> User:
    """Return the safe profile of the authenticated user."""
    return current_user
