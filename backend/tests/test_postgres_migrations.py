import ipaddress
import os
import shlex
import shutil
import subprocess
from dataclasses import dataclass
from pathlib import Path

import pytest

from tests.test_live_supabase import (
    LiveTestConfigurationError,
    ResolvedPostgresConnection,
    _normalize_host,
    _redact_connection_secrets,
    _resolve_postgres_connection,
    _subprocess_environment,
)

ROOT = Path(__file__).resolve().parents[1]
MIGRATIONS = [
    ROOT / "db" / "migrations" / "001_create_attendance_schema.sql",
    ROOT / "db" / "migrations" / "002_enable_rls_and_policies.sql",
    ROOT / "db" / "migrations" / "003_attendance_summary_rpc.sql",
    ROOT / "db" / "migrations" / "004_harden_default_privileges.sql",
]
SEED = ROOT / "db" / "seed" / "development_seed.sql"

LOCAL_POSTGRES_DSN_ENV = "DINSII_TEST_LOCAL_POSTGRES_DSN"
LOCAL_POSTGRES_ALLOW_WRITES_ENV = "DINSII_TEST_LOCAL_POSTGRES_ALLOW_WRITES"
LOCAL_POSTGRES_CONFIRM_DISPOSABLE_ENV = "DINSII_TEST_LOCAL_POSTGRES_CONFIRM_DISPOSABLE"
LOCAL_POSTGRES_EXPECTED_HOST_ENV = "DINSII_TEST_LOCAL_POSTGRES_EXPECTED_HOST"
LOOPBACK_POSTGRES_HOSTS = frozenset({"localhost", "127.0.0.1", "::1"})
SUPABASE_HOST_SUFFIXES = (".supabase.co", ".supabase.com")
SUPABASE_EXACT_HOSTS = frozenset({"supabase.co", "supabase.com"})


def _environment_flag(name: str) -> bool:
    return os.getenv(name, "").strip().lower() in {"1", "true", "yes"}


LOCAL_POSTGRES_DSN = os.getenv(LOCAL_POSTGRES_DSN_ENV)
LOCAL_WRITES_ENABLED = _environment_flag(LOCAL_POSTGRES_ALLOW_WRITES_ENV)
LOCAL_DISPOSABLE_CONFIRMED = _environment_flag(LOCAL_POSTGRES_CONFIRM_DISPOSABLE_ENV)
LOCAL_POSTGRES_EXPECTED_HOST = os.getenv(LOCAL_POSTGRES_EXPECTED_HOST_ENV)
PSQL_COMMAND = shlex.split(os.getenv("DINSII_TEST_PSQL", "psql"))
PSQL_AVAILABLE = bool(PSQL_COMMAND) and shutil.which(PSQL_COMMAND[0]) is not None

pytestmark = [
    pytest.mark.integration,
    pytest.mark.skipif(
        not LOCAL_WRITES_ENABLED,
        reason=(
            f"Set {LOCAL_POSTGRES_DSN_ENV} to a disposable local PostgreSQL "
            f"database, set {LOCAL_POSTGRES_ALLOW_WRITES_ENV}=1, set "
            f"{LOCAL_POSTGRES_CONFIRM_DISPOSABLE_ENV}=1, and ensure psql (or "
            "DINSII_TEST_PSQL) is available. Targets are restricted to "
            "localhost, 127.0.0.1, and ::1 unless "
            f"{LOCAL_POSTGRES_EXPECTED_HOST_ENV} exactly matches an explicitly "
            "approved disposable remote host. This destructive migration test "
            "is never run by default. Once the write opt-in is enabled, "
            "incomplete or unsafe configuration fails closed before any SQL "
            "runs."
        ),
    ),
]


class LocalPostgresTestConfigurationError(LiveTestConfigurationError):
    """Raised when the local destructive migration test is not safely gated."""


@dataclass(frozen=True)
class LocalPostgresTestConfig:
    """Validated settings for the disposable local PostgreSQL migration test."""

    postgres_dsn: str
    psql_command: tuple[str, ...]
    connection: ResolvedPostgresConnection


def _is_supabase_host(host: str) -> bool:
    normalized = _normalize_host(host)
    if normalized in SUPABASE_EXACT_HOSTS:
        return True
    return any(normalized.endswith(suffix) for suffix in SUPABASE_HOST_SUFFIXES)


