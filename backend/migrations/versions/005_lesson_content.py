"""005 lesson content: titles, one video, key points, questions and options per concept.

Revision ID: 005_lesson_content
Revises: 004_curriculum

Adds the lesson content the CMS preview and the publish check need (task BE-03):

* chapters.title_en, concepts.title_en, concepts.summary_en (text, nullable).
* concept_videos: at most one per concept (youtube or vimeo id).
* concept_key_points: ordered short statements per concept.
* questions: ordered multiple-choice questions per concept.
* question_options: ordered options per question; at most one correct option
  per question (partial unique index question_options_one_correct).

English only. The translation tables of the Database Execution Plan
(chapter_/concept_translations, question_translations) stay deferred; *_en
columns are the MVP stand-in and can be backfilled into them later.

Visibility (same shape as 004)
------------------------------
* Content staff (content_editor, content_publisher, super_admin) read every
  row in every status.
* A signed-in learner or parent reads a row only when its concept is
  'published' (and, for concept_videos and questions, the row itself is
  'published'; publishing a concept publishes its video and questions in the
  same transaction). The concept check reads public.concepts, whose own RLS
  also limits learners to global or own-organization content. The policy graph
  stays acyclic: concepts never read these tables, and question_options reads
  questions, never the reverse.

The answer key (question_options.is_correct)
--------------------------------------------
Learners and staff share one database role (dinsii_api); RLS tells them apart
by app.user_id, but RLS filters rows, not columns. So is_correct is protected
by privileges, not by a policy:

* dinsii_api has column-level SELECT on question_options WITHOUT is_correct.
  Any dinsii_api query that reads is_correct (including SELECT *) fails with
  "permission denied", whoever the caller is. A future learner quiz endpoint
  therefore cannot leak the answer key by accident; it must grade on the
  server.
* Staff read the answer key through dinsii_system (SET LOCAL ROLE, as for
  audit writes), which has SELECT (id, question_id, is_correct) and a policy
  that returns rows only when the caller in app.user_id holds a content-staff
  role. The CMS service also checks the role before it switches.
* dinsii_api may still INSERT and UPDATE is_correct (INSERT and UPDATE do not
  need SELECT on the column), so editors write the answer key under the normal
  staff write policies.

Chosen over a staff-only SELECT policy on question_options, which would hide
option text from learners as well. This is the one dinsii_system grant outside
Manual 8.5a; it is SELECT-only, column-limited and staff-gated
(docs/db/schema-notes.md).

Writes and the approval lock
----------------------------
* Content staff only. A non-publisher cannot change any of these rows while
  the concept is 'approved' or 'published' (RLS, USING and WITH CHECK). Rows
  with a status follow 004: only a publisher writes status = 'published'.
* concepts gets the same lock as a BEFORE UPDATE trigger on the old row
  (app.concept_lock_after_approval), so title_en and summary_en on an approved
  or published concept are publisher-only too. Why a trigger and not a
  RESTRICTIVE policy: see CONCEPT_LOCK_FUNCTION_SQL.
* A lock refusal differs by statement: INSERT raises (WITH CHECK); UPDATE and
  DELETE of a child row on a locked concept match no rows (USING filters).
* DELETE: concept_key_points and question_options only (they are parts of a
  draft being edited, like chapter_concepts in 004). Videos and questions are
  archived, never deleted (Blueprint 10.1).

Downgrade: DROPS THE FOUR LESSON TABLES, THE THREE COLUMNS AND THEIR DATA.
"""

from collections.abc import Sequence

from alembic import op

revision: str = "005_lesson_content"
down_revision: str | None = "004_curriculum"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

API = "dinsii_api"
SYSTEM = "dinsii_system"
CONTENT_STATUS_CHECK = "status IN ('draft','in_review','approved','published','archived')"
SIGNED_IN = "(SELECT app.current_user_id()) IS NOT NULL"
CONTENT_STAFF = "(SELECT app.is_content_staff())"
PUBLISHER = "(SELECT app.is_publisher())"
LOCKED_STATUSES = "('approved','published')"

TABLES = ("concept_videos", "concept_key_points", "questions", "question_options")


def _concept_published(table: str) -> str:
    return (
        "EXISTS (SELECT 1 FROM public.concepts k "
        f"WHERE k.id = {table}.concept_id AND k.status = 'published')"
    )


