"""004 curriculum (reduced): subjects, chapters, concepts, chapter_concepts, concept_prerequisites.

Revision ID: 004_curriculum
Revises: 003_rls

Sources: Blueprint §10.6 SQL for chapters, concepts and chapter_concepts;
Blueprint §10.5 for subjects and concept_prerequisites (legend columns applied:
id, created_at, updated_at, status, created_by, updated_by); Manual §8.5
concepts_select / concepts_staff_update policies; Database Execution Plan
Step 6 (reduced: no translations, media or video tables).

Deferred, per the Database Execution Plan §3.A: subject_/chapter_/
concept_translations, media_assets, video_lessons, concept_key_points,
questions, question_translations. Consequence: chapters and concepts have no
human-readable title in this schema (titles live in the translation tables).
See docs/db/INITIAL_AUDIT.md S3.

Visibility
----------
* subjects, chapters, concepts, concept_prerequisites: published rows for a
  signed-in user (chapters and concepts also limited to global or own-org
  content), or any row for content staff.
* chapter_concepts has no status: a row is visible when both its chapter and
  its concept are visible. The policy reads chapters and concepts, whose RLS
  applies inside the policy, so unpublished content never leaks through the
  link table. The graph stays acyclic (chapters and concepts never read
  chapter_concepts).
* Writes: content staff only; a row may be set to 'published' only by a
  publisher (Manual §8.5, scenario 3). No DELETE except on chapter_concepts
  (re-ordering); content is archived, not deleted (Blueprint §10.1).

Cycle detection for concept_prerequisites stays in the service layer
(Blueprint §10.4).

Downgrade: DROPS ALL CURRICULUM TABLES AND THEIR DATA.
"""

from collections.abc import Sequence

from alembic import op

revision: str = "004_curriculum"
down_revision: str | None = "003_rls"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

API = "dinsii_api"
CONTENT_STATUS_CHECK = "status IN ('draft','in_review','approved','published','archived')"
SIGNED_IN = "(SELECT app.current_user_id()) IS NOT NULL"
CONTENT_STAFF = "(SELECT app.is_content_staff())"
PUBLISHER = "(SELECT app.is_publisher())"
STAFF_WRITE_CHECK = f"{CONTENT_STAFF} AND (status <> 'published' OR {PUBLISHER})"
# The ::uuid[] cast makes the parenthesised subquery an array-valued scalar
# subquery; without it PostgreSQL reads ANY ((SELECT ...)) as ANY(subquery) and
# fails with "operator does not exist: uuid = uuid[]".
ORG_VISIBLE = (
    "(organization_id IS NULL OR organization_id = ANY ((SELECT app.current_org_ids())::uuid[]))"
)

TABLES = ("subjects", "chapters", "concepts", "chapter_concepts", "concept_prerequisites")

POLICIES: list[tuple[str, str, str]] = [
    (
        "subjects_select",
        "subjects",
        f"FOR SELECT TO {API} USING ((status = 'published' AND {SIGNED_IN}) OR {CONTENT_STAFF})",
    ),
    (
        "chapters_select",
        "chapters",
        f"FOR SELECT TO {API} USING ((status = 'published' AND {SIGNED_IN} AND {ORG_VISIBLE}) "
        f"OR {CONTENT_STAFF})",
    ),
    (
        "concepts_select",
        "concepts",
        f"FOR SELECT TO {API} USING ((status = 'published' AND {SIGNED_IN} AND {ORG_VISIBLE}) "
        f"OR {CONTENT_STAFF})",
    ),
    (
        "chapter_concepts_select",
        "chapter_concepts",
        f"FOR SELECT TO {API} USING ("
        "EXISTS (SELECT 1 FROM public.chapters c WHERE c.id = chapter_concepts.chapter_id) "
        "AND EXISTS (SELECT 1 FROM public.concepts k WHERE k.id = chapter_concepts.concept_id))",
    ),
    (
        "concept_prerequisites_select",
        "concept_prerequisites",
        f"FOR SELECT TO {API} USING (("
        f"status = 'published' AND {SIGNED_IN} "
        "AND EXISTS (SELECT 1 FROM public.concepts k "
        "WHERE k.id = concept_prerequisites.concept_id) "
        "AND EXISTS (SELECT 1 FROM public.concepts r "
        "WHERE r.id = concept_prerequisites.requires_concept_id)"
        f") OR {CONTENT_STAFF})",
    ),
    (
        "chapter_concepts_staff_insert",
        "chapter_concepts",
        f"FOR INSERT TO {API} WITH CHECK ({CONTENT_STAFF})",
    ),
    (
        "chapter_concepts_staff_update",
        "chapter_concepts",
        f"FOR UPDATE TO {API} USING ({CONTENT_STAFF}) WITH CHECK ({CONTENT_STAFF})",
    ),
    (
        "chapter_concepts_staff_delete",
        "chapter_concepts",
        f"FOR DELETE TO {API} USING ({CONTENT_STAFF})",
    ),
]
for _table in ("subjects", "chapters", "concepts", "concept_prerequisites"):
    POLICIES.extend(
        [
            (
                f"{_table}_staff_insert",
                _table,
                f"FOR INSERT TO {API} WITH CHECK ({STAFF_WRITE_CHECK})",
            ),
            (
                f"{_table}_staff_update",
                _table,
                f"FOR UPDATE TO {API} USING ({CONTENT_STAFF}) WITH CHECK ({STAFF_WRITE_CHECK})",
            ),
        ]
    )

