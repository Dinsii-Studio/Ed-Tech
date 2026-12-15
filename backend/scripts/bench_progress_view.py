"""T19: progress view latency benchmark (Migration 007 design revision 3). LOCAL ONLY.

Never point this at staging or production. It creates its own database named
dinsii_bench_<random> on a LOOPBACK PostgreSQL server, using the same Supabase
stubs, bootstrap and migrations as CI, fills it with synthetic data, measures,
and drops it on request. It refuses any non-loopback server and any database
whose name does not start with dinsii_bench_.

Series (December):
  T19-S   the student service path of GET /learn/progress: Database.request(student
          user) as dinsii_api with RLS, look up the caller's student row, read its
          rows of learner_concept_progress, commit.
  T19-P1  the parent RLS read path (NOT endpoint latency): Database.request(parent),
  T19-P3  look up the actively linked children, read their progress rows, commit.
          RLS checks app.is_guardian_of() on every row. P1: parents with 1 child;
          P3: parents with 3 children.

Method: 100 callers per series (fixed seed), a fresh connection pool per run,
50 warm-up requests discarded, then 1,000 timed sequential requests (each caller
10 times, shuffled), time.perf_counter_ns() from just before the transaction
opens to just after it commits. 3 runs. Nearest-rank percentiles (p95 = the
950th of 1,000 sorted samples). Gate: worst-run p95 < 50 ms. A series whose
three p95s spread by more than 20 % is reported as noisy and must be re-measured.
Correctness is checked before any timing; a failure invalidates the run.

Seeding writes quiz rows directly as the superuser with
session_replication_role = replica, which skips the grading and totals
triggers. That is only acceptable because this database is disposable and
local: the rows are built consistent with the answer key and verified
afterwards (attempt totals and graded answers), and the grading path itself is
covered by tests/integration/test_learning_grading.py.

Usage (inside the local CI containers, see the PR notes):
  python scripts/bench_progress_view.py prepare --admin-url URL --out DIR
  python scripts/bench_progress_view.py measure --admin-url URL --db NAME --out DIR
  python scripts/bench_progress_view.py cold    --admin-url URL --db NAME --out DIR
  python scripts/bench_progress_view.py drop    --admin-url URL --db NAME
The admin URL is a superuser on 127.0.0.1, ::1 or localhost.
"""

from __future__ import annotations

import argparse
import asyncio
import csv
import json
import math
import os
import platform
import random
import secrets
import statistics
import sys
import time
from collections.abc import Awaitable, Callable, Sequence
from dataclasses import asdict, dataclass
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit
from uuid import UUID

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

import asyncpg  # noqa: E402
from alembic import command  # noqa: E402
from alembic.config import Config  # noqa: E402
from sqlalchemy import text  # noqa: E402

from app.core.config import Settings  # noqa: E402
from app.db.session import Database  # noqa: E402
from tests.integration.conftest import (  # noqa: E402
    PLATFORM_ADMIN,
    Passwords,
    prepare_platform,
    run_bootstrap,
    with_database,
    with_login,
)

LOOPBACK_HOSTS = frozenset({"localhost", "127.0.0.1", "::1"})
DB_PREFIX = "dinsii_bench_"
SEED = 20261215

ORGS = 4  # the platform organization and three institutes
STUDENTS = 1_000
CONCEPTS = 100
QUESTIONS_PER_CONCEPT = 10
OPTIONS_PER_QUESTION = 4
CONCEPTS_PER_STUDENT = 10
ATTEMPTS_PER_CONCEPT = 5  # 10 x 5 = 50 attempts per student
PARENT_GROUPS = (1, 2, 3)  # 100 parents with 1 child, 100 with 2, 100 with 3
PARENTS_PER_GROUP = 100
REVOKED_PARENTS = 10

CALLERS = 100
WARMUP = 50
SAMPLES = 1_000
RUNS = 3
BUDGET_MS = 50.0
SPREAD_LIMIT = 0.20

