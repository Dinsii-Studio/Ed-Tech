"""Static guarantees for the bootstrap, migration 000, the SCRAM helper and the
read-only Supabase preflight (no database needed).

Live behaviour is covered by tests/integration/test_bootstrap.py, which runs the
bootstrap as a non-superuser exactly as on Supabase.
"""

from __future__ import annotations

import ast
import importlib.util
import io
import re
import sys
from pathlib import Path
from typing import Any

import pytest

ROOT = Path(__file__).resolve().parents[2]
BOOTSTRAP = (ROOT / "scripts" / "db_bootstrap.sql").read_text(encoding="utf-8")
PREFLIGHT = (ROOT / "scripts" / "supabase_preflight_readonly.sql").read_text(encoding="utf-8")
VERIFIER_PATTERN = re.compile(
    r"^SCRAM-SHA-256\$[0-9]+:[A-Za-z0-9+/]+={0,2}\$[A-Za-z0-9+/]+={0,2}:[A-Za-z0-9+/]+={0,2}$"
)


def _load_scram() -> Any:
    spec = importlib.util.spec_from_file_location(
        "scram_verifier_static", ROOT / "scripts" / "scram_verifier.py"
    )
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


scram = _load_scram()


def _sql_without_comments(text: str) -> str:
    return "\n".join(line.split("--", 1)[0] for line in text.splitlines())


BOOTSTRAP_SQL = _sql_without_comments(BOOTSTRAP)


# --- Bootstrap -----------------------------------------------------------------


def test_bootstrap_never_grants_create_on_the_database() -> None:
    assert not re.search(r"GRANT\s+CREATE\s+ON\s+DATABASE", BOOTSTRAP_SQL, re.IGNORECASE)


def test_bootstrap_never_alters_role_attributes() -> None:
    """A non-superuser administrator cannot run ALTER ROLE ... [NO]SUPERUSER etc."""
    attributes = r"(NO)?(SUPERUSER|BYPASSRLS|CREATEDB|CREATEROLE|REPLICATION|LOGIN|INHERIT)\b"
    for statement in re.findall(r"ALTER\s+ROLE\s+[^;]+;", BOOTSTRAP_SQL, re.IGNORECASE):
        assert re.search(r"\bSET\s+\w+\s*=", statement), statement
        assert not re.search(attributes, statement.split(" SET ", 1)[0]), statement


def test_bootstrap_never_grants_anything_on_supabase_auth() -> None:
    assert not re.search(r"GRANT\s+[^;]*\bON\s+(SCHEMA\s+)?auth\b", BOOTSTRAP_SQL, re.I)
    assert not re.search(r"GRANT\s+[^;]*\bON\s+(TABLE\s+)?auth\.users", BOOTSTRAP_SQL, re.I)


def test_bootstrap_never_echoes_credentials() -> None:
    # psql variables appear only in SET LOCAL statements, which print nothing back.
    uses = re.findall(r"^.*:'\w+'.*$", BOOTSTRAP_SQL, re.MULTILINE)
    assert len(uses) == 2
    assert all(line.strip().startswith("SET LOCAL dinsii_bootstrap.") for line in uses)
    assert not re.search(r"\bSELECT\s+set_config", BOOTSTRAP_SQL, re.IGNORECASE)
    assert not re.search(r"RAISE\s+\w+\s+'[^']*%", BOOTSTRAP_SQL.split("$roles$")[1])
    # Plaintext password variables are gone.
    assert "migrator_pw" not in BOOTSTRAP and "api_pw" not in BOOTSTRAP


def test_bootstrap_is_one_transaction() -> None:
    assert len(re.findall(r"^BEGIN;", BOOTSTRAP_SQL, re.MULTILINE)) == 1
    assert len(re.findall(r"^COMMIT;", BOOTSTRAP_SQL, re.MULTILINE)) == 1
    before, _, rest = BOOTSTRAP_SQL.partition("\nBEGIN;")
    body, _, after = rest.partition("\nCOMMIT;")
    # Outside the transaction: only psql meta-commands.
    for outside in (before, after):
        for line in outside.splitlines():
            assert not line.strip() or line.strip().startswith("\\"), line
    # The assertion block is the last thing before COMMIT.
    assert body.rstrip().endswith("$assert$;")