def _normalize_expected_host(value: str) -> str:
    """Normalize an operator-approved remote host and reject non-host input."""

    candidate = value.strip()
    if not candidate:
        raise LocalPostgresTestConfigurationError(
            f"{LOCAL_POSTGRES_EXPECTED_HOST_ENV} must be a non-empty bare hostname when set."
        )
    if any(character.isspace() for character in candidate):
        raise LocalPostgresTestConfigurationError(
            f"{LOCAL_POSTGRES_EXPECTED_HOST_ENV} must be a single bare hostname without whitespace."
        )
    if "://" in candidate or any(character in candidate for character in "/,@?#*%"):
        raise LocalPostgresTestConfigurationError(
            f"{LOCAL_POSTGRES_EXPECTED_HOST_ENV} must be a bare hostname, not "
            "a URL, host list, socket path, or wildcard pattern."
        )
    if candidate.startswith("[") and candidate.endswith("]"):
        candidate = candidate[1:-1]

    host = _normalize_host(candidate)
    if not host:
        raise LocalPostgresTestConfigurationError(
            f"{LOCAL_POSTGRES_EXPECTED_HOST_ENV} must be a non-empty bare hostname when set."
        )
    if ":" in host:
        try:
            ipaddress.ip_address(host)
        except ValueError:
            raise LocalPostgresTestConfigurationError(
                f"{LOCAL_POSTGRES_EXPECTED_HOST_ENV} must be a bare hostname without a port."
            ) from None
    return host


def validate_local_postgres_test_config(
    *,
    postgres_dsn: str | None,
    psql_command: list[str] | tuple[str, ...] | None,
    psql_available: bool,
    allow_writes: bool,
    disposable_confirmed: bool,
    expected_host: str | None = None,
) -> LocalPostgresTestConfig:
    """Validate every local destructive-test precondition before any SQL.

    The local harness is intentionally separate from the live Supabase
    configuration. It never falls back to ``DINSII_TEST_POSTGRES_DSN``. Only
    loopback targets are allowed by default. A non-loopback target requires
    ``DINSII_TEST_LOCAL_POSTGRES_EXPECTED_HOST`` to exactly match the effective
    hostname after URI query overrides are applied. Supabase-hosted targets are
    always rejected, even when the expected host also names Supabase.
    """

    missing: list[str] = []
    if not allow_writes:
        missing.append(f"{LOCAL_POSTGRES_ALLOW_WRITES_ENV}=1")
    if not disposable_confirmed:
        missing.append(f"{LOCAL_POSTGRES_CONFIRM_DISPOSABLE_ENV}=1")
    if postgres_dsn is None or not postgres_dsn.strip():
        missing.append(LOCAL_POSTGRES_DSN_ENV)
    if psql_command is None or not tuple(psql_command) or not psql_available:
        missing.append("psql executable (or DINSII_TEST_PSQL)")

    if missing:
        raise LocalPostgresTestConfigurationError(
            "Refusing to run the local destructive PostgreSQL migration test; "
            "missing or disabled safety configuration: " + ", ".join(missing)
        )

    try:
        connection = _resolve_postgres_connection(
            postgres_dsn,
            parameter_name=LOCAL_POSTGRES_DSN_ENV,
            require_secure_tls=False,
        )
    except LiveTestConfigurationError as exc:
        raise LocalPostgresTestConfigurationError(str(exc)) from None

    if _is_supabase_host(connection.host):
        raise LocalPostgresTestConfigurationError(
            f"Refusing to run the local destructive PostgreSQL migration test; "
            f"{LOCAL_POSTGRES_DSN_ENV} targets a Supabase-hosted endpoint. Use a "
            "loopback or explicitly approved disposable PostgreSQL instance."
        )

    normalized_expected_host: str | None = None
    if expected_host is not None and expected_host.strip():
        normalized_expected_host = _normalize_expected_host(expected_host)
        if _is_supabase_host(normalized_expected_host):
            raise LocalPostgresTestConfigurationError(
                "Refusing to run the local destructive PostgreSQL migration "
                f"test; {LOCAL_POSTGRES_EXPECTED_HOST_ENV} targets a "
                "Supabase-hosted endpoint."
            )

    if connection.host in LOOPBACK_POSTGRES_HOSTS:
        if normalized_expected_host is not None and normalized_expected_host != connection.host:
            raise LocalPostgresTestConfigurationError(
                "Refusing to run the local destructive PostgreSQL migration "
                f"test; {LOCAL_POSTGRES_EXPECTED_HOST_ENV} does not exactly "
                f"match the effective loopback host in {LOCAL_POSTGRES_DSN_ENV}."
            )
    else:
        if normalized_expected_host is None:
            raise LocalPostgresTestConfigurationError(
                "Refusing to run the local destructive PostgreSQL migration "
                f"test; {LOCAL_POSTGRES_DSN_ENV} targets a non-loopback host. "
                "Only localhost, 127.0.0.1, and ::1 are allowed by default; set "
                f"{LOCAL_POSTGRES_EXPECTED_HOST_ENV} to the exact hostname of "
                "an explicitly approved disposable PostgreSQL instance."
            )
        if normalized_expected_host != connection.host:
            raise LocalPostgresTestConfigurationError(
                "Refusing to run the local destructive PostgreSQL migration "
                f"test; the effective host in {LOCAL_POSTGRES_DSN_ENV} does not "
                f"exactly match {LOCAL_POSTGRES_EXPECTED_HOST_ENV}."
            )

    return LocalPostgresTestConfig(
        postgres_dsn=postgres_dsn.strip(),
        psql_command=tuple(psql_command),
        connection=connection,
    )


