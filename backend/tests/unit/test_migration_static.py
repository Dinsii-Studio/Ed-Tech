"""Static checks on the Alembic chain and the SQL it emits (no database needed).

These complement the catalog checks in docs/db-checks.sql, which need a live
database (tests/integration/test_catalog_checks.py).
"""

from __future__ import annotations

import ast
import io
import re
from contextlib import redirect_stdout
from pathlib import Path

import pytest
from alembic import command
from alembic.config import Config
from alembic.script import ScriptDirectory

ROOT = Path(__file__).resolve().parents[2]
EXPECTED_CHAIN = [
    "000_baseline",
    "001_identity",
    "002_platform",
    "003_rls",
    "004_curriculum",
    "005_lesson_content",
    "006_people_admin",
    "007_learning",
    "008_consent_revocation",
    "009_student_binding",
]
# DELETE is granted to dinsii_api only for re-ordering (chapter_concepts) and for
# editing the parts of a draft lesson (005); content itself is archived.
API_DELETE_TABLES = {"chapter_concepts", "concept_key_points", "question_options"}
MIGRATION_FILES = sorted((ROOT / "migrations" / "versions").glob("*.py"))


def _config() -> Config:
    return Config(str(ROOT / "alembic.ini"))


@pytest.fixture(scope="module")
def upgrade_sql() -> str:
    buffer = io.StringIO()
    with redirect_stdout(buffer):
        command.upgrade(_config(), "head", sql=True)
    return buffer.getvalue()


@pytest.fixture(scope="module")
def downgrade_sql() -> str:
    buffer = io.StringIO()
    with redirect_stdout(buffer):
        command.downgrade(_config(), "head:base", sql=True)
    return buffer.getvalue()


def test_history_is_linear_with_one_head() -> None:
    script = ScriptDirectory.from_config(_config())
    assert script.get_heads() == ["009_student_binding"]
    chain = [rev.revision for rev in reversed(list(script.walk_revisions("base", "heads")))]
    assert chain == EXPECTED_CHAIN


def test_version_table_is_always_public_alembic_version(
    upgrade_sql: str, downgrade_sql: str
) -> None:
    # env.py passes alembic.ini's version_table_schema to configure(), so the
    # version table never depends on the search_path.
    assert _config().get_main_option("version_table_schema") == "public"
    assert "CREATE TABLE public.alembic_version (" in upgrade_sql
    for sql in (upgrade_sql, downgrade_sql):
        mentions = re.findall(r"(?<![\w.])(?:\w+\.)?alembic_version\b(?!_pkc)", sql)
        assert mentions, "no version-table statements rendered"
        assert set(mentions) == {"public.alembic_version"}


def test_every_revision_has_a_real_downgrade() -> None:
    for path in MIGRATION_FILES:
        source = path.read_text(encoding="utf-8")
        body = source.split("def downgrade() -> None:", 1)[1]
        assert "op.execute" in body, f"{path.name} has an empty downgrade()"


def _created_tables(sql: str) -> set[str]:
    # A real definition is followed by "(" (the partition helper's dynamic
    # "CREATE TABLE ... public.%I PARTITION OF" is checked separately).
    pattern = re.compile(r"CREATE (?:UNLOGGED )?TABLE (\w+)\s*\(", re.IGNORECASE)
    return {name for name in pattern.findall(sql) if name != "alembic_version"}


def test_every_created_table_has_rls_enabled_and_forced(upgrade_sql: str) -> None:
    tables = _created_tables(upgrade_sql)
    assert len(tables) == 29
    for table in tables:
        assert f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY" in upgrade_sql, table
        assert f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY" in upgrade_sql, table


def test_partitions_get_rls_through_the_helper(upgrade_sql: str) -> None:
    assert "ALTER TABLE public.%I FORCE ROW LEVEL SECURITY" in upgrade_sql
    assert upgrade_sql.count("SELECT app.create_activity_log_partition(DATE ") == 7


def test_no_security_definer_and_no_rights_for_supabase_api_roles(upgrade_sql: str) -> None:
    lowered = upgrade_sql.lower()
    assert "security definer" not in lowered
    assert "bypassrls" not in lowered
    assert not re.search(r"grant [^;]* to (public|anon|authenticated|service_role)\b", lowered)


