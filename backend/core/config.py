import os
from dataclasses import dataclass, field
from pathlib import Path

from dotenv import load_dotenv


DEV_JWT_SECRET = "vfit-dev-jwt-secret-key-please-replace-in-production-2026-secure-64bytes"

PROJECT_ROOT = Path(__file__).resolve().parents[2]
load_dotenv(PROJECT_ROOT / ".env")


def _env_int(name: str, default: int) -> int:
    raw = os.getenv(name)
    if raw is None or not raw.strip():
        return default
    return int(raw.strip())


def _env_bool(name: str, default: bool) -> bool:
    raw = os.getenv(name)
    if raw is None or not raw.strip():
        return default
    return raw.strip().lower() in {"1", "true", "yes", "on"}


@dataclass(frozen=True)
class Settings:
    return_window_days: int = field(default_factory=lambda: _env_int("RETURN_WINDOW_DAYS", 30))
    payment_attempt_expiration_minutes: int = field(default_factory=lambda: _env_int("PAYMENT_ATTEMPT_EXPIRATION_MINUTES", 15))
    # Vite dev and the existing Docker frontend mapping, explicitly allowlisted.
    cors_origins: tuple[str, ...] = field(default_factory=lambda: tuple(
        origin.strip() for origin in os.getenv(
            "CORS_ORIGINS",
            "http://localhost:5173,http://127.0.0.1:5173,"
            "http://localhost:3000,http://127.0.0.1:3000",
        ).split(",") if origin.strip()
    ))
    asset_dir: Path = Path(__file__).resolve().parents[1] / "fixtures" / "assets"
    managed_asset_dir: Path = Path(__file__).resolve().parents[2] / "data" / "assets"
    database_url: str = field(default_factory=lambda: os.getenv(
        "DATABASE_URL", "postgresql+psycopg://tryon:tryon@127.0.0.1:5432/tryon",
    ))
    enable_mock_tryon: bool = field(default_factory=lambda: os.getenv("ENABLE_MOCK_TRYON", "0") == "1")
    max_image_bytes: int = 5 * 1024 * 1024
    max_image_pixels: int = 16_000_000
    max_garment_image_bytes: int = 10 * 1024 * 1024
    max_garment_image_pixels: int = 16_000_000

    # Authentication & JWT
    app_env: str = field(default_factory=lambda: os.getenv("APP_ENV", "development"))
    frontend_url: str = field(default_factory=lambda: os.getenv("FRONTEND_URL", "http://localhost:5173"))
    jwt_secret_key: str = field(default_factory=lambda: os.getenv(
        "JWT_SECRET_KEY",
        DEV_JWT_SECRET,
    ))
    jwt_algorithm: str = field(default_factory=lambda: os.getenv("JWT_ALGORITHM", "HS256"))
    jwt_access_token_expire_minutes: int = field(
        default_factory=lambda: _env_int("JWT_ACCESS_TOKEN_EXPIRE_MINUTES", 30)
    )
    jwt_refresh_token_expire_days: int = field(
        default_factory=lambda: _env_int("JWT_REFRESH_TOKEN_EXPIRE_DAYS", 7)
    )
    cookie_secure: bool = field(
        default_factory=lambda: _env_bool("COOKIE_SECURE", os.getenv("APP_ENV", "development") == "production")
    )

    # SMTP Email
    smtp_host: str = field(default_factory=lambda: os.getenv("SMTP_HOST", "").strip())
    smtp_port: int = field(default_factory=lambda: _env_int("SMTP_PORT", 587))
    smtp_user: str = field(default_factory=lambda: os.getenv("SMTP_USER", "").strip())
    smtp_password: str = field(default_factory=lambda: os.getenv("SMTP_PASSWORD", ""))
    smtp_from_email: str = field(default_factory=lambda: os.getenv("SMTP_FROM_EMAIL", "noreply@tryon.dev").strip())
    smtp_from_name: str = field(default_factory=lambda: os.getenv("SMTP_FROM_NAME", "AI TRY-ON").strip())
    smtp_use_tls: bool = field(default_factory=lambda: _env_bool("SMTP_USE_TLS", True))

    # Google OAuth 2.0
    google_client_id: str = field(default_factory=lambda: os.getenv("GOOGLE_CLIENT_ID", "").strip())
    google_client_secret: str = field(default_factory=lambda: os.getenv("GOOGLE_CLIENT_SECRET", "").strip())
    oauth_state_store: str = field(default_factory=lambda: os.getenv("OAUTH_STATE_STORE", "redis").strip().lower())
    google_redirect_uri: str = field(
        default_factory=lambda: os.getenv(
            "GOOGLE_REDIRECT_URI", "http://localhost:8000/api/auth/google/callback"
        ).strip()
    )

    # Rate limit, Lockout & OTP policy
    auth_rate_limit_window_seconds: int = field(
        default_factory=lambda: _env_int("AUTH_RATE_LIMIT_WINDOW_SECONDS", 60)
    )
    auth_rate_limit_max_requests: int = field(
        default_factory=lambda: _env_int("AUTH_RATE_LIMIT_MAX_REQUESTS", 10)
    )
    auth_max_failed_attempts: int = field(
        default_factory=lambda: _env_int("AUTH_MAX_FAILED_ATTEMPTS", 4)
    )
    auth_lockout_base_seconds: int = field(
        default_factory=lambda: _env_int("AUTH_LOCKOUT_BASE_SECONDS", 300)
    )
    otp_expire_minutes: int = field(
        default_factory=lambda: _env_int("OTP_EXPIRE_MINUTES", 5)
    )
    otp_resend_cooldown_seconds: int = field(
        default_factory=lambda: _env_int("OTP_RESEND_COOLDOWN_SECONDS", 60)
    )

    trusted_proxy_cidrs: tuple[str, ...] = field(default_factory=lambda: tuple(
        value.strip() for value in os.getenv("TRUSTED_PROXY_CIDRS", "").split(",") if value.strip()
    ))
    gpu_timeout_seconds: int = field(default_factory=lambda: _env_int("GPU_TIMEOUT_SECONDS", 180))
    gpu_lock_dir: Path = field(default_factory=lambda: Path(os.getenv("GPU_LOCK_DIR", str(PROJECT_ROOT / "data" / "locks"))))

    ecommerce_shipping_fee_vnd: int = field(default_factory=lambda: _env_int("ECOMMERCE_SHIPPING_FEE_VND", 0))

    # Redis Cache
    redis_url: str = field(default_factory=lambda: os.getenv("REDIS_URL", "").strip())
    redis_cache_ttl_seconds: int = field(
        default_factory=lambda: _env_int("REDIS_CACHE_TTL_SECONDS", 30)
    )

    # PayOS Online Payment Gateway
    payos_client_id: str = field(default_factory=lambda: os.getenv("PAYOS_CLIENT_ID", "").strip())
    payos_api_key: str = field(default_factory=lambda: os.getenv("PAYOS_API_KEY", "").strip())
    payos_checksum_key: str = field(default_factory=lambda: os.getenv("PAYOS_CHECKSUM_KEY", "").strip())

    def __post_init__(self) -> None:
        if type(self.return_window_days) is not int or not 1 <= self.return_window_days <= 3650:
            raise ValueError("RETURN_WINDOW_DAYS must be an integer between 1 and 3650")
        if self.oauth_state_store not in {"redis", "memory"}:
            raise ValueError("OAUTH_STATE_STORE must be redis or memory")
        if self.oauth_state_store == "memory" and self.app_env.strip().lower() not in {"development", "test"}:
            raise ValueError("OAuth memory state store is allowed only in development or test")
        if self.app_env.strip().lower() in {"staging", "production"} and not self.cookie_secure:
            raise ValueError("Staging and production require COOKIE_SECURE=true")
        if "*" in self.cors_origins:
            raise ValueError("CORS_ORIGINS must list explicit origins")
        if not self.database_url:
            raise ValueError("DATABASE_URL must not be empty")
        if not self.jwt_secret_key or len(self.jwt_secret_key) < 16:
            raise ValueError("JWT_SECRET_KEY must be at least 16 characters")
        if self.app_env.strip().lower() == "production" and (
            self.jwt_secret_key in {
                DEV_JWT_SECRET,
                "change-this-to-a-long-random-secret-key-at-least-32-chars",
            } or len(self.jwt_secret_key.strip()) < 32
        ):
            raise ValueError("Production requires a non-default JWT_SECRET_KEY of at least 32 characters")
        from ipaddress import ip_network
        for network in self.trusted_proxy_cidrs:
            ip_network(network)
        if not 0 <= self.ecommerce_shipping_fee_vnd <= 2_000_000_000:
            raise ValueError("Invalid ECOMMERCE_SHIPPING_FEE_VND")
        if self.gpu_timeout_seconds <= 0:
            raise ValueError("GPU_TIMEOUT_SECONDS must be positive")
        if self.jwt_algorithm not in {"HS256", "HS384", "HS512"}:
            raise ValueError("JWT_ALGORITHM must be one of HS256, HS384, HS512")