GRANTS: tuple[tuple[str, str], ...] = (
    ("subjects", "SELECT, INSERT, UPDATE"),
    ("chapters", "SELECT, INSERT, UPDATE"),
    ("concepts", "SELECT, INSERT, UPDATE"),
    ("chapter_concepts", "SELECT, INSERT, UPDATE, DELETE"),
    ("concept_prerequisites", "SELECT, INSERT, UPDATE"),
)


# Migrations run only as dinsii_migrator, which owns schema app and every object
# created here (migrations/env.py checks this too; this copy also covers SQL
# rendered with --sql and run by hand).
REQUIRE_MIGRATOR_SQL = """
DO $require_migrator$
BEGIN
    IF current_user <> 'dinsii_migrator' THEN
        RAISE EXCEPTION 'migration 004_curriculum must run as dinsii_migrator (current user %)',
            current_user USING ERRCODE = '42501';
    END IF;
END
$require_migrator$
"""


def upgrade() -> None:
    op.execute(REQUIRE_MIGRATOR_SQL)
    op.execute(
        f"""
        CREATE TABLE subjects (
          id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          code       text NOT NULL UNIQUE,
          name_en    text NOT NULL,
          icon       text,
          status     text NOT NULL DEFAULT 'draft' CHECK ({CONTENT_STATUS_CHECK}),
          created_by uuid,
          updated_by uuid,
          created_at timestamptz NOT NULL DEFAULT now(),
          updated_at timestamptz NOT NULL DEFAULT now()
        )
        """
    )

    # Blueprint §10.6: chapters are board-specific; concepts are reusable.
    op.execute(
        f"""
        CREATE TABLE chapters (
          id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          organization_id uuid REFERENCES organizations(id),
          board_id uuid NOT NULL REFERENCES boards(id),
          grade_id uuid NOT NULL REFERENCES grades(id),
          subject_id uuid NOT NULL REFERENCES subjects(id),
          order_no int NOT NULL CHECK (order_no > 0),
          status text NOT NULL DEFAULT 'draft' CHECK ({CONTENT_STATUS_CHECK}),
          created_by uuid, updated_by uuid,
          created_at timestamptz NOT NULL DEFAULT now(),
          updated_at timestamptz NOT NULL DEFAULT now(),
          UNIQUE (board_id, grade_id, subject_id, order_no)
        )
        """
    )
    # Blueprint §10.5: idx(subject_id, grade_id, order_no).
    op.execute(
        "CREATE INDEX chapters_subject_grade_order ON chapters (subject_id, grade_id, order_no)"
    )

    op.execute(
        f"""
        CREATE TABLE concepts (
          id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          organization_id uuid REFERENCES organizations(id),
          code text NOT NULL UNIQUE,
          difficulty smallint NOT NULL CHECK (difficulty BETWEEN 1 AND 5),
          est_minutes smallint NOT NULL CHECK (est_minutes BETWEEN 1 AND 120),
          status text NOT NULL DEFAULT 'draft' CHECK ({CONTENT_STATUS_CHECK}),
          current_revision_id uuid,
          created_by uuid, updated_by uuid,
          created_at timestamptz NOT NULL DEFAULT now(),
          updated_at timestamptz NOT NULL DEFAULT now()
        )
        """
    )

    op.execute(
        """
        CREATE TABLE chapter_concepts (
          chapter_id uuid NOT NULL REFERENCES chapters(id) ON DELETE CASCADE,
          concept_id uuid NOT NULL REFERENCES concepts(id),
          order_no   int  NOT NULL CHECK (order_no > 0),
          PRIMARY KEY (chapter_id, concept_id),
          UNIQUE (chapter_id, order_no)
        )
        """
    )
    op.execute("CREATE INDEX chapter_concepts_by_concept ON chapter_concepts (concept_id)")

    op.execute(
        f"""
        CREATE TABLE concept_prerequisites (
          id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          concept_id          uuid NOT NULL REFERENCES concepts(id),
          requires_concept_id uuid NOT NULL REFERENCES concepts(id),
          status              text NOT NULL DEFAULT 'draft' CHECK ({CONTENT_STATUS_CHECK}),
          created_by          uuid,
          updated_by          uuid,
          created_at          timestamptz NOT NULL DEFAULT now(),
          updated_at          timestamptz NOT NULL DEFAULT now(),
          CHECK (concept_id <> requires_concept_id),
          UNIQUE (concept_id, requires_concept_id)
        )
        """
    )

    for table in ("subjects", "chapters", "concepts", "concept_prerequisites"):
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
          FOREACH t IN ARRAY ARRAY['subjects','chapters','concepts','chapter_concepts',
                                   'concept_prerequisites'] LOOP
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

    for table, privileges in GRANTS:
        op.execute(f"GRANT {privileges} ON TABLE {table} TO {API}")

    for name, table, body in POLICIES:
        op.execute(f"CREATE POLICY {name} ON {table} {body}")


def downgrade() -> None:
    op.execute(REQUIRE_MIGRATOR_SQL)
    for table in reversed(TABLES):
        op.execute(f"DROP TABLE IF EXISTS {table}")
