"""BE-05. Test-only identity for one pending demo seed in a fresh local database.

No hosted identity, password, real consent or change to seed_demo. The test admin
supplies auth stubs and synthetic evidence. API assertions use the restricted role.
"""

from __future__ import annotations

import asyncio
import re
from collections.abc import Callable
from urllib.parse import urlsplit
from uuid import UUID, uuid4

import asyncpg
import pytest
from alembic import command

from app.domain.identity.staff_provisioning import provision_staff
from app.domain.platform.demo_seed import run_seed, student_identity
from tests.integration.conftest import DbHandle, connect
from tests.integration.test_api_integration import API, _client
from tests.integration.test_people_admin import _new_auth_user, _with_database

pytestmark = pytest.mark.integration


def _require_local(url: str, name: str) -> None:
    target = urlsplit(url)
    if (
        target.scheme != "postgresql"
        or target.hostname != "127.0.0.1"
        or target.path != "/" + name
        or not re.fullmatch(r"dinsii_test_[0-9a-f]{12}", name)
        or target.query
        or target.fragment
    ):
        raise ValueError("Fresh loopback test database required")


async def _provision_demo_login(db: DbHandle, actor: UUID) -> UUID:
    """Bind a fresh synthetic login exactly once. Reject existing or altered rows."""
    _require_local(db.admin_url, db.name)
    username, display = student_identity(1)
    async with connect(db.admin_url) as conn, conn.transaction():
        if await conn.fetchval("SELECT current_database()") != db.name:
            raise ValueError("Unexpected database")
        if not await conn.fetchval(
            """SELECT EXISTS (SELECT FROM profiles p JOIN user_roles r ON r.user_id=p.id
               JOIN organizations o ON o.id=r.organization_id
               WHERE p.id=$1 AND p.status='active' AND r.role='super_admin'
                 AND o.type='platform')""",
            actor,
        ):
            raise ValueError("Active platform administrator required")
        row = await conn.fetchrow(
            """SELECT s.id, s.organization_id FROM students s
               JOIN organizations o ON o.id=s.organization_id
               JOIN boards b ON b.id=s.board_id JOIN grades g ON g.id=s.grade_id
               WHERE o.slug='demo-school' AND o.type='institute'
                 AND s.username=$1 AND s.display_name=$2 AND s.deleted_at IS NULL
                 AND s.referral_source='synthetic-demo' AND s.user_id IS NULL
                 AND s.status='pending_consent' AND b.code='CBSE' AND g.number=8
                 AND NOT EXISTS (SELECT FROM consents c WHERE c.student_id=s.id)
               FOR UPDATE OF s""",
            username,
            display,
        )
        if not row:
            raise ValueError("Expected unlinked pending synthetic student")
        student, org = row["id"], row["organization_id"]
        user = uuid4()
        await conn.execute("INSERT INTO auth.users (id) VALUES ($1)", user)
        await conn.execute("INSERT INTO identity_anchor.auth_users (id) VALUES ($1)", user)
        await conn.execute("INSERT INTO profiles (id,full_name) VALUES ($1,$2)", user, display)
        await conn.execute(
            "INSERT INTO user_roles (user_id,role,organization_id) VALUES ($1,'student',$2)",
            user,
            org,
        )
        doc = await conn.fetchval(
            """INSERT INTO consent_documents
               (kind,version,language,body_ref,effective_from,status)
               VALUES ('synthetic-test',1,'en','fixture-only',now(),'published') RETURNING id"""
        )
        await conn.execute(
            """INSERT INTO consents (student_id,consent_document_id,given_by,
               verification_method,evidence_ref)
               VALUES ($1,$2,$3,'staff_verified','fixture-only')""",
            student,
            doc,
            actor,
        )
        await conn.execute(
            "UPDATE students SET user_id=$1,status='active' WHERE id=$2", user, student
        )
        await conn.execute(
            """INSERT INTO audit_log (actor_id,actor_role,organization_id,
               action,entity_type,entity_id)
               VALUES ($1,'super_admin',$2,'fixture.student.activate','student',$3)""",
            actor,
            org,
            str(student),
        )
        return user


@pytest.mark.parametrize(
    "url",
    [
        "postgresql://example.invalid/dinsii_test_aaaaaaaaaaaa",
        "postgresql://127.0.0.1/postgres",
        "postgresql://127.0.0.1/dinsii_test_aaaaaaaaaaaa?host=example.invalid",
    ],
)
def test_reject_untrusted_target(url: str) -> None:
    with pytest.raises(ValueError):
        _require_local(url, "dinsii_test_aaaaaaaaaaaa")


