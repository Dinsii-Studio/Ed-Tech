"""Migration 007: who reads and writes quiz attempts, and who reads the answer key.

Design revision 3 cases T03 to T07 and T18, against the learning database
(tests/integration/conftest.py::learning_db): seed_world plus a student in
organization B, a suspended student, and four attempts committed through the
submit flow (student_a: 1/5, 5/5, 3/5; student_b: 4/5, all on k_pub).
"""

from __future__ import annotations

from uuid import UUID, uuid4

import asyncpg
import pytest
from sqlalchemy.ext.asyncio import create_async_engine

from app.core.config import Settings
from app.db.session import Database, engine_options
from app.domain.cms.service import load_lesson
from tests.integration.conftest import connect
from tests.integration.learning_support import (
    GRADING_ON_SQL,
    LearningDb,
    enter_grading,
    insert_answers,
    picks,
    rolled_back,
    submit,
)

pytestmark = pytest.mark.integration

TABLES = ("quiz_attempts", "quiz_attempt_answers")
COUNTS_SQL = """
SELECT (SELECT count(*) FROM quiz_attempts) AS attempts,
       (SELECT count(*) FROM quiz_attempt_answers) AS answers,
       (SELECT count(*) FROM learner_concept_progress) AS progress
"""


async def _counts(db: LearningDb, user: UUID) -> tuple[int, int, int]:
    async with rolled_back(db.api_url, user) as conn:
        row = await conn.fetchrow(COUNTS_SQL)
    assert row is not None
    return row["attempts"], row["answers"], row["progress"]


async def _students_seen(db: LearningDb, user: UUID) -> set[UUID]:
    async with rolled_back(db.api_url, user) as conn:
        rows = await conn.fetch(
            "SELECT student_id FROM quiz_attempts "
            "UNION SELECT student_id FROM quiz_attempt_answers "
            "UNION SELECT student_id FROM learner_concept_progress"
        )
    return {row["student_id"] for row in rows}


# --- T03: dinsii_api never reads is_correct -----------------------------------------


async def test_t03_api_cannot_read_the_answer_key_before_or_after_a_submission(
    learning_db: LearningDb,
) -> None:
    world = learning_db.world
    async with rolled_back(learning_db.api_url, world.child_a_user) as conn:
        with pytest.raises(asyncpg.InsufficientPrivilegeError, match="permission denied"):
            await conn.fetch("SELECT is_correct FROM question_options")
    async with rolled_back(learning_db.api_url, world.child_a_user) as conn:
        await submit(
            conn,
            student_id=world.student_a,
            concept_id=world.k_pub,
            answers=picks(learning_db.keys_pub, 5),
        )
        # Back as dinsii_api, the grading flag still on for this transaction.
        assert await conn.fetchval("SELECT current_user") == "dinsii_api"
        with pytest.raises(asyncpg.InsufficientPrivilegeError, match="permission denied"):
            await conn.fetch("SELECT id, is_correct FROM question_options")
    async with rolled_back(learning_db.api_url, world.editor) as conn:
        await conn.execute(GRADING_ON_SQL)
        with pytest.raises(asyncpg.InsufficientPrivilegeError, match="permission denied"):
            await conn.fetch("SELECT * FROM question_options")


# --- T04: a student sees only their own attempts -----------------------------------


async def test_t04_student_sees_only_own_attempts_answers_and_progress(
    learning_db: LearningDb,
) -> None:
    world = learning_db.world
    assert await _counts(learning_db, world.child_a_user) == (3, 15, 1)
    assert await _students_seen(learning_db, world.child_a_user) == {world.student_a}
    assert await _counts(learning_db, world.child_b_user) == (1, 5, 1)
    assert await _students_seen(learning_db, world.child_b_user) == {world.student_b}
    async with rolled_back(learning_db.api_url, world.child_b_user) as conn:
        for relation in (*TABLES, "learner_concept_progress"):
            seen = await conn.fetchval(
                f"SELECT count(*) FROM {relation} WHERE student_id = $1", world.student_a
            )
            assert seen == 0, relation


async def test_t04_anonymous_and_other_organization_students_see_nothing(
    learning_db: LearningDb,
) -> None:
    async with rolled_back(learning_db.api_url) as conn:
        row = await conn.fetchrow(COUNTS_SQL)
    assert row is not None and tuple(row) == (0, 0, 0)
    assert await _counts(learning_db, learning_db.learning.child_c_user) == (0, 0, 0)


# --- T05: guardians with an active link; nobody else ------------------------------


async def test_t05_parent_reads_only_actively_linked_children(learning_db: LearningDb) -> None:
    world = learning_db.world
    assert await _counts(learning_db, world.parent_a) == (3, 15, 1)
    assert await _students_seen(learning_db, world.parent_a) == {world.student_a}
    # parent_b's link to student_a is revoked: only student_b remains.
    assert await _counts(learning_db, world.parent_b) == (1, 5, 1)
    assert await _students_seen(learning_db, world.parent_b) == {world.student_b}


