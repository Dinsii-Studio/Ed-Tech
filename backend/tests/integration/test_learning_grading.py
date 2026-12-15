"""Migration 007: the database grades every answer and checks every attempt's totals.

Design revision 3 cases T08 to T11 and T16, against the learning database
(tests/integration/conftest.py::learning_db). Each case runs in a transaction
that is rolled back, except the T10 cases, which COMMIT on purpose to show the
commit itself fails and leaves nothing behind.
"""

from __future__ import annotations

import asyncio
from collections.abc import Awaitable, Callable, Sequence
from uuid import UUID, uuid4

import asyncpg
import pytest
from alembic import command

from tests.integration.conftest import DbHandle, connect
from tests.integration.learning_support import (
    GRADING_ON_SQL,
    LearningDb,
    Pick,
    as_user,
    enter_grading,
    fire_deferred,
    insert_answers,
    insert_attempt,
    lesson_key,
    picks,
    rolled_back,
    submit,
)
from tests.integration.world import seed_learning_world, seed_world

pytestmark = pytest.mark.integration

TOTALS_MISMATCH = "^attempt_totals_mismatch$"


async def _table_counts(db: LearningDb) -> tuple[int, int]:
    async with connect(db.admin_url) as conn:
        row = await conn.fetchrow(
            "SELECT (SELECT count(*) FROM quiz_attempts) AS a, "
            "(SELECT count(*) FROM quiz_attempt_answers) AS b"
        )
    assert row is not None
    return row["a"], row["b"]


async def _grade(
    db: LearningDb, user: UUID, student: UUID, concept: UUID, answers: Sequence[Pick]
) -> list[bool]:
    async with rolled_back(db.api_url, user) as conn:
        await enter_grading(conn)
        return await insert_answers(
            conn, attempt_id=uuid4(), student_id=student, concept_id=concept, answers=answers
        )


# --- T08: values come from the key, never from the caller ---------------------------


async def test_t08_correct_and_wrong_options_are_graded_from_the_key(
    learning_db: LearningDb,
) -> None:
    world, keys = learning_db.world, learning_db.keys_pub
    graded = await _grade(
        learning_db, world.child_a_user, world.student_a, world.k_pub, picks(keys, 3)
    )
    assert graded == [True, True, True, False, False]


async def test_t08_caller_supplied_is_correct_is_overwritten(learning_db: LearningDb) -> None:
    world, key = learning_db.world, learning_db.keys_pub[0]
    async with rolled_back(learning_db.api_url, world.child_a_user) as conn:
        await enter_grading(conn)
        rows = await conn.fetch(
            "INSERT INTO quiz_attempt_answers "
            "(attempt_id, student_id, concept_id, question_id, option_id, is_correct) "
            "VALUES ($1, $2, $3, $4, $5, true), ($1, $2, $3, $6, $7, false) "
            "RETURNING question_id, is_correct",
            uuid4(),
            world.student_a,
            world.k_pub,
            key.question_id,
            key.wrong,
            learning_db.keys_pub[1].question_id,
            learning_db.keys_pub[1].correct,
        )
    assert {row["question_id"]: row["is_correct"] for row in rows} == {
        key.question_id: False,
        learning_db.keys_pub[1].question_id: True,
    }


# --- T09: each refusal has its own code, and nothing is committed -------------------


async def test_t09_each_invalid_answer_raises_its_code(learning_db: LearningDb) -> None:
    world, learning = learning_db.world, learning_db.learning
    key = learning_db.keys_pub[0]
    other = learning_db.keys_pub[1]
    async with connect(learning_db.admin_url) as conn:
        draft_question = await conn.fetchrow(
            "SELECT q.id, min(o.id::text)::uuid AS option_id FROM questions q "
            "JOIN question_options o ON o.question_id = q.id "
            "WHERE q.concept_id = $1 GROUP BY q.id LIMIT 1",
            world.k_draft,
        )
        draft_option = await conn.fetchval(
            "SELECT id FROM question_options WHERE question_id = $1 LIMIT 1", learning.q_draft
        )
    assert draft_question is not None
    cases: list[tuple[str, UUID, UUID, UUID, Pick]] = [
        # (code, caller, student, concept, (question, option))
        ("answer_not_own_student", world.child_a_user, world.student_b, world.k_pub,
         (key.question_id, key.correct)),
        ("answer_not_own_student", learning.child_s_user, learning.student_s, world.k_pub,
         (key.question_id, key.correct)),
        ("answer_not_own_student", world.child_p_user, world.student_p, world.k_pub,
         (key.question_id, key.correct)),
        ("answer_not_own_student", world.parent_a, world.student_a, world.k_pub,
         (key.question_id, key.correct)),
        ("answer_question_not_published", world.child_a_user, world.student_a, world.k_draft,
         (draft_question["id"], draft_question["option_id"])),
        ("answer_question_not_published", world.child_a_user, world.student_a, world.k_pub,
         (learning.q_draft, draft_option)),
        # A published question of k_pub filed under another concept.
        ("answer_question_not_published", world.child_a_user, world.student_a, world.k_pub2,
         (key.question_id, key.correct)),
        ("answer_option_mismatch", world.child_a_user, world.student_a, world.k_pub,
         (key.question_id, other.correct)),
    ]  # fmt: skip
    before = await _table_counts(learning_db)
    for code, caller, student, concept, answer in cases:
        with pytest.raises(asyncpg.RaiseError, match=f"^{code}$"):
            await _grade(learning_db, caller, student, concept, [answer])
    assert await _table_counts(learning_db) == before