OWN_STUDENT_SQL = text("SELECT id FROM students WHERE user_id = :user_id AND status = 'active'")
CHILDREN_SQL = text(
    "SELECT student_id FROM parent_student_links "
    "WHERE parent_user_id = :user_id AND status = 'active'"
)
PROGRESS_QUERY = (
    "SELECT p.student_id, p.concept_id, p.status, p.attempts, p.best_percent, "
    "p.first_completed_at, p.last_attempt_at "
    "FROM learner_concept_progress p WHERE p.student_id = ANY (:student_ids) "
    "ORDER BY p.student_id, p.concept_id"
)
PROGRESS_SQL = text(PROGRESS_QUERY)
EXPLAIN_SQL = text(f"EXPLAIN (ANALYZE, BUFFERS) {PROGRESS_QUERY}")
# Correctness: what RLS alone lets the caller see, with no filter of ours.
VISIBLE_STUDENTS_SQL = text("SELECT DISTINCT student_id FROM learner_concept_progress")


# --- safety ---------------------------------------------------------------------------


def loopback_admin_url(raw: str) -> str:
    parts = urlsplit(raw)
    if parts.scheme not in {"postgresql", "postgres"}:
        raise SystemExit("refused: --admin-url must be a postgresql:// URL")
    if parts.hostname not in LOOPBACK_HOSTS or "supabase" in raw.lower():
        raise SystemExit("refused: --admin-url must point at a loopback host (local only)")
    return raw


def bench_name(name: str) -> str:
    if not name.startswith(DB_PREFIX) or not name[len(DB_PREFIX) :].isalnum():
        raise SystemExit(f"refused: the database name must look like {DB_PREFIX}<hex>")
    return name


# --- prepare --------------------------------------------------------------------------


def _uuid(rng: random.Random) -> UUID:
    return UUID(int=rng.getrandbits(128), version=4)


@dataclass
class Seeded:
    students: list[tuple[UUID, UUID]]  # (user id, student id)
    parents: dict[int, list[tuple[UUID, list[UUID]]]]  # children count -> (user, children)
    revoked_parents: list[UUID]


async def _create(admin: str, passwords: Passwords) -> str:
    name = f"{DB_PREFIX}{secrets.token_hex(6)}"
    conn = await asyncpg.connect(admin)
    try:
        await conn.execute(f'CREATE DATABASE "{name}"')
    finally:
        await conn.close()
    db_admin = with_database(admin, name)
    platform_admin_url = with_login(admin, PLATFORM_ADMIN, passwords.platform_admin, name)
    await prepare_platform(db_admin, passwords)
    await run_bootstrap(platform_admin_url, passwords.migrator_verifier, passwords.api_verifier)
    await _set_passwords(db_admin, passwords)
    return name


async def _set_passwords(db_admin: str, passwords: Passwords) -> None:
    conn = await asyncpg.connect(db_admin)
    try:
        await conn.execute(f"ALTER ROLE dinsii_migrator PASSWORD '{passwords.migrator_verifier}'")
        await conn.execute(f"ALTER ROLE dinsii_api PASSWORD '{passwords.api_verifier}'")
    finally:
        await conn.close()


