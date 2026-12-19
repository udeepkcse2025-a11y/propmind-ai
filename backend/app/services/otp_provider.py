"""Cryptographic token/OTP helpers and SMS OTP provider abstraction."""

import hashlib
import hmac
import logging
import os
import secrets
import uuid
from typing import Protocol

import httpx

from app.config import settings

logger = logging.getLogger(__name__)

_ALLOWED_DEV_ENVIRONMENTS = frozenset({"development", "dev", "local", "test"})


def is_development_environment() -> bool:
    """Return True strictly when running in an explicit non-production environment.

    Checks both `APP_ENV` (process env) and `settings.environment` (fail-closed).
    """
    process_app_env = os.environ.get("APP_ENV", "").strip().lower()
    configured_env = (settings.environment or "").strip().lower()

    if process_app_env in ("production", "prod", "staging"):
        return False
    if configured_env in ("production", "prod", "staging"):
        return False

    effective_env = process_app_env or configured_env
    return effective_env in _ALLOWED_DEV_ENVIRONMENTS


class OTPProviderUnavailableError(Exception):
    """Raised when no SMS OTP provider is configured or credentials are missing."""


class OTPDeliveryError(Exception):
    """Raised when an external SMS OTP provider fails to deliver the message."""


class OTPProvider(Protocol):
    """Provider abstraction allowing Twilio or another SMS gateway to be plugged in."""

    async def send_otp(
        self,
        *,
        phone_number: str,
        otp_code: str,
        language: str,
    ) -> None: ...


class DisabledOTPProvider:
    """Honest default provider when no SMS gateway is configured.

    Never fakes successful delivery or exposes OTP codes.
    """

    async def send_otp(
        self,
        *,
        phone_number: str,
        otp_code: str,
        language: str,
    ) -> None:
        raise OTPProviderUnavailableError(
            "SMS OTP delivery is not configured on this server. "
            "Configure OTP_PROVIDER and provider credentials in backend/.env."
        )


class DevelopmentOTPProvider:
    """Development-only OTP provider for local testing without paid SMS.

    Security invariants:
    - Refuses to initialize or execute outside explicit development environments.
    - Never logs, stores, or persists plaintext OTP values.
    - Never bypasses OTP generation, HMAC hashing, expiry, attempt limits, or cooldowns.
    """

    def __init__(self) -> None:
        if not is_development_environment():
            raise RuntimeError(
                "DevelopmentOTPProvider cannot be initialized outside development mode."
            )

    async def send_otp(
        self,
        *,
        phone_number: str,
        otp_code: str,
        language: str,
    ) -> None:
        if not is_development_environment():
            raise OTPProviderUnavailableError(
                "Development OTP provider is strictly disabled in production."
            )
        # Deliberately no plaintext OTP or phone logging.


class TwilioOTPProvider:
    """SMS OTP delivery adapter using Twilio's REST Messages API via httpx."""

    def __init__(
        self,
        *,
        account_sid: str,
        auth_token: str,
        from_number: str,
        timeout_seconds: float = 15.0,
    ) -> None:
        self._account_sid = account_sid
        self._auth_token = auth_token
        self._from_number = from_number
        self._timeout_seconds = timeout_seconds

    async def send_otp(
        self,
        *,
        phone_number: str,
        otp_code: str,
        language: str,
    ) -> None:
        url = f"https://api.twilio.com/2010-04-01/Accounts/{self._account_sid}/Messages.json"
        body = (
            f"Your PropMind AI verification code is {otp_code}. "
            f"It expires in {settings.otp_expiry_minutes} minutes. Do not share this code."
        )
        try:
            async with httpx.AsyncClient(timeout=self._timeout_seconds) as client:
                response = await client.post(
                    url,
                    auth=(self._account_sid, self._auth_token),
                    data={
                        "From": self._from_number,
                        "To": phone_number,
                        "Body": body,
                    },
                )
        except httpx.HTTPError as exc:
            logger.error("Twilio SMS request failed: %s", type(exc).__name__)
            raise OTPDeliveryError(
                "Unable to send verification SMS right now. Please try again later."
            ) from exc

        if response.status_code < 200 or response.status_code >= 300:
            logger.error("Twilio SMS returned non-2xx status=%s", response.status_code)
            raise OTPDeliveryError(
                "Unable to send verification SMS right now. Please try again later."
            )


def get_otp_provider() -> OTPProvider:
    """Instantiate the configured SMS OTP provider or fail honestly with DisabledOTPProvider."""
    provider_name = settings.otp_provider.strip().lower()
    if provider_name == "development":
        if not is_development_environment():
            logger.critical(
                "OTP_PROVIDER=development is forbidden outside development mode; disabling OTP."
            )
            return DisabledOTPProvider()
        return DevelopmentOTPProvider()
    if provider_name == "twilio":
        sid = settings.twilio_account_sid.strip()
        secret = settings.twilio_auth_token
        token = secret.get_secret_value().strip() if secret is not None else ""
        from_num = settings.twilio_from_number.strip()
        if sid and token and from_num:
            return TwilioOTPProvider(
                account_sid=sid,
                auth_token=token,
                from_number=from_num,
            )
        logger.warning("OTP_PROVIDER=twilio selected, but credentials are incomplete.")
    return DisabledOTPProvider()


def generate_invitation_token() -> str:
    """Generate a high-entropy URL-safe single-use invitation token."""
    return secrets.token_urlsafe(32)


def hash_invitation_token(raw_token: str) -> str:
    """Return the SHA-256 hex digest of an invitation token (raw tokens are never stored)."""
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


def generate_otp_code() -> str:
    """Generate a cryptographically random 6-digit numeric OTP code."""
    return f"{secrets.randbelow(1_000_000):06d}"


def _get_otp_hmac_key() -> bytes:
    configured = settings.otp_hash_secret
    raw_secret = configured.get_secret_value().strip() if configured is not None else ""
    if not raw_secret:
        raw_secret = settings.jwt_secret_key.strip()
    if not raw_secret:
        raise RuntimeError(
            "OTP_HASH_SECRET or JWT_SECRET_KEY must be configured in backend/.env."
        )
    return raw_secret.encode("utf-8")


def hash_otp(*, invitation_id: uuid.UUID, phone_number: str, otp_code: str) -> str:
    """Compute a domain-separated HMAC-SHA256 hash binding OTP to invitation and phone."""
    message = f"{invitation_id}:{phone_number}:{otp_code}".encode()
    return hmac.new(_get_otp_hmac_key(), message, hashlib.sha256).hexdigest()


def verify_otp_hash(
    *,
    invitation_id: uuid.UUID,
    phone_number: str,
    otp_code: str,
    expected_hash: str,
) -> bool:
    """Constant-time verification of an OTP code against its bound HMAC digest."""
    candidate_hash = hash_otp(
        invitation_id=invitation_id,
        phone_number=phone_number,
        otp_code=otp_code,
    )
    return hmac.compare_digest(candidate_hash, expected_hash)
