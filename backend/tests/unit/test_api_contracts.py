"""API wiring without a database: authentication, validation, error mapping.

The services are replaced with fakes through FastAPI dependency overrides, so
these tests check the HTTP layer only. Behaviour against PostgreSQL is covered
by tests/integration (requires DINSII_TEST_PG_ADMIN_URL).
"""

from __future__ import annotations

from collections.abc import Iterator
from dataclasses import dataclass, field
from datetime import UTC, datetime
from typing import Any
from uuid import UUID, uuid4

import pytest
from fastapi.testclient import TestClient

from app.api.deps import (
    get_consent_service,
    get_curriculum_service,
    get_identity_service,
    get_optional_identity_service,
)
from app.core.config import Settings
from app.db.session import ProfileSuspendedError, RoleGrant
from app.domain.consent.service import ConsentDocumentSummary
from app.domain.curriculum.service import ChapterSummary, ConceptSummary, SubjectSummary
from app.domain.errors import ConflictError, ConsentRequiredError, ForbiddenError, NotFoundError
from app.domain.identity.service import BootstrapResult, ChildSummary, MeResult
from app.main import create_app
from app.services.auth import SupabaseAuthService
from tests.auth_helpers import FakeJWKS, create_access_token, generate_ec_keypair

USER_ID = UUID("11111111-1111-4111-8111-111111111111")
ORG_ID = UUID("22222222-2222-4222-8222-222222222222")


class _DatabaseStub:
    """Marks the database as configured; never touched in these tests."""

    async def dispose(self) -> None:
        return None


@dataclass
class FakeIdentity:
    raise_error: Exception | None = None
    bootstrap_created: bool = True
    calls: list[tuple[str, Any]] = field(default_factory=list)

    async def get_me(self, user_id: UUID) -> MeResult:
        self.calls.append(("get_me", user_id))
        if self.raise_error:
            raise self.raise_error
        return MeResult(
            user_id=user_id,
            profile_exists=True,
            full_name="Synthetic Parent",
            roles=(RoleGrant("parent", ORG_ID),),
            children=(
                ChildSummary(uuid4(), "Kid A", "kid_a1", "active", 8, "CBSE", "mother", True),
            ),
        )

    async def list_children(self, user_id: UUID) -> tuple[ChildSummary, ...]:
        self.calls.append(("list_children", user_id))
        if self.raise_error:
            raise self.raise_error
        return (ChildSummary(uuid4(), "Kid A", "kid_a1", "active", 8, "CBSE", "mother", True),)

    async def bootstrap_parent(self, user_id: UUID, **kwargs: Any) -> BootstrapResult:
        self.calls.append(("bootstrap_parent", kwargs))
        if self.raise_error:
            raise self.raise_error
        return BootstrapResult(
            user_id=user_id,
            created=self.bootstrap_created,
            roles=(RoleGrant("parent", ORG_ID),),
        )


@dataclass
class FakeConsent:
    async def current_documents(
        self, user_id: UUID, language: str | None = None
    ) -> tuple[ConsentDocumentSummary, ...]:
        return (
            ConsentDocumentSummary(
                uuid4(), "terms", 1, language or "en", "docs/terms-v1", datetime.now(UTC)
            ),
        )


@dataclass
class FakeCurriculum:
    raise_error: Exception | None = None

    async def list_subjects(self, user_id: UUID) -> tuple[SubjectSummary, ...]:
        if self.raise_error:
            raise self.raise_error
        return (SubjectSummary(uuid4(), "maths", "Mathematics", None),)

    async def list_chapters(
        self, user_id: UUID, subject_id: UUID, **kwargs: Any
    ) -> tuple[ChapterSummary, ...]:
        if self.raise_error:
            raise self.raise_error
        return (ChapterSummary(uuid4(), 1, "CBSE", 8, (ConceptSummary(uuid4(), "c-1", 2, 10, 1),)),)


@pytest.fixture
def jwks() -> FakeJWKS:
    return FakeJWKS()


@pytest.fixture
def settings() -> Settings:
    return Settings(
        _env_file=None,
        environment="test",
        cors_origins=["http://localhost:3000"],
        supabase_url="https://test-project.supabase.co",
    )


@pytest.fixture
def signing_key(jwks: FakeJWKS) -> Any:
    key = generate_ec_keypair()
    jwks.add_key(key, key_id="unit-key")
    return key


def _token(signing_key: Any, settings: Settings, subject: str = str(USER_ID)) -> str:
    return create_access_token(signing_key, settings, key_id="unit-key", subject=subject)


@pytest.fixture
def identity() -> FakeIdentity:
    return FakeIdentity()


@pytest.fixture
def curriculum() -> FakeCurriculum:
    return FakeCurriculum()