@pytest.mark.parametrize(
    "person", ["stranger", "member_b", "editor", "publisher", "super_admin", "suspended"]
)
async def test_t05_staff_and_unlinked_users_read_zero_rows(
    learning_db: LearningDb, person: str
) -> None:
    assert await _counts(learning_db, getattr(learning_db.world, person)) == (0, 0, 0)


# --- T06: dinsii_api never writes --------------------------------------------------


@pytest.mark.parametrize("table", TABLES)
async def test_t06_api_cannot_insert_update_delete_or_truncate(
    learning_db: LearningDb, table: str
) -> None:
    world = learning_db.world
    statements = {
        "quiz_attempts": (
            "INSERT INTO quiz_attempts (id, student_id, concept_id, idempotency_key, "
            f"question_count, correct_count, passed) VALUES ('{uuid4()}', "
            f"'{world.student_a}', '{world.k_pub}', '{uuid4()}', 5, 5, true)"
        ),
        "quiz_attempt_answers": (
            "INSERT INTO quiz_attempt_answers (attempt_id, student_id, concept_id, question_id, "
            f"option_id, is_correct) VALUES ('{uuid4()}', '{world.student_a}', '{world.k_pub}', "
            f"'{learning_db.keys_pub[0].question_id}', '{learning_db.keys_pub[0].correct}', true)"
        ),
    }
    for sql in (
        statements[table],
        f"UPDATE {table} SET student_id = student_id",
        f"DELETE FROM {table}",
        f"TRUNCATE {table}",
    ):
        async with rolled_back(learning_db.api_url, world.child_a_user) as conn:
            with pytest.raises(asyncpg.InsufficientPrivilegeError, match="permission denied"):
                await conn.execute(sql)


async def test_t06_api_holds_only_select_on_the_view(learning_db: LearningDb) -> None:
    async with connect(learning_db.admin_url) as conn:
        for privilege in ("SELECT", "INSERT", "UPDATE", "DELETE", "TRUNCATE"):
            held = await conn.fetchval(
                "SELECT has_table_privilege('dinsii_api', 'public.learner_concept_progress', $1)",
                privilege,
            )
            assert held is (privilege == "SELECT"), privilege
            held = await conn.fetchval(
                "SELECT has_table_privilege('dinsii_system', "
                "'public.learner_concept_progress', $1)",
                privilege,
            )
            assert held is False, privilege


# --- T07: append-only, for every role, the owner included --------------------------


@pytest.mark.parametrize("table", TABLES)
async def test_t07_system_role_cannot_update_or_delete(learning_db: LearningDb, table: str) -> None:
    for sql in (f"UPDATE {table} SET student_id = student_id", f"DELETE FROM {table}"):
        async with rolled_back(
            learning_db.api_url, learning_db.world.child_a_user, system=True
        ) as conn:
            with pytest.raises(asyncpg.InsufficientPrivilegeError, match="permission denied"):
                await conn.execute(sql)


@pytest.mark.parametrize("table", TABLES)
async def test_t07_triggers_refuse_changes_that_bypass_rls(
    learning_db: LearningDb, table: str
) -> None:
    """The superuser bypasses RLS and every grant; the append-only trigger still fires."""
    for sql in (f"UPDATE {table} SET student_id = student_id", f"DELETE FROM {table}"):
        async with rolled_back(learning_db.admin_url) as conn:
            with pytest.raises(asyncpg.InsufficientPrivilegeError, match="is append-only"):
                await conn.execute(sql)
    async with rolled_back(learning_db.admin_url) as conn:
        with pytest.raises(asyncpg.InsufficientPrivilegeError, match="is append-only"):
            await conn.execute("TRUNCATE quiz_attempts, quiz_attempt_answers")


async def test_t07_owner_truncate_is_refused_and_owner_sees_no_rows(
    learning_db: LearningDb,
) -> None:
    for table in TABLES:
        async with rolled_back(learning_db.migrator_url) as conn:
            assert await conn.fetchval("SELECT current_user") == "dinsii_migrator"
            # FORCE RLS: no policy names the migrator, so it sees and changes nothing.
            assert await conn.fetchval(f"SELECT count(*) FROM {table}") == 0
            assert await conn.execute(f"UPDATE {table} SET student_id = student_id") == "UPDATE 0"
            assert await conn.execute(f"DELETE FROM {table}") == "DELETE 0"
        async with rolled_back(learning_db.migrator_url) as conn:
            with pytest.raises(asyncpg.InsufficientPrivilegeError, match="is append-only"):
                await conn.execute("TRUNCATE quiz_attempts, quiz_attempt_answers")
    async with connect(learning_db.admin_url) as conn:
        assert await conn.fetchval("SELECT count(*) FROM quiz_attempts") == 4


