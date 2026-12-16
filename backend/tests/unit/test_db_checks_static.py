"""Static guarantees for docs/db-checks.sql scoping (no database needed).

Checks that scan schema public are limited to Dinsii relations through a
``dinsii_rel`` CTE that each of them repeats. These tests keep every copy
identical, keep its explicit table list equal to what the migrations create,
and pin which checks are scoped. Live behaviour (unrelated objects ignored,
Dinsii objects never escaping) is in tests/integration/test_catalog_checks.py.
"""

from __future__ import annotations

import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
CHECKS = (ROOT / "docs" / "db-checks.sql").read_text(encoding="utf-8")
PREFLIGHT = (ROOT / "scripts" / "supabase_preflight_readonly.sql").read_text(encoding="utf-8")
MIGRATIONS = ROOT / "migrations" / "versions"
CREATE_TABLE = r"CREATE\s+(?:UNLOGGED\s+)?TABLE\s+(?:public\.)?([a-z_]+)\s*\("

SCOPED_CHECKS = {
    "tables_without_forced_rls",
    "tables_without_policies",
    "supabase_api_roles_hold_table_rights",
    "column_grants_to_api_roles_or_public",
    "partitions_with_direct_grants",
    "application_objects_not_owned_by_migrator",
    "security_definer_functions",
    "profiles_not_anchored",
}
INFO_BLOCKS = {"unrelated_public_objects"}
DINSII_ROLES = "('dinsii_migrator', 'dinsii_api', 'dinsii_system')"


def _blocks() -> dict[str, tuple[str, str]]:
    text = CHECKS.split("\n-- Deferred until migration 005", 1)[0]
    parts = re.split(r"^-- (check|info): (\S+)\s*$", text, flags=re.MULTILINE)
    return {parts[i + 1]: (parts[i], parts[i + 2]) for i in range(1, len(parts), 3)}


def _cte(body: str) -> str | None:
    match = re.search(r"^WITH dinsii_rel AS \(\n.*?^\)$", body, flags=re.MULTILINE | re.DOTALL)
    return match.group(0) if match else None


def _names(sql_list: str) -> list[str]:
    return re.findall(r"'([a-z_]+)'", sql_list)


def _cte_table_list(cte: str) -> list[str]:
    match = re.search(r"root\.relname IN \((.*?)\)\)", cte, flags=re.DOTALL)
    assert match is not None
    return _names(match.group(1))


def _migration_tables() -> set[str]:
    names: set[str] = set()
    for path in MIGRATIONS.glob("*.py"):
        text = path.read_text(encoding="utf-8")
        names.update(re.findall(CREATE_TABLE, text))
    return names


def test_block_counts() -> None:
    blocks = _blocks()
    assert sum(1 for kind, _ in blocks.values() if kind == "check") == 33
    assert {name for name, (kind, _) in blocks.items() if kind == "info"} == INFO_BLOCKS


def test_exactly_the_eight_public_scans_and_the_info_block_are_scoped() -> None:
    scoped = {name for name, (_, body) in _blocks().items() if _cte(body)}
    assert scoped == SCOPED_CHECKS | INFO_BLOCKS


def test_every_copy_of_dinsii_rel_is_identical() -> None:
    copies = {_cte(body) for _, body in _blocks().values()} - {None}
    assert len(copies) == 1


def test_dinsii_rel_is_owner_or_list_never_only_one() -> None:
    cte = next(c for _, body in _blocks().values() if (c := _cte(body)))
    assert f"pg_get_userbyid(c.relowner) IN {DINSII_ROLES}" in cte
    assert re.search(r"\n\s+OR root\.relname IN \(", cte), "owner OR list, not AND"
    assert "pg_partition_root" in cte and "indrelid" in cte and "deptype IN ('a', 'i')" in cte


def test_dinsii_table_list_matches_the_migrations_and_the_preflight() -> None:
    cte = next(c for _, body in _blocks().values() if (c := _cte(body)))
    listed = _cte_table_list(cte)
    assert len(listed) == len(set(listed))
    assert set(listed) == _migration_tables() | {"alembic_version"}
    preflight_21 = re.search(r"c\.relname IN \((.*?)\)\),", PREFLIGHT, flags=re.DOTALL)
    assert preflight_21 is not None
    assert set(_names(preflight_21.group(1))) == set(listed)


def test_scoped_checks_no_longer_scan_all_of_public() -> None:
    for name in SCOPED_CHECKS - {"security_definer_functions"}:
        body = _blocks()[name][1]
        after_cte = body.split("\n)\n", 1)[1]
        assert "c.oid IN (SELECT oid FROM dinsii_rel)" in after_cte, name
        assert "nspname = 'public'" not in after_cte, name


