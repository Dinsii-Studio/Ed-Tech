"""Migration 007, A1: the grading flag is bound to the transaction that set it.

The answer key opens to grading only while app.grading equals the current
top-level transaction ID (pg_current_xact_id_if_assigned()). A value that
outlives its transaction, by a session-level SET or set_config(..., false),
through a reused or pooled connection, names a transaction that has ended and
opens nothing. Cases 1 to 9 of the A1 proposal (revision 4 candidate); case 10
is test_t18_the_flag_gives_parents_and_staff_nothing (test_learning_rls.py),
case 11 the T15 guards (tests/unit/test_learning_static.py), case 12 the
quiz_attempt_guards_missing planted faults (test_catalog_checks.py).

Every transaction here is rolled back, or commits nothing but settings, so the
shared learning database keeps its four seeded attempts.
"""

from __future__ import annotations

from collections.abc import Sequence
from uuid import uuid4

import asyncpg
import pytest
from asyncpg.transaction import Transaction
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import create_async_engine

from app.core.config import Settings
from app.db.session import Database, engine_options
from app.domain.cms.service import load_lesson
from tests.integration.learning_support import (
    GRADING_ON_SQL,
    LearningDb,
    Pick,
    as_user,
    enter_grading,
    insert_answers,
    picks,
    rolled_back,
)

pytestmark = pytest.mark.integration

KEY_ROWS_SQL = "SELECT count(*) FROM question_options WHERE is_correct"
FLAG_SQL = "SELECT current_setting('app.grading', true)"
XID_SQL = "SELECT pg_current_xact_id_if_assigned()::text"
SESSION_FLAG_SQL = "SELECT set_config('app.grading', pg_current_xact_id()::text, false)"
NOT_ENABLED = "^grading_not_enabled$"


def _one(db: LearningDb) -> list[Pick]:
    return picks(db.keys_pub[:1], 1)


async def _grade(conn: asyncpg.Connection, db: LearningDb, answers: Sequence[Pick]) -> list[bool]:
    return await insert_answers(
        conn,
        attempt_id=uuid4(),
        student_id=db.world.student_a,
        concept_id=db.world.k_pub,
        answers=answers,
    )


async def _assert_refused(conn: asyncpg.Connection, db: LearningDb) -> None:
    """No key row is visible and an answer is refused (the transaction is aborted after)."""
    assert await conn.fetchval(KEY_ROWS_SQL) == 0
    with pytest.raises(asyncpg.RaiseError, match=NOT_ENABLED):
        await _grade(conn, db, _one(db))


async def _assert_grades(conn: asyncpg.Connection, db: LearningDb) -> None:
    """The key of k_pub is visible and answers are graded, inside a savepoint undone after."""
    keys = {
        row["id"] for row in await conn.fetch("SELECT id FROM question_options WHERE is_correct")
    }
    assert keys == {k.correct for k in db.keys_pub}
    savepoint = conn.transaction()
    await savepoint.start()
    try:
        assert await _grade(conn, db, picks(db.keys_pub, 3)) == [True, True, True, False, False]
    finally:
        await savepoint.rollback()


async def _student_transaction(conn: asyncpg.Connection, db: LearningDb) -> Transaction:
    transaction = conn.transaction()
    await transaction.start()
    await as_user(conn, db.world.child_a_user)
    await conn.execute("SET LOCAL ROLE dinsii_system")
    return transaction


# --- 1: the accepted statement binds the flag and grading works -------------------


async def test_a1_01_bound_flag_grades_published_visible_questions_only(
    learning_db: LearningDb,
) -> None:
    async with rolled_back(learning_db.api_url, learning_db.world.child_a_user) as conn:
        await conn.execute("SET LOCAL ROLE dinsii_system")
        assert await conn.fetchval(XID_SQL) is None  # nothing has assigned an ID yet
        await conn.execute(GRADING_ON_SQL)
        xid = await conn.fetchval(XID_SQL)
        assert xid is not None and await conn.fetchval(FLAG_SQL) == xid
        await _assert_grades(conn, learning_db)


# --- 2: the old constant value opens nothing ---------------------------------------


@pytest.mark.parametrize(
    "statement",
    ["SET LOCAL app.grading = 'on'", "SELECT set_config('app.grading', 'on', true)"],
)
async def test_a1_02_the_old_on_value_is_refused(learning_db: LearningDb, statement: str) -> None:
    async with rolled_back(
        learning_db.api_url, learning_db.world.child_a_user, system=True
    ) as conn:
        await conn.execute(statement)
        await conn.execute("SELECT pg_current_xact_id()")  # even with an ID assigned
        assert await conn.fetchval(FLAG_SQL) == "on"
        await _assert_refused(conn, learning_db)