def test_bootstrap_creates_no_security_definer_and_no_bypass() -> None:
    assert "SECURITY DEFINER" not in BOOTSTRAP_SQL.upper()
    safe = (
        "NOSUPERUSER", "NOCREATEDB", "NOCREATEROLE", "NOREPLICATION", "NOBYPASSRLS", "NOINHERIT",
    )  # fmt: skip
    login = {"dinsii_migrator": "LOGIN", "dinsii_api": "LOGIN", "dinsii_system": "NOLOGIN"}
    found = set()
    for match in re.finditer(r"CREATE ROLE (dinsii_\w+)([^;]*?)(PASSWORD|;)", BOOTSTRAP_SQL):
        found.add(match.group(1))
        clause = re.sub(r"['\s]+", " ", match.group(2))
        tokens = set(clause.split())
        assert set(safe) <= tokens, (match.group(1), clause)
        unsafe = {t for t in tokens if t in {s[2:] for s in safe}}
        assert not unsafe, (match.group(1), unsafe)
        assert tokens & {"LOGIN", "NOLOGIN"} == {login[match.group(1)]}, (match.group(1), clause)
    assert found == set(login)


def _transaction_statements() -> list[str]:
    body = BOOTSTRAP_SQL.partition("\nBEGIN;")[2]
    return [" ".join(s.split()) for s in body.split(";") if s.strip()]


def test_bootstrap_pins_name_resolution_before_anything_else() -> None:
    """dinsii_migrator can create in public; nothing there may resolve for the admin."""
    assert _transaction_statements()[:2] == [
        "SET LOCAL search_path = pg_catalog, pg_temp",
        "SET LOCAL createrole_self_grant = ''",
    ]
    # Set once, never widened later in the run.
    assert len(re.findall(r"search_path", BOOTSTRAP_SQL)) == 1
    assert len(re.findall(r"createrole_self_grant", BOOTSTRAP_SQL)) == 1


def test_role_memberships_are_granted_only_where_intended() -> None:
    grants = [
        " ".join(g.split()) for g in re.findall(r"GRANT\s+dinsii_\w+\s+TO\b[^;]*;", BOOTSTRAP_SQL)
    ]
    assert sorted(grants) == [
        "GRANT dinsii_migrator TO CURRENT_USER WITH INHERIT FALSE, SET TRUE;",
        "GRANT dinsii_system TO dinsii_api WITH INHERIT FALSE, SET TRUE;",
    ]
    # dinsii_api -> dinsii_system only when no membership exists: a GRANT on an
    # existing one would rewrite its options instead of letting the assertions judge.
    membership = BOOTSTRAP_SQL.split("$membership$")[1]
    assert "IF NOT EXISTS" in membership and "GRANT dinsii_system TO dinsii_api" in membership
    assert re.search(
        r"m\.roleid = 'dinsii_system'::regrole\s+AND m\.member = 'dinsii_api'", membership
    )
    # The administrator's temporary SET on dinsii_migrator is given back in the same block.
    app_schema = BOOTSTRAP_SQL.split("$app_schema$")[1]
    assert "GRANT dinsii_migrator TO CURRENT_USER" in app_schema
    assert "REVOKE dinsii_migrator FROM CURRENT_USER" in app_schema


def test_assertions_cover_every_attribute_and_both_membership_directions() -> None:
    block = BOOTSTRAP_SQL.split("$assert$")[1]
    for column in (
        "rolsuper", "rolbypassrls", "rolcreatedb", "rolcreaterole", "rolreplication",
        "rolinherit", "rolcanlogin",
    ):  # fmt: skip
        assert f"p.{column}" in block, column
    for option in ("m.set_option", "m.inherit_option", "m.admin_option"):
        assert option in block, option
    # Inbound and outbound, every row of pg_auth_members.
    assert "WHERE (m.member = ANY (dinsii_roles) OR m.roleid = ANY (dinsii_roles))" in block
    assert "NOT m.set_option OR m.inherit_option OR m.admin_option" in block
    # The only exception: ADMIN alone, held by a role administrator.
    assert "NOT (r.admin_option AND r.administrator)" in block
    assert "(p.rolcreaterole OR p.rolsuper) AS administrator" in block
    # ...and only if no non-administrator can use that ADMIN OPTION indirectly.
    head, _, _ = block.partition("can use the ADMIN OPTION")
    usable = " ".join(head.rsplit("FOR usable_by IN", 1)[1].split())
    assert "AND NOT (p.rolcreaterole OR p.rolsuper)" in usable
    assert "pg_has_role(p.oid, y.oid, 'SET')" in usable
    assert "pg_has_role(y.oid, r.holder_oid, 'USAGE')" in usable
    # pg_has_role is true for every superuser, so it never decides direct
    # memberships (pg_auth_members is read for those); it appears only in the
    # query above, where superusers are excluded explicitly.
    assert block.count("pg_has_role") == 2