def test_policies_target_restricted_roles_only(upgrade_sql: str) -> None:
    policies = re.findall(r"CREATE POLICY \w+ ON \w+ [^;]*?\bTO (\w+)", upgrade_sql)
    assert policies, "no policies found"
    assert set(policies) <= {"dinsii_api", "dinsii_system"}


def test_helper_calls_in_policies_are_wrapped_in_select(upgrade_sql: str) -> None:
    for statement in re.findall(r"CREATE POLICY [^;]+;", upgrade_sql):
        unwrapped = re.findall(r"(?<!SELECT )app\.\w+\(", statement)
        assert not unwrapped, statement


def test_any_over_a_helper_subquery_is_cast_to_an_array(upgrade_sql: str) -> None:
    """'= ANY ((SELECT f()))' is ANY(subquery) and fails with uuid = uuid[] on PostgreSQL."""
    uncast = re.findall(r"ANY \(\(SELECT app\.\w+\(\)\)\)", upgrade_sql)
    assert not uncast, uncast
    assert "ANY ((SELECT app.current_org_ids())::uuid[])" in upgrade_sql


def test_api_role_cannot_delete_or_truncate_application_tables(upgrade_sql: str) -> None:
    for grant in re.findall(r"GRANT ([^;]*?) ON TABLE (\w+) TO dinsii_api", upgrade_sql):
        privileges, table = grant
        assert "TRUNCATE" not in privileges.upper()
        if "DELETE" in privileges.upper():
            assert table in API_DELETE_TABLES, table


def test_append_only_tables_have_triggers_and_no_update_grants(upgrade_sql: str) -> None:
    assert (
        "CREATE TRIGGER audit_log_append_only BEFORE UPDATE OR DELETE ON audit_log" in upgrade_sql
    )
    assert "CREATE TRIGGER audit_log_no_truncate BEFORE TRUNCATE ON audit_log" in upgrade_sql
    assert "CREATE TRIGGER activity_log_append_only BEFORE UPDATE OR DELETE ON activity_log" in (
        upgrade_sql
    )
    for table in ("audit_log", "activity_log"):
        grants = re.findall(rf"GRANT ([^;]*?) ON TABLE {table} TO", upgrade_sql)
        assert all("UPDATE" not in g and "DELETE" not in g for g in grants), grants


def test_downgrade_removes_every_table(downgrade_sql: str, upgrade_sql: str) -> None:
    for table in _created_tables(upgrade_sql):
        if table.startswith("activity_log_"):
            continue  # partitions go with the partitioned parent
        assert re.search(rf"DROP TABLE IF EXISTS {table}\b", downgrade_sql), table


def test_no_create_all_anywhere_in_the_application() -> None:
    for path in [*(ROOT / "app").rglob("*.py"), *(ROOT / "migrations").rglob("*.py")]:
        tree = ast.parse(path.read_text(encoding="utf-8"))
        uses = [
            node
            for node in ast.walk(tree)
            if isinstance(node, ast.Attribute) and node.attr == "create_all"
        ]
        assert not uses, path


def test_secret_keys_are_not_imported_by_db_or_domain_code() -> None:
    """Manual R-1: nothing under app/db or app/domain reads the Supabase secret key."""
    for folder in ("db", "domain"):
        for path in (ROOT / "app" / folder).rglob("*.py"):
            text = path.read_text(encoding="utf-8")
            assert "service_role_key" not in text, path
            assert "SECRET_KEY" not in text, path


def test_answer_key_is_never_readable_by_the_api_role(upgrade_sql: str) -> None:
    """005: learners and staff share dinsii_api, so is_correct is hidden by privileges."""
    api_grants = re.findall(r"GRANT ([^;]*?) ON TABLE question_options TO dinsii_api;", upgrade_sql)
    selects = [g for g in api_grants if g.startswith("SELECT")]
    assert selects == ["SELECT (id, question_id, order_no, text_en, created_at, updated_at)"]
    assert all("is_correct" not in g for g in selects)
    # No table-level SELECT (which would include every column) on question_options.
    assert "GRANT SELECT ON TABLE question_options" not in upgrade_sql
    assert not re.search(r"GRANT SELECT, [^;]* ON TABLE question_options", upgrade_sql)
    # Staff read it only through dinsii_system, behind a staff-only policy.
    assert (
        "GRANT SELECT (id, question_id, is_correct) ON TABLE question_options TO dinsii_system;"
        in upgrade_sql
    )
    policy = re.search(
        r"CREATE POLICY question_options_answer_key_staff ON question_options [^;]+;", upgrade_sql
    )
    assert policy is not None
    assert "FOR SELECT TO dinsii_system" in policy.group(0)
    assert "r.user_id = (SELECT app.current_user_id())" in policy.group(0)
    assert "'content_editor','content_publisher','super_admin'" in policy.group(0)
    # dinsii_system gets nothing else on the lesson tables, except the one
    # column grant on questions that grading needs (007).
    for table in ("concept_videos", "concept_key_points"):
        assert not re.search(rf"ON TABLE {table} TO dinsii_system", upgrade_sql), table
    assert re.findall(r"GRANT [^;]* ON TABLE questions TO dinsii_system;", upgrade_sql) == [
        "GRANT SELECT (id, concept_id, status) ON TABLE questions TO dinsii_system;"
    ]


