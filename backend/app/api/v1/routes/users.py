from uuid import UUID

from fastapi import APIRouter, Depends, Request, Response, status

from app.api.deps import (
    get_current_user,
    get_identity_service,
    get_optional_identity_service,
    get_user_id,
)
from app.domain.identity.service import IdentityService
from app.schemas.auth import AuthenticatedUser
from app.schemas.errors import ErrorResponse
from app.schemas.identity import (
    BootstrapRequest,
    BootstrapResponse,
    MeChildResponse,
    MeResponse,
    RoleGrantResponse,
)

router = APIRouter()

_AUTH_ERRORS: dict[int | str, dict[str, object]] = {
    401: {"model": ErrorResponse, "description": "Authentication required."},
    403: {"model": ErrorResponse, "description": "Profile suspended or not permitted."},
    503: {
        "model": ErrorResponse,
        "description": "Authentication or database configuration unavailable.",
    },
}


@router.get(
    "/me",
    response_model=MeResponse,
    response_model_exclude_unset=True,
    summary="Get the authenticated user",
    description=(
        "Returns the verified identity from the Supabase access token (`id`, `email`). "
        "When the database is configured, also returns the profile, roles and linked "
        "children (Blueprint §13.1). A suspended profile returns 403."
    ),
    responses=_AUTH_ERRORS,
)
async def get_me(
    current_user: AuthenticatedUser = Depends(get_current_user),
    service: IdentityService | None = Depends(get_optional_identity_service),
) -> MeResponse:
    if service is None:
        return MeResponse(id=current_user.id, email=current_user.email)

    user_id = get_user_id(current_user)
    result = await service.get_me(user_id)
    return MeResponse(
        id=current_user.id,
        email=current_user.email,
        user_id=result.user_id,
        profile_exists=result.profile_exists,
        full_name=result.full_name,
        roles=[
            RoleGrantResponse(role=grant.role, organization_id=grant.organization_id)
            for grant in result.roles
        ],
        children=[
            MeChildResponse(
                student_id=child.student_id,
                display_name=child.display_name,
                status=child.status,
            )
            for child in result.children
        ],
    )


@router.post(
    "/me/bootstrap",
    response_model=BootstrapResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Create the caller's profile and parent role on first sign-in",
    description=(
        "Manual §12.1. Idempotent: returns 200 when the profile and parent role already "
        "exist. Returns 409 when the profile exists with other roles. The token's email "
        "is not stored: access tokens carry no trustworthy email-confirmation claim. "
        "Anonymous sessions are refused with 403."
    ),
    responses={**_AUTH_ERRORS, 409: {"model": ErrorResponse, "description": "Conflict."}},
)
async def bootstrap_me(
    body: BootstrapRequest,
    response: Response,
    request: Request,
    user_id: UUID = Depends(get_user_id),
    service: IdentityService = Depends(get_identity_service),
) -> BootstrapResponse:
    result = await service.bootstrap_parent(
        user_id,
        full_name=body.full_name,
        # Fail closed: a Supabase access token carries `email` but no
        # trustworthy confirmation flag (user_metadata is editable by the user),
        # so bootstrap takes no email at all and profiles.email stays NULL.
        # Storing it would let an unconfirmed sign-up claim someone else's
        # address under profiles_email_uq. See docs/db/supabase-provisioning.md.
        request_id=request.headers.get("x-request-id"),
    )
    if not result.created:
        response.status_code = status.HTTP_200_OK
    return BootstrapResponse(
        user_id=result.user_id,
        created=result.created,
        roles=[
            RoleGrantResponse(role=grant.role, organization_id=grant.organization_id)
            for grant in result.roles
        ],
    )