async def test_a1_02_no_flag_and_no_transaction_id_is_refused(learning_db: LearningDb) -> None:
    """Both sides NULL: the trigger must refuse with grading_not_enabled, as the policy does."""
    async with rolled_back(
        learning_db.api_url, learning_db.world.child_a_user, system=True
    ) as conn:
        assert await conn.fetchval(FLAG_SQL) is None  # never defined on this connection
        assert await conn.fetchval(XID_SQL) is None
        await _assert_refused(conn, learning_db)


# --- 3 and 4: a session-level value does not reach the next transaction ------------


@pytest.mark.parametrize("form", ["set_config-false", "SET"])
async def test_a1_03_04_session_level_flag_is_inert_in_the_next_transaction(
    learning_db: LearningDb, form: str
) -> None:
    conn = await asyncpg.connect(learning_db.api_url)
    try:
        transaction = await _student_transaction(conn, learning_db)
        if form == "SET":
            xid = await conn.fetchval("SELECT pg_current_xact_id()::text")
            assert xid.isdigit()
            await conn.execute(f"SET app.grading = '{xid}'")
        else:
            await conn.execute(SESSION_FLAG_SQL)
            xid = await conn.fetchval(XID_SQL)
        await _assert_grades(conn, learning_db)
        await transaction.commit()  # commits the session-level setting, and no rows
        # Same connection, as a pooled one would be: the value is still there...
        assert await conn.fetchval(FLAG_SQL) == xid
        transaction = await _student_transaction(conn, learning_db)
        try:
            assert await conn.fetchval(FLAG_SQL) == xid
            await conn.execute("SELECT pg_current_xact_id()")
            assert await conn.fetchval(XID_SQL) != xid
            # ...and opens nothing.
            await _assert_refused(conn, learning_db)
        finally:
            await transaction.rollback()
    finally:
        await conn.close()


# --- 5: the transaction-local form ends with its transaction ------------------------


@pytest.mark.parametrize("end", ["commit", "rollback"])
async def test_a1_05_local_flag_is_gone_after_commit_or_rollback(
    learning_db: LearningDb, end: str
) -> None:
    conn = await asyncpg.connect(learning_db.api_url)
    try:
        transaction = await _student_transaction(conn, learning_db)
        await conn.execute(GRADING_ON_SQL)
        assert await conn.fetchval(FLAG_SQL) == await conn.fetchval(XID_SQL)
        await (transaction.commit() if end == "commit" else transaction.rollback())
        assert await conn.fetchval(FLAG_SQL) in ("", None)
        transaction = await _student_transaction(conn, learning_db)
        try:
            assert await conn.fetchval(FLAG_SQL) in ("", None)
            await _assert_refused(conn, learning_db)
        finally:
            await transaction.rollback()
    finally:
        await conn.close()


# --- 6: a forged value is refused -------------------------------------------------


async def test_a1_06_an_earlier_transactions_id_is_refused(learning_db: LearningDb) -> None:
    conn = await asyncpg.connect(learning_db.api_url)
    try:
        transaction = await _student_transaction(conn, learning_db)
        earlier = await conn.fetchval("SELECT pg_current_xact_id()::text")
        await transaction.commit()
        for assign_first in (False, True):
            transaction = await _student_transaction(conn, learning_db)
            try:
                if assign_first:
                    await conn.execute("SELECT pg_current_xact_id()")
                await conn.execute("SELECT set_config('app.grading', $1, true)", earlier)
                await _assert_refused(conn, learning_db)
            finally:
                await transaction.rollback()
    finally:
        await conn.close()


async def test_a1_06_another_sessions_open_transaction_id_is_refused(
    learning_db: LearningDb,
) -> None:
    async with (
        rolled_back(learning_db.api_url, learning_db.world.child_a_user, system=True) as other,
        rolled_back(learning_db.api_url, learning_db.world.child_a_user, system=True) as conn,
    ):
        foreign = await other.fetchval("SELECT pg_current_xact_id()::text")
        own = await conn.fetchval("SELECT pg_current_xact_id()::text")
        assert foreign != own
        for forged in (foreign, str(int(own) + 1), str(int(own) - 1), f" {own}", f"{own}.0"):
            await conn.execute("SELECT set_config('app.grading', $1, true)", forged)
            assert await conn.fetchval(KEY_ROWS_SQL) == 0, forged
        # Control: the other session's own transaction is opened by the same value.
        await other.execute("SELECT set_config('app.grading', $1, true)", foreign)
        await _assert_grades(other, learning_db)
        await _assert_refused(conn, learning_db)


# --- 7: savepoints ---------------------------------------------------------------


