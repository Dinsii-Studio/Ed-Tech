from uuid import UUID

from fastapi import Depends, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from app.core.config import Settings
from app.core.errors import AppError
from app.db.protocols import DataRepository
from app.db.session import Database
from app.domain.cms.service import CmsService
from app.domain.consent.service import ConsentService
from app.domain.curriculum.service import CurriculumService
from app.domain.identity.service import IdentityService
from app.schemas.auth import AuthenticatedUser
from app.services.attendance import AttendanceService
from app.services.auth import (
    AuthenticationConfigurationError,
    AuthenticationError,
    JWKSUnavailableError,
    SupabaseAuthService,
)
from app.services.health import HealthService

bearer_scheme = HTTPBearer(
    auto_error=False,
    scheme_name="SupabaseBearer",
    bearerFormat="JWT",
    description="Supabase Auth access token issued to the signed-in user.",
)


def get_app_settings(request: Request) -> Settings:
    """Return the settings instance bound to the current application."""
    return request.app.state.settings


def get_health_service(request: Request) -> HealthService:
    """Provide a health service using the application's settings."""
    return HealthService(get_app_settings(request))


def get_auth_service(request: Request) -> SupabaseAuthService:
    """Return the application-scoped Supabase auth service."""
    return request.app.state.auth_service


def get_data_repository(request: Request) -> DataRepository:
    """Return the application-scoped, user-scoped data repository."""
    return request.app.state.data_repository


def get_attendance_service(
    repository: DataRepository = Depends(get_data_repository),
) -> AttendanceService:
    """Build an attendance service around the configured repository."""
    return AttendanceService(repository)


async def get_current_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    auth_service: SupabaseAuthService = Depends(get_auth_service),
) -> AuthenticatedUser:
    """Verify the Bearer token and return the authenticated user."""
    if credentials is None or not credentials.credentials.strip():
        raise AppError(
            "authentication_required",
            "A valid Bearer access token is required.",
            status_code=401,
            headers={"WWW-Authenticate": "Bearer"},
        )

    if not auth_service.is_configured:
        raise AppError(
            "authentication_unavailable",
            "Authentication is not configured on this server.",
            status_code=503,
        )

    try:
        claims = await auth_service.verify_access_token(credentials.credentials)
    except AuthenticationError as exc:
        raise AppError(
            "invalid_token",
            "The access token is invalid or has expired.",
            status_code=401,
            headers={"WWW-Authenticate": "Bearer"},
        ) from exc
    except (AuthenticationConfigurationError, JWKSUnavailableError) as exc:
        raise AppError(
            "authentication_unavailable",
            "Authentication is temporarily unavailable.",
            status_code=503,
        ) from exc

    if claims.is_anonymous:
        # Supabase anonymous sign-ins get a real, signed token. Dinsii holds
        # family and child data and has no anonymous journey, so these are
        # refused everywhere (docs/db/supabase-provisioning.md, Auth settings).
        raise AppError(
            "anonymous_not_allowed",
            "Anonymous sessions cannot use this service. Sign in with an account.",
            status_code=403,
        )

    return AuthenticatedUser(
        id=claims.sub,
        email=claims.email,
        app_metadata=claims.app_metadata,
        claims=claims,
    )


def get_database(request: Request) -> Database:
    """Return the SQL database, or 503 when DINSII_DATABASE_URL_API is not set."""
    database: Database | None = getattr(request.app.state, "database", None)
    if database is None:
        raise AppError(
            "database_unavailable",
            "The database is not configured on this server.",
            status_code=503,
        )
    return database


def get_user_id(current_user: AuthenticatedUser = Depends(get_current_user)) -> UUID:
    """The verified ``sub`` claim as a UUID.

    Supabase user ids are UUIDs. Anything else is refused before it reaches
    set_config('app.user_id', ...), where it would fail the uuid cast.
    """
    try:
        return UUID(current_user.id)
    except ValueError:
        raise AppError(
            "invalid_token",
            "The access token is invalid or has expired.",
            status_code=401,
            headers={"WWW-Authenticate": "Bearer"},
        ) from None


def get_identity_service(database: Database = Depends(get_database)) -> IdentityService:
    return IdentityService(database)


def get_optional_identity_service(request: Request) -> IdentityService | None:
    """For GET /me, which keeps working (token-only) without a database."""
    database: Database | None = getattr(request.app.state, "database", None)
    return IdentityService(database) if database is not None else None


def get_consent_service(database: Database = Depends(get_database)) -> ConsentService:
    return ConsentService(database)


def get_curriculum_service(database: Database = Depends(get_database)) -> CurriculumService:
    return CurriculumService(database)


def get_cms_service(database: Database = Depends(get_database)) -> CmsService:
    return CmsService(database)


async def get_access_token(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    _current_user: AuthenticatedUser = Depends(get_current_user),
) -> str:
    """Return a verified raw access token for forwarding to PostgREST."""
    if credentials is None or not credentials.credentials.strip():
        raise AppError(
            "authentication_required",
            "A valid Bearer access token is required.",
            status_code=401,
            headers={"WWW-Authenticate": "Bearer"},
        )
    return credentials.credentials.strip()