def test_anchor_system_policy_is_insert_only_and_own_id_only() -> None:
    policy = re.search(
        r"CREATE POLICY auth_users_system_insert_own[^;]+;", BOOTSTRAP_SQL, re.DOTALL
    )
    assert policy is not None
    text = " ".join(policy.group(0).split())
    assert "FOR INSERT TO dinsii_system" in text
    assert "WITH CHECK (id = nullif(current_setting('app.user_id', true), '')::uuid)" in text
    grants = re.findall(r"GRANT [^;]+ON TABLE identity_anchor\.auth_users[^;]*;", BOOTSTRAP_SQL)
    assert sorted(grants) == sorted(
        [
            "GRANT REFERENCES ON TABLE identity_anchor.auth_users TO dinsii_migrator;",
            "GRANT INSERT (id) ON TABLE identity_anchor.auth_users TO dinsii_system;",
        ]
    )


# --- Migration 000 --------------------------------------------------------------


def _code_without_docstrings(path: Path) -> str:
    tree = ast.parse(path.read_text(encoding="utf-8"))
    body = tree.body
    if body and isinstance(body[0], ast.Expr) and isinstance(body[0].value, ast.Constant):
        body = body[1:]
    return "\n".join(ast.unparse(node) for node in body)


def test_baseline_never_creates_a_schema() -> None:
    code = _code_without_docstrings(ROOT / "migrations" / "versions" / "000_baseline.py")
    assert not re.search(r"CREATE\s+SCHEMA", code, re.IGNORECASE)
    assert "schema app does not exist" in code
    assert "must be owned by dinsii_migrator" in code


def test_identity_migration_references_the_anchor_not_auth() -> None:
    code = _code_without_docstrings(ROOT / "migrations" / "versions" / "001_identity.py")
    assert "REFERENCES identity_anchor.auth_users(id) ON DELETE RESTRICT" in code
    assert not re.search(r"REFERENCES\s+auth\.users", code)


# --- SCRAM helper -------------------------------------------------------------------


def test_verifier_format_matches_what_the_bootstrap_accepts() -> None:
    verifier = scram.scram_sha256_verifier("x" * 16)
    assert VERIFIER_PATTERN.match(verifier)
    assert verifier.startswith("SCRAM-SHA-256$4096:")
    assert "x" * 16 not in verifier


def test_verifiers_are_salted() -> None:
    assert scram.scram_sha256_verifier("y" * 20) != scram.scram_sha256_verifier("y" * 20)
    fixed = b"\x00" * 16
    assert scram.scram_sha256_verifier("y" * 20, salt=fixed) == scram.scram_sha256_verifier(
        "y" * 20, salt=fixed
    )


@pytest.mark.parametrize("password", ["short", "a" * 129, "has space " * 2, "nöt-ascii-chars-123"])
def test_weak_or_ambiguous_passwords_are_rejected(password: str) -> None:
    with pytest.raises(scram.PasswordRejected) as caught:
        scram.scram_sha256_verifier(password)
    assert password not in str(caught.value)


