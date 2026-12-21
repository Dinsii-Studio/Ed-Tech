"""The HTTP API against real PostgreSQL, connected as dinsii_api.

Tokens are signed by a test key published through a fake JWKS (as in the unit
tests); everything behind authentication is real: the engine, the request
transaction, RLS and the system-role writes.
"""

from __future__ import annotations

import asyncio
from collections.abc import Callable, Iterator
from typing import Any
from uuid import UUID, uuid4

import asyncpg
import pytest
from alembic import command
from fastapi.testclient import TestClient

from app.core.config import Settings
from app.db.session import Database
from app.main import create_app
from app.services.auth import SupabaseAuthService
from tests.auth_helpers import FakeJWKS, create_access_token, generate_ec_keypair
from tests.integration.conftest import DbHandle, connect
from tests.integration.world import World

pytestmark = pytest.mark.integration

API = "/api/v1"


class TokenFactory:
    def __init__(self, settings: Settings) -> None:
        self.settings = settings
        self.jwks = FakeJWKS()
        self.key = generate_ec_keypair()
        self.jwks.add_key(self.key, key_id="integration-key")

    def headers(self, user: UUID | str, email: str | None = None) -> dict[str, str]:
        token = create_access_token(
            self.key,
            self.settings,
            key_id="integration-key",
            subject=str(user),
            email=email or "synthetic@example.test",
        )
        return {"Authorization": f"Bearer {token}"}


def _settings(api_url: str) -> Settings:
    return Settings(
        _env_file=None,
        environment="test",
        cors_origins=["http://localhost:3000"],
        supabase_url="https://test-project.supabase.co",
        database_url_api=api_url,
    )


def _client(database_url: str) -> tuple[TestClient, TokenFactory]:
    settings = _settings(database_url)
    tokens = TokenFactory(settings)
    application = create_app(
        settings,
        auth_service=SupabaseAuthService(settings, jwks_fetcher=tokens.jwks),
        database=Database.from_settings(settings),
    )
    return TestClient(application), tokens


@pytest.fixture
def api(migrated: DbHandle) -> Iterator[tuple[TestClient, TokenFactory]]:
    client, tokens = _client(migrated.api_url)
    with client:
        yield client, tokens


def _get(api: tuple[TestClient, TokenFactory], path: str, user: UUID) -> Any:
    client, tokens = api
    return client.get(f"{API}{path}", headers=tokens.headers(user))


def test_readiness_reports_ready_for_the_restricted_role(
    api: tuple[TestClient, TokenFactory],
) -> None:
    response = api[0].get(f"{API}/readyz")
    assert response.status_code == 200
    # Local Docker PostgreSQL has no TLS; the API reports that honestly.
    assert response.json() == {"status": "ready", "tls": False}


def test_readiness_reports_unavailable_when_the_database_is_down() -> None:
    # Port 9 (discard) on loopback: nothing listens there.
    client, _ = _client("postgresql://dinsii_api:x@127.0.0.1:9/none")
    with client:
        response = client.get(f"{API}/readyz")
    assert response.status_code == 503
    assert response.json() == {"status": "unavailable"}


def test_me_returns_profile_roles_and_children(
    api: tuple[TestClient, TokenFactory], world: World
) -> None:
    response = _get(api, "/me", world.parent_a)
    assert response.status_code == 200
    body = response.json()
    assert body["profile_exists"] is True
    assert [role["role"] for role in body["roles"]] == ["parent"]
    assert {child["student_id"] for child in body["children"]} == {
        str(world.student_a),
        str(world.student_a2),
    }


def test_me_for_a_user_without_a_profile(api: tuple[TestClient, TokenFactory]) -> None:
    response = _get(api, "/me", uuid4())
    assert response.status_code == 200
    body = response.json()
    assert body["profile_exists"] is False
    assert body["roles"] == [] and body["children"] == []


def test_suspended_profile_is_refused(api: tuple[TestClient, TokenFactory], world: World) -> None:
    response = _get(api, "/me", world.suspended)
    assert response.status_code == 403
    assert response.json()["error"]["code"] == "account_suspended"


def test_children_are_isolated_per_family(
    api: tuple[TestClient, TokenFactory], world: World
) -> None:
    a = _get(api, "/parents/children", world.parent_a).json()["children"]
    b = _get(api, "/parents/children", world.parent_b).json()["children"]
    assert {c["student_id"] for c in a} == {str(world.student_a), str(world.student_a2)}
    # parent_b's revoked link to student_a grants nothing.
    assert {c["student_id"] for c in b} == {str(world.student_b), str(world.student_p)}
    assert all(c["board"] == "CBSE" and c["grade"] == 8 for c in a)


@pytest.mark.parametrize("who", ["child_a_user", "editor", "stranger"])
def test_only_parents_list_children(
    api: tuple[TestClient, TokenFactory], world: World, who: str
) -> None:
    response = _get(api, "/parents/children", getattr(world, who))
    assert response.status_code == 403