async def _seed(db_admin: str) -> Seeded:
    rng = random.Random(SEED)
    conn = await asyncpg.connect(db_admin)
    try:
        async with conn.transaction():
            platform_org = await conn.fetchval(
                "SELECT id FROM organizations WHERE type = 'platform'"
            )
            orgs = [platform_org]
            for n in range(1, ORGS):
                orgs.append(
                    await conn.fetchval(
                        "INSERT INTO organizations (name, slug, type) "
                        "VALUES ($1, $2, 'institute') RETURNING id",
                        f"Bench Institute {n}",
                        f"bench-institute-{n}",
                    )
                )
            board = await conn.fetchval(
                "INSERT INTO boards (code, name_en, status) "
                "VALUES ('CBSE', 'CBSE', 'published') RETURNING id"
            )
            grade = await conn.fetchval(
                "INSERT INTO grades (number, label, status) "
                "VALUES (8, 'Class 8', 'published') RETURNING id"
            )
            language = await conn.fetchval(
                "INSERT INTO languages (code, name, script, available, status) "
                "VALUES ('en', 'English', 'Latn', true, 'published') RETURNING id"
            )

            # 100 global published concepts, 10 published questions of 4 options each.
            concepts: list[UUID] = []
            key: dict[UUID, tuple[UUID, UUID, UUID]] = {}  # question -> (concept, right, wrong)
            questions: dict[UUID, list[UUID]] = {}
            concept_rows, question_rows, option_rows = [], [], []
            for c in range(CONCEPTS):
                concept = _uuid(rng)
                concepts.append(concept)
                concept_rows.append((concept, f"bench-concept-{c:03d}", 2, 10, "published"))
                questions[concept] = []
                for q in range(1, QUESTIONS_PER_CONCEPT + 1):
                    question = _uuid(rng)
                    questions[concept].append(question)
                    prompt = f"Bench question {q}?"
                    question_rows.append((question, concept, q, prompt, "published"))
                    options = [_uuid(rng) for _ in range(OPTIONS_PER_QUESTION)]
                    for m, option in enumerate(options, start=1):
                        option_rows.append((option, question, m, f"Option {m}", m == 2))
                    key[question] = (concept, options[1], options[0])
            await conn.copy_records_to_table(
                "concepts",
                records=concept_rows,
                columns=["id", "code", "difficulty", "est_minutes", "status"],
            )
            await conn.copy_records_to_table(
                "questions",
                records=question_rows,
                columns=["id", "concept_id", "order_no", "prompt_en", "status"],
            )
            await conn.copy_records_to_table(
                "question_options",
                records=option_rows,
                columns=["id", "question_id", "order_no", "text_en", "is_correct"],
            )

            # People: 1,000 students (spread over 4 organizations) and 310 parents.
            parent_count = PARENTS_PER_GROUP * len(PARENT_GROUPS) + REVOKED_PARENTS
            student_users = [_uuid(rng) for _ in range(STUDENTS)]
            parent_users = [_uuid(rng) for _ in range(parent_count)]
            people = student_users + parent_users
            await conn.copy_records_to_table(
                "users", schema_name="auth", records=[(u,) for u in people], columns=["id"]
            )
            await conn.copy_records_to_table(
                "auth_users",
                schema_name="identity_anchor",
                records=[(u,) for u in people],
                columns=["id"],
            )
            await conn.copy_records_to_table(
                "profiles",
                records=[
                    (u, f"Bench person {i}", f"bench{i}@example.test") for i, u in enumerate(people)
                ],
                columns=["id", "full_name", "email"],
            )
            student_orgs = [orgs[i % ORGS] for i in range(STUDENTS)]
            await conn.copy_records_to_table(
                "user_roles",
                records=[(u, "student", student_orgs[i]) for i, u in enumerate(student_users)]
                + [(u, "parent", platform_org) for u in parent_users],
                columns=["user_id", "role", "organization_id"],
            )
            students = [(u, _uuid(rng)) for u in student_users]
            await conn.copy_records_to_table(
                "students",
                records=[
                    (
                        sid,
                        student_orgs[i],
                        u,
                        f"bench_s{i:04d}",
                        f"Bench kid {i}",
                        grade,
                        board,
                        language,
                        "active",
                    )
                    for i, (u, sid) in enumerate(students)
                ],  # fmt: skip
                columns=[
                    "id",
                    "organization_id",
                    "user_id",
                    "username",
                    "display_name",
                    "grade_id",
                    "board_id",
                    "language_id",
                    "status",
                ],  # fmt: skip
            )

            # Links: distinct children per parent; 10 revoked links grant nothing.
            child_pool = [sid for _, sid in students]
            rng.shuffle(child_pool)
            parents: dict[int, list[tuple[UUID, list[UUID]]]] = {g: [] for g in PARENT_GROUPS}
            links = []
            parent_iter = iter(parent_users)
            for group in PARENT_GROUPS:
                for _ in range(PARENTS_PER_GROUP):
                    parent = next(parent_iter)
                    children = [child_pool.pop() for _ in range(group)]
                    parents[group].append((parent, children))
                    links += [(parent, child, "guardian", True, "active") for child in children]
            revoked = list(parent_iter)
            links += [(p, child_pool.pop(), "guardian", False, "revoked") for p in revoked]
            await conn.copy_records_to_table(
                "parent_student_links",
                records=links,
                columns=["parent_user_id", "student_id", "relation", "is_primary", "status"],
            )

            # 50 attempts x 10 answers per student, consistent with the key.
            await conn.execute("SET LOCAL session_replication_role = replica")
            start = datetime(2026, 10, 1, tzinfo=UTC)
            attempts, answers = [], []
            for _, sid in students:
                tick = 0
                for concept in rng.sample(concepts, CONCEPTS_PER_STUDENT):
                    for _ in range(ATTEMPTS_PER_CONCEPT):
                        attempt = _uuid(rng)
                        right = set(rng.sample(range(QUESTIONS_PER_CONCEPT), rng.randint(0, 10)))
                        for i, question in enumerate(questions[concept]):
                            _, option_right, option_wrong = key[question]
                            ok = i in right
                            answers.append(
                                (attempt, sid, concept, question,
                                 option_right if ok else option_wrong, ok)
                            )  # fmt: skip
                        correct = len(right)
                        tick += 1
                        attempts.append(
                            (attempt, sid, concept, _uuid(rng), QUESTIONS_PER_CONCEPT, correct,
                             70, correct * 100 >= 70 * QUESTIONS_PER_CONCEPT,
                             start + timedelta(hours=tick * 12 + rng.random()))
                        )  # fmt: skip
            await conn.copy_records_to_table(
                "quiz_attempts",
                records=attempts,
                columns=[
                    "id",
                    "student_id",
                    "concept_id",
                    "idempotency_key",
                    "question_count",
                    "correct_count",
                    "pass_mark_pct",
                    "passed",
                    "submitted_at",
                ],  # fmt: skip
            )
            await conn.copy_records_to_table(
                "quiz_attempt_answers",
                records=answers,
                columns=[
                    "attempt_id",
                    "student_id",
                    "concept_id",
                    "question_id",
                    "option_id",
                    "is_correct",
                ],  # fmt: skip
            )
    finally:
        await conn.close()
    return Seeded(students=students, parents=parents, revoked_parents=revoked)


