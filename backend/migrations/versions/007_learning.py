"""007 learning: quiz attempts graded by the database, and learner progress.

Revision ID: 007_learning
Revises: 006_people_admin

Implements Migration 007 design revision 3 (approved for local implementation,
gate G1, 15 Dec 2026). Nothing existing is changed or removed; this revision
only adds objects.

Schema
------
* quiz_attempts: one row per submission. Append-only. The service generates
  the id before it inserts the answers. UNIQUE (student_id, idempotency_key)
  backs up the idempotency store. pass_mark_pct is stored so a later change of
  the mark never rewrites history, and CHECKs tie passed to the counts.
* quiz_attempt_answers: one row per question of an attempt. Append-only.
  student_id and concept_id are copied from the attempt, so RLS needs no join;
  the composite foreign key to quiz_attempts (id, student_id, concept_id) is
  DEFERRABLE INITIALLY DEFERRED so the answers can precede their attempt in
  the submit transaction.
* learner_concept_progress: a security_invoker view grouped over
  quiz_attempts, so the RLS of quiz_attempts applies to its caller unchanged
  (needs PostgreSQL 15 or later; upgrade refuses an older server).

Grading (all functions SECURITY INVOKER with a pinned search_path)
------------------------------------------------------------------
* app.grade_answer(), BEFORE INSERT on quiz_attempt_answers, each row: the
  grading flag must hold this transaction's ID (below); the student must be the caller's
  and active; the question must be published, belong to the attempt's concept,
  and its concept must be published and visible; the option must belong to the
  question. It then sets is_correct from the answer key; whatever the caller
  sent is overwritten. Failures raise SQLSTATE P0001 with a stable message
  code: grading_not_enabled, answer_not_own_student,
  answer_question_not_published, answer_option_mismatch.
* app.check_attempt_totals(), a CONSTRAINT TRIGGER AFTER INSERT,
  DEFERRABLE INITIALLY DEFERRED, on quiz_attempts AND on quiz_attempt_answers:
  at commit, the attempt's answers = question_count = the concept's published
  questions, and its correct answers = correct_count. Otherwise P0001
  attempt_totals_mismatch. It runs as the role current at COMMIT (dinsii_api
  after SET LOCAL ROLE NONE in the submit flow), so it reads only what that
  role's RLS allows: a role that cannot see the rows fails the check, never
  passes it.
  Firing it for every answer as well makes a submitted attempt final: an answer
  added to an attempt that was committed earlier, in any later transaction and
  whoever holds the grading flag, re-checks that attempt at its own commit and
  fails, because the answer count no longer equals question_count. Concurrent
  transactions are covered as well (docs/db/quiz-attempt-integrity.md): at
  commit the deferred foreign key check runs before this one, and in READ
  COMMITTED it does not see an attempt that is not yet committed, so an answer
  cannot attach to one; once the attempt is committed, its answers are
  committed with it and are counted. Answers already present cannot be
  re-submitted (primary key; a concurrent duplicate waits and then fails) and
  nothing can be updated or deleted (below).
* app.forbid_change() (003) blocks UPDATE, DELETE and TRUNCATE on both
  tables, for the owner too.

The answer key
--------------
dinsii_api still never reads question_options.is_correct (005's column
grant). dinsii_system reads it for grading through the new policy
question_options_answer_key_grading, which needs all of: a caller with an
active students row, a published question of a published and visible concept,
and the grading flag bound to this transaction. The flag's value must equal
the current top-level transaction ID, pg_current_xact_id_if_assigned()::text,
so a value left on a connection (a session-level SET, through the pool) names
a transaction that has ended and opens nothing; in a transaction with no ID
yet, a read-only one included, the comparison is NULL and admits no row. The
flag is set in exactly one place in the application (the B07 submit function,
with set_config to pg_current_xact_id()::text, transaction-local, after the
role switch); tests/unit/test_learning_static.py enforces that. Every other
dinsii_system path (the CMS lesson loader included) still sees no key row for
a student caller. Two column grants and two SELECT policies on questions and
concepts give dinsii_system the published, visible rows the grading needs.

Access
------
* dinsii_api: SELECT on both tables and the view; own student, guardian with
  an active link, or mentor (false until January). Content staff see nothing.
* dinsii_system: SELECT and INSERT on both tables, for the caller's own active
  student only. No runtime role has UPDATE, DELETE or TRUNCATE.

Downgrade: DROPS BOTH TABLES AND EVERY QUIZ ATTEMPT. Allowed only on a
database without pilot data, and only with the owner's approval for that run
(design revision 3, recovery rule A6).
"""