@pytest.fixture
def db_client(
    settings: Settings, jwks: FakeJWKS, identity: FakeIdentity, curriculum: FakeCurriculum
) -> Iterator[TestClient]:
    application = create_app(
        settings,
        auth_service=SupabaseAuthService(settings, jwks_fetcher=jwks),
        database=_DatabaseStub(),  # type: ignore[arg-type]
    )
    application.dependency_overrides[get_identity_service] = lambda: identity
    application.dependency_overrides[get_optional_identity_service] = lambda: identity
    application.dependency_overrides[get_consent_service] = lambda: FakeConsent()
    application.dependency_overrides[get_curriculum_service] = lambda: curriculum
    with TestClient(application) as client:
        yield client


@pytest.fixture
def no_db_client(settings: Settings, jwks: FakeJWKS) -> Iterator[TestClient]:
    application = create_app(
        settings, auth_service=SupabaseAuthService(settings, jwks_fetcher=jwks)
    )
    with TestClient(application) as client:
        yield client


NEW_GET_ROUTES = (
    "/api/v1/parents/children",
    "/api/v1/consent-documents/current",
    "/api/v1/curriculum/subjects",
    f"/api/v1/curriculum/subjects/{uuid4()}/chapters",
    "/api/v1/cms/staff",
    "/api/v1/cms/students",
)


@pytest.mark.parametrize("path", NEW_GET_ROUTES)
def test_new_routes_require_a_token(db_client: TestClient, path: str) -> None:
    response = db_client.get(path)
    assert response.status_code == 401
    assert response.json()["error"]["code"] == "authentication_required"


@pytest.mark.parametrize("path", NEW_GET_ROUTES)
def test_new_routes_return_503_without_a_database(
    no_db_client: TestClient, signing_key: Any, settings: Settings, path: str
) -> None:
    headers = {"Authorization": f"Bearer {_token(signing_key, settings)}"}
    response = no_db_client.get(path, headers=headers)
    assert response.status_code == 503
    assert response.json()["error"]["code"] == "database_unavailable"


@pytest.mark.parametrize("path", ["/api/v1/me", "/api/v1/parents/children"])
def test_identity_reads_are_private(
    db_client: TestClient, signing_key: Any, settings: Settings, identity: FakeIdentity, path: str
) -> None:
    headers = {"Authorization": f"Bearer {_token(signing_key, settings)}"}
    anonymous = db_client.get(path)
    assert anonymous.status_code == 401
    allowed = db_client.get(path, headers=headers)
    assert allowed.status_code == 200
    identity.raise_error = ForbiddenError("Access denied")
    denied = db_client.get(path, headers=headers)
    assert denied.status_code == 403
    for response in (anonymous, allowed, denied):
        assert response.headers["cache-control"] == "private, no-store"


@pytest.mark.parametrize("path", ["/api/v1/me", "/api/v1/parents/children"])
def test_unexpected_identity_errors_are_private(
    db_client: TestClient, signing_key: Any, settings: Settings, identity: FakeIdentity, path: str
) -> None:
    identity.raise_error = RuntimeError("Synthetic error")
    headers = {"Authorization": f"Bearer {_token(signing_key, settings)}"}
    with TestClient(db_client.app, raise_server_exceptions=False) as client:
        response = client.get(path, headers=headers)
    assert response.status_code == 500
    assert response.headers["cache-control"] == "private, no-store"


def test_me_without_database_keeps_the_original_shape(
    no_db_client: TestClient, signing_key: Any, settings: Settings
) -> None:
    headers = {"Authorization": f"Bearer {_token(signing_key, settings)}"}
    body = no_db_client.get("/api/v1/me", headers=headers).json()
    assert set(body) == {"id", "email"}


def test_me_with_database_adds_profile_roles_and_children(
    db_client: TestClient, signing_key: Any, settings: Settings
) -> None:
    headers = {"Authorization": f"Bearer {_token(signing_key, settings)}"}
    body = db_client.get("/api/v1/me", headers=headers).json()
    assert body["id"] == str(USER_ID)
    assert body["user_id"] == str(USER_ID)
    assert body["roles"] == [{"role": "parent", "organization_id": str(ORG_ID)}]
    assert set(body["children"][0]) == {"student_id", "display_name", "status"}


def test_non_uuid_subject_is_rejected_before_any_database_call(
    db_client: TestClient, signing_key: Any, settings: Settings, identity: FakeIdentity
) -> None:
    headers = {"Authorization": f"Bearer {_token(signing_key, settings, subject='not-a-uuid')}"}
    response = db_client.get("/api/v1/me", headers=headers)
    assert response.status_code == 401
    assert response.json()["error"]["code"] == "invalid_token"
    assert identity.calls == []


def test_suspended_profile_maps_to_403(
    db_client: TestClient, signing_key: Any, settings: Settings, identity: FakeIdentity
) -> None:
    identity.raise_error = ProfileSuspendedError()
    headers = {"Authorization": f"Bearer {_token(signing_key, settings)}"}
    response = db_client.get("/api/v1/me", headers=headers)
    assert response.status_code == 403
    assert response.json()["error"]["code"] == "account_suspended"