async def test_t09_a_refused_answer_aborts_the_whole_submission(learning_db: LearningDb) -> None:
    world, keys = learning_db.world, learning_db.keys_pub
    before = await _table_counts(learning_db)
    conn = await asyncpg.connect(learning_db.api_url)
    try:
        with pytest.raises(asyncpg.RaiseError, match="^answer_option_mismatch$"):
            async with conn.transaction():
                await as_user(conn, world.child_a_user)
                answers = picks(keys, 5)[:4] + [(keys[4].question_id, keys[0].correct)]
                await submit(conn, student_id=world.student_a, concept_id=world.k_pub,
                             answers=answers)  # fmt: skip
    finally:
        await conn.close()
    assert await _table_counts(learning_db) == before


# --- T10: partial or inflated submissions cannot commit -----------------------------


async def _commit_must_fail(
    db: LearningDb, body: Callable[[asyncpg.Connection], Awaitable[None]], match: str
) -> None:
    """Run ``body(conn)`` in a transaction that really COMMITs; the commit must raise."""
    before = await _table_counts(db)
    conn = await asyncpg.connect(db.api_url)
    try:
        with pytest.raises(asyncpg.PostgresError, match=match):
            async with conn.transaction():
                await as_user(conn, db.world.child_a_user)
                await body(conn)
                assert await conn.fetchval("SELECT current_user") == "dinsii_api"
    finally:
        await conn.close()
    assert await _table_counts(db) == before


async def test_t10_missing_answer_fails_at_commit(learning_db: LearningDb) -> None:
    world, keys = learning_db.world, learning_db.keys_pub

    async def body(conn: asyncpg.Connection) -> None:
        # 4 answers claimed as a 4-question attempt; the concept has 5.
        await submit(conn, student_id=world.student_a, concept_id=world.k_pub,
                     answers=picks(keys[:4], 4))  # fmt: skip

    await _commit_must_fail(learning_db, body, TOTALS_MISMATCH)


async def test_t10_inflated_question_count_fails_at_commit(learning_db: LearningDb) -> None:
    world, keys = learning_db.world, learning_db.keys_pub

    async def body(conn: asyncpg.Connection) -> None:
        # 4 answers (4 correct) claimed as 5 questions, 4 correct: passes the CHECKs only.
        await submit(conn, student_id=world.student_a, concept_id=world.k_pub,
                     answers=picks(keys[:4], 4), question_count=5)  # fmt: skip

    await _commit_must_fail(learning_db, body, TOTALS_MISMATCH)


async def test_t10_wrong_correct_count_fails_at_commit(learning_db: LearningDb) -> None:
    world, keys = learning_db.world, learning_db.keys_pub

    async def body(conn: asyncpg.Connection) -> None:
        # 2 of 5 right, claimed as 5 of 5 (and therefore passed).
        await submit(conn, student_id=world.student_a, concept_id=world.k_pub,
                     answers=picks(keys, 2), correct_count=5)  # fmt: skip

    await _commit_must_fail(learning_db, body, TOTALS_MISMATCH)