from collections.abc import Sequence

from alembic import op

revision: str = "007_learning"
down_revision: str | None = "006_people_admin"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

API = "dinsii_api"
SYSTEM = "dinsii_system"

TABLES = ("quiz_attempts", "quiz_attempt_answers")
VIEW = "learner_concept_progress"

CALLER = "(SELECT app.current_user_id())"
# "Own student", phrased like students_select (003).
OWN_STUDENT = f"student_id IN (SELECT s.id FROM public.students s WHERE s.user_id = {CALLER})"
OWN_ACTIVE_STUDENT = (
    "student_id IN (SELECT s.id FROM public.students s "
    f"WHERE s.user_id = {CALLER} AND s.status = 'active')"
)
API_READ = (
    f"{OWN_STUDENT} "
    "OR (SELECT app.is_guardian_of(student_id)) "
    "OR (SELECT app.is_mentor_of(student_id))"
)
# dinsii_system has no EXECUTE on app.current_org_ids(); it reads user_roles
# directly, as 005's SYSTEM_CALLER_IS_STAFF does.
SYSTEM_CALLER_ORGS = f"SELECT r.organization_id FROM public.user_roles r WHERE r.user_id = {CALLER}"
SYSTEM_CALLER_IS_ACTIVE_STUDENT = (
    f"EXISTS (SELECT 1 FROM public.students s WHERE s.user_id = {CALLER} AND s.status = 'active')"
)
# The option's question is published and its concept is published and visible;
# questions and concepts are filtered again by their dinsii_system policies.
SYSTEM_OPTION_GRADABLE = (
    "EXISTS (SELECT 1 FROM public.questions q "
    "JOIN public.concepts k ON k.id = q.concept_id "
    "WHERE q.id = question_options.question_id "
    "AND q.status = 'published' AND k.status = 'published')"
)
# The A1 transaction flag, bound to the current transaction: its value must be
# this transaction's ID. _if_assigned never assigns one, so read-only
# dinsii_system paths stay without an ID and see no key. The only other place
# in migrations/ that reads it is GRADE_ANSWER_FUNCTION_SQL
# (tests/unit/test_learning_static.py).
GRADING_ENABLED = (
    "(SELECT current_setting('app.grading', true)) "
    "= (SELECT pg_current_xact_id_if_assigned())::text"
)

QUESTIONS_SYSTEM_SELECT_COLUMNS = ("id", "concept_id", "status")
CONCEPTS_SYSTEM_SELECT_COLUMNS = ("id", "status", "organization_id")


def _cols(columns: Sequence[str]) -> str:
    return ", ".join(columns)


# (table, role, privileges)
GRANTS: tuple[tuple[str, str, str], ...] = (
    ("quiz_attempts", API, "SELECT"),
    ("quiz_attempts", SYSTEM, "SELECT, INSERT"),
    ("quiz_attempt_answers", API, "SELECT"),
    ("quiz_attempt_answers", SYSTEM, "SELECT, INSERT"),
    (VIEW, API, "SELECT"),
    ("questions", SYSTEM, f"SELECT ({_cols(QUESTIONS_SYSTEM_SELECT_COLUMNS)})"),
    ("concepts", SYSTEM, f"SELECT ({_cols(CONCEPTS_SYSTEM_SELECT_COLUMNS)})"),
)

