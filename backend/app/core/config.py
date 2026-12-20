import hmac
from functools import lru_cache
from typing import Any, Literal

from pydantic import Field, SecretStr, field_validator, model_validator
from pydantic.fields import FieldInfo
from pydantic_settings import (
    BaseSettings,
    PydanticBaseSettingsSource,
    SettingsConfigDict,
)
from sqlalchemy.engine import make_url
from sqlalchemy.exc import ArgumentError

from app.core.db_connection import (
    DatabaseConfigError,
    DatabaseTarget,
    project_ref_from_supabase_url,
    validate_api_target,
)
from app.core.supabase_urls import (
    SupabaseURLValidationError,
    validate_supabase_endpoint_url,
    validate_supabase_project_url,
)

Environment = Literal["development", "test", "staging", "production"]

ASYMMETRIC_JWT_ALGORITHMS = frozenset(
    {
        "ES256",
        "ES384",
        "ES512",
        "RS256",
        "RS384",
        "RS512",
        "PS256",
        "PS384",
        "PS512",
        "EdDSA",
    }
)

# Environments whose database credentials must come from the real process
# environment (a secret manager), never from a .env file on disk.
ENVIRONMENT_ONLY_SECRETS_ENVIRONMENTS = frozenset({"staging", "production"})
LOGIN_LOCKOUT_KEY_MIN_LENGTH = 32
LOGIN_LOCKOUT_KEY_MIN_DISTINCT = 10
_ENVIRONMENT_ONLY_FIELDS = ("database_url_api", "login_lockout_hmac_key")


class _DatabaseSecretsFromEnvironmentOnly(PydanticBaseSettingsSource):
    """Contributes no values; refuses database credentials read from .env in staging/production.

    Placed first so that it runs before any value is used. The decision needs
    the effective environment, which may itself come from init kwargs, the
    process environment or the .env file.
    """

    def __init__(
        self,
        settings_cls: type[BaseSettings],
        init_settings: PydanticBaseSettingsSource,
        env_settings: PydanticBaseSettingsSource,
        dotenv_settings: PydanticBaseSettingsSource,
    ) -> None:
        super().__init__(settings_cls)
        self._init = init_settings
        self._env = env_settings
        self._dotenv = dotenv_settings

    def get_field_value(self, field: FieldInfo, field_name: str) -> tuple[Any, str, bool]:
        return None, field_name, False

    def __call__(self) -> dict[str, Any]:
        from_dotenv = {
            key: value
            for key, value in self._dotenv().items()
            if not (isinstance(value, str) and not value.strip())
        }
        if not any(name in from_dotenv for name in _ENVIRONMENT_ONLY_FIELDS):
            return {}
        init_values = self._init()
        env_values = self._env()
        environment = str(
            init_values.get("environment")
            or env_values.get("environment")
            or from_dotenv.get("environment")
            or "development"
        )
        if environment.strip().lower() not in ENVIRONMENT_ONLY_SECRETS_ENVIRONMENTS:
            return {}
        for name in _ENVIRONMENT_ONLY_FIELDS:
            if name in from_dotenv and name not in init_values and name not in env_values:
                raise ValueError(
                    f"DINSII_{name.upper()} must come from the process environment in "
                    f"{environment}, not from a .env file."
                )
        return {}