async def test_a1_07_flag_set_before_a_savepoint_holds_inside_it(learning_db: LearningDb) -> None:
    async with rolled_back(learning_db.api_url, learning_db.world.child_a_user) as conn:
        await enter_grading(conn)
        savepoint = conn.transaction()
        await savepoint.start()
        try:
            # Inside a savepoint the top-level ID is unchanged.
            assert await conn.fetchval("SELECT pg_current_xact_id()::text") == await conn.fetchval(
                FLAG_SQL
            )
            await _assert_grades(conn, learning_db)
        finally:
            await savepoint.rollback()
        await _assert_grades(conn, learning_db)


async def test_a1_07_flag_set_in_a_rolled_back_savepoint_is_undone(
    learning_db: LearningDb,
) -> None:
    async with rolled_back(
        learning_db.api_url, learning_db.world.child_a_user, system=True
    ) as conn:
        savepoint = conn.transaction()
        await savepoint.start()
        await conn.execute(GRADING_ON_SQL)
        await _assert_grades(conn, learning_db)
        await savepoint.rollback()
        assert await conn.fetchval(FLAG_SQL) in ("", None)
        await _assert_refused(conn, learning_db)


# --- 8: connection reuse through the application's pool ----------------------------


def _database(db: LearningDb) -> Database:
    settings = Settings(
        _env_file=None,
        environment="test",
        cors_origins=["http://localhost:3000"],
        supabase_url="https://test-project.supabase.co",
        database_url_api=db.api_url,
        database_pool_size=1,
        database_max_overflow=0,
    )
    url = db.api_url.replace("postgresql://", "postgresql+asyncpg://", 1)
    return Database(create_async_engine(url, **engine_options(settings)))


INSERT_ONE_SQL = text(
    "INSERT INTO quiz_attempt_answers (attempt_id, student_id, concept_id, question_id, option_id) "
    "VALUES (:attempt, :student, :concept, :question, :option)"
)


async def test_a1_08_a_leaked_flag_on_a_pooled_connection_opens_nothing(
    learning_db: LearningDb,
) -> None:
    world, key = learning_db.world, learning_db.keys_pub[0]
    database = _database(learning_db)
    try:
        # Request A: faulty code leaves a session-level flag on its connection.
        async with database.request(world.child_a_user) as ctx:
            session = ctx.session
            await session.execute(text("SET LOCAL ROLE dinsii_system"))
            await session.execute(text(SESSION_FLAG_SQL))
            leaked = (await session.execute(text(XID_SQL))).scalar_one()
            assert (await session.execute(text(KEY_ROWS_SQL))).scalar_one() == 5
            pid_a = (await session.execute(text("SELECT pg_backend_pid()"))).scalar_one()
        # Request B: same pooled connection (pool_size 1), next transaction.
        with pytest.raises(DBAPIError, match="grading_not_enabled"):
            async with database.request(world.child_a_user) as ctx:
                session = ctx.session
                assert (await session.execute(text("SELECT pg_backend_pid()"))).scalar_one() == (
                    pid_a
                )
                await session.execute(text("SET LOCAL ROLE dinsii_system"))
                assert (await session.execute(text(FLAG_SQL))).scalar_one() == leaked
                assert (await session.execute(text(KEY_ROWS_SQL))).scalar_one() == 0
                await session.execute(
                    INSERT_ONE_SQL,
                    {
                        "attempt": uuid4(),
                        "student": world.student_a,
                        "concept": world.k_pub,
                        "question": key.question_id,
                        "option": key.correct,
                    },
                )
    finally:
        await database.dispose()


# --- 9: read-only system paths get no transaction ID and no key ---------------------


async def test_a1_09_cms_loader_reads_no_key_and_assigns_no_transaction_id(
    learning_db: LearningDb,
) -> None:
    world = learning_db.world
    database = _database(learning_db)
    try:
        # A leaked session-level flag on the connection, as in case 8.
        async with database.request(world.child_a_user) as ctx:
            await ctx.session.execute(text(SESSION_FLAG_SQL))
        async with database.request(world.child_a_user) as ctx:
            lesson = await load_lesson(ctx, world.k_pub)
            assert (await ctx.session.execute(text(XID_SQL))).scalar_one() is None
    finally:
        await database.dispose()
    assert len(lesson.questions) == 5
    assert not any(o.is_correct for q in lesson.questions for o in q.options)


async def test_a1_09_read_only_transaction_has_no_id_and_reads_no_key(
    learning_db: LearningDb,
) -> None:
    conn = await asyncpg.connect(learning_db.api_url)
    try:
        await conn.execute(SESSION_FLAG_SQL)  # a leaked value, outside any transaction
        async with conn.transaction(readonly=True):
            await as_user(conn, learning_db.world.child_a_user)
            await conn.execute("SET LOCAL ROLE dinsii_system")
            assert await conn.fetchval(FLAG_SQL) not in ("", None)
            assert await conn.fetchval(KEY_ROWS_SQL) == 0
            assert await conn.fetchval(XID_SQL) is None
    finally:
        await conn.close()