async def test_t10_answers_without_an_attempt_fail_at_commit(learning_db: LearningDb) -> None:
    world, keys = learning_db.world, learning_db.keys_pub

    async def body(conn: asyncpg.Connection) -> None:
        await enter_grading(conn)
        await insert_answers(conn, attempt_id=uuid4(), student_id=world.student_a,
                             concept_id=world.k_pub, answers=picks(keys, 5))  # fmt: skip
        await conn.execute("SET LOCAL ROLE NONE")

    await _commit_must_fail(learning_db, body, "quiz_attempt_answers_attempt_fkey")


async def test_t10_attempt_without_answers_fails_at_commit(learning_db: LearningDb) -> None:
    world = learning_db.world

    async def body(conn: asyncpg.Connection) -> None:
        await enter_grading(conn)
        await insert_attempt(conn, attempt_id=uuid4(), student_id=world.student_a,
                             concept_id=world.k_pub, question_count=5, correct_count=5)  # fmt: skip
        await conn.execute("SET LOCAL ROLE NONE")

    await _commit_must_fail(learning_db, body, TOTALS_MISMATCH)


async def test_t10_answers_must_match_the_attempt_student_and_concept(
    learning_db: LearningDb,
) -> None:
    """The composite FK ties each answer to its attempt's student and concept."""
    learning, keys = learning_db.learning, learning_db.keys_orgb
    world = learning_db.world
    async with rolled_back(learning_db.api_url, learning.child_c_user) as conn:
        attempt_id = uuid4()
        await enter_grading(conn)
        # Answers filed under k_orgb, the attempt under k_pub (both visible to student_c).
        await insert_answers(conn, attempt_id=attempt_id, student_id=learning.student_c,
                             concept_id=world.k_orgb, answers=picks(keys, 5))  # fmt: skip
        await insert_attempt(conn, attempt_id=attempt_id, student_id=learning.student_c,
                             concept_id=world.k_pub, question_count=5, correct_count=5)  # fmt: skip
        with pytest.raises(asyncpg.ForeignKeyViolationError):
            await fire_deferred(conn)


async def test_t10_a_complete_submission_commits(learning_db: LearningDb) -> None:
    """Control for the cases above: the same flow with the right totals passes the checks."""
    world, keys = learning_db.world, learning_db.keys_pub
    async with rolled_back(learning_db.api_url, world.child_a_user) as conn:
        await submit(conn, student_id=world.student_a, concept_id=world.k_pub,
                     answers=picks(keys, 4))  # fmt: skip
        await fire_deferred(conn)


# --- T11: content of another organization ------------------------------------------


async def test_t11_concept_of_another_organization_is_refused(learning_db: LearningDb) -> None:
    world, learning, keys = learning_db.world, learning_db.learning, learning_db.keys_orgb
    with pytest.raises(asyncpg.RaiseError, match="^answer_question_not_published$"):
        await _grade(learning_db, world.child_a_user, world.student_a, world.k_orgb,
                     picks(keys[:1], 1))  # fmt: skip
    # The lesson read is refused as well (404 at the API): dinsii_api sees no row.
    async with rolled_back(learning_db.api_url, world.child_a_user) as conn:
        for sql in (
            "SELECT count(*) FROM concepts WHERE id = $1",
            "SELECT count(*) FROM questions WHERE concept_id = $1",
        ):
            assert await conn.fetchval(sql, world.k_orgb) == 0, sql
    # Control: a student of organization B is graded on it.
    graded = await _grade(learning_db, learning.child_c_user, learning.student_c, world.k_orgb,
                          picks(keys, 5))  # fmt: skip
    assert graded == [True] * 5


# --- T16: the progress view --------------------------------------------------------

PROGRESS_SQL = """
SELECT status, attempts, best_percent, first_completed_at, last_attempt_at
FROM learner_concept_progress WHERE student_id = $1 AND concept_id = $2
"""


async def test_t16_progress_completes_on_a_pass_and_never_reverts(
    learning_db: LearningDb,
) -> None:
    world, learning, keys = learning_db.world, learning_db.learning, learning_db.keys_orgb
    student, concept = learning.student_c, world.k_orgb
    async with rolled_back(learning_db.api_url, learning.child_c_user) as conn:
        assert await conn.fetchrow(PROGRESS_SQL, student, concept) is None  # not started

        steps = [(2, "in_progress", 40, 1), (4, "completed", 80, 2), (1, "completed", 80, 3),
                 (5, "completed", 100, 4)]  # fmt: skip
        for correct, status, best, attempts in steps:
            await submit(conn, student_id=student, concept_id=concept,
                         answers=picks(keys, correct))  # fmt: skip
            await fire_deferred(conn)
            row = await conn.fetchrow(PROGRESS_SQL, student, concept)
            assert row is not None
            assert (row["status"], row["best_percent"], row["attempts"]) == (
                status, best, attempts
            )  # fmt: skip
            assert (row["first_completed_at"] is None) == (status == "in_progress")
            assert row["last_attempt_at"] is not None