def test_security_definer_check_covers_app_owned_and_trigger_functions() -> None:
    body = _blocks()["security_definer_functions"][1]
    assert "n.nspname = 'app'" in body
    assert f"pg_get_userbyid(p.proowner) IN {DINSII_ROLES}" in body
    assert "SELECT t.tgfoid FROM pg_trigger t" in body


def test_runtime_ownership_check_reads_every_owned_object_of_this_database() -> None:
    body = " ".join(_blocks()["runtime_roles_own_objects"][1].split())
    assert "FROM pg_shdepend d" in body and "d.deptype = 'o'" in body
    assert "rolname IN ('dinsii_api', 'dinsii_system')" in body
    assert "d.dbid IN (0, (SELECT oid FROM pg_database WHERE datname = current_database()))" in body
    # Not limited to one schema or one kind of object.
    assert "nspname" not in body and "relnamespace" not in body and "prosecdef" not in body


def test_role_attribute_check_covers_every_unsafe_attribute() -> None:
    body = _blocks()["dinsii_roles_missing_or_privileged"][1]
    for column in (
        "rolsuper", "rolbypassrls", "rolcreatedb", "rolcreaterole", "rolreplication", "rolinherit",
    ):  # fmt: skip
        assert body.count(f"r.{column}") == 2, column  # named in the output and filtered on


def test_api_system_membership_check_rejects_inherit_admin_and_missing_set() -> None:
    body = _blocks()["api_system_membership_not_set_only"][1]
    assert "(m.inherit_option OR NOT m.set_option OR m.admin_option)" in body
    assert "WHERE NOT EXISTS" in body  # a missing membership is a finding too


def test_membership_check_mirrors_the_bootstrap_rules() -> None:
    body = " ".join(_blocks()["unexpected_dinsii_role_memberships"][1].split())
    bootstrap = (ROOT / "scripts" / "db_bootstrap.sql").read_text(encoding="utf-8")
    # Both directions, except the one required membership.
    assert "(m.member IN (SELECT oid FROM dinsii) OR m.roleid IN (SELECT oid FROM dinsii))" in body
    assert "NOT (m.roleid = 'dinsii_system'::regrole AND m.member = 'dinsii_api'::regrole)" in body
    # The administrator exception, and its indirect use, as in the bootstrap.
    assert "(p.rolcreaterole OR p.rolsuper) AS administrator" in body
    assert "(p.rolcreaterole OR p.rolsuper) AS administrator" in bootstrap
    for clause in ("pg_has_role(u.oid, y.oid, 'SET')", "pg_has_role(y.oid, m.member, 'USAGE')"):
        assert clause in body
    assert "pg_has_role(p.oid, y.oid, 'SET')" in bootstrap
    assert "pg_has_role(y.oid, r.holder_oid, 'USAGE')" in bootstrap


def test_info_block_is_the_complement_of_the_scope() -> None:
    body = _blocks()["unrelated_public_objects"][1]
    assert "c.oid NOT IN (SELECT oid FROM dinsii_rel)" in body
    assert f"pg_get_userbyid(p.proowner) NOT IN {DINSII_ROLES}" in body
    assert "INFORMATIONAL, NOT A CHECK" in body


def _code(text: str) -> list[str]:
    return [line for line in text.splitlines() if line.strip() and not line.startswith("--")]


def test_file_pins_name_resolution_in_a_read_only_transaction() -> None:
    head = re.split(r"^-- (?:check|info): ", CHECKS, maxsplit=1, flags=re.MULTILINE)[0]
    # The rest of the "-- Deferred" marker line is comment, not code.
    tail = CHECKS.split("\n-- Deferred until migration 005", 1)[1].split("\n", 1)[1]
    # Exactly these statements before the first block, pg_temp last.
    assert _code(head) == [
        "BEGIN TRANSACTION READ ONLY;",
        "SET LOCAL search_path = pg_catalog, pg_temp;",
    ]
    # And nothing after the last block but the ROLLBACK that ends the transaction.
    assert _code(tail) == ["ROLLBACK;"]
    # The header must not invite an administrator to run it.
    assert "Run it as dinsii_migrator, and only as dinsii_migrator" in head
    assert "Do not run it as postgres or another administrator" in head
    assert "migrator or an administrator" not in head


