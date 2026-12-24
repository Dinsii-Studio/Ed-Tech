import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.v1.router import router as v1_router
from app.core.config import Settings, get_settings
from app.core.errors import register_exception_handlers
from app.core.private_responses import PrivateResponsePolicy
from app.core.request_limits import RequestBodyLimitMiddleware
from app.db.postgrest import PostgrestRepository
from app.db.protocols import DataRepository
from app.db.session import Database
from app.services.auth import SupabaseAuthService

logger = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    """Log safe startup metadata. No external services are connected."""
    settings: Settings = app.state.settings
    logger.info(
        "Starting %s v%s (environment=%s)",
        settings.app_name,
        settings.app_version,
        settings.environment,
    )
    logger.info(
        "Supabase JWT verification configured: %s",
        "yes" if settings.jwt_configured else "no",
    )
    logger.info(
        "Supabase data access configured: %s",
        "yes" if settings.database_configured else "no",
    )
    logger.info(
        "SQL database (dinsii_api) configured: %s",
        "yes" if app.state.database is not None else "no",
    )
    try:
        yield
    finally:
        try:
            await app.state.data_repository.aclose()
        except Exception:
            logger.exception("Failed to close the data repository.")
        if app.state.database is not None:
            try:
                await app.state.database.dispose()
            except Exception:
                logger.exception("Failed to dispose of the database engine.")
        logger.info("Stopped %s", settings.app_name)


def create_app(
    settings: Settings | None = None,
    *,
    auth_service: SupabaseAuthService | None = None,
    data_repository: DataRepository | None = None,
    database: Database | None = None,
) -> FastAPI:
    """Create the FastAPI application.

    Passing settings and services explicitly keeps the application easy to test.
    """
    resolved_settings = settings or get_settings()
    # /docs, /redoc and /openapi.json exist only when DINSII_ENVIRONMENT is set
    # to development (Settings.api_docs_enabled); otherwise they are never
    # registered, so they answer 404 like any unknown path.
    docs_enabled = resolved_settings.api_docs_enabled
    application = FastAPI(
        title=resolved_settings.app_name,
        version=resolved_settings.app_version,
        lifespan=lifespan,
        docs_url="/docs" if docs_enabled else None,
        redoc_url="/redoc" if docs_enabled else None,
        openapi_url="/openapi.json" if docs_enabled else None,
    )
    application.state.settings = resolved_settings
    application.state.auth_service = (
        auth_service if auth_service is not None else SupabaseAuthService(resolved_settings)
    )
    application.state.data_repository = (
        data_repository if data_repository is not None else PostgrestRepository(resolved_settings)
    )
    # The engine is lazy: no connection is opened until the first request.
    application.state.database = (
        database
        if database is not None
        else Database.from_settings(resolved_settings)
        if resolved_settings.sql_database_configured
        else None
    )

    # add_middleware puts each new middleware outside the previous ones, so CORS
    # (added next) wraps the body limit and its 413/400 keep the CORS headers.
    application.add_middleware(
        RequestBodyLimitMiddleware, max_body_bytes=resolved_settings.request_max_bytes
    )
    application.add_middleware(
        CORSMiddleware,
        allow_origins=resolved_settings.cors_origins,
        allow_credentials=True,
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=["Authorization", "Content-Type", "Idempotency-Key", "X-Request-ID"],
    )

    application.include_router(v1_router, prefix=resolved_settings.api_v1_prefix)
    register_exception_handlers(application)
    application.add_middleware(PrivateResponsePolicy, prefix=resolved_settings.api_v1_prefix)

    return application


app = create_app()