async def test_t16_committed_history_gives_exact_progress(learning_db: LearningDb) -> None:
    world = learning_db.world
    a1, a2, a3, b1 = learning_db.attempts
    async with rolled_back(learning_db.api_url, world.parent_a) as conn:
        row = await conn.fetchrow(PROGRESS_SQL, world.student_a, world.k_pub)
    assert row is not None
    # 1/5 fail, 5/5 pass, 3/5 fail: completed, best 100, completed at the pass.
    assert dict(row) == {
        "status": "completed",
        "attempts": 3,
        "best_percent": 100,
        "first_completed_at": a2.submitted_at,
        "last_attempt_at": a3.submitted_at,
    }
    assert a1.submitted_at < a2.submitted_at < a3.submitted_at
    async with rolled_back(learning_db.api_url, world.child_b_user) as conn:
        row = await conn.fetchrow(PROGRESS_SQL, world.student_b, world.k_pub)
    assert row is not None
    assert (row["status"], row["attempts"], row["best_percent"]) == ("completed", 1, 80)
    assert row["first_completed_at"] == row["last_attempt_at"] == b1.submitted_at


async def test_committed_attempts_match_their_answers(learning_db: LearningDb) -> None:
    """T14's data condition, checked as the superuser on the disposable database
    (db-checks.sql runs as the migrator, which FORCE RLS shows no attempt rows)."""
    async with connect(learning_db.admin_url) as conn:
        mismatches = await conn.fetch(
            "SELECT a.id FROM quiz_attempts a "
            "LEFT JOIN quiz_attempt_answers x ON x.attempt_id = a.id "
            "GROUP BY a.id, a.question_count, a.correct_count "
            "HAVING count(x.*) <> a.question_count "
            "OR count(x.*) FILTER (WHERE x.is_correct) <> a.correct_count"
        )
        attempts = await conn.fetchval("SELECT count(*) FROM quiz_attempts")
    assert mismatches == []
    assert attempts == len(learning_db.attempts)


# --- Late changes to a submitted attempt (owner review of 15 Dec) -------------------
#
# A submitted attempt is final. Its answers and totals can never be changed, and
# no answer can be added to it later, even by code that holds dinsii_system and
# the grading flag. The database enforces this; B07 checks are not relied on.


async def _late_answer_scenario(database: DbHandle) -> None:
    world = await seed_world(database.admin_url)
    learning = await seed_learning_world(database.admin_url, world)
    keys = await lesson_key(database.admin_url, world.k_pub)

    # 1. A complete attempt commits (5 published questions, 5 answers).
    conn = await asyncpg.connect(database.api_url)
    try:
        async with conn.transaction():
            await as_user(conn, world.child_a_user)
            attempt_id = await submit(
                conn, student_id=world.student_a, concept_id=world.k_pub, answers=picks(keys, 2)
            )
    finally:
        await conn.close()

    # 2. Content changes later: k_pub's sixth question is published, so a
    #    question exists that the attempt never answered.
    async with connect(database.admin_url) as admin:
        await admin.execute(
            "UPDATE questions SET status = 'published' WHERE id = $1", learning.q_draft
        )
        q6_option = await admin.fetchval(
            "SELECT id FROM question_options WHERE question_id = $1 AND is_correct",
            learning.q_draft,
        )

    async def answers_of_attempt() -> list[tuple[UUID, bool]]:
        async with connect(database.admin_url) as admin:
            rows = await admin.fetch(
                "SELECT question_id, is_correct FROM quiz_attempt_answers "
                "WHERE attempt_id = $1 ORDER BY question_id",
                attempt_id,
            )
        return [(row["question_id"], row["is_correct"]) for row in rows]

    before = await answers_of_attempt()
    assert len(before) == 5

    # 3. A later transaction, with dinsii_system and the grading flag, adds an
    #    answer for the new question to the committed attempt. The insert is
    #    graded, but the transaction cannot commit.
    conn = await asyncpg.connect(database.api_url)
    try:
        with pytest.raises(asyncpg.RaiseError, match=TOTALS_MISMATCH):
            async with conn.transaction():
                await as_user(conn, world.child_a_user)
                await enter_grading(conn)
                await insert_answers(
                    conn,
                    attempt_id=attempt_id,
                    student_id=world.student_a,
                    concept_id=world.k_pub,
                    answers=[(learning.q_draft, q6_option)],
                )
                await conn.execute("SET LOCAL ROLE NONE")
        # 4. Re-answering a question the attempt already answered is refused at once.
        with pytest.raises(asyncpg.UniqueViolationError):
            async with conn.transaction():
                await as_user(conn, world.child_a_user)
                await enter_grading(conn)
                await insert_answers(
                    conn,
                    attempt_id=attempt_id,
                    student_id=world.student_a,
                    concept_id=world.k_pub,
                    answers=[(keys[2].question_id, keys[2].correct)],
                )
    finally:
        await conn.close()
    assert await answers_of_attempt() == before