def _concept_unlocked(table: str) -> str:
    """The concept is still editable by any content staff, or the caller is a publisher."""
    return (
        "(EXISTS (SELECT 1 FROM public.concepts k "
        f"WHERE k.id = {table}.concept_id AND k.status NOT IN {LOCKED_STATUSES}) "
        f"OR {PUBLISHER})"
    )


OPTION_VISIBLE = (
    "EXISTS (SELECT 1 FROM public.questions q "
    "JOIN public.concepts k ON k.id = q.concept_id "
    "WHERE q.id = question_options.question_id "
    "AND q.status = 'published' AND k.status = 'published')"
)
OPTION_UNLOCKED = (
    "(EXISTS (SELECT 1 FROM public.questions q "
    "JOIN public.concepts k ON k.id = q.concept_id "
    "WHERE q.id = question_options.question_id "
    f"AND k.status NOT IN {LOCKED_STATUSES}) "
    f"OR {PUBLISHER})"
)
# dinsii_system has no EXECUTE on app.is_content_staff(); it reads user_roles
# directly (it holds SELECT there, Manual 8.5a "bootstrap").
SYSTEM_CALLER_IS_STAFF = (
    "EXISTS (SELECT 1 FROM public.user_roles r "
    "WHERE r.user_id = (SELECT app.current_user_id()) "
    "AND r.role IN ('content_editor','content_publisher','super_admin'))"
)

# Every question_options column except is_correct (see the module docstring).
OPTION_API_SELECT_COLUMNS = ("id", "question_id", "order_no", "text_en", "created_at", "updated_at")
OPTION_API_INSERT_COLUMNS = ("question_id", "order_no", "text_en", "is_correct")
OPTION_API_UPDATE_COLUMNS = ("order_no", "text_en", "is_correct")
OPTION_SYSTEM_SELECT_COLUMNS = ("id", "question_id", "is_correct")


def _cols(columns: Sequence[str]) -> str:
    return ", ".join(columns)


# (table, role, privileges)
GRANTS: tuple[tuple[str, str, str], ...] = (
    ("concept_videos", API, "SELECT, INSERT, UPDATE"),
    ("concept_key_points", API, "SELECT, INSERT, UPDATE, DELETE"),
    ("questions", API, "SELECT, INSERT, UPDATE"),
    ("question_options", API, f"SELECT ({_cols(OPTION_API_SELECT_COLUMNS)})"),
    ("question_options", API, f"INSERT ({_cols(OPTION_API_INSERT_COLUMNS)})"),
    ("question_options", API, f"UPDATE ({_cols(OPTION_API_UPDATE_COLUMNS)})"),
    ("question_options", API, "DELETE"),
    ("question_options", SYSTEM, f"SELECT ({_cols(OPTION_SYSTEM_SELECT_COLUMNS)})"),
)

POLICIES: list[tuple[str, str, str]] = []
for _table in ("concept_videos", "questions"):
    _status_rule = f"(status <> 'published' OR {PUBLISHER})"
    _write_check = f"{CONTENT_STAFF} AND {_concept_unlocked(_table)} AND {_status_rule}"
    POLICIES.extend(
        [
            (
                f"{_table}_select",
                _table,
                f"FOR SELECT TO {API} USING ((status = 'published' AND {SIGNED_IN} "
                f"AND {_concept_published(_table)}) OR {CONTENT_STAFF})",
            ),
            (f"{_table}_staff_insert", _table, f"FOR INSERT TO {API} WITH CHECK ({_write_check})"),
            (
                f"{_table}_staff_update",
                _table,
                f"FOR UPDATE TO {API} USING ({CONTENT_STAFF} AND {_concept_unlocked(_table)}) "
                f"WITH CHECK ({_write_check})",
            ),
        ]
    )

_KP_WRITE = f"{CONTENT_STAFF} AND {_concept_unlocked('concept_key_points')}"
POLICIES.extend(
    [
        (
            "concept_key_points_select",
            "concept_key_points",
            f"FOR SELECT TO {API} USING (({SIGNED_IN} AND "
            f"{_concept_published('concept_key_points')}) OR {CONTENT_STAFF})",
        ),
        (
            "concept_key_points_staff_insert",
            "concept_key_points",
            f"FOR INSERT TO {API} WITH CHECK ({_KP_WRITE})",
        ),
        (
            "concept_key_points_staff_update",
            "concept_key_points",
            f"FOR UPDATE TO {API} USING ({_KP_WRITE}) WITH CHECK ({_KP_WRITE})",
        ),
        (
            "concept_key_points_staff_delete",
            "concept_key_points",
            f"FOR DELETE TO {API} USING ({_KP_WRITE})",
        ),
    ]
)