VERIFY_SQL = {
    "attempts": "SELECT count(*) FROM quiz_attempts",
    "answers": "SELECT count(*) FROM quiz_attempt_answers",
    "totals_mismatch": """
        SELECT count(*) FROM (
          SELECT a.id FROM quiz_attempts a
          LEFT JOIN quiz_attempt_answers x ON x.attempt_id = a.id
          GROUP BY a.id, a.question_count, a.correct_count
          HAVING count(x.*) <> a.question_count
             OR count(x.*) FILTER (WHERE x.is_correct) <> a.correct_count) bad
    """,
    "graded_against_key_mismatch": """
        SELECT count(*) FROM quiz_attempt_answers x
        JOIN question_options o ON o.id = x.option_id
        WHERE o.question_id <> x.question_id OR o.is_correct <> x.is_correct
    """,
    "orphan_answers": """
        SELECT count(*) FROM quiz_attempt_answers x
        LEFT JOIN quiz_attempts a
          ON (a.id, a.student_id, a.concept_id) = (x.attempt_id, x.student_id, x.concept_id)
        WHERE a.id IS NULL
    """,
}


async def _verify_and_analyze(db_admin: str) -> dict[str, int]:
    conn = await asyncpg.connect(db_admin)
    try:
        found = {name: int(await conn.fetchval(sql)) for name, sql in VERIFY_SQL.items()}
        await conn.execute("VACUUM ANALYZE")
    finally:
        await conn.close()
    expected = {
        "attempts": STUDENTS * CONCEPTS_PER_STUDENT * ATTEMPTS_PER_CONCEPT,
        "answers": STUDENTS * CONCEPTS_PER_STUDENT * ATTEMPTS_PER_CONCEPT * QUESTIONS_PER_CONCEPT,
        "totals_mismatch": 0,
        "graded_against_key_mismatch": 0,
        "orphan_answers": 0,
    }
    if found != expected:
        raise SystemExit(f"seed verification failed: {found} != {expected}")
    return found


def _save_plan(out: Path, name: str, seeded: Seeded, verified: dict[str, int]) -> None:
    out.mkdir(parents=True, exist_ok=True)
    plan = {
        "database": name,
        "seed": SEED,
        "verified": verified,
        "students": [[str(u), str(s)] for u, s in seeded.students],
        "parents": {
            str(g): [[str(p), [str(c) for c in kids]] for p, kids in rows]
            for g, rows in seeded.parents.items()
        },
        "revoked_parents": [str(p) for p in seeded.revoked_parents],
    }
    (out / "plan.json").write_text(json.dumps(plan), encoding="utf-8")