def test_every_block_is_a_single_read_only_query() -> None:
    writes = re.compile(
        r"\b(INSERT|UPDATE|DELETE|MERGE|TRUNCATE|CREATE|ALTER|DROP|GRANT|REVOKE|COPY|"
        r"SET|RESET|BEGIN|COMMIT|ROLLBACK|CALL|DO|SECURITY|VACUUM|ANALYZE|LOCK)\b"
    )
    for name, (_, body) in _blocks().items():
        # String literals may mention these words (for example 'SET only'); code may not.
        code = re.sub(r"'[^']*'", "''", "\n".join(_code(body)))
        assert code.startswith(("SELECT", "WITH")), name
        assert code.count(";") == 1 and code.endswith(";"), name
        assert not writes.search(code), name


# The CTE names the blocks read FROM; nothing else may be unqualified.
LOCAL_NAMES = {"dinsii_rel", "dinsii", "membership"}


def test_application_names_are_schema_qualified() -> None:
    """The pin leaves only pg_catalog on the path, so every other name must be qualified."""
    for name, (_, body) in _blocks().items():
        code = re.sub(r"'[^']*'", "''", "\n".join(_code(body)))
        for relation in re.findall(r"\b(?:FROM|JOIN)\s+([a-z_][a-z_.]*)", code):
            qualified = "." in relation or relation.startswith("pg_")
            assert qualified or relation in LOCAL_NAMES, (name, relation)


# --- Migration 007 (design revision 3, T14) -----------------------------------------

LEARNING_TABLES = ("quiz_attempts", "quiz_attempt_answers")
LEARNING_CHECKS = {
    "learning_tables_rls_not_forced",
    "learning_relations_writable_by_api",
    "quiz_attempt_guards_missing",
}


def test_007_checks_exist_and_are_not_scoped_by_the_cte() -> None:
    blocks = _blocks()
    assert LEARNING_CHECKS <= {name for name, (kind, _) in blocks.items() if kind == "check"}
    assert not LEARNING_CHECKS & SCOPED_CHECKS  # they name their relations directly


def test_007_rls_check_requires_both_tables_enabled_and_forced() -> None:
    body = _blocks()["learning_tables_rls_not_forced"][1]
    for table in LEARNING_TABLES:
        assert f"('{table}')" in body, table
    assert "c.oid IS NULL OR NOT (c.relrowsecurity AND c.relforcerowsecurity)" in body


def test_007_write_check_covers_tables_view_and_columns() -> None:
    body = _blocks()["learning_relations_writable_by_api"][1]
    for relation in (*LEARNING_TABLES, "learner_concept_progress"):
        assert body.count(f"to_regclass('public.{relation}')") == 2, relation  # table and column
    assert body.count("a.grantee = 'dinsii_api'::regrole") == 2
    assert body.count("a.privilege_type <> 'SELECT'") == 2
    assert "aclexplode(att.attacl)" in body


def test_007_guard_check_names_the_triggers_and_the_deferred_foreign_key() -> None:
    body = _blocks()["quiz_attempt_guards_missing"][1]
    for row in (
        "('quiz_attempt_answers', 'quiz_attempt_answers_grade', 'app.grade_answer()', false)",
        "('quiz_attempts', 'quiz_attempts_check_totals', 'app.check_attempt_totals()', true)",
        "('quiz_attempt_answers', 'quiz_attempt_answers_check_totals',\n"
        "              'app.check_attempt_totals()', true)",
    ):
        assert row in body, row
    assert "t.tgenabled = 'O'" in body
    assert "c.conname = 'quiz_attempt_answers_attempt_fkey'" in body
    assert "c.condeferrable AND c.condeferred AND c.convalidated" in body
    # A1: the grading policy and trigger must compare the flag with the transaction ID.
    assert "p.polname = 'question_options_answer_key_grading'" in body
    assert "f.oid = to_regprocedure('app.grade_answer()')" in body
    assert body.count("'pg_current_xact_id_if_assigned()') > 0") == 2
    assert body.count("'app.grading') > 0") == 2
    # It reads the catalog only: FORCE RLS shows the migrator no attempt rows.
    assert "FROM public." not in body


def test_supabase_role_check_covers_views() -> None:
    """learner_concept_progress (007) is a view: grants on it must be findings too."""
    body = _blocks()["supabase_api_roles_hold_table_rights"][1]
    assert "c.relkind IN ('r', 'p', 'v', 'm')" in body
    assert "c.relkind IN ('r', 'p')\n" not in body


def test_007_tables_join_the_append_only_and_index_checks() -> None:
    blocks = _blocks()
    writable = blocks["append_only_tables_writable"][1]
    triggers = blocks["append_only_triggers_missing"][1]
    for table in LEARNING_TABLES:
        assert f"'{table}'" in writable, table
        for suffix in ("append_only", "no_truncate"):
            assert f"('{table}', '{table}_{suffix}')" in triggers, (table, suffix)
    assert "('quiz_attempts_student_concept')" in blocks["required_indexes_missing"][1]
