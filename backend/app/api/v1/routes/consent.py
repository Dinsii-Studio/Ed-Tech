from uuid import UUID

from fastapi import APIRouter, Depends, Query

from app.api.deps import get_consent_service, get_user_id
from app.domain.consent.service import ConsentService
from app.schemas.content import ConsentDocumentResponse, ConsentDocumentsResponse
from app.schemas.errors import ErrorResponse

router = APIRouter()


@router.get(
    "/consent-documents/current",
    response_model=ConsentDocumentsResponse,
    summary="Current published consent documents",
    description=(
        "Manual §12.1. The highest published version per kind and language whose "
        "effective date has passed. Accepting documents (POST /students/{id}/consents) "
        "is not available in this milestone: the required document kinds are not specified."
    ),
    responses={
        401: {"model": ErrorResponse, "description": "Authentication required."},
        403: {"model": ErrorResponse, "description": "No profile, or profile suspended."},
        503: {"model": ErrorResponse, "description": "Database not configured."},
    },
)
async def current_consent_documents(
    language: str | None = Query(default=None, min_length=2, max_length=12, pattern=r"^[a-z-]+$"),
    user_id: UUID = Depends(get_user_id),
    service: ConsentService = Depends(get_consent_service),
) -> ConsentDocumentsResponse:
    documents = await service.current_documents(user_id, language)
    return ConsentDocumentsResponse(
        documents=[ConsentDocumentResponse.model_validate(doc.__dict__) for doc in documents]
    )
