"""Helpers for the migration 007 learning tests: the submit flow at database level.

``submit`` follows transaction B of design revision 3, as dinsii_api with the
caller's app.user_id already set: SET LOCAL ROLE dinsii_system, bind the
grading flag to the transaction (its value is the transaction ID), insert the
answers (the trigger grades them), insert the attempt with totals computed
from the graded rows, SET LOCAL ROLE NONE. The caller commits, or runs SET
CONSTRAINTS ALL IMMEDIATE inside a transaction it rolls back, to fire the
deferred foreign key and totals check.

The flag statement lives here, under tests/, on purpose: the A1 static guard
(tests/unit/test_learning_static.py) limits it to one function in app/ and
scripts/, and the B07 submit function is that one place.
"""

from __future__ import annotations

from collections.abc import AsyncIterator, Sequence
from contextlib import asynccontextmanager
from dataclasses import dataclass
from datetime import datetime
from uuid import UUID, uuid4

import asyncpg

from tests.integration.world import LearningWorld, World

PASS_MARK_PCT = 70
# The one accepted form (A1, transaction-bound; tests/unit/test_learning_static.py).
GRADING_ON_SQL = "SELECT set_config('app.grading', pg_current_xact_id()::text, true)"

INSERT_ANSWERS_SQL = """
INSERT INTO quiz_attempt_answers (attempt_id, student_id, concept_id, question_id, option_id)
SELECT $1, $2, $3, t.question_id, t.option_id
FROM unnest($4::uuid[], $5::uuid[]) WITH ORDINALITY AS t(question_id, option_id, n)
ORDER BY t.n
RETURNING question_id, is_correct
"""

INSERT_ATTEMPT_SQL = """
INSERT INTO quiz_attempts
  (id, student_id, concept_id, idempotency_key, question_count, correct_count, passed)
VALUES ($1, $2, $3, $4, $5, $6, $7)
"""


@dataclass(frozen=True)
class QuestionKey:
    question_id: UUID
    options: tuple[UUID, ...]  # by order_no
    correct: UUID

    @property
    def wrong(self) -> UUID:
        return next(option for option in self.options if option != self.correct)


Pick = tuple[UUID, UUID]  # (question_id, option_id)


def picks(keys: Sequence[QuestionKey], correct: int) -> list[Pick]:
    """One answer per question: the first ``correct`` right, the rest wrong."""
    return [(k.question_id, k.correct if i < correct else k.wrong) for i, k in enumerate(keys)]


def passed(correct: int, total: int) -> bool:
    return correct * 100 >= PASS_MARK_PCT * total


async def lesson_key(admin_url: str, concept_id: UUID) -> tuple[QuestionKey, ...]:
    """The published questions of a concept and their key, read as the superuser."""
    conn = await asyncpg.connect(admin_url)
    try:
        rows = await conn.fetch(
            "SELECT q.id AS question_id, "
            "array_agg(o.id ORDER BY o.order_no) AS options, "
            "(array_agg(o.id) FILTER (WHERE o.is_correct))[1] AS correct "
            "FROM questions q JOIN question_options o ON o.question_id = q.id "
            "WHERE q.concept_id = $1 AND q.status = 'published' "
            "GROUP BY q.id, q.order_no ORDER BY q.order_no",
            concept_id,
        )
    finally:
        await conn.close()
    return tuple(QuestionKey(r["question_id"], tuple(r["options"]), r["correct"]) for r in rows)


async def enter_grading(conn: asyncpg.Connection) -> None:
    await conn.execute("SET LOCAL ROLE dinsii_system")
    await conn.execute(GRADING_ON_SQL)


async def insert_answers(
    conn: asyncpg.Connection,
    *,
    attempt_id: UUID,
    student_id: UUID,
    concept_id: UUID,
    answers: Sequence[Pick],
) -> list[bool]:
    rows = await conn.fetch(
        INSERT_ANSWERS_SQL,
        attempt_id,
        student_id,
        concept_id,
        [q for q, _ in answers],
        [o for _, o in answers],
    )
    return [row["is_correct"] for row in rows]