def _load_plan(out: Path) -> Seeded:
    plan = json.loads((out / "plan.json").read_text(encoding="utf-8"))
    return Seeded(
        students=[(UUID(u), UUID(s)) for u, s in plan["students"]],
        parents={
            int(g): [(UUID(p), [UUID(c) for c in kids]) for p, kids in rows]
            for g, rows in plan["parents"].items()
        },
        revoked_parents=[UUID(p) for p in plan["revoked_parents"]],
    )


def prepare(admin: str, out: Path) -> None:
    passwords = _passwords()
    name = asyncio.run(_create(admin, passwords))
    config = Config(str(ROOT / "alembic.ini"))
    migrator_url = with_login(admin, "dinsii_migrator", passwords.migrator, name)
    config.attributes["database_url"] = migrator_url
    command.upgrade(config, "head")
    db_admin = with_database(admin, name)
    seeded = asyncio.run(_seed(db_admin))
    verified = asyncio.run(_verify_and_analyze(db_admin))
    _save_plan(out, name, seeded, verified)
    print(f"prepared {name}: {verified}")


def _passwords() -> Passwords:
    return Passwords(
        migrator=secrets.token_hex(24),
        api=secrets.token_hex(24),
        platform_admin=secrets.token_hex(24),
    )


# --- measure --------------------------------------------------------------------------

Request = Callable[[Database, UUID], Awaitable[list[Any]]]


async def student_request(database: Database, user_id: UUID) -> list[Any]:
    async with database.request(user_id) as ctx:
        own = list((await ctx.session.execute(OWN_STUDENT_SQL, {"user_id": user_id})).scalars())
        return list((await ctx.session.execute(PROGRESS_SQL, {"student_ids": own})).all())


async def parent_request(database: Database, user_id: UUID) -> list[Any]:
    async with database.request(user_id) as ctx:
        kids = list((await ctx.session.execute(CHILDREN_SQL, {"user_id": user_id})).scalars())
        return list((await ctx.session.execute(PROGRESS_SQL, {"student_ids": kids})).all())


def _database(api_url: str, pool_size: int) -> Database:
    settings = Settings(
        _env_file=None,
        environment="test",
        cors_origins=["http://localhost:3000"],
        supabase_url="https://test-project.supabase.co",
        database_url_api=api_url,
        database_pool_size=pool_size,
    )
    return Database.from_settings(settings)


def nearest_rank(sorted_ns: Sequence[int], p: float) -> int:
    return sorted_ns[math.ceil(p * len(sorted_ns)) - 1]


@dataclass
class RunResult:
    series: str
    run: str
    n: int
    p50_ms: float
    p95_ms: float
    p99_ms: float
    mean_ms: float
    max_ms: float


def _summarise(series: str, run: str, samples: list[int]) -> RunResult:
    ordered = sorted(samples)
    ms = 1e6
    return RunResult(
        series=series,
        run=run,
        n=len(ordered),
        p50_ms=nearest_rank(ordered, 0.50) / ms,
        p95_ms=nearest_rank(ordered, 0.95) / ms,
        p99_ms=nearest_rank(ordered, 0.99) / ms,
        mean_ms=statistics.fmean(ordered) / ms,
        max_ms=ordered[-1] / ms,
    )


