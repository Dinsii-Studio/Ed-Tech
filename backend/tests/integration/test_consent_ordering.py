"""Regression for consent ordering across overlapping transactions on 008."""

import asyncio

import asyncpg
import pytest

from tests.integration.conftest import connect
from tests.integration.test_consent_revocation import ACTIVATE, STATUS
from tests.integration.test_consent_revocation import family as family

pytestmark = pytest.mark.integration


async def test_earlier_grant_is_not_a_renewal(family):
    db, w = family
    async with connect(db.admin_url) as fixture:
        await fixture.execute(
            "UPDATE consent_documents SET status='published' WHERE id=$1", w.terms_v2_draft
        )
    async with connect(db.api_url) as withdrawal, connect(db.api_url) as grant:
        for conn in (withdrawal, grant):
            await conn.execute("SET ROLE dinsii_system")
        async with withdrawal.transaction():
            started = await withdrawal.fetchval("SELECT now()")
            given = await grant.fetchval(
                """INSERT INTO consents
                   (student_id, consent_document_id, given_by, verification_method)
                   VALUES ($1,$2,$3,'staff_verified') RETURNING given_at""",
                w.student_a,
                w.terms_v2_draft,
                w.parent_a,
            )
            assert started < given
            # The grant is committed and visible before the withdrawal statement.
            assert (
                await withdrawal.fetchval(
                    "SELECT count(*) FROM consents WHERE student_id=$1 AND withdrawn_at IS NULL",
                    w.student_a,
                )
                == 2
            )
            await withdrawal.execute(
                "UPDATE consents SET withdrawn_at=now() WHERE id=$1", w.consent_a
            )
        assert await grant.fetchval(STATUS, w.student_a) == "pending_consent"
        with pytest.raises(asyncpg.CheckViolationError):
            await grant.execute(ACTIVATE, w.student_a)
        assert await grant.fetchval(STATUS, w.student_a) == "pending_consent"


GRANT = """INSERT INTO consents(student_id,consent_document_id,given_by,verification_method,
           given_at,event_no) VALUES ($1,$2,$3,'staff_verified','1900-01-01',9223372036854775807)
           RETURNING event_no"""
WITHDRAW = """UPDATE consents SET withdrawn_at='1900-01-01' WHERE id=$1 RETURNING event_no"""


async def wait_for_lock(observer, waiter):
    async with asyncio.timeout(5):
        while not await observer.fetchval(
            "SELECT cardinality(pg_blocking_pids($1)) > 0", waiter.get_server_pid()
        ):
            assert not waiter.is_closed()
            await asyncio.sleep(0.01)


@pytest.mark.parametrize("withdraw_first", [False, True])
async def test_grant_withdraw_activation_queue(family, withdraw_first):
    db, w = family
    async with connect(db.admin_url) as fixture:
        await fixture.execute(
            "UPDATE consent_documents SET status='published' WHERE id=$1", w.terms_v2_draft
        )
    async with connect(db.api_url) as a, connect(db.api_url) as b, connect(db.api_url) as c:
        for conn in (a, b, c):
            await conn.execute("SET ROLE dinsii_system")
            await conn.execute("SET statement_timeout='10s'")
        first, second = (WITHDRAW, w.consent_a), (GRANT, w.student_a, w.terms_v2_draft, w.parent_a)
        if not withdraw_first:
            first, second = second, first
        async with a.transaction():
            n = await a.fetchval(*first)
            other = asyncio.create_task(b.fetchval(*second))
            await wait_for_lock(a, b)
            activation = asyncio.create_task(c.execute(ACTIVATE, w.student_a))
            await wait_for_lock(a, c)
        assert await other == n + 1
        if withdraw_first:
            assert await activation == "UPDATE 1"
            assert await a.fetchval(STATUS, w.student_a) == "active"
        else:
            with pytest.raises(asyncpg.CheckViolationError):
                await activation
            assert await a.fetchval(STATUS, w.student_a) == "pending_consent"