# (policy name, table, body after "ON <table>")
POLICIES: list[tuple[str, str, str]] = []
for _table in TABLES:
    POLICIES.extend(
        [
            (f"{_table}_select", _table, f"FOR SELECT TO {API} USING ({API_READ})"),
            (
                f"{_table}_system_insert",
                _table,
                f"FOR INSERT TO {SYSTEM} WITH CHECK ({OWN_ACTIVE_STUDENT})",
            ),
            (f"{_table}_system_select", _table, f"FOR SELECT TO {SYSTEM} USING ({OWN_STUDENT})"),
        ]
    )

# Policies added to tables that already exist (dropped by downgrade one by one).
EXISTING_TABLE_POLICIES: tuple[tuple[str, str, str], ...] = (
    (
        "questions_system_select_published",
        "questions",
        f"FOR SELECT TO {SYSTEM} USING (status = 'published')",
    ),
    (
        "concepts_system_select_published",
        "concepts",
        f"FOR SELECT TO {SYSTEM} USING (status = 'published' "
        f"AND (organization_id IS NULL OR organization_id IN ({SYSTEM_CALLER_ORGS})))",
    ),
    (
        "question_options_answer_key_grading",
        "question_options",
        f"FOR SELECT TO {SYSTEM} USING ({SYSTEM_CALLER_IS_ACTIVE_STUDENT} "
        f"AND {SYSTEM_OPTION_GRADABLE} AND {GRADING_ENABLED})",
    ),
)

CREATE_ATTEMPTS_SQL = """
CREATE TABLE quiz_attempts (
  id              uuid PRIMARY KEY,
  student_id      uuid NOT NULL REFERENCES students(id),
  concept_id      uuid NOT NULL REFERENCES concepts(id),
  idempotency_key uuid NOT NULL,
  question_count  integer NOT NULL CHECK (question_count BETWEEN 1 AND 50),
  correct_count   integer NOT NULL CHECK (correct_count BETWEEN 0 AND question_count),
  pass_mark_pct   smallint NOT NULL DEFAULT 70 CHECK (pass_mark_pct BETWEEN 1 AND 100),
  passed          boolean NOT NULL
                  CHECK (passed = (correct_count * 100 >= pass_mark_pct * question_count)),
  submitted_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (student_id, idempotency_key),
  UNIQUE (id, student_id, concept_id)
)
"""

CREATE_ANSWERS_SQL = """
CREATE TABLE quiz_attempt_answers (
  attempt_id  uuid NOT NULL,
  student_id  uuid NOT NULL,
  concept_id  uuid NOT NULL,
  question_id uuid NOT NULL REFERENCES questions(id),
  option_id   uuid NOT NULL REFERENCES question_options(id),
  is_correct  boolean NOT NULL,
  PRIMARY KEY (attempt_id, question_id),
  CONSTRAINT quiz_attempt_answers_attempt_fkey
    FOREIGN KEY (attempt_id, student_id, concept_id)
    REFERENCES quiz_attempts (id, student_id, concept_id)
    DEFERRABLE INITIALLY DEFERRED
)
"""

# Checks run in this order, so each refusal names the first thing wrong. The
# flag comes first: without it the option's key row is invisible, and the
# answer must be refused loudly, never graded as wrong. The flag test is the
# policy's comparison, IS NOT TRUE, so that NULL on either side (no flag, or no
# transaction ID yet) refuses; IS DISTINCT FROM would let NULL = NULL through.
GRADE_ANSWER_FUNCTION_SQL = """
CREATE FUNCTION app.grade_answer() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  answer_key boolean;
BEGIN
  IF (current_setting('app.grading', true)
      = pg_current_xact_id_if_assigned()::text) IS NOT TRUE THEN
    RAISE EXCEPTION 'grading_not_enabled' USING ERRCODE = 'P0001';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.students s
                 WHERE s.id = NEW.student_id
                   AND s.user_id = app.current_user_id()
                   AND s.status = 'active') THEN
    RAISE EXCEPTION 'answer_not_own_student' USING ERRCODE = 'P0001';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.questions q
                 JOIN public.concepts k ON k.id = q.concept_id
                 WHERE q.id = NEW.question_id
                   AND q.concept_id = NEW.concept_id
                   AND q.status = 'published'
                   AND k.status = 'published') THEN
    RAISE EXCEPTION 'answer_question_not_published' USING ERRCODE = 'P0001';
  END IF;
  SELECT o.is_correct INTO answer_key
    FROM public.question_options o
   WHERE o.id = NEW.option_id AND o.question_id = NEW.question_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'answer_option_mismatch' USING ERRCODE = 'P0001';
  END IF;
  NEW.is_correct := answer_key;
  RETURN NEW;
END $$
"""