# --- T18: the A1 flag is the only door to the key -----------------------------------

KEY_ROWS_SQL = "SELECT count(*) FROM question_options WHERE is_correct"


async def test_t18_active_student_without_the_flag_reads_no_key(learning_db: LearningDb) -> None:
    async with rolled_back(
        learning_db.api_url, learning_db.world.child_a_user, system=True
    ) as conn:
        assert await conn.fetchval("SELECT count(*) FROM question_options") == 0
        assert await conn.fetchval(KEY_ROWS_SQL) == 0


async def test_t18_with_the_flag_a_student_reads_only_published_visible_keys(
    learning_db: LearningDb,
) -> None:
    """Positive control: what the grading policy opens, and no more."""
    world, learning = learning_db.world, learning_db.learning
    keys_pub = {k.correct for k in learning_db.keys_pub}
    keys_orgb = {k.correct for k in learning_db.keys_orgb}
    expected = {
        world.child_a_user: keys_pub,  # k_orgb belongs to organization B; drafts never
        learning.child_c_user: keys_pub | keys_orgb,  # organization B sees global and own
        learning.child_s_user: set(),  # suspended
        world.child_p_user: set(),  # pending consent
    }
    for user, keys in expected.items():
        async with rolled_back(learning_db.api_url, user) as conn:
            await enter_grading(conn)
            rows = await conn.fetch("SELECT id FROM question_options WHERE is_correct")
        assert {row["id"] for row in rows} == keys, user


async def test_t18_cms_lesson_loader_returns_no_key_to_a_student(learning_db: LearningDb) -> None:
    settings = Settings(
        _env_file=None,
        environment="test",
        cors_origins=["http://localhost:3000"],
        supabase_url="https://test-project.supabase.co",
        database_url_api=learning_db.api_url,
    )
    url = learning_db.api_url.replace("postgresql://", "postgresql+asyncpg://", 1)
    database = Database(create_async_engine(url, **engine_options(settings)))
    world = learning_db.world
    try:
        async with database.request(world.child_a_user) as ctx:
            student_lesson = await load_lesson(ctx, world.k_pub)
        async with database.request(world.editor) as ctx:
            editor_lesson = await load_lesson(ctx, world.k_pub)
    finally:
        await database.dispose()
    assert len(student_lesson.questions) == 5
    assert not any(o.is_correct for q in student_lesson.questions for o in q.options)
    # Control: the same loader still gives content staff the key (005 is unchanged).
    assert sum(o.is_correct for q in editor_lesson.questions for o in q.options) == 6


async def test_t18_grading_without_the_flag_is_refused(learning_db: LearningDb) -> None:
    world = learning_db.world
    async with rolled_back(learning_db.api_url, world.child_a_user, system=True) as conn:
        with pytest.raises(asyncpg.RaiseError, match="^grading_not_enabled$"):
            await insert_answers(
                conn,
                attempt_id=uuid4(),
                student_id=world.student_a,
                concept_id=world.k_pub,
                answers=picks(learning_db.keys_pub[:1], 1),
            )


@pytest.mark.parametrize("person", ["parent_a", "editor", "publisher", "super_admin"])
async def test_t18_the_flag_gives_parents_and_staff_nothing(
    learning_db: LearningDb, person: str
) -> None:
    user = getattr(learning_db.world, person)
    async with connect(learning_db.admin_url) as conn:
        grading_rule = await conn.fetchval(
            "SELECT pg_get_expr(polqual, polrelid) FROM pg_policy "
            "WHERE polname = 'question_options_answer_key_grading'"
        )
    assert "app.grading" in grading_rule
    async with rolled_back(learning_db.api_url, user, system=True) as conn:
        without_flag = await conn.fetchval(KEY_ROWS_SQL)
        await conn.execute(GRADING_ON_SQL)
        with_flag = await conn.fetchval(KEY_ROWS_SQL)
        # Rows the grading policy itself admits for this caller.
        through_grading = await conn.fetchval(
            f"SELECT count(*) FROM question_options WHERE {grading_rule}"
        )
    assert through_grading == 0
    assert with_flag == without_flag  # the flag adds nothing
    # Content staff keep 005's staff key (6 correct options over k_pub, k_draft
    # and k_orgb plus the draft question); a parent reads none.
    assert without_flag == (0 if person == "parent_a" else 16)
    async with rolled_back(learning_db.api_url, user) as conn:
        await enter_grading(conn)
        with pytest.raises(asyncpg.RaiseError, match="^answer_not_own_student$"):
            await insert_answers(
                conn,
                attempt_id=uuid4(),
                student_id=learning_db.world.student_a,
                concept_id=learning_db.world.k_pub,
                answers=picks(learning_db.keys_pub[:1], 1),
            )