def test_an_answer_cannot_be_added_to_a_committed_attempt(
    fresh_database: Callable[..., DbHandle],
) -> None:
    """Own database: the scenario publishes a question, which other tests must not see."""
    database = fresh_database()
    command.upgrade(database.alembic_config(), "head")
    asyncio.run(_late_answer_scenario(database))


async def test_a_submitted_answer_cannot_be_changed_even_with_the_flag(
    learning_db: LearningDb,
) -> None:
    world = learning_db.world
    attempt = learning_db.attempts[0]  # student_a, 1 of 5 right
    changes = (
        "UPDATE quiz_attempt_answers SET is_correct = true WHERE attempt_id = $1",
        "UPDATE quiz_attempt_answers SET option_id = option_id WHERE attempt_id = $1",
        "DELETE FROM quiz_attempt_answers WHERE attempt_id = $1",
    )
    for sql in changes:
        async with rolled_back(learning_db.api_url, world.child_a_user) as conn:
            await enter_grading(conn)
            with pytest.raises(asyncpg.InsufficientPrivilegeError, match="permission denied"):
                await conn.execute(sql, attempt.attempt_id)
        async with rolled_back(learning_db.admin_url) as conn:  # bypasses RLS and grants
            with pytest.raises(asyncpg.InsufficientPrivilegeError, match="is append-only"):
                await conn.execute(sql, attempt.attempt_id)


async def test_a_submitted_score_cannot_be_changed_or_replaced(learning_db: LearningDb) -> None:
    world, keys = learning_db.world, learning_db.keys_pub
    attempt = learning_db.attempts[0]
    raise_score = (
        "UPDATE quiz_attempts SET correct_count = question_count, passed = true WHERE id = $1"
    )
    async with rolled_back(learning_db.api_url, world.child_a_user) as conn:
        await enter_grading(conn)
        with pytest.raises(asyncpg.InsufficientPrivilegeError, match="permission denied"):
            await conn.execute(raise_score, attempt.attempt_id)
    async with rolled_back(learning_db.admin_url) as conn:
        with pytest.raises(asyncpg.InsufficientPrivilegeError, match="is append-only"):
            await conn.execute(raise_score, attempt.attempt_id)
    # A second row with the same attempt id cannot replace the first.
    async with rolled_back(learning_db.api_url, world.child_a_user) as conn:
        await enter_grading(conn)
        with pytest.raises(asyncpg.UniqueViolationError):
            await insert_attempt(
                conn,
                attempt_id=attempt.attempt_id,
                student_id=world.student_a,
                concept_id=world.k_pub,
                question_count=len(keys),
                correct_count=len(keys),
            )
    async with connect(learning_db.admin_url) as conn:
        row = await conn.fetchrow(
            "SELECT correct_count, passed FROM quiz_attempts WHERE id = $1", attempt.attempt_id
        )
    assert row is not None and (row["correct_count"], row["passed"]) == (1, False)