CHECK_ATTEMPT_TOTALS_FUNCTION_SQL = """
CREATE FUNCTION app.check_attempt_totals() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  attempt   record;
  answers   bigint;
  correct   bigint;
  published bigint;
BEGIN
  IF TG_TABLE_NAME = 'quiz_attempt_answers' THEN
    -- Fired by an answer: check the attempt it belongs to.
    SELECT a.id, a.student_id, a.concept_id, a.question_count, a.correct_count
      INTO attempt
      FROM public.quiz_attempts a
     WHERE a.id = NEW.attempt_id
       AND a.student_id = NEW.student_id
       AND a.concept_id = NEW.concept_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'attempt_totals_mismatch' USING ERRCODE = 'P0001';
    END IF;
  ELSE
    SELECT NEW.id, NEW.student_id, NEW.concept_id, NEW.question_count, NEW.correct_count
      INTO attempt;
  END IF;
  SELECT count(*), count(*) FILTER (WHERE x.is_correct)
    INTO answers, correct
    FROM public.quiz_attempt_answers x
   WHERE x.attempt_id = attempt.id
     AND x.student_id = attempt.student_id
     AND x.concept_id = attempt.concept_id;
  SELECT count(*) INTO published
    FROM public.questions q
   WHERE q.concept_id = attempt.concept_id AND q.status = 'published';
  IF answers <> attempt.question_count
     OR published <> attempt.question_count
     OR correct <> attempt.correct_count THEN
    RAISE EXCEPTION 'attempt_totals_mismatch' USING ERRCODE = 'P0001';
  END IF;
  RETURN NULL;
END $$
"""

CREATE_VIEW_SQL = f"""
CREATE VIEW {VIEW} WITH (security_invoker = true) AS
SELECT a.student_id,
       a.concept_id,
       CASE WHEN bool_or(a.passed) THEN 'completed' ELSE 'in_progress' END AS status,
       count(*) AS attempts,
       max(a.correct_count * 100 / a.question_count) AS best_percent,
       min(a.submitted_at) FILTER (WHERE a.passed) AS first_completed_at,
       max(a.submitted_at) AS last_attempt_at
FROM public.quiz_attempts a
GROUP BY a.student_id, a.concept_id
"""

# security_invoker views arrived in PostgreSQL 15. On an older server the view
# would run with its owner's rights and bypass the caller's RLS.
REQUIRE_PG15_SQL = """
DO $require_pg15$
BEGIN
    IF current_setting('server_version_num')::integer < 150000 THEN
        RAISE EXCEPTION 'migration 007_learning needs PostgreSQL 15 or later (server %)',
            current_setting('server_version') USING ERRCODE = '0A000';
    END IF;
END
$require_pg15$
"""

# Migrations run only as dinsii_migrator, which owns schema app and every object
# created here (migrations/env.py checks this too; this copy also covers SQL
# rendered with --sql and run by hand).
REQUIRE_MIGRATOR_SQL = """
DO $require_migrator$
BEGIN
    IF current_user <> 'dinsii_migrator' THEN
        RAISE EXCEPTION 'migration 007_learning must run as dinsii_migrator (current user %)',
            current_user USING ERRCODE = '42501';
    END IF;
END
$require_migrator$
"""