async def insert_attempt(
    conn: asyncpg.Connection,
    *,
    attempt_id: UUID,
    student_id: UUID,
    concept_id: UUID,
    question_count: int,
    correct_count: int,
    idempotency_key: UUID | None = None,
) -> None:
    await conn.execute(
        INSERT_ATTEMPT_SQL,
        attempt_id,
        student_id,
        concept_id,
        idempotency_key or uuid4(),
        question_count,
        correct_count,
        passed(correct_count, question_count),
    )


async def submit(
    conn: asyncpg.Connection,
    *,
    student_id: UUID,
    concept_id: UUID,
    answers: Sequence[Pick],
    question_count: int | None = None,
    correct_count: int | None = None,
) -> UUID:
    """Transaction B steps 2 to 8, without the commit. Totals default to the graded rows."""
    attempt_id = uuid4()
    await enter_grading(conn)
    graded = await insert_answers(
        conn, attempt_id=attempt_id, student_id=student_id, concept_id=concept_id, answers=answers
    )
    await insert_attempt(
        conn,
        attempt_id=attempt_id,
        student_id=student_id,
        concept_id=concept_id,
        question_count=len(graded) if question_count is None else question_count,
        correct_count=sum(graded) if correct_count is None else correct_count,
    )
    await conn.execute("SET LOCAL ROLE NONE")
    return attempt_id


async def as_user(conn: asyncpg.Connection, user_id: UUID) -> None:
    await conn.execute("SELECT set_config('app.user_id', $1, true)", str(user_id))


@dataclass(frozen=True)
class SeededAttempt:
    attempt_id: UUID
    student_id: UUID
    correct: int
    submitted_at: datetime


@dataclass
class LearningDb:
    """The learning test database: shared world, learning additions, committed attempts."""

    admin_url: str
    migrator_url: str
    api_url: str
    world: World
    learning: LearningWorld
    keys_pub: tuple[QuestionKey, ...]
    keys_orgb: tuple[QuestionKey, ...]
    # student_a on k_pub: 1/5 (fail), 5/5 (pass), 3/5 (fail); student_b on k_pub: 4/5 (pass).
    attempts: tuple[SeededAttempt, ...]


async def seed_attempts(
    admin_url: str, api_url: str, world: World, keys: Sequence[QuestionKey]
) -> tuple[SeededAttempt, ...]:
    """Committed through the real flow, one transaction per attempt, committing as dinsii_api."""
    plan = [
        (world.child_a_user, world.student_a, 1),
        (world.child_a_user, world.student_a, 5),
        (world.child_a_user, world.student_a, 3),
        (world.child_b_user, world.student_b, 4),
    ]
    seeded: list[SeededAttempt] = []
    for user, student, correct in plan:
        conn = await asyncpg.connect(api_url)
        try:
            async with conn.transaction():
                await as_user(conn, user)
                attempt_id = await submit(
                    conn, student_id=student, concept_id=world.k_pub, answers=picks(keys, correct)
                )
                submitted_at = await conn.fetchval(
                    "SELECT submitted_at FROM quiz_attempts WHERE id = $1", attempt_id
                )
        finally:
            await conn.close()
        seeded.append(SeededAttempt(attempt_id, student, correct, submitted_at))
    return tuple(seeded)


@asynccontextmanager
async def rolled_back(
    url: str, user_id: UUID | None = None, *, system: bool = False
) -> AsyncIterator[asyncpg.Connection]:
    """A transaction on ``url`` with app.user_id set (if given), always rolled back."""
    conn = await asyncpg.connect(url)
    try:
        transaction = conn.transaction()
        await transaction.start()
        try:
            if user_id is not None:
                await as_user(conn, user_id)
            if system:
                await conn.execute("SET LOCAL ROLE dinsii_system")
            yield conn
        finally:
            await transaction.rollback()
    finally:
        await conn.close()


async def fire_deferred(conn: asyncpg.Connection) -> None:
    """Run the deferred FK and totals check now, as COMMIT would, in a rolled-back test.

    Deferral is restored afterwards, so a later submission in the same test
    transaction can again insert its answers before its attempt.
    """
    await conn.execute("SET CONSTRAINTS ALL IMMEDIATE")
    await conn.execute("SET CONSTRAINTS ALL DEFERRED")