_OPTION_WRITE = f"{CONTENT_STAFF} AND {OPTION_UNLOCKED}"
POLICIES.extend(
    [
        (
            "question_options_select",
            "question_options",
            f"FOR SELECT TO {API} USING (({SIGNED_IN} AND {OPTION_VISIBLE}) OR {CONTENT_STAFF})",
        ),
        (
            "question_options_staff_insert",
            "question_options",
            f"FOR INSERT TO {API} WITH CHECK ({_OPTION_WRITE})",
        ),
        (
            "question_options_staff_update",
            "question_options",
            f"FOR UPDATE TO {API} USING ({_OPTION_WRITE}) WITH CHECK ({_OPTION_WRITE})",
        ),
        (
            "question_options_staff_delete",
            "question_options",
            f"FOR DELETE TO {API} USING ({_OPTION_WRITE})",
        ),
        (
            "question_options_answer_key_staff",
            "question_options",
            f"FOR SELECT TO {SYSTEM} USING ({SYSTEM_CALLER_IS_STAFF})",
        ),
    ]
)

# The approval lock on concepts themselves (title_en, summary_en and every other
# column), checked on the OLD row. A trigger, not a RESTRICTIVE UPDATE policy:
# SELECT ... FOR UPDATE must also pass UPDATE USING policies, so such a policy
# would hide an approved concept from an editor's row lock and turn the
# service's 409 invalid_transition into a 404. Only dinsii_api is checked: the
# migrator and test seeding (administrator) are not request callers.
CONCEPT_LOCK_FUNCTION_SQL = """
CREATE FUNCTION app.concept_lock_after_approval() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER
AS $$ BEGIN
  IF current_user = 'dinsii_api' THEN
    IF OLD.status IN ('approved','published') THEN
      IF NOT (SELECT app.is_publisher()) THEN
        RAISE EXCEPTION 'concept % is % and can be changed only by a publisher',
          OLD.code, OLD.status USING ERRCODE = '42501';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END $$
"""


# Migrations run only as dinsii_migrator, which owns schema app and every object
# created here (migrations/env.py checks this too; this copy also covers SQL
# rendered with --sql and run by hand).
REQUIRE_MIGRATOR_SQL = """
DO $require_migrator$
BEGIN
    IF current_user <> 'dinsii_migrator' THEN
        RAISE EXCEPTION 'migration 005_lesson_content must run as dinsii_migrator (current user %)',
            current_user USING ERRCODE = '42501';
    END IF;
END
$require_migrator$
"""


