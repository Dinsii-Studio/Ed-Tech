from pathlib import Path

MIGRATIONS_DIR = Path(__file__).resolve().parents[1] / "db" / "migrations"
SEED_PATH = MIGRATIONS_DIR.parent / "seed" / "development_seed.sql"
APP_DIR = Path(__file__).resolve().parents[1] / "app"
LIVE_TEST_PATH = Path(__file__).resolve().parent / "test_live_supabase.py"
EXPECTED_TABLES = [
    "profiles",
    "organizations",
    "organization_memberships",
    "batches",
    "students",
    "attendance_sessions",
    "attendance_records",
]


def read_migration(filename: str) -> str:
    return (MIGRATIONS_DIR / filename).read_text(encoding="utf-8")


def strip_sql_comments(sql: str) -> str:
    return "\n".join(line.split("--", 1)[0] for line in sql.splitlines()).lower()


def test_migrations_exist_in_apply_order() -> None:
    names = sorted(path.name for path in MIGRATIONS_DIR.glob("*.sql"))

    assert names == [
        "001_create_attendance_schema.sql",
        "002_enable_rls_and_policies.sql",
        "003_attendance_summary_rpc.sql",
        "004_harden_default_privileges.sql",
    ]


def test_schema_migration_defines_tenant_tables_and_constraints() -> None:
    sql = read_migration("001_create_attendance_schema.sql").lower()

    for table in EXPECTED_TABLES:
        assert f"create table public.{table}" in sql

    assert "unique (organization_id, user_id)" in sql
    assert "unique (id, organization_id)" in sql
    assert "unique (id, batch_id, organization_id)" in sql
    assert "unique (session_id, student_id)" in sql
    assert "foreign key (batch_id, organization_id)" in sql
    assert "foreign key (session_id, batch_id, organization_id)" in sql
    assert "foreign key (student_id, batch_id, organization_id)" in sql
    assert "batch_id uuid not null" in sql
    assert "on delete cascade" in sql
    assert "status in ('present', 'absent', 'late', 'excused')" in sql
    assert "role in ('owner', 'admin', 'teacher', 'staff', 'student', 'parent')" in sql
    assert "enforce_attendance_record_batch" in sql


def test_schema_migration_locks_down_before_commit() -> None:
    sql = read_migration("001_create_attendance_schema.sql").lower()

    rls_index = sql.find("enable row level security")
    commit_index = sql.rfind("commit;")

    assert rls_index != -1
    assert commit_index != -1
    assert rls_index < commit_index
    assert sql.count("alter table public.%i enable row level security") == 1
    assert sql.count("revoke all on table public.%i") == 1
    assert "from public, anon, authenticated, service_role" in sql
    assert "array array[" in sql


def test_schema_migration_enforces_audit_columns() -> None:
    sql = read_migration("001_create_attendance_schema.sql").lower()

    assert "created_by uuid not null references auth.users(id) on delete restrict" in sql
    assert "recorded_by uuid not null references auth.users(id) on delete restrict" in sql
    assert "stamp_attendance_audit" in sql
    assert "new.created_at := old.created_at" in sql
    assert "new.created_by := old.created_by" in sql
    assert "new.recorded_by := old.recorded_by" in sql
    assert "new.created_by := auth.uid()" in sql
    assert "new.recorded_by := auth.uid()" in sql


def test_schema_migration_uses_batch_keys_to_block_reassignment() -> None:
    sql = read_migration("001_create_attendance_schema.sql").lower()

    assert sql.count("unique (id, batch_id, organization_id)") == 2
    assert "references public.attendance_sessions(id, batch_id, organization_id)" in sql
    assert "references public.students(id, batch_id, organization_id)" in sql


def test_rls_migration_enables_rls_for_every_table() -> None:
    sql = read_migration("002_enable_rls_and_policies.sql").lower()

    for table in EXPECTED_TABLES:
        assert f"alter table public.{table} enable row level security" in sql

    assert sql.count("enable row level security") == len(EXPECTED_TABLES)
    assert sql.count("create policy ") == len(EXPECTED_TABLES)
    assert "to authenticated" in sql