class Settings(BaseSettings):
    """Application settings loaded from environment variables and `.env`."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        env_prefix="DINSII_",
        case_sensitive=False,
        extra="ignore",
        enable_decoding=False,
        # Validation errors must never echo input: database URLs hold passwords.
        hide_input_in_errors=True,
    )

    @classmethod
    def settings_customise_sources(
        cls,
        settings_cls: type[BaseSettings],
        init_settings: PydanticBaseSettingsSource,
        env_settings: PydanticBaseSettingsSource,
        dotenv_settings: PydanticBaseSettingsSource,
        file_secret_settings: PydanticBaseSettingsSource,
    ) -> tuple[PydanticBaseSettingsSource, ...]:
        guard = _DatabaseSecretsFromEnvironmentOnly(
            settings_cls, init_settings, env_settings, dotenv_settings
        )
        return guard, init_settings, env_settings, dotenv_settings, file_secret_settings

    app_name: str = "Dinsii Studio API"
    app_version: str = "0.1.0"
    environment: Environment = "development"
    debug: bool = False
    api_v1_prefix: str = "/api/v1"

    cors_origins: list[str] = Field(default_factory=lambda: ["http://localhost:3000"])
    # Largest request body accepted, in bytes (DINSII_REQUEST_MAX_BYTES). Larger
    # bodies get 413 before or while they are read (app/core/request_limits.py).
    request_max_bytes: int = Field(default=10_000_000, gt=0, le=100_000_000)

    supabase_url: str | None = None
    supabase_anon_key: SecretStr | None = None
    supabase_service_role_key: SecretStr | None = None

    supabase_jwt_issuer: str | None = None
    supabase_jwks_url: str | None = None
    supabase_jwt_audience: str = "authenticated"
    supabase_jwt_algorithms: list[str] = Field(default_factory=lambda: ["ES256", "RS256"])

    # Direct PostgreSQL access through SQLAlchemy (Manual §6.3, §6.5, §7.3).
    # Must connect as dinsii_api (local) or dinsii_api.<project-ref> (Supabase
    # Session Pooler); see app/db/connection.py. The migrator URL is read only
    # by Alembic (DINSII_DATABASE_URL_MIGRATOR) and is never part of these settings.
    database_url_api: SecretStr | None = None
    # verify-full is enforced for every non-loopback host; loopback defaults to disable.
    database_ssl_mode: Literal["disable", "require", "verify-full"] | None = None
    database_ssl_root_cert: str | None = None
    database_pool_size: int = Field(default=5, ge=1, le=20)
    database_max_overflow: int = Field(default=5, ge=0, le=20)
    database_pool_timeout_seconds: float = Field(default=3.0, gt=0, le=30)
    # Recycle before Supavisor or a load balancer drops an idle connection.
    database_pool_recycle_seconds: int = Field(default=1800, ge=60, le=86400)
    database_connect_timeout_seconds: float = Field(default=5.0, gt=0, le=60)

    # Key for the HMAC-SHA256 login-lockout bucket identifiers
    # (app/domain/identity/login_lockout.py). Server-side only, dedicated to this
    # purpose, at least 32 characters; never a Supabase key. Like the database
    # URL, it must come from the process environment in staging and production.
    # Rotating it starts every counter afresh (docs/db/schema-notes.md).
    login_lockout_hmac_key: SecretStr | None = None

    @field_validator(
        "database_url_api",
        "database_ssl_mode",
        "database_ssl_root_cert",
        "login_lockout_hmac_key",
        mode="before",
    )
    @classmethod
    def blank_database_values_to_none(cls, value: object) -> object:
        if isinstance(value, str) and not value.strip():
            return None
        if isinstance(value, str):
            return value.strip()
        return value

    @model_validator(mode="after")
    def validate_api_database(self) -> "Settings":
        """Allowlisted host and user, verified TLS off loopback, no API keys as passwords.

        Blueprint §14.3 (1): the API never connects as postgres, service_role,
        the migrator or any role other than dinsii_api.
        """
        if self.database_url_api is None:
            return self
        try:
            target = self.api_database_target()
        except DatabaseConfigError as exc:
            raise ValueError(str(exc)) from None
        if target.ssl_mode == "verify-full" and not self.database_ssl_root_cert:
            raise ValueError(
                "DINSII_DATABASE_SSL_ROOT_CERT must point at the Supabase root CA certificate "
                "when DINSII_DATABASE_SSL_MODE is verify-full."
            )
        self.database_url_api = SecretStr(target.url.render_as_string(hide_password=False))
        self.database_ssl_mode = target.ssl_mode
        return self

    @field_validator("api_v1_prefix")
    @classmethod
    def validate_api_v1_prefix(cls, value: str) -> str:
        prefix = value.strip()
        if not prefix.startswith("/") or prefix == "/":
            raise ValueError("API prefix must start with '/' and include a version path.")
        return prefix.rstrip("/")

    @field_validator("cors_origins", mode="before")
    @classmethod
    def parse_cors_origins(cls, value: object) -> object:
        if isinstance(value, str):
            return [origin.strip() for origin in value.split(",") if origin.strip()]
        if isinstance(value, (list, tuple)):
            return [str(origin).strip() for origin in value if str(origin).strip()]
        return value

    @field_validator("cors_origins")
    @classmethod
    def validate_cors_origins(cls, value: list[str]) -> list[str]:
        normalized = [origin.rstrip("/") for origin in value]
        if "*" in normalized:
            raise ValueError("Wildcard CORS origins are not allowed; list explicit origins.")
        return normalized

    @field_validator(
        "supabase_url",
        "supabase_anon_key",
        "supabase_service_role_key",
        "supabase_jwt_issuer",
        "supabase_jwks_url",
        mode="before",
    )
    @classmethod
    def blank_supabase_values_to_none(cls, value: object) -> object:
        if isinstance(value, str) and not value.strip():
            return None
        return value

    @field_validator("supabase_url", mode="after")
    @classmethod
    def validate_supabase_url(cls, value: str | None, info) -> str | None:
        if value is None:
            return None
        try:
            environment = (
                info.data.get("environment", "development") if info.data else "development"
            )
            result = validate_supabase_project_url(value, environment=environment)
            return result.url
        except SupabaseURLValidationError as exc:
            raise ValueError(str(exc)) from None
        except Exception as exc:
            raise ValueError(str(exc)) from None

    @field_validator("supabase_jwt_issuer", mode="after")
    @classmethod
    def validate_supabase_jwt_issuer(cls, value: str | None, info) -> str | None:
        if value is None:
            return None
        try:
            environment = (
                info.data.get("environment", "development") if info.data else "development"
            )
            result = validate_supabase_endpoint_url(value, environment=environment)
            return result
        except SupabaseURLValidationError as exc:
            raise ValueError(str(exc)) from None
        except Exception as exc:
            raise ValueError(str(exc)) from None

    @field_validator("supabase_jwks_url", mode="after")
    @classmethod
    def validate_supabase_jwks_url(cls, value: str | None, info) -> str | None:
        if value is None:
            return None
        try:
            environment = (
                info.data.get("environment", "development") if info.data else "development"
            )
            result = validate_supabase_endpoint_url(value, environment=environment)
            return result
        except SupabaseURLValidationError as exc:
            raise ValueError(str(exc)) from None
        except Exception as exc:
            raise ValueError(str(exc)) from None

    @field_validator("supabase_jwt_audience")
    @classmethod
    def validate_supabase_jwt_audience(cls, value: str) -> str:
        audience = value.strip()
        if not audience:
            raise ValueError("Supabase JWT audience must not be empty.")
        return audience

    @field_validator("supabase_jwt_algorithms", mode="before")
    @classmethod
    def parse_supabase_jwt_algorithms(cls, value: object) -> object:
        if isinstance(value, str):
            return [algorithm.strip() for algorithm in value.split(",") if algorithm.strip()]
        if isinstance(value, (list, tuple)):
            return [str(algorithm).strip() for algorithm in value if str(algorithm).strip()]
        return value

    @field_validator("supabase_jwt_algorithms")
    @classmethod
    def validate_supabase_jwt_algorithms(cls, value: list[str]) -> list[str]:
        algorithms = list(dict.fromkeys(algorithm.upper() for algorithm in value))
        if not algorithms:
            raise ValueError("At least one asymmetric JWT algorithm must be configured.")
        unsupported = set(algorithms) - ASYMMETRIC_JWT_ALGORITHMS
        if unsupported:
            raise ValueError(
                "Only asymmetric JWT algorithms are allowed. "
                f"Unsupported: {', '.join(sorted(unsupported))}."
            )
        return algorithms

    @property
    def api_docs_enabled(self) -> bool:
        """``/docs``, ``/redoc`` and ``/openapi.json`` are served only in development.

        Fails closed: the environment must be *set* to development (process
        environment, ``.env`` or an explicit argument). The field's default is
        also development, but a deployment that forgets DINSII_ENVIRONMENT must
        not publish its API documentation.
        """
        return self.environment == "development" and "environment" in self.model_fields_set

    @property
    def supabase_configured(self) -> bool:
        """Whether the minimum Supabase client settings are present.

        This only reports configuration. It does not verify connectivity.
        """
        anon_key = self.supabase_anon_key
        return bool(self.supabase_url and anon_key and anon_key.get_secret_value().strip())

    @property
    def resolved_rest_url(self) -> str | None:
        """Return the standard PostgREST endpoint for the Supabase project."""
        if self.supabase_url:
            return f"{self.supabase_url}/rest/v1"
        return None

    @property
    def database_configured(self) -> bool:
        """Whether user-scoped PostgREST requests have the settings they need.

        This only reports configuration. It does not verify connectivity.
        """
        return self.supabase_configured and self.resolved_rest_url is not None

    @property
    def resolved_jwt_issuer(self) -> str | None:
        """Use an explicit issuer, or derive the standard Supabase issuer."""
        if self.supabase_jwt_issuer:
            return self.supabase_jwt_issuer
        if self.supabase_url:
            return f"{self.supabase_url}/auth/v1"
        return None

    @property
    def resolved_jwks_url(self) -> str | None:
        """Use an explicit JWKS URL, or derive the standard Supabase JWKS URL."""
        if self.supabase_jwks_url:
            return self.supabase_jwks_url
        if self.supabase_url:
            return f"{self.supabase_url}/auth/v1/.well-known/jwks.json"
        return None

    @model_validator(mode="after")
    def validate_login_lockout_key(self) -> "Settings":
        """A dedicated, non-trivial key. Messages never contain the value."""
        if self.login_lockout_hmac_key is None:
            return self
        key = self.login_lockout_hmac_key.get_secret_value()
        if len(key) < LOGIN_LOCKOUT_KEY_MIN_LENGTH:
            raise ValueError(
                f"DINSII_LOGIN_LOCKOUT_HMAC_KEY must be at least "
                f"{LOGIN_LOCKOUT_KEY_MIN_LENGTH} characters (use a random value)."
            )
        if len(set(key)) < LOGIN_LOCKOUT_KEY_MIN_DISTINCT:
            raise ValueError(
                "DINSII_LOGIN_LOCKOUT_HMAC_KEY looks like a placeholder; use a random value."
            )
        others = [self.supabase_anon_key, self.supabase_service_role_key]
        if self.database_url_api is not None:
            try:
                password = make_url(self.database_url_api.get_secret_value()).password
            except ArgumentError:
                password = None
            others.append(SecretStr(password) if password else None)
        for other in others:
            if other is not None and hmac.compare_digest(
                key.encode(), other.get_secret_value().encode()
            ):
                raise ValueError(
                    "DINSII_LOGIN_LOCKOUT_HMAC_KEY must be a dedicated secret, not a "
                    "Supabase key or the database password."
                )
        return self

    @property
    def login_lockout_key(self) -> bytes | None:
        """The lockout HMAC key as bytes, or None when not configured."""
        if self.login_lockout_hmac_key is None:
            return None
        return self.login_lockout_hmac_key.get_secret_value().encode("utf-8")

    def api_database_target(self) -> DatabaseTarget:
        """Validate DINSII_DATABASE_URL_API (raises DatabaseConfigError, never echoing it).

        The Supabase API keys are compared here so that nothing under app/db
        ever handles them.
        """
        if self.database_url_api is None:
            raise DatabaseConfigError("DINSII_DATABASE_URL_API is not configured.")
        return validate_api_target(
            self.database_url_api.get_secret_value(),
            project_ref=self.supabase_project_ref,
            ssl_mode=self.database_ssl_mode,
            forbidden_secrets=(
                key.get_secret_value() if key else None
                for key in (self.supabase_anon_key, self.supabase_service_role_key)
            ),
        )

    @property
    def supabase_project_ref(self) -> str | None:
        """The project reference of DINSII_SUPABASE_URL (https://<ref>.supabase.co)."""
        return project_ref_from_supabase_url(self.supabase_url)

    @property
    def sql_database_configured(self) -> bool:
        """Whether the direct PostgreSQL connection (dinsii_api) is configured."""
        return self.database_url_api is not None

    @property
    def jwt_configured(self) -> bool:
        """Whether access-token verification has the settings it needs."""
        return bool(
            self.resolved_jwt_issuer
            and self.resolved_jwks_url
            and self.supabase_jwt_audience
            and self.supabase_jwt_algorithms
        )


@lru_cache
def get_settings() -> Settings:
    """Return a cached settings instance for the process."""
    return Settings()
