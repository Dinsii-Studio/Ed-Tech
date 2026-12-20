"""Migration 008, with committed writes only in per-test disposable databases."""

import asyncio

import asyncpg
import pytest
from alembic import command

from tests.integration.conftest import connect
from tests.integration.world import seed_world

pytestmark = pytest.mark.integration
ACTIVATE = "UPDATE students SET status='active' WHERE id=$1"
WITHDRAW = "UPDATE consents SET withdrawn_at=clock_timestamp() WHERE id=$1"
STATUS = "SELECT status FROM students WHERE id=$1"


@pytest.fixture
def family(fresh_database):
    db = fresh_database()
    command.upgrade(db.alembic_config(), "head")
    return db, asyncio.run(seed_world(db.admin_url))


def test_repair_and_irreversible_downgrade(fresh_database):
    db = fresh_database()
    cfg = db.alembic_config()
    command.upgrade(cfg, "007_learning")
    w = asyncio.run(seed_world(db.admin_url))

    async def corrupt():
        async with connect(db.admin_url) as c:
            await c.execute(WITHDRAW, w.consent_a)
            # Legacy timestamps suggest renewal but cannot establish event order.
            await c.execute(
                "UPDATE consent_documents SET status='published' WHERE id=$1", w.terms_v2_draft
            )
            await c.execute(
                """INSERT INTO consents(student_id,consent_document_id,given_by,
                verification_method,given_at)
                VALUES ($1,$2,$3,'staff_verified',clock_timestamp())""",
                w.student_a,
                w.terms_v2_draft,
                w.parent_a,
            )
            await c.execute(ACTIVATE, w.student_p)
            assert await c.fetchval(STATUS, w.student_a) == "active"

    async def verify():
        async with connect(db.admin_url) as c:
            for child in (w.student_a, w.student_p):
                assert await c.fetchval(STATUS, child) == "pending_consent"
            assert await c.fetchval(STATUS, w.student_b) == "active"
            assert await c.fetchval("SELECT withdrawn_at FROM consents WHERE id=$1", w.consent_a)
            assert not await c.fetchval(
                "SELECT count(*) FROM pg_policy WHERE polname LIKE 'repair_%'"
            )

    asyncio.run(corrupt())
    command.upgrade(cfg, "head")
    asyncio.run(verify())
    command.downgrade(cfg, "007_learning")
    asyncio.run(verify())
    command.upgrade(cfg, "head")
    command.upgrade(cfg, "head")
    asyncio.run(verify())


async def test_renewal_requires_separate_activation(family):
    db, w = family
    async with connect(db.api_url) as c:
        with pytest.raises(asyncpg.InsufficientPrivilegeError):
            await c.fetchval("SELECT app.consent_eligible($1)", w.student_a)
        await c.execute("SET ROLE dinsii_system")
        await c.execute(WITHDRAW, w.consent_a)
        with pytest.raises(asyncpg.CheckViolationError):
            await c.execute("UPDATE consents SET withdrawn_at=NULL WHERE id=$1", w.consent_a)
        for child in (w.student_p, w.student_a):
            with pytest.raises(asyncpg.CheckViolationError):
                await c.execute(ACTIVATE, child)
        insert = """INSERT INTO consents
                  (student_id,consent_document_id,given_by,verification_method)
                  VALUES ($1,$2,$3,'staff_verified')"""
        await c.execute(insert, w.student_a, w.privacy_v1, w.parent_a)
        with pytest.raises(asyncpg.CheckViolationError):
            await c.execute(ACTIVATE, w.student_a)
        async with connect(db.admin_url) as admin:
            await admin.execute(
                "UPDATE consent_documents SET status='published' WHERE id=$1", w.terms_v2_draft
            )
        await c.execute(insert, w.student_a, w.terms_v2_draft, w.parent_a)
        assert await c.fetchval(STATUS, w.student_a) == "pending_consent"
        await c.execute(ACTIVATE, w.student_a)
        assert await c.fetchval(STATUS, w.student_a) == "active"
        assert await c.fetchval("SELECT withdrawn_at FROM consents WHERE id=$1", w.consent_a)


async def test_rollback_insert_and_terminal_states(family):
    db, w = family
    async with connect(db.api_url) as c:
        await c.execute("SET ROLE dinsii_system")
        with pytest.raises(asyncpg.CheckViolationError):
            async with c.transaction():
                await c.execute(WITHDRAW, w.consent_a)
                assert await c.fetchval(STATUS, w.student_a) == "pending_consent"
                await c.execute(ACTIVATE, w.student_a)
        assert await c.fetchval(STATUS, w.student_a) == "active"
        assert (
            await c.fetchval("SELECT withdrawn_at FROM consents WHERE id=$1", w.consent_a) is None
        )
        await c.execute(
            """INSERT INTO consents(student_id,consent_document_id,given_by,
        verification_method,withdrawn_at) VALUES ($1,$2,$3,'staff_verified',now())""",
            w.student_a,
            w.privacy_v1,
            w.parent_a,
        )
        assert await c.fetchval(STATUS, w.student_a) == "pending_consent"
        for child, consent, status in [
            (w.student_a, w.consent_a, "deleted"),
            (w.student_b, w.consent_b, "suspended"),
        ]:
            await c.execute("UPDATE students SET status=$1 WHERE id=$2", status, child)
            await c.execute(WITHDRAW, consent)
            assert await c.fetchval(STATUS, child) == status


@pytest.mark.parametrize("withdraw_first", [True, False])
async def test_racing_activation(family, withdraw_first):
    db, w = family
    async with connect(db.api_url) as a, connect(db.api_url) as b:
        for conn in (a, b):
            await conn.execute("SET ROLE dinsii_system")
            await conn.execute("SET statement_timeout='5s'")
        await a.execute("UPDATE students SET status='pending_consent' WHERE id=$1", w.student_a)
        first, second = (WITHDRAW, w.consent_a), (ACTIVATE, w.student_a)
        if not withdraw_first:
            first, second = second, first
        async with a.transaction():
            await a.execute(*first)
            waiter = asyncio.create_task(b.execute(*second))
            async with asyncio.timeout(5):
                while not await a.fetchval(
                    "SELECT pg_backend_pid()=ANY(pg_blocking_pids($1))", b.get_server_pid()
                ):
                    assert not waiter.done()
        if withdraw_first:
            with pytest.raises(asyncpg.CheckViolationError):
                await waiter
        else:
            await waiter
        assert await a.fetchval(STATUS, w.student_a) == "pending_consent"