def test_rls_migration_grants_only_after_rls_and_policies_before_commit() -> None:
    sql = read_migration("002_enable_rls_and_policies.sql").lower()

    first_rls = sql.find("enable row level security")
    first_grant = sql.find("grant select on table")
    last_policy = sql.rfind("create policy ")
    commit_index = sql.rfind("commit;")

    assert first_rls != -1
    assert first_grant != -1
    assert last_policy != -1
    assert commit_index != -1
    assert first_rls < first_grant
    assert last_policy < commit_index


def test_rls_migration_removes_authenticated_writes() -> None:
    sql = read_migration("002_enable_rls_and_policies.sql").lower()

    assert "grant insert" not in sql
    assert "grant update" not in sql
    assert "grant delete" not in sql
    assert "for insert" not in sql
    assert "for update" not in sql
    assert "for delete" not in sql
    assert "grant select, insert" not in sql

    for table in EXPECTED_TABLES:
        assert f"grant select on table public.{table} to authenticated" in sql
        assert f"revoke all on table public.{table}" in sql

    assert "from public, anon, authenticated" in sql


def test_migrations_deny_service_role_application_privileges() -> None:
    schema_sql = " ".join(read_migration("001_create_attendance_schema.sql").lower().split())
    rls_sql = " ".join(read_migration("002_enable_rls_and_policies.sql").lower().split())
    summary_sql = " ".join(read_migration("003_attendance_summary_rpc.sql").lower().split())

    assert (
        "revoke all on table public.%i from public, anon, authenticated, service_role"
    ) in schema_sql
    assert "alter default privileges in schema public" in schema_sql
    assert "revoke all on tables from service_role" in schema_sql

    for table in EXPECTED_TABLES:
        assert (
            f"revoke all on table public.{table} from public, anon, authenticated, service_role"
        ) in rls_sql

    assert "alter default privileges in schema public" in rls_sql
    assert "revoke all on functions from service_role" in rls_sql
    assert (
        "revoke all on function public.is_org_member(uuid) "
        "from public, anon, authenticated, service_role"
    ) in rls_sql
    assert (
        "revoke all on function public.has_org_role(uuid, text[]) "
        "from public, anon, authenticated, service_role"
    ) in rls_sql
    assert (
        "revoke all on function public.get_attendance_summary(uuid, uuid, date, date) "
        "from public, anon, authenticated, service_role"
    ) in summary_sql


def test_default_privilege_migration_hardens_future_objects() -> None:
    sql = " ".join(read_migration("004_harden_default_privileges.sql").lower().split())

    assert "tableowner" in sql
    assert "attendance_records" in sql
    assert "migration_role <> current_user" in sql

    assert (
        "alter default privileges in schema public "
        "revoke all on tables from public, anon, authenticated, service_role"
    ) in sql
    assert (
        "alter default privileges in schema public "
        "revoke all on sequences from public, anon, authenticated, service_role"
    ) in sql
    assert (
        "alter default privileges in schema public "
        "revoke all on functions from public, anon, authenticated, service_role"
    ) in sql
    assert (
        "alter default privileges "
        "revoke all on tables from public, anon, authenticated, service_role"
    ) in sql
    assert (
        "alter default privileges "
        "revoke all on sequences from public, anon, authenticated, service_role"
    ) in sql
    assert (
        "alter default privileges "
        "revoke all on functions from public, anon, authenticated, service_role"
    ) in sql

    for function in (
        "public.set_updated_at()",
        "public.enforce_attendance_record_batch()",
        "public.stamp_attendance_audit()",
    ):
        assert (
            f"revoke all on function {function} from public, anon, authenticated, service_role"
        ) in sql

    assert ("grant execute on function public.is_org_member(uuid) to authenticated") in sql
    assert ("grant execute on function public.has_org_role(uuid, text[]) to authenticated") in sql
    assert (
        "grant execute on function "
        "public.get_attendance_summary(uuid, uuid, date, date) to authenticated"
    ) in sql

    assert ("revoke create on schema public from public, anon, authenticated, service_role") in sql
    assert "has_schema_privilege(current_user, 'public', 'create')" in sql
    assert "to service_role" not in sql


def test_migrations_do_not_grant_privileges_to_service_role() -> None:
    for filename in (
        "001_create_attendance_schema.sql",
        "002_enable_rls_and_policies.sql",
        "003_attendance_summary_rpc.sql",
        "004_harden_default_privileges.sql",
    ):
        sql = strip_sql_comments(read_migration(filename))
        assert "to service_role" not in sql