async def test_multiple_withdrawals_and_forged_order(family):
    db, w = family
    async with connect(db.admin_url) as fixture:
        await fixture.execute(
            "UPDATE consent_documents SET status='published' WHERE id=$1", w.terms_v2_draft
        )
        third = await fixture.fetchval("""INSERT INTO consent_documents
           (kind,version,language,body_ref,effective_from,status)
           VALUES ('terms',3,'en','synthetic',now(),'published') RETURNING id""")
    async with connect(db.api_url) as c:
        with pytest.raises(asyncpg.InsufficientPrivilegeError):
            await c.execute(WITHDRAW, w.consent_a)
        await c.execute("SET ROLE dinsii_system")
        with pytest.raises(asyncpg.InsufficientPrivilegeError):
            await c.execute("UPDATE consents SET event_no=0 WHERE id=$1", w.consent_a)
        assert await c.fetchval(WITHDRAW, w.consent_a) == 2
        assert await c.fetchval(GRANT, w.student_a, w.terms_v2_draft, w.parent_a) == 3
        assert await c.fetchval(STATUS, w.student_a) == "pending_consent"
        await c.execute(ACTIVATE, w.student_a)
        second = await c.fetchval(
            "SELECT id FROM consents WHERE student_id=$1 AND event_no=3", w.student_a
        )
        assert await c.fetchval(WITHDRAW, second) == 4
        assert await c.fetchval("SELECT grant_event_no FROM consents WHERE id=$1", second) == 3
        with pytest.raises(asyncpg.InsufficientPrivilegeError):
            await c.execute("UPDATE consents SET grant_event_no=4 WHERE id=$1", second)
        assert await c.fetchval(
            """SELECT bool_and(given_at > '2000-01-01'
            AND withdrawn_at > '2000-01-01') FROM consents WHERE student_id=$1""",
            w.student_a,
        )
        with pytest.raises(asyncpg.CheckViolationError):
            await c.execute(ACTIVATE, w.student_a)
        assert await c.fetchval(GRANT, w.student_a, third, w.parent_a) == 5
        assert await c.fetchval(STATUS, w.student_a) == "pending_consent"
        await c.execute(ACTIVATE, w.student_a)
        assert await c.fetchval(STATUS, w.student_a) == "active"


async def test_stale_writer_must_retry(family):
    db, w = family
    async with connect(db.api_url) as a, connect(db.api_url) as b:
        for conn in (a, b):
            await conn.execute("SET ROLE dinsii_system")
        with pytest.raises(asyncpg.SerializationError):
            async with a.transaction(isolation="repeatable_read"):
                assert await a.fetchval(STATUS, w.student_a) == "active"
                await b.execute(WITHDRAW, w.consent_a)
                await a.execute(ACTIVATE, w.student_a)
        assert await a.fetchval(STATUS, w.student_a) == "pending_consent"


async def test_activation_checks_committed_renewal_after_lock_wait(family):
    db, w = family
    async with connect(db.admin_url) as fixture:
        await fixture.execute(
            "UPDATE consent_documents SET status='published' WHERE id=$1", w.terms_v2_draft
        )
    async with connect(db.api_url) as writer, connect(db.api_url) as activator:
        for conn in (writer, activator):
            await conn.execute("SET ROLE dinsii_system")
            await conn.execute("SET statement_timeout='10s'")
        await writer.execute(WITHDRAW, w.consent_a)
        async with writer.transaction():
            await writer.fetchval(
                "SELECT id FROM students WHERE id=$1 FOR NO KEY UPDATE", w.student_a
            )
            activation = asyncio.create_task(activator.execute(ACTIVATE, w.student_a))
            await wait_for_lock(writer, activator)
            await writer.execute(GRANT, w.student_a, w.terms_v2_draft, w.parent_a)
            assert await writer.fetchval(STATUS, w.student_a) == "pending_consent"
        assert await activation == "UPDATE 1"
        assert await writer.fetchval(STATUS, w.student_a) == "active"


async def test_grant_and_withdrawal_rollback_preserves_history(family):
    db, w = family
    async with connect(db.api_url) as c:
        await c.execute("SET ROLE dinsii_system")
        history = """SELECT id, given_at, withdrawn_at, event_no, grant_event_no
                     FROM consents WHERE student_id=$1 ORDER BY id"""
        before = await c.fetch(history, w.student_a)
        with pytest.raises(asyncpg.CheckViolationError):
            async with c.transaction():
                await c.execute(WITHDRAW, w.consent_a)
                await c.execute(GRANT, w.student_a, w.privacy_v1, w.parent_a)
                await c.execute(ACTIVATE, w.student_a)
        assert await c.fetch(history, w.student_a) == before
        assert await c.fetchval(STATUS, w.student_a) == "active"
