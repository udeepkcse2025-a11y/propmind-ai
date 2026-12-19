"""Application configuration loaded from environment variables."""

from functools import lru_cache
from pathlib import Path

from pydantic import AliasChoices, Field, SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parent.parent


class Settings(BaseSettings):
    """Runtime settings for the PropMind AI FastAPI service."""

    app_name: str = "PropMind AI API"
    app_version: str = "0.1.0"
    environment: str = Field(
        default="development",
        validation_alias=AliasChoices("app_env", "environment"),
    )
    api_prefix: str = "/api"

    host: str = "127.0.0.1"
    port: int = 8000

    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173"

    # PostgreSQL DSN (override via backend/.env or environment variable)
    database_url: str = "postgresql://postgres:postgres@localhost:5432/propmind_ai"

    # JWT authentication settings (set a strong random JWT_SECRET_KEY in backend/.env)
    jwt_secret_key: str = ""
    jwt_algorithm: str = "HS256"
    access_token_expire_minutes: int = 60

    # Private complaint image storage (kept outside any public/frontend directory)
    upload_storage_dir: str = str(BACKEND_DIR / "private_storage" / "complaints")
    max_attachment_size_bytes: int = 5 * 1024 * 1024  # 5 MB
    max_attachments_per_complaint: int = 5

    # Optional Vision AI (Gemini Interactions API) configuration
    gemini_api_key: SecretStr | None = None
    gemini_vision_model: str = "gemini-3.5-flash-lite"
    ai_request_timeout_seconds: float = 60.0
    ai_max_image_dimension: int = 1024

    # Smart Tenant Onboarding: Invitation & Phone OTP settings
    frontend_base_url: str = "http://localhost:5173"
    invitation_expiry_days: int = 7
    otp_required: bool = False
    otp_expiry_minutes: int = 5
    otp_max_attempts: int = 5
    otp_resend_cooldown_seconds: int = 60
    otp_max_sends_per_hour: int = 5
    otp_hash_secret: SecretStr | None = None
    otp_provider: str = "disabled"  # "disabled", "development", or "twilio"
    twilio_account_sid: str = ""
    twilio_auth_token: SecretStr | None = None
    twilio_from_number: str = ""

    model_config = SettingsConfigDict(
        env_file=BACKEND_DIR / ".env",
        env_file_encoding="utf-8",
        case_sensitive=False,
        extra="ignore",
    )

    @property
    def cors_origins_list(self) -> list[str]:
        """Parse comma-separated CORS origins into a clean list."""
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]


@lru_cache
def get_settings() -> Settings:
    """Return a cached Settings instance."""
    return Settings()


settings = get_settings()