def _validated_local_test_config() -> LocalPostgresTestConfig:
    return validate_local_postgres_test_config(
        postgres_dsn=LOCAL_POSTGRES_DSN,
        psql_command=PSQL_COMMAND,
        psql_available=PSQL_AVAILABLE,
        allow_writes=LOCAL_WRITES_ENABLED,
        disposable_confirmed=LOCAL_DISPOSABLE_CONFIRMED,
        expected_host=LOCAL_POSTGRES_EXPECTED_HOST,
    )


BOOTSTRAP_SQL = """
do $$
begin
    if not exists (select 1 from pg_roles where rolname = 'anon') then
        create role anon nologin;
    end if;
    if not exists (select 1 from pg_roles where rolname = 'authenticated') then
        create role authenticated nologin;
    end if;
    if not exists (select 1 from pg_roles where rolname = 'service_role') then
        create role service_role nologin bypassrls;
    end if;
    if not exists (select 1 from pg_roles where rolname = 'privilege_probe') then
        create role privilege_probe nologin;
    end if;
    if not exists (select 1 from pg_roles where rolname = 'trigger_probe') then
        create role trigger_probe nologin;
    end if;
    if not exists (select 1 from pg_roles where rolname = 'migration_probe') then
        create role migration_probe nologin;
    end if;
end;
$$;

-- Simulate the Supabase bootstrap default privileges that would otherwise
-- grant application-table and function access to service_role.
alter default privileges in schema public
    grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public
    grant all on functions to anon, authenticated, service_role;
alter default privileges in schema public
    grant all on sequences to anon, authenticated, service_role;

create schema if not exists auth;
create table if not exists auth.users (
    id uuid primary key,
    email text not null unique
);

-- Simulate Supabase global default privileges as well as the per-schema grants
-- above. A per-schema REVOKE cannot remove these, so migration 004 must apply
-- the matching global revokes. These defaults are installed after auth.users is
-- created so they only affect the future probe objects.
alter default privileges
    grant all on tables to anon, authenticated, service_role;
alter default privileges
    grant all on sequences to anon, authenticated, service_role;
alter default privileges
    grant execute on functions to anon, authenticated, service_role;

create or replace function auth.uid()
returns uuid
language sql
stable
as $$
    select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
$$;
grant usage on schema auth to anon, authenticated, service_role;
grant usage on schema public to anon, authenticated, service_role, trigger_probe;
grant execute on function auth.uid() to anon, authenticated, service_role;
"""

EXPECTED_TABLES = [
    "profiles",
    "organizations",
    "organization_memberships",
    "batches",
    "students",
    "attendance_sessions",
    "attendance_records",
]