def test_cli_reads_stdin_and_prints_one_line(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    monkeypatch.setattr(sys, "stdin", io.StringIO("p" * 24 + "\n"))
    assert scram.main() == 0
    out = capsys.readouterr().out.splitlines()
    assert len(out) == 1 and VERIFIER_PATTERN.match(out[0])


def test_cli_rejects_without_echoing(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    monkeypatch.setattr(sys, "stdin", io.StringIO("tooshort\n"))
    assert scram.main() == 2
    captured = capsys.readouterr()
    assert captured.out == "" and "tooshort" not in captured.err


# --- Read-only preflight ----------------------------------------------------------------


PREFLIGHT_SQL = _sql_without_comments(PREFLIGHT)


def test_preflight_is_a_single_select() -> None:
    without_literals = re.sub(r"'(?:[^']|'')*'", "''", PREFLIGHT_SQL)
    statements = [s for s in without_literals.split(";") if s.strip()]
    assert len(statements) == 1
    assert statements[0].lstrip().upper().startswith("SELECT ")


@pytest.mark.parametrize(
    "forbidden",
    [
        r"\bINSERT\s+INTO\b", r"\bUPDATE\s+\w+\s+SET\b", r"\bDELETE\s+FROM\b",
        r"\bCREATE\s+(OR\s+REPLACE\s+)?(TABLE|ROLE|USER|SCHEMA|FUNCTION|POLICY|INDEX|VIEW)\b",
        r"\bALTER\s+\w+", r"\bDROP\s+\w+", r"\bTRUNCATE\b", r"\bGRANT\s+\w+\s+ON\b",
        r"\bREVOKE\b", r"\bCOPY\b", r"\bDO\s+\$", r"\bCALL\b", r"\bset_config\b",
        r"\bnextval\b", r"\bsetval\b", r"\bpg_(terminate|cancel)_backend\b", r"\blo_\w+",
        r"\bdblink", r"\bpg_read_", r"\bVACUUM\b", r"\bLOCK\b", r"\bNOTIFY\b",
        r"\bSECURITY\s+DEFINER\b", r"\bpassword\b(?!_encryption)",
    ],
)  # fmt: skip
def test_preflight_contains_no_writes_or_side_effects(forbidden: str) -> None:
    assert not re.search(forbidden, PREFLIGHT_SQL, re.IGNORECASE), forbidden


def test_preflight_rows_are_numbered_01_to_30_once_each() -> None:
    numbers = re.findall(r"^\s*\('(\d\d) ", PREFLIGHT_SQL, flags=re.MULTILINE)
    assert numbers == [f"{n:02d}" for n in range(1, 31)]


def _preflight_row(number: str) -> str:
    """The SQL text of one preflight row, up to the next row or the end of the list."""
    tail = PREFLIGHT_SQL.split(f"('{number} ", 1)[1]
    return re.split(r"^\s*\('\d\d ", tail, maxsplit=1, flags=re.MULTILINE)[0]


def test_preflight_covers_the_required_audit_questions() -> None:
    """Version, role attributes, membership conditions, required privileges,
    name collisions, event triggers, auth.users triggers and public functions."""
    required = {
        "01": "server_version",
        "04": "r.rolsuper",
        "10": "USAGE WITH GRANT OPTION",
        "11": "CREATE WITH GRANT OPTION",
        "16": "'REFERENCES'",
        "19": "LIKE 'dinsii%'",
        "21": "'alembic_version'",
        "24": "pg_event_trigger",
        "25": "NOT t.tgisinternal",
        "26": "WHERE n.nspname = 'public'",
        "27": "pg_has_role",
        "28": "pg_auth_members",
        "29": "pg_auth_members",
        "30": "shared_preload_libraries",
    }
    for number, fragment in required.items():
        assert fragment in _preflight_row(number), number


def test_preflight_admin_option_row_matches_the_bootstrap_rule() -> None:
    """Row 27 must apply the same test as the bootstrap's usable_by loop, so that
    'none' in the preflight predicts that the assertion block will not refuse."""
    row = _preflight_row("27")
    assert "NOT (p.rolcreaterole OR p.rolsuper)" in row
    assert "pg_has_role(p.oid, y.oid, 'SET')" in row
    assert "'USAGE'" in row
    assert "WHERE pg_has_role(p.oid, y.oid, 'SET')" in BOOTSTRAP
    assert "NOT (p.rolcreaterole OR p.rolsuper)" in BOOTSTRAP
    # The PostgreSQL 16 'SET' privilege is guarded so that the single statement
    # still reports the version on older servers instead of failing.
    assert "server_version_num')::int < 160000" in row


def test_preflight_membership_rows_use_only_columns_from_every_version() -> None:
    """inherit_option and set_option do not exist before PostgreSQL 16; referencing
    them would make the whole statement fail to parse there."""
    for number in ("28", "29"):
        row = _preflight_row(number)
        assert "inherit_option" not in row and "set_option" not in row
    assert "to_regclass" not in _preflight_row("30")
    assert "current_setting('shared_preload_libraries'" not in _preflight_row("30")


def test_preflight_new_rows_avoid_lookups_that_error_on_missing_objects() -> None:
    """Rows 25-26 find auth.users and public by name in the catalogs."""
    tail = PREFLIGHT_SQL.split("('25 ", 1)[1]
    assert "to_regclass" not in tail and "::regnamespace" not in tail
    assert "NOT t.tgisinternal" in tail
    assert "n.nspname = 'auth' AND c.relname = 'users'" in tail
    assert "WHERE n.nspname = 'public'" in tail