def test_rls_helpers_are_restricted_security_definer_functions() -> None:
    sql = read_migration("002_enable_rls_and_policies.sql").lower()

    assert sql.count("security definer") == 2
    assert sql.count("set search_path = pg_catalog, pg_temp") == 2
    assert "set search_path = public" not in sql
    assert "public.organization_memberships" in sql
    assert "auth.uid()" in sql
    assert "revoke create on schema public from public, anon, authenticated" in sql
    assert "revoke all on function public.is_org_member" in sql
    assert "revoke all on function public.has_org_role" in sql
    assert "grant execute on function public.is_org_member" in sql
    assert "grant execute on function public.has_org_role" in sql
    assert "from public, anon, authenticated, service_role" in sql


def test_all_functions_use_hardened_search_paths() -> None:
    schema_sql = read_migration("001_create_attendance_schema.sql").lower()
    summary_sql = read_migration("003_attendance_summary_rpc.sql").lower()

    assert schema_sql.count("security definer") == 2
    assert schema_sql.count("set search_path = pg_catalog, pg_temp") == 3
    assert "set search_path = public" not in schema_sql
    assert "revoke create on schema public from public, anon, authenticated" in schema_sql

    assert summary_sql.count("set search_path = pg_catalog, pg_temp") == 1
    assert "set search_path = public" not in summary_sql


def test_summary_rpc_is_invoker_scoped_and_role_gated() -> None:
    sql = read_migration("003_attendance_summary_rpc.sql").lower()

    assert "create or replace function public.get_attendance_summary" in sql
    assert "security invoker" in sql
    assert "set search_path = pg_catalog, pg_temp" in sql
    assert "public.has_org_role" in sql
    assert "array['owner', 'admin', 'teacher', 'staff']" in sql
    assert "errcode = '42501'" in sql
    assert "count(*) filter (where record.status = 'present')" in sql
    assert "count(*) filter (where record.status = 'excused')" in sql
    assert "record.batch_id = session.batch_id" in sql
    assert "unmarked" in sql
    assert "grant execute on function public.get_attendance_summary" in sql
    assert "from public, anon, authenticated, service_role" in sql


def test_seed_is_separate_guarded_and_non_elevating() -> None:
    sql = SEED_PATH.read_text(encoding="utf-8").lower()

    assert "development-only" in sql
    assert "from auth.users" in sql
    assert "owner@example.test" in sql
    assert "teacher@example.test" in sql
    assert "current_setting('dinsii.seed', true)" in sql
    assert "set dinsii.seed = ''development-only''" in sql
    assert "create table" not in sql
    assert "drop table" not in sql
    assert "truncate" not in sql
    assert "do update" not in sql
    assert "set role = excluded.role" not in sql


def test_seed_targets_all_attendance_batch_foreign_keys() -> None:
    sql = SEED_PATH.read_text(encoding="utf-8").lower()

    assert "insert into public.attendance_records" in sql
    assert "batch_id" in sql
    assert sql.count("seed_batch_id") >= 8


def test_application_never_runs_the_development_seed() -> None:
    application_source = "\n".join(
        path.read_text(encoding="utf-8") for path in APP_DIR.rglob("*.py")
    )

    assert "development_seed" not in application_source
    assert "db/seed" not in application_source


def test_live_supabase_tests_require_real_auth_failures() -> None:
    source = LIVE_TEST_PATH.read_text(encoding="utf-8")

    assert "verify_signature" not in source
    assert "response.json() == []" not in source
    assert "response.status_code in {401, 403}" in source
    assert 'params={"grant_type": "password"}' in source


def test_live_isolation_test_covers_every_tenant_table_and_cleanup() -> None:
    source = LIVE_TEST_PATH.read_text(encoding="utf-8")

    for table in (
        "organizations",
        "batches",
        "students",
        "attendance_sessions",
        "attendance_records",
    ):
        assert f'"{table}"' in source

    assert "_cleanup_run_scoped_resources" in source
    assert "primary_error.add_note" in source
    assert "Auth user deletion failed" in source
    assert "database cleanup failed" in source