def test_unknown_user_must_bootstrap_first(api: tuple[TestClient, TokenFactory]) -> None:
    response = _get(api, "/parents/children", uuid4())
    assert response.status_code == 403
    assert response.json()["error"]["code"] == "profile_required"


def test_current_consent_documents(api: tuple[TestClient, TokenFactory], world: World) -> None:
    body = _get(api, "/consent-documents/current", world.parent_a).json()
    ids = {doc["id"] for doc in body["documents"]}
    # Published and in effect only: no draft terms v2, no future privacy v2.
    assert ids == {str(world.terms_v1), str(world.privacy_v1)}
    other = _get(api, "/consent-documents/current?language=hi", world.parent_a).json()
    assert other["documents"] == []


def test_subjects_are_published_only(api: tuple[TestClient, TokenFactory], world: World) -> None:
    body = _get(api, "/curriculum/subjects", world.child_a_user).json()
    assert [s["code"] for s in body["subjects"]] == ["english"]


def test_student_chapters_are_published_and_in_scope(
    api: tuple[TestClient, TokenFactory], world: World
) -> None:
    body = _get(
        api, f"/curriculum/subjects/{world.subject_english}/chapters", world.child_a_user
    ).json()
    chapters = body["chapters"]
    # ch_draft is a draft, ch_state's board is a draft, ch_orgb belongs to org B.
    assert [c["id"] for c in chapters] == [str(world.ch_pub)]
    assert [k["id"] for k in chapters[0]["concepts"]] == [str(world.k_pub), str(world.k_pub2)]


def test_pending_student_needs_consent(api: tuple[TestClient, TokenFactory], world: World) -> None:
    response = _get(api, "/curriculum/subjects", world.child_p_user)
    assert response.status_code == 403
    assert response.json()["error"]["code"] == "consent_required"


def test_unpublished_or_unknown_subject_is_not_found(
    api: tuple[TestClient, TokenFactory], world: World
) -> None:
    for subject in (world.subject_science, uuid4()):
        response = _get(api, f"/curriculum/subjects/{subject}/chapters", world.parent_a)
        assert response.status_code == 404


def test_tenant_member_sees_own_organization_content(
    api: tuple[TestClient, TokenFactory], world: World
) -> None:
    body = _get(
        api, f"/curriculum/subjects/{world.subject_english}/chapters", world.member_b
    ).json()
    assert {c["id"] for c in body["chapters"]} == {str(world.ch_pub), str(world.ch_orgb)}


def test_bootstrap_creates_profile_role_and_audit_once(
    fresh_database: Callable[[], DbHandle],
) -> None:
    database = fresh_database()
    command.upgrade(database.alembic_config(), "head")
    newcomer, staff = uuid4(), uuid4()

    async def prepare() -> None:
        async with connect(database.admin_url) as conn:
            await conn.execute("INSERT INTO auth.users (id) VALUES ($1), ($2)", newcomer, staff)
            # The newcomer's anchor is written by POST /me/bootstrap itself.
            await conn.execute("INSERT INTO identity_anchor.auth_users (id) VALUES ($1)", staff)
            await conn.execute(
                "INSERT INTO profiles (id, full_name) VALUES ($1, 'Synthetic Staff')", staff
            )
            await conn.execute(
                "INSERT INTO user_roles (user_id, role, organization_id) "
                "SELECT $1, 'content_editor', id FROM organizations WHERE type = 'platform'",
                staff,
            )

    asyncio.run(prepare())

    client, tokens = _client(database.api_url)
    with client:
        first = client.post(
            f"{API}/me/bootstrap",
            json={"full_name": "Synthetic Newcomer"},
            headers={**tokens.headers(newcomer, "newcomer@example.test"), "X-Request-ID": "r-1"},
        )
        again = client.post(
            f"{API}/me/bootstrap",
            json={"full_name": "Synthetic Newcomer"},
            headers=tokens.headers(newcomer, "newcomer@example.test"),
        )
        conflict = client.post(
            f"{API}/me/bootstrap", json={"full_name": "Staff"}, headers=tokens.headers(staff)
        )
        me = client.get(f"{API}/me", headers=tokens.headers(newcomer))

    assert first.status_code == 201 and first.json()["created"] is True
    assert again.status_code == 200 and again.json()["created"] is False
    assert conflict.status_code == 409
    assert [r["role"] for r in me.json()["roles"]] == ["parent"]

    async def audit() -> list[asyncpg.Record]:
        async with connect(database.admin_url) as conn:
            return await conn.fetch(
                "SELECT action, actor_id, request_id FROM audit_log WHERE entity_id = $1",
                str(newcomer),
            )

    rows = asyncio.run(audit())
    assert [(r["action"], r["actor_id"], r["request_id"]) for r in rows] == [
        ("profile.bootstrap", newcomer, "r-1")
    ]