async def test_the_grading_flag_does_not_outlive_its_transaction(learning_db: LearningDb) -> None:
    world, keys = learning_db.world, learning_db.keys_pub
    conn = await asyncpg.connect(learning_db.api_url)
    try:
        for end in ("commit", "rollback"):
            transaction = conn.transaction()
            await transaction.start()
            await as_user(conn, world.child_a_user)
            await enter_grading(conn)
            assert await conn.fetchval(
                "SELECT current_setting('app.grading', true)"
            ) == await conn.fetchval("SELECT pg_current_xact_id_if_assigned()::text")
            await (transaction.commit() if end == "commit" else transaction.rollback())
            # Same connection (as a pooled one would be), next transaction.
            assert await conn.fetchval("SELECT current_setting('app.grading', true)") in ("", None)
            transaction = conn.transaction()
            await transaction.start()
            try:
                await as_user(conn, world.child_a_user)
                await conn.execute("SET LOCAL ROLE dinsii_system")
                assert (
                    await conn.fetchval("SELECT count(*) FROM question_options WHERE is_correct")
                    == 0
                )
                with pytest.raises(asyncpg.RaiseError, match="^grading_not_enabled$"):
                    await insert_answers(
                        conn,
                        attempt_id=uuid4(),
                        student_id=world.student_a,
                        concept_id=world.k_pub,
                        answers=picks(keys[:1], 1),
                    )
            finally:
                await transaction.rollback()
    finally:
        await conn.close()
    assert GRADING_ON_SQL.endswith(", true)")  # transaction-local (A1)


async def _concurrent_late_answer_scenario(database: DbHandle) -> None:
    world = await seed_world(database.admin_url)
    keys = await lesson_key(database.admin_url, world.k_pub)
    async with connect(database.admin_url) as admin:
        # Deferred AFTER ROW triggers of one row fire in name order (byte order):
        # the foreign key's RI_ triggers before the totals check.
        deferred = await admin.fetch(
            "SELECT tgname FROM pg_trigger "
            "WHERE tgrelid = 'public.quiz_attempt_answers'::regclass AND tginitdeferred "
            "AND tgtype & 4 = 4 "  # INSERT
            'ORDER BY tgname COLLATE "C"'
        )
    names = [row["tgname"] for row in deferred]
    assert names[-1] == "quiz_attempt_answers_check_totals"
    assert len(names) == 2 and names[0].startswith("RI_ConstraintTrigger_c_")
    first = await asyncpg.connect(database.api_url)
    second = await asyncpg.connect(database.api_url)
    try:
        # (a) An answer cannot attach to an attempt that another transaction has
        #     not committed: the deferred foreign key check does not see it (READ
        #     COMMITTED does not wait for an invisible row), so the commit fails.
        t1 = first.transaction()
        await t1.start()
        await as_user(first, world.child_a_user)
        pending = await submit(
            first, student_id=world.student_a, concept_id=world.k_pub, answers=picks(keys[:4], 4)
        )
        with pytest.raises(asyncpg.ForeignKeyViolationError):
            async with second.transaction():
                await as_user(second, world.child_a_user)
                await enter_grading(second)
                await insert_answers(
                    second,
                    attempt_id=pending,
                    student_id=world.student_a,
                    concept_id=world.k_pub,
                    answers=[(keys[4].question_id, keys[4].correct)],
                )
        await t1.rollback()

        # (b) A concurrent answer to a question the attempt also answers waits on
        #     the primary key and is refused once the attempt commits.
        t1 = first.transaction()
        await t1.start()
        await as_user(first, world.child_a_user)
        attempt_id = await submit(
            first, student_id=world.student_a, concept_id=world.k_pub, answers=picks(keys, 5)
        )

        async def duplicate() -> None:
            async with second.transaction():
                await as_user(second, world.child_a_user)
                await enter_grading(second)
                await insert_answers(
                    second,
                    attempt_id=attempt_id,
                    student_id=world.student_a,
                    concept_id=world.k_pub,
                    answers=[(keys[0].question_id, keys[0].wrong)],
                )

        task = asyncio.create_task(duplicate())
        await asyncio.sleep(0.5)
        assert not task.done()  # blocked behind the uncommitted attempt
        await t1.commit()
        with pytest.raises(asyncpg.UniqueViolationError):
            await task
    finally:
        await first.close()
        await second.close()
    async with connect(database.admin_url) as admin:
        rows = await admin.fetch(
            "SELECT a.id, count(x.*) AS answers, a.correct_count FROM quiz_attempts a "
            "JOIN quiz_attempt_answers x ON x.attempt_id = a.id GROUP BY a.id"
        )
    assert [(r["id"], r["answers"], r["correct_count"]) for r in rows] == [(attempt_id, 5, 5)]


def test_concurrent_transactions_cannot_add_answers_to_an_attempt(
    fresh_database: Callable[..., DbHandle],
) -> None:
    """Own database: the scenario commits an attempt, which other tests must not see."""
    database = fresh_database()
    command.upgrade(database.alembic_config(), "head")
    asyncio.run(_concurrent_late_answer_scenario(database))