TABLE_PRIVILEGES = [
    "SELECT",
    "INSERT",
    "UPDATE",
    "DELETE",
    "TRUNCATE",
    "REFERENCES",
    "TRIGGER",
]
SEQUENCE_PRIVILEGES = ["USAGE", "SELECT", "UPDATE"]
PRIVILEGE_PROBE_ROLES = (
    "'privilege_probe'",
    "'anon'",
    "'authenticated'",
    "'service_role'",
)
FUTURE_TABLE = "public.future_privilege_probe_table"
FUTURE_SEQUENCE = "public.future_privilege_probe_sequence"
FUTURE_FUNCTION = "public.future_privilege_probe_function()"
FUTURE_TRIGGER_TABLE = "public.future_trigger_probe_table"
FUTURE_TRIGGER_FUNCTION = "public.future_trigger_probe_function()"
EXISTING_TRIGGER_FUNCTIONS = (
    "public.set_updated_at()",
    "public.enforce_attendance_record_batch()",
    "public.stamp_attendance_audit()",
)
EXISTING_AUTHENTICATED_FUNCTIONS = (
    "public.is_org_member(uuid)",
    "public.has_org_role(uuid,text[])",
    "public.get_attendance_summary(uuid,uuid,date,date)",
)

OWNER_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1"
TEACHER_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2"
STUDENT_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3"
ORGANIZATION_ID = "11111111-1111-4111-8111-111111111111"
BATCH_ID = "22222222-2222-4222-8222-222222222222"
SECOND_BATCH_ID = "22222222-2222-4222-8222-222222222229"
SESSION_ID = "44444444-4444-4444-8444-444444444441"
STUDENT_ONE_ID = "33333333-3333-4333-8333-333333333331"


def run_psql(sql: str, *, check: bool = True) -> subprocess.CompletedProcess[str]:
    config = _validated_local_test_config()
    connection = config.connection
    command = [
        *config.psql_command,
        "-X",
        "-q",
        "-w",
        "-v",
        "ON_ERROR_STOP=1",
        "-A",
        "-t",
    ]
    result = subprocess.run(
        command,
        input=sql,
        text=True,
        capture_output=True,
        check=False,
        env=_subprocess_environment(connection.environment),
    )
    if check and result.returncode != 0:
        stderr = _redact_connection_secrets(
            result.stderr or "",
            postgres_dsn=config.postgres_dsn,
            password=connection.password,
        )
        raise RuntimeError(f"psql failed with exit code {result.returncode}: {stderr}")
    return result


def scalar(sql: str) -> str:
    return run_psql(sql).stdout.strip()


def privilege_result(
    role_expression: str,
    object_type: str,
    object_name: str,
    privilege: str,
) -> str:
    return scalar(
        f"select pg_catalog.has_{object_type}_privilege("
        f"{role_expression}, '{object_name}', '{privilege}');"
    )


def assert_privilege(
    role_expression: str,
    object_type: str,
    object_name: str,
    privilege: str,
    *,
    expected: bool,
) -> None:
    actual = privilege_result(
        role_expression,
        object_type,
        object_name,
        privilege,
    )
    assert actual == ("t" if expected else "f"), (
        f"{role_expression} {object_type} {object_name} {privilege}: "
        f"expected {'granted' if expected else 'denied'}, got {actual}"
    )


def expect_failure(sql: str, expected_text: str) -> None:
    result = run_psql(sql, check=False)

    assert result.returncode != 0
    assert expected_text in result.stderr.lower()