@pytest.fixture
def pending_demo(fresh_database: Callable[..., DbHandle]) -> tuple[DbHandle, UUID]:
    db = fresh_database()
    _require_local(db.admin_url, db.name)
    command.upgrade(db.alembic_config(), "head")

    async def arrange() -> UUID:
        admin = await _new_auth_user(db)
        await _with_database(
            db,
            lambda database: provision_staff(
                database,
                user_id=admin,
                full_name="Synthetic Admin",
                role="super_admin",
                actor_id=None,
                dry_run=False,
            ),
        )
        await _with_database(
            db, lambda database: run_seed(database, admin, students=2, dry_run=False)
        )
        return admin

    return db, asyncio.run(arrange())


def test_demo_identity_journey(pending_demo: tuple[DbHandle, UUID]) -> None:
    db, admin = pending_demo

    async def arrange() -> UUID:
        with pytest.raises(ValueError, match="administrator"):
            await _provision_demo_login(db, uuid4())
        learner = await _provision_demo_login(db, admin)
        with pytest.raises(ValueError, match="unlinked"):
            await _provision_demo_login(db, admin)
        async with connect(db.admin_url) as conn:
            assert (
                await conn.fetchval(
                    "SELECT count(*) FROM students WHERE user_id IS NULL "
                    "AND status='pending_consent'"
                )
                == 1
            )
            assert (
                await conn.fetchval(
                    """SELECT count(*) FROM students s
                JOIN organizations o ON o.id=s.organization_id
                JOIN user_roles r ON r.user_id=s.user_id AND r.organization_id=o.id
                JOIN consents c ON c.student_id=s.id
                JOIN consent_documents d ON d.id=c.consent_document_id
                JOIN audit_log a ON a.entity_id=s.id::text AND a.organization_id=o.id
                WHERE s.user_id=$1 AND s.status='active' AND o.slug='demo-school'
                  AND r.role='student' AND c.given_by=$2 AND c.withdrawn_at IS NULL
                  AND c.verification_method='staff_verified' AND c.evidence_ref='fixture-only'
                  AND d.kind='synthetic-test' AND d.status='published'
                  AND a.actor_id=$2 AND a.actor_role='super_admin'
                  AND a.action='fixture.student.activate' AND a.entity_type='student'""",
                    learner,
                    admin,
                )
                == 1
            )
        return learner

    learner = asyncio.run(arrange())
    client, tokens = _client(db.api_url)
    with client:
        headers = tokens.headers(learner)
        me = client.get(f"{API}/me", headers=headers)
        assert me.status_code == 200
        assert [r["role"] for r in me.json()["roles"]] == ["student"]
        response = client.get(f"{API}/curriculum/subjects", headers=headers)
        assert response.status_code == 200
        assert [s["code"] for s in response.json()["subjects"]] == ["maths"]


@pytest.mark.parametrize("case", ["wrong_tenant", "withdrawn_consent", "document_collision"])
def test_activation_fails_closed(pending_demo: tuple[DbHandle, UUID], case: str) -> None:
    db, admin = pending_demo

    async def check() -> None:
        async with connect(db.admin_url) as conn:
            if case == "wrong_tenant":
                await conn.execute(
                    "UPDATE students SET organization_id="
                    "(SELECT id FROM organizations WHERE type='platform') WHERE username=$1",
                    student_identity(1)[0],
                )
            else:
                doc = await conn.fetchval(
                    """INSERT INTO consent_documents
                    (kind,version,language,body_ref,effective_from,status)
                    VALUES ('synthetic-test',1,'en','fixture-only',now(),'published')
                    RETURNING id"""
                )
                if case == "withdrawn_consent":
                    await conn.execute(
                        """INSERT INTO consents (student_id,consent_document_id,given_by,
                        verification_method,withdrawn_at)
                        SELECT id,$1,$2,'staff_verified',now() FROM students WHERE username=$3""",
                        doc,
                        admin,
                        student_identity(1)[0],
                    )
            if case == "document_collision":
                # Failure after auth, profile and role insertion must roll back all three.
                with pytest.raises(asyncpg.UniqueViolationError):
                    await _provision_demo_login(db, admin)
            else:
                with pytest.raises(ValueError, match="unlinked"):
                    await _provision_demo_login(db, admin)
            for table in ("auth.users", "identity_anchor.auth_users", "profiles", "user_roles"):
                assert await conn.fetchval(f"SELECT count(*) FROM {table}") == 1
            assert (
                await conn.fetchval(
                    "SELECT count(*) FROM students WHERE status='pending_consent' "
                    "AND user_id IS NULL"
                )
                == 2
            )
            assert not await conn.fetchval(
                "SELECT EXISTS (SELECT FROM audit_log WHERE action='fixture.student.activate')"
            )
            assert not await conn.fetchval(
                "SELECT EXISTS (SELECT FROM consents WHERE withdrawn_at IS NULL)"
            )

    asyncio.run(check())