@pytest.mark.parametrize(
    ("error", "status", "code"),
    [
        (ForbiddenError("x"), 403, "forbidden"),
        (ConsentRequiredError("x"), 403, "consent_required"),
        (NotFoundError("x"), 404, "not_found"),
    ],
)
def test_domain_errors_use_the_error_envelope(
    db_client: TestClient,
    signing_key: Any,
    settings: Settings,
    curriculum: FakeCurriculum,
    error: Exception,
    status: int,
    code: str,
) -> None:
    curriculum.raise_error = error
    headers = {"Authorization": f"Bearer {_token(signing_key, settings)}"}
    response = db_client.get("/api/v1/curriculum/subjects", headers=headers)
    assert response.status_code == status
    assert response.json() == {"error": {"code": code, "message": "x", "details": None}}


def test_bootstrap_returns_201_then_200_when_already_done(
    db_client: TestClient, signing_key: Any, settings: Settings, identity: FakeIdentity
) -> None:
    headers = {"Authorization": f"Bearer {_token(signing_key, settings)}"}
    first = db_client.post("/api/v1/me/bootstrap", json={"full_name": "  Asha K "}, headers=headers)
    assert first.status_code == 201
    assert identity.calls[-1][1]["full_name"] == "Asha K"

    identity.bootstrap_created = False
    second = db_client.post("/api/v1/me/bootstrap", json={"full_name": "Asha K"}, headers=headers)
    assert second.status_code == 200
    assert second.json()["created"] is False


def test_bootstrap_conflict_maps_to_409(
    db_client: TestClient, signing_key: Any, settings: Settings, identity: FakeIdentity
) -> None:
    identity.raise_error = ConflictError("taken")
    headers = {"Authorization": f"Bearer {_token(signing_key, settings)}"}
    response = db_client.post("/api/v1/me/bootstrap", json={"full_name": "A"}, headers=headers)
    assert response.status_code == 409
    assert response.json()["error"]["code"] == "conflict"


@pytest.mark.parametrize(
    "body",
    [
        {},
        {"full_name": ""},
        {"full_name": "   "},
        {"full_name": "x" * 121},
        {"full_name": "<b>Asha</b>"},
        {"full_name": "Asha", "email": "attacker@example.com"},
        {"full_name": "Asha", "role": "super_admin"},
    ],
)
def test_bootstrap_validation(
    db_client: TestClient,
    signing_key: Any,
    settings: Settings,
    identity: FakeIdentity,
    body: dict[str, Any],
) -> None:
    headers = {"Authorization": f"Bearer {_token(signing_key, settings)}"}
    response = db_client.post("/api/v1/me/bootstrap", json=body, headers=headers)
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "validation_error"
    assert identity.calls == []


@pytest.mark.parametrize(
    "query",
    ["?grade=0", "?grade=13", "?grade=eight", "?board=" + "x" * 33],
)
def test_chapter_filters_are_validated(
    db_client: TestClient, signing_key: Any, settings: Settings, query: str
) -> None:
    headers = {"Authorization": f"Bearer {_token(signing_key, settings)}"}
    response = db_client.get(
        f"/api/v1/curriculum/subjects/{uuid4()}/chapters{query}", headers=headers
    )
    assert response.status_code == 422


def test_chapter_route_rejects_a_non_uuid_subject(
    db_client: TestClient, signing_key: Any, settings: Settings
) -> None:
    headers = {"Authorization": f"Bearer {_token(signing_key, settings)}"}
    response = db_client.get("/api/v1/curriculum/subjects/maths/chapters", headers=headers)
    assert response.status_code == 422


def test_consent_language_filter_is_validated(
    db_client: TestClient, signing_key: Any, settings: Settings
) -> None:
    headers = {"Authorization": f"Bearer {_token(signing_key, settings)}"}
    ok = db_client.get("/api/v1/consent-documents/current?language=en", headers=headers)
    assert ok.status_code == 200
    assert ok.json()["documents"][0]["language"] == "en"
    bad = db_client.get("/api/v1/consent-documents/current?language=EN;DROP", headers=headers)
    assert bad.status_code == 422


def test_readyz_is_503_without_a_database(no_db_client: TestClient) -> None:
    response = no_db_client.get("/api/v1/readyz")
    assert response.status_code == 503


def test_openapi_does_not_expose_unbuilt_write_routes(db_client: TestClient) -> None:
    # The schema itself; /openapi.json is not served in the test environment.
    paths = db_client.app.openapi()["paths"]
    assert "post" not in paths.get("/api/v1/parents/children", {})
    assert not any("child-login" in path or "onboarding" in path for path in paths)