def test_postgres_migrations_enforce_security_contract() -> None:
    _validated_local_test_config()

    assert scalar("select to_regclass('public.profiles') is null;") == "t"

    run_psql(BOOTSTRAP_SQL)
    run_psql(MIGRATIONS[0].read_text(encoding="utf-8"))

    expect_failure(
        "set role authenticated; select count(*) from public.batches;",
        "permission denied",
    )

    run_psql(MIGRATIONS[1].read_text(encoding="utf-8"))
    run_psql(MIGRATIONS[2].read_text(encoding="utf-8"))
    run_psql(MIGRATIONS[3].read_text(encoding="utf-8"))

    expect_failure(
        "set role migration_probe;\n" + MIGRATIONS[3].read_text(encoding="utf-8"),
        "must run as the migration owner",
    )

    expect_failure(
        "set role authenticated; create table public.hijack (id integer);",
        "permission denied for schema public",
    )

    expect_failure(
        f"set role anon; select public.is_org_member('{ORGANIZATION_ID}'::uuid);",
        "permission denied for function",
    )

    expect_failure(
        f"""
        set role anon;
        select * from public.get_attendance_summary(
            '{ORGANIZATION_ID}'::uuid,
            '{BATCH_ID}'::uuid,
            null,
            null
        );
        """,
        "permission denied for function",
    )

    table_names = ", ".join(f"'{table}'" for table in EXPECTED_TABLES)
    privilege_names = ", ".join(f"'{privilege}'" for privilege in TABLE_PRIVILEGES)
    assert (
        scalar(
            f"""
            select count(*)
            from unnest(array[{table_names}]) as table_name
            cross join unnest(array[{privilege_names}]) as privilege_name
            where has_table_privilege(
                'service_role',
                format('public.%I', table_name),
                privilege_name
            );
            """
        )
        == "0"
    )

    expect_failure(
        "set role service_role; select count(*) from public.batches;",
        "permission denied",
    )

    expect_failure(
        f"""
        set role service_role;
        select * from public.get_attendance_summary(
            '{ORGANIZATION_ID}'::uuid,
            '{BATCH_ID}'::uuid,
            null,
            null
        );
        """,
        "permission denied for function",
    )

    for role_expression in PRIVILEGE_PROBE_ROLES:
        assert_privilege(
            role_expression,
            "schema",
            "public",
            "CREATE",
            expected=False,
        )
    assert_privilege(
        "current_user",
        "schema",
        "public",
        "CREATE",
        expected=True,
    )

    for function_name in EXISTING_TRIGGER_FUNCTIONS:
        for role_expression in PRIVILEGE_PROBE_ROLES:
            assert_privilege(
                role_expression,
                "function",
                function_name,
                "EXECUTE",
                expected=False,
            )
        assert_privilege(
            "current_user",
            "function",
            function_name,
            "EXECUTE",
            expected=True,
        )

    for function_name in EXISTING_AUTHENTICATED_FUNCTIONS:
        assert_privilege(
            "'authenticated'",
            "function",
            function_name,
            "EXECUTE",
            expected=True,
        )
        for role_expression in ("'privilege_probe'", "'anon'", "'service_role'"):
            assert_privilege(
                role_expression,
                "function",
                function_name,
                "EXECUTE",
                expected=False,
            )

    run_psql(
        """
        create table public.future_privilege_probe_table (id integer primary key);
        create sequence public.future_privilege_probe_sequence;
        create function public.future_privilege_probe_function()
        returns integer
        language sql
        as 'select 1';
        create table public.future_trigger_probe_table (value integer not null);
        create function public.future_trigger_probe_function()
        returns trigger
        language plpgsql
        security definer
        set search_path = pg_catalog, pg_temp
        as $$
        begin
            new.value := new.value + 1;
            return new;
        end;
        $$;
        create trigger future_trigger_probe
        before insert on public.future_trigger_probe_table
        for each row execute function public.future_trigger_probe_function();
        grant insert on public.future_trigger_probe_table to trigger_probe;
        """
    )

    for role_expression in PRIVILEGE_PROBE_ROLES:
        for table_name in (FUTURE_TABLE, FUTURE_TRIGGER_TABLE):
            for privilege in TABLE_PRIVILEGES:
                assert_privilege(
                    role_expression,
                    "table",
                    table_name,
                    privilege,
                    expected=False,
                )
        for privilege in SEQUENCE_PRIVILEGES:
            assert_privilege(
                role_expression,
                "sequence",
                FUTURE_SEQUENCE,
                privilege,
                expected=False,
            )
        assert_privilege(
            role_expression,
            "function",
            FUTURE_FUNCTION,
            "EXECUTE",
            expected=False,
        )
        assert_privilege(
            role_expression,
            "function",
            FUTURE_TRIGGER_FUNCTION,
            "EXECUTE",
            expected=False,
        )

    run_psql("insert into public.future_trigger_probe_table (value) values (1);")
    assert scalar("select value from public.future_trigger_probe_table where value = 2;") == "2"

    run_psql(
        """
        set role trigger_probe;
        insert into public.future_trigger_probe_table (value) values (10);
        """
    )
    assert scalar("select count(*) from public.future_trigger_probe_table where value = 11;") == "1"

    run_psql(
        """
        drop table public.future_trigger_probe_table;
        drop function public.future_trigger_probe_function();
        drop function public.future_privilege_probe_function();
        drop sequence public.future_privilege_probe_sequence;
        drop table public.future_privilege_probe_table;
        """
    )

    seed_without_guard = SEED.read_text(encoding="utf-8")
    expect_failure(seed_without_guard, "refusing to run development seed")

    run_psql(
        f"""
        insert into auth.users (id, email) values
            ('{OWNER_ID}', 'owner@example.test'),
            ('{TEACHER_ID}', 'teacher@example.test'),
            ('{STUDENT_ID}', 'student@example.test');
        set dinsii.seed = 'development-only';
        """
        + SEED.read_text(encoding="utf-8")
        + f"""
        insert into public.organization_memberships (organization_id, user_id, role)
        values ('{ORGANIZATION_ID}', '{STUDENT_ID}', 'student')
        on conflict do nothing;
        """
    )

    assert (
        scalar(
            f"""
            set role authenticated;
            set request.jwt.claim.sub = '{OWNER_ID}';
            select count(*) from public.batches;
            """
        )
        == "1"
    )

    assert (
        scalar(
            f"""
            set role authenticated;
            set request.jwt.claim.sub = '{STUDENT_ID}';
            select count(*) from public.batches;
            """
        )
        == "0"
    )

    expect_failure(
        f"""
        set role authenticated;
        set request.jwt.claim.sub = '{STUDENT_ID}';
        select * from public.get_attendance_summary(
            '{ORGANIZATION_ID}'::uuid,
            '{BATCH_ID}'::uuid,
            null,
            null
        );
        """,
        "insufficient organization role",
    )

    expect_failure(
        "set role anon; select count(*) from public.organizations;",
        "permission denied",
    )

    expect_failure(
        f"""
        set role authenticated;
        set request.jwt.claim.sub = '{OWNER_ID}';
        insert into public.batches (organization_id, code, name)
        values ('{ORGANIZATION_ID}', 'HACK', 'Should Not Exist');
        """,
        "permission denied",
    )

    assert (
        scalar(
            f"""
            set role authenticated;
            set request.jwt.claim.sub = '{OWNER_ID}';
            select total_sessions || ',' || total_attendance_records || ',' ||
                   present_count || ',' || absent_count || ',' ||
                   late_count || ',' || excused_count
            from public.get_attendance_summary(
                '{ORGANIZATION_ID}'::uuid,
                '{BATCH_ID}'::uuid,
                null,
                null
            );
            """
        )
        == "3,6,3,1,1,1"
    )

    run_psql(
        f"""
        insert into public.students (
            id, organization_id, batch_id, admission_number, full_name
        ) values (
            '33333333-3333-4333-8333-333333333339',
            '{ORGANIZATION_ID}',
            '{BATCH_ID}',
            'DEV-UNMARKED',
            'Unmarked Student'
        );
        """
    )

    assert (
        scalar(
            f"""
            set role authenticated;
            set request.jwt.claim.sub = '{OWNER_ID}';
            select total_sessions || ',' || total_attendance_records
            from public.get_attendance_summary(
                '{ORGANIZATION_ID}'::uuid,
                '{BATCH_ID}'::uuid,
                null,
                null
            );
            """
        )
        == "3,6"
    )

    run_psql(
        f"""
        set request.jwt.claim.sub = '{TEACHER_ID}';
        insert into public.attendance_sessions (
            id, organization_id, batch_id, session_date, topic, created_by, created_at
        ) values (
            '44444444-4444-4444-8444-444444444449',
            '{ORGANIZATION_ID}',
            '{BATCH_ID}',
            date '2020-01-01',
            'Audit test',
            '{OWNER_ID}',
            timestamptz '2000-01-01'
        );
        """
    )

    assert (
        scalar(
            """
            select created_by || ',' || (created_at::date = current_date)
            from public.attendance_sessions
            where id = '44444444-4444-4444-8444-444444444449';
            """
        )
        == f"{TEACHER_ID},true"
    )

    run_psql(
        f"""
        update public.attendance_sessions
        set created_by = '{OWNER_ID}', created_at = timestamptz '2000-01-01'
        where id = '44444444-4444-4444-8444-444444444449';
        """
    )

    assert (
        scalar(
            """
            select created_by || ',' || (created_at::date = current_date)
            from public.attendance_sessions
            where id = '44444444-4444-4444-8444-444444444449';
            """
        )
        == f"{TEACHER_ID},true"
    )

    run_psql(
        f"""
        insert into public.batches (id, organization_id, code, name)
        values ('{SECOND_BATCH_ID}', '{ORGANIZATION_ID}', 'FSC-B', 'Cohort B');
        """
    )

    expect_failure(
        f"""
        update public.students
        set batch_id = '{SECOND_BATCH_ID}'
        where id = '{STUDENT_ONE_ID}';
        """,
        "violates foreign key constraint",
    )

    expect_failure(
        f"""
        update public.attendance_sessions
        set batch_id = '{SECOND_BATCH_ID}'
        where id = '{SESSION_ID}';
        """,
        "violates foreign key constraint",
    )