def upgrade() -> None:
    op.execute(REQUIRE_MIGRATOR_SQL)
    op.execute(REQUIRE_PG15_SQL)

    op.execute(CREATE_ATTEMPTS_SQL)
    op.execute(
        "CREATE INDEX quiz_attempts_student_concept "
        "ON quiz_attempts (student_id, concept_id, submitted_at DESC)"
    )
    op.execute(CREATE_ANSWERS_SQL)

    op.execute(GRADE_ANSWER_FUNCTION_SQL)
    op.execute(CHECK_ATTEMPT_TOTALS_FUNCTION_SQL)
    for function in ("app.grade_answer()", "app.check_attempt_totals()"):
        op.execute(f"REVOKE ALL ON FUNCTION {function} FROM PUBLIC")
    op.execute(
        "CREATE TRIGGER quiz_attempt_answers_grade BEFORE INSERT ON quiz_attempt_answers "
        "FOR EACH ROW EXECUTE FUNCTION app.grade_answer()"
    )
    op.execute(
        "CREATE CONSTRAINT TRIGGER quiz_attempts_check_totals AFTER INSERT ON quiz_attempts "
        "DEFERRABLE INITIALLY DEFERRED "
        "FOR EACH ROW EXECUTE FUNCTION app.check_attempt_totals()"
    )
    # The same check for every answer: a submitted attempt is final (see the
    # module docstring). Its name sorts after the foreign key's RI_ triggers,
    # so at commit the foreign key is checked first.
    op.execute(
        "CREATE CONSTRAINT TRIGGER quiz_attempt_answers_check_totals "
        "AFTER INSERT ON quiz_attempt_answers "
        "DEFERRABLE INITIALLY DEFERRED "
        "FOR EACH ROW EXECUTE FUNCTION app.check_attempt_totals()"
    )
    for table in TABLES:
        op.execute(
            f"CREATE TRIGGER {table}_append_only BEFORE UPDATE OR DELETE ON {table} "
            "FOR EACH ROW EXECUTE FUNCTION app.forbid_change()"
        )
        op.execute(
            f"CREATE TRIGGER {table}_no_truncate BEFORE TRUNCATE ON {table} "
            "FOR EACH STATEMENT EXECUTE FUNCTION app.forbid_change()"
        )

    op.execute(CREATE_VIEW_SQL)

    for table in TABLES:
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")
    for relation in (*TABLES, VIEW):
        op.execute(f"REVOKE ALL ON TABLE {relation} FROM PUBLIC")
    op.execute(
        """
        DO $$
        DECLARE t text; grantee text;
        BEGIN
          FOREACH t IN ARRAY ARRAY['quiz_attempts','quiz_attempt_answers',
                                   'learner_concept_progress'] LOOP
            FOREACH grantee IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
              IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = grantee) THEN
                EXECUTE format('REVOKE ALL ON TABLE public.%I FROM %I', t, grantee);
              END IF;
            END LOOP;
          END LOOP;
        END
        $$
        """
    )

    for relation, role, privileges in GRANTS:
        op.execute(f"GRANT {privileges} ON TABLE {relation} TO {role}")

    for name, table, body in (*POLICIES, *EXISTING_TABLE_POLICIES):
        op.execute(f"CREATE POLICY {name} ON {table} {body}")


def downgrade() -> None:
    op.execute(REQUIRE_MIGRATOR_SQL)
    for name, table, _ in reversed(EXISTING_TABLE_POLICIES):
        op.execute(f"DROP POLICY IF EXISTS {name} ON {table}")
    op.execute(
        f"REVOKE SELECT ({_cols(QUESTIONS_SYSTEM_SELECT_COLUMNS)}) ON TABLE questions FROM {SYSTEM}"
    )
    op.execute(
        f"REVOKE SELECT ({_cols(CONCEPTS_SYSTEM_SELECT_COLUMNS)}) ON TABLE concepts FROM {SYSTEM}"
    )
    op.execute(f"DROP VIEW IF EXISTS {VIEW}")
    # Dropping the tables drops their policies, grants, triggers and indexes,
    # and every quiz attempt.
    for table in reversed(TABLES):
        op.execute(f"DROP TABLE IF EXISTS {table}")
    # app.forbid_change() stays: 003 owns it.
    op.execute("DROP FUNCTION IF EXISTS app.check_attempt_totals()")
    op.execute("DROP FUNCTION IF EXISTS app.grade_answer()")