def test_one_correct_option_per_question_is_a_partial_unique_index(upgrade_sql: str) -> None:
    assert (
        "CREATE UNIQUE INDEX question_options_one_correct ON question_options (question_id) "
        "WHERE is_correct"
    ) in upgrade_sql


def test_lesson_learner_reads_need_a_published_concept(upgrade_sql: str) -> None:
    for table in ("concept_videos", "concept_key_points", "questions"):
        policy = re.search(rf"CREATE POLICY {table}_select ON {table} [^;]+;", upgrade_sql)
        assert policy is not None, table
        body = policy.group(0)
        assert f"k.id = {table}.concept_id AND k.status = 'published'" in body, table
        assert body.endswith("OR (SELECT app.is_content_staff()));"), table
    options = re.search(r"CREATE POLICY question_options_select ON [^;]+;", upgrade_sql)
    assert options is not None
    assert "q.status = 'published' AND k.status = 'published'" in options.group(0)


def test_lesson_writes_are_locked_after_approval_unless_publisher(upgrade_sql: str) -> None:
    lock = "k.status NOT IN ('approved','published')) OR (SELECT app.is_publisher()))"
    for table in ("concept_videos", "concept_key_points", "questions", "question_options"):
        writes = re.findall(
            rf"CREATE POLICY {table}_staff_(?:insert|update|delete) ON {table} [^;]+;",
            upgrade_sql,
        )
        expected = 3 if table in API_DELETE_TABLES else 2
        assert len(writes) == expected, table
        for statement in writes:
            assert "(SELECT app.is_content_staff())" in statement, statement
            assert statement.count(lock) == statement.count("CHECK (") + statement.count(
                "USING ("
            ), statement
    # The concept row itself: a trigger on the OLD row, not a restrictive policy
    # (which would also hide the row from SELECT ... FOR UPDATE).
    assert "CREATE TRIGGER concepts_lock_after_approval BEFORE UPDATE ON concepts" in upgrade_sql
    assert "IF OLD.status IN ('approved','published') THEN" in upgrade_sql
    assert "AS RESTRICTIVE FOR UPDATE TO dinsii_api" not in upgrade_sql


def test_lesson_downgrade_removes_columns_trigger_and_function(downgrade_sql: str) -> None:
    for statement in (
        "DROP TRIGGER IF EXISTS concepts_lock_after_approval ON concepts",
        "DROP FUNCTION IF EXISTS app.concept_lock_after_approval()",
        "ALTER TABLE concepts DROP COLUMN IF EXISTS summary_en",
        "ALTER TABLE concepts DROP COLUMN IF EXISTS title_en",
        "ALTER TABLE chapters DROP COLUMN IF EXISTS title_en",
    ):
        assert statement in downgrade_sql, statement


def test_profiles_update_is_column_level_and_deletion_is_one_way(upgrade_sql: str) -> None:
    grants = re.findall(r"GRANT [^;]* ON TABLE profiles TO \w+;", upgrade_sql)
    assert sorted(grants) == sorted(
        [
            "GRANT SELECT ON TABLE profiles TO dinsii_api;",
            "GRANT SELECT, INSERT ON TABLE profiles TO dinsii_system;",
            "GRANT UPDATE (status, full_name, email, mobile, whatsapp_opt_in) "
            "ON TABLE profiles TO dinsii_system;",
        ]
    )
    assert (
        "CREATE POLICY profiles_system_deletion_own_only ON profiles AS RESTRICTIVE FOR UPDATE "
        "TO dinsii_system USING (status <> 'deleted') "
        "WITH CHECK (status <> 'deleted' OR id = (SELECT app.current_user_id()));"
    ) in upgrade_sql