def upgrade() -> None:
    op.execute(REQUIRE_MIGRATOR_SQL)

    op.execute(
        "ALTER TABLE chapters ADD COLUMN title_en text "
        "CHECK (title_en IS NULL OR length(title_en) BETWEEN 1 AND 200)"
    )
    op.execute(
        "ALTER TABLE concepts ADD COLUMN title_en text "
        "CHECK (title_en IS NULL OR length(title_en) BETWEEN 1 AND 200)"
    )
    op.execute(
        "ALTER TABLE concepts ADD COLUMN summary_en text "
        "CHECK (summary_en IS NULL OR length(summary_en) BETWEEN 1 AND 1000)"
    )

    op.execute(
        f"""
        CREATE TABLE concept_videos (
          id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          concept_id  uuid NOT NULL UNIQUE REFERENCES concepts(id),
          provider    text NOT NULL CHECK (provider IN ('youtube','vimeo')),
          external_id text NOT NULL CHECK (external_id ~ '^[A-Za-z0-9_-]{{1,64}}$'),
          duration_s  integer CHECK (duration_s IS NULL OR duration_s BETWEEN 1 AND 7200),
          status      text NOT NULL DEFAULT 'draft' CHECK ({CONTENT_STATUS_CHECK}),
          created_by  uuid,
          updated_by  uuid,
          created_at  timestamptz NOT NULL DEFAULT now(),
          updated_at  timestamptz NOT NULL DEFAULT now()
        )
        """
    )

    op.execute(
        """
        CREATE TABLE concept_key_points (
          id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          concept_id uuid NOT NULL REFERENCES concepts(id),
          order_no   integer NOT NULL CHECK (order_no BETWEEN 1 AND 20),
          text_en    text NOT NULL CHECK (length(text_en) BETWEEN 1 AND 300),
          created_at timestamptz NOT NULL DEFAULT now(),
          updated_at timestamptz NOT NULL DEFAULT now(),
          UNIQUE (concept_id, order_no)
        )
        """
    )

    op.execute(
        f"""
        CREATE TABLE questions (
          id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          concept_id     uuid NOT NULL REFERENCES concepts(id),
          order_no       integer NOT NULL CHECK (order_no BETWEEN 1 AND 50),
          prompt_en      text NOT NULL CHECK (length(prompt_en) BETWEEN 1 AND 500),
          explanation_en text CHECK (explanation_en IS NULL
                                     OR length(explanation_en) BETWEEN 1 AND 1000),
          status         text NOT NULL DEFAULT 'draft' CHECK ({CONTENT_STATUS_CHECK}),
          created_by     uuid,
          updated_by     uuid,
          created_at     timestamptz NOT NULL DEFAULT now(),
          updated_at     timestamptz NOT NULL DEFAULT now(),
          UNIQUE (concept_id, order_no)
        )
        """
    )

    op.execute(
        """
        CREATE TABLE question_options (
          id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          question_id uuid NOT NULL REFERENCES questions(id),
          order_no    integer NOT NULL CHECK (order_no BETWEEN 1 AND 6),
          text_en     text NOT NULL CHECK (length(text_en) BETWEEN 1 AND 300),
          is_correct  boolean NOT NULL DEFAULT false,
          created_at  timestamptz NOT NULL DEFAULT now(),
          updated_at  timestamptz NOT NULL DEFAULT now(),
          UNIQUE (question_id, order_no)
        )
        """
    )
    # At most one correct option per question. "Exactly one" is a publish check
    # (app/domain/cms/service.py): a draft may be saved before its key is set.
    op.execute(
        "CREATE UNIQUE INDEX question_options_one_correct ON question_options (question_id) "
        "WHERE is_correct"
    )

    for table in TABLES:
        op.execute(
            f"CREATE TRIGGER {table}_set_updated_at BEFORE UPDATE ON {table} "
            "FOR EACH ROW EXECUTE FUNCTION app.set_updated_at()"
        )

    for table in TABLES:
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")
        op.execute(f"REVOKE ALL ON TABLE {table} FROM PUBLIC")
    op.execute(
        """
        DO $$
        DECLARE t text; grantee text;
        BEGIN
          FOREACH t IN ARRAY ARRAY['concept_videos','concept_key_points','questions',
                                   'question_options'] LOOP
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

    for table, role, privileges in GRANTS:
        op.execute(f"GRANT {privileges} ON TABLE {table} TO {role}")

    for name, table, body in POLICIES:
        op.execute(f"CREATE POLICY {name} ON {table} {body}")

    op.execute(CONCEPT_LOCK_FUNCTION_SQL)
    op.execute("REVOKE ALL ON FUNCTION app.concept_lock_after_approval() FROM PUBLIC")
    op.execute(
        "CREATE TRIGGER concepts_lock_after_approval BEFORE UPDATE ON concepts "
        "FOR EACH ROW EXECUTE FUNCTION app.concept_lock_after_approval()"
    )


def downgrade() -> None:
    op.execute(REQUIRE_MIGRATOR_SQL)
    op.execute("DROP TRIGGER IF EXISTS concepts_lock_after_approval ON concepts")
    op.execute("DROP FUNCTION IF EXISTS app.concept_lock_after_approval()")
    # Dropping the tables drops their policies, grants, triggers and indexes.
    for table in reversed(TABLES):
        op.execute(f"DROP TABLE IF EXISTS {table}")
    op.execute("ALTER TABLE concepts DROP COLUMN IF EXISTS summary_en")
    op.execute("ALTER TABLE concepts DROP COLUMN IF EXISTS title_en")
    op.execute("ALTER TABLE chapters DROP COLUMN IF EXISTS title_en")