async def _timed_run(
    api_url: str,
    request: Request,
    callers: Sequence[UUID],
    rng: random.Random,
    *,
    warmup: int = WARMUP,
    concurrency: int = 1,
) -> list[tuple[int, int]]:
    """(caller index, nanoseconds) for SAMPLES requests, on a fresh pool."""
    database = _database(api_url, max(5, concurrency))
    try:
        for i in range(warmup):
            await request(database, callers[i % len(callers)])
        order = [i for i in range(len(callers)) for _ in range(SAMPLES // len(callers))]
        rng.shuffle(order)
        samples: list[tuple[int, int]] = []

        async def worker(indexes: Sequence[int]) -> None:
            for index in indexes:
                started = time.perf_counter_ns()
                await request(database, callers[index])
                samples.append((index, time.perf_counter_ns() - started))

        await asyncio.gather(*(worker(order[w::concurrency]) for w in range(concurrency)))
        return samples
    finally:
        await database.dispose()


async def _check_correctness(api_url: str, plan: Seeded, series: dict[str, list[UUID]]) -> None:
    database = _database(api_url, 5)
    failures: list[str] = []
    student_of = dict(plan.students)
    children_of = {p: set(kids) for rows in plan.parents.values() for p, kids in rows}
    try:
        for name, callers in series.items():
            for user in callers:
                expected = {student_of[user]} if name == "T19-S" else children_of[user]
                async with database.request(user) as ctx:
                    visible = set((await ctx.session.execute(VISIBLE_STUDENTS_SQL)).scalars())
                rows = await (student_request if name == "T19-S" else parent_request)(
                    database, user
                )
                if visible != expected or {row.student_id for row in rows} != expected:
                    failures.append(f"{name}: caller {callers.index(user)}")
                if len(rows) != CONCEPTS_PER_STUDENT * len(expected):
                    failures.append(f"{name}: caller {callers.index(user)} row count {len(rows)}")
        for user in plan.revoked_parents:
            async with database.request(user) as ctx:
                visible = set((await ctx.session.execute(VISIBLE_STUDENTS_SQL)).scalars())
            if visible or await parent_request(database, user):
                failures.append("a parent with only a revoked link sees rows")
    finally:
        await database.dispose()
    if failures:
        raise SystemExit(f"correctness checks failed, no latency reported: {failures[:10]}")


async def _explain(api_url: str, series: dict[str, list[UUID]], plan: Seeded) -> dict[str, str]:
    database = _database(api_url, 5)
    student_of = dict(plan.students)
    children_of = {p: kids for rows in plan.parents.values() for p, kids in rows}
    plans: dict[str, str] = {}
    try:
        for name, callers in series.items():
            user = callers[0]
            ids = [student_of[user]] if name == "T19-S" else children_of[user]
            async with database.request(user) as ctx:
                lines = (await ctx.session.execute(EXPLAIN_SQL, {"student_ids": ids})).scalars()
                plans[name] = "\n".join(lines)
    finally:
        await database.dispose()
    return plans


def _callers(plan: Seeded) -> dict[str, list[UUID]]:
    return {
        "T19-S": random.Random(SEED + 1).sample([u for u, _ in plan.students], CALLERS),
        "T19-P1": random.Random(SEED + 2).sample([p for p, _ in plan.parents[1]], CALLERS),
        "T19-P3": random.Random(SEED + 3).sample([p for p, _ in plan.parents[3]], CALLERS),
    }


async def _environment(db_admin: str, note: str) -> dict[str, Any]:
    conn = await asyncpg.connect(db_admin)
    try:
        settings = {
            name: await conn.fetchval(f"SHOW {name}")
            for name in ("server_version", "shared_buffers", "work_mem", "jit",
                         "effective_cache_size", "max_parallel_workers_per_gather")
        }  # fmt: skip
    finally:
        await conn.close()
    memory = ""
    meminfo = Path("/proc/meminfo")
    if meminfo.exists():
        memory = meminfo.read_text(encoding="utf-8").splitlines()[0]
    return {
        "measured_at": datetime.now(UTC).isoformat(timespec="seconds"),
        "client_platform": platform.platform(),
        "client_python": platform.python_version(),
        "visible_cpus": os.cpu_count(),
        "visible_memory": memory,
        "postgres": settings,
        "pool_size": "5 for sequential runs, 10 for the concurrency-10 run (fresh pool per run)",
        "pool_pre_ping": True,
        "note": note,
    }


def _write_results(
    out: Path, tag: str, results: list[RunResult], raw: list[tuple[str, str, int, int]]
) -> None:
    with (out / f"samples_{tag}.csv").open("w", newline="", encoding="utf-8") as handle:
        writer = csv.writer(handle)
        writer.writerow(["series", "run", "caller_index", "nanoseconds"])
        writer.writerows(raw)
    (out / f"summary_{tag}.json").write_text(
        json.dumps([asdict(r) for r in results], indent=2), encoding="utf-8"
    )


def _verdicts(results: list[RunResult]) -> list[str]:
    lines = []
    for series in ("T19-S", "T19-P1", "T19-P3"):
        runs = [r for r in results if r.series == series and r.run.startswith("run")]
        if not runs:
            continue
        p95s = [r.p95_ms for r in runs]
        worst = max(p95s)
        spread = (max(p95s) - min(p95s)) / min(p95s)
        verdict = "PASS" if worst < BUDGET_MS else "OVER BUDGET"
        noisy = " NOISY (spread > 20 %): re-measure" if spread > SPREAD_LIMIT else ""
        lines.append(
            f"{series}: worst-run p95 {worst:.2f} ms vs {BUDGET_MS:.0f} ms -> {verdict}; "
            f"p95 spread {spread * 100:.1f} %{noisy}"
        )
    return lines


async def _measure(admin: str, name: str, out: Path, cold: bool, note: str) -> None:
    db_admin = with_database(admin, name)
    passwords = _passwords()
    await _set_passwords(db_admin, passwords)
    api_url = with_login(admin, "dinsii_api", passwords.api, name)
    plan = _load_plan(out)
    series = _callers(plan)
    results: list[RunResult] = []
    raw: list[tuple[str, str, int, int]] = []

    def record(series_name: str, run: str, samples: list[tuple[int, int]]) -> None:
        results.append(_summarise(series_name, run, [ns for _, ns in samples]))
        raw.extend((series_name, run, index, ns) for index, ns in samples)

    if cold:
        samples = await _timed_run(
            api_url, student_request, series["T19-S"], random.Random(SEED + 10), warmup=0
        )
        record("T19-S", "cold", samples)
        tag = "cold"
    else:
        await _check_correctness(api_url, plan, series)
        requests: dict[str, Request] = {
            "T19-S": student_request,
            "T19-P1": parent_request,
            "T19-P3": parent_request,
        }
        for run in range(1, RUNS + 1):
            for series_name, request in requests.items():
                rng = random.Random(SEED + 100 * run + len(series_name))
                record(series_name, f"run{run}", await _timed_run(
                    api_url, request, series[series_name], rng))  # fmt: skip
        record("T19-S", "concurrency10", await _timed_run(
            api_url, student_request, series["T19-S"], random.Random(SEED + 99),
            concurrency=10))  # fmt: skip
        for series_name, text_plan in (await _explain(api_url, series, plan)).items():
            (out / f"explain_{series_name}.txt").write_text(text_plan + "\n", encoding="utf-8")
        tag = "warm"
    environment = await _environment(db_admin, note)
    environment_file = out / f"environment_{tag}.json"
    environment_file.write_text(json.dumps(environment, indent=2), encoding="utf-8")
    _write_results(out, tag, results, raw)
    for r in results:
        print(
            f"{r.series:7} {r.run:13} n={r.n} p50={r.p50_ms:.2f} p95={r.p95_ms:.2f} "
            f"p99={r.p99_ms:.2f} mean={r.mean_ms:.2f} max={r.max_ms:.2f} (ms)"
        )
    for line in _verdicts(results):
        print(line)


async def _drop(admin: str, name: str) -> None:
    conn = await asyncpg.connect(admin)
    try:
        await conn.execute(f'DROP DATABASE IF EXISTS "{name}" WITH (FORCE)')
    finally:
        await conn.close()


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("phase", choices=["prepare", "measure", "cold", "drop"])
    parser.add_argument("--admin-url", required=True, help="loopback superuser URL")
    parser.add_argument("--db", help=f"{DB_PREFIX}<hex> (measure, cold, drop)")
    parser.add_argument("--out", type=Path, default=Path("bench_out"))
    parser.add_argument("--note", default="", help="machine description for the report")
    args = parser.parse_args(argv)
    admin = loopback_admin_url(args.admin_url)
    if args.phase == "prepare":
        prepare(admin, args.out)
        return 0
    if not args.db:
        parser.error("--db is required")
    name = bench_name(args.db)
    if args.phase == "drop":
        asyncio.run(_drop(admin, name))
        return 0
    asyncio.run(_measure(admin, name, args.out, args.phase == "cold", args.note))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
