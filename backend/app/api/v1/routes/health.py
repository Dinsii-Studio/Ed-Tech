import logging

from fastapi import APIRouter, Depends, Response

from app.api.deps import get_database, get_health_service
from app.db.session import Database
from app.schemas.content import ReadinessResponse
from app.schemas.errors import ErrorResponse
from app.schemas.health import HealthResponse
from app.services.health import HealthService

logger = logging.getLogger(__name__)

router = APIRouter()


@router.get(
    "/health",
    response_model=HealthResponse,
    summary="Service health",
    description=(
        "Reports API liveness and whether Supabase credentials are configured. "
        "This endpoint does not verify database connectivity; use /readyz."
    ),
    responses={500: {"model": ErrorResponse, "description": "Unexpected server error."}},
)
async def get_health(service: HealthService = Depends(get_health_service)) -> HealthResponse:
    return service.get_health()


@router.get(
    "/readyz",
    response_model=ReadinessResponse,
    response_model_exclude_none=True,
    summary="Database readiness",
    description=(
        "Ready when the database answers, the API's database role is neither a "
        "superuser nor able to bypass RLS, and, for remote databases, the connection "
        "uses TLS with a verified certificate. `tls` reports whether this connection "
        "is encrypted. The body never contains hosts, users, versions or error details."
    ),
    responses={503: {"model": ReadinessResponse, "description": "Not ready."}},
)
async def get_readiness(
    response: Response, database: Database = Depends(get_database)
) -> ReadinessResponse:
    try:
        readiness = await database.check_ready()
    except Exception as exc:
        # Exception text can name the host or user; log the type only.
        logger.warning("Database readiness check failed (%s).", type(exc).__name__)
        response.status_code = 503
        return ReadinessResponse(status="unavailable")
    if not readiness.role_safe:
        logger.error("API database role is privileged (superuser or BYPASSRLS).")
        response.status_code = 503
        return ReadinessResponse(status="unsafe_role", tls=readiness.tls)
    if readiness.tls_required and not readiness.tls_verified:
        logger.error("Database connection is not using verified TLS.")
        response.status_code = 503
        return ReadinessResponse(status="tls_required", tls=readiness.tls)
    return ReadinessResponse(status="ready", tls=readiness.tls)
