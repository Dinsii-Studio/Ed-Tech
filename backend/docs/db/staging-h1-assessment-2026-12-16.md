# Staging H1 preflight and checks C1–C3: assessment (2026-12-16)

Audience: the owner who approves hosted steps on staging, and reviewers of
the bootstrap and migrations.

Project: `dinsii-studio-staging`, reference `lpopjhjlsunmpwuvlylh`
(`docs/db/supabase-provisioning.md` §0).

**H3 status: NO-GO.** This document records what the read-only checks found.
It approves nothing. H1 and C1–C3 passing is not an approval for H3; the gate
in `docs/integration/DINSII_DEPLOYMENT_RUNBOOK.md` §2 still decides, and
several of its items are open (see "What still blocks H3").

No secret value appears here. The results contain role names, object names,
privilege flags and settings only.

## Sources

| Check | What | Who and how | Date |
|---|---|---|---|
| H1 | `scripts/supabase_preflight_readonly.sql`, 30 rows | The owner, in the staging Dashboard SQL Editor, as `postgres`; read-only | 2026-12-16 |
| C1 | Definition of `public.rls_auto_enable()`: owner, SECURITY DEFINER, `search_path`, body | The owner, approved read-only check | 2026-12-16 |
| C2 | Event trigger to function mapping (`pg_event_trigger`) | The owner, approved read-only check | 2026-12-16 |
| C3 | `session_preload_libraries` | The owner, approved read-only check | 2026-12-16 |

The results were passed to the repository review as text. They were not
re-run by the reviewer, and the full function body is not stored in this
repository; the properties below are as reported.

## Observed facts

### H1, row by row

| Row | Observed | Assessment |
|---|---|---|
| 01 | `17.12` | Pass: 16 or later. |
| 02–03 | `postgres`, `postgres` | Pass. |
| 04 | `superuser=f createrole=t createdb=t bypassrls=t replication=t inherit=t` | Pass. The bootstrap needs only `superuser=f createrole=t`. See interpretation I6. |
| 05 | (empty) | Pass. Informational. |
| 06 | `scram-sha-256` | Pass. |
| 07–08 | `postgres`, `true` | Pass. |
| 09 | `pg_database_owner` | Pass. `postgres` owns the database (row 07), so rows 10–11 hold. |
| 10–11 | `true`, `true` | Pass. |
| 12 | Default privileges of `postgres` for sequences, functions and tables **in schemas `public` and `storage` only**, to `postgres`, `anon`, `authenticated`, `service_role` | Pass: no effect on Dinsii objects (I1). |
| 13–17 | `supabase_admin`, `supabase_auth_admin`, `true`, `true`, `true` | Pass. |
| 18 | `ddl` | **Open: decision C4** (R1). |
| 19–23 | `none` (each) | Pass. The project is empty; the full-setup path (runbook §3) applies. |
| 24 | `ensure_rls` (ddl_command_end, owner `postgres`, enabled `O`) and six Supabase triggers owned by `supabase_admin`: `issue_graphql_placeholder`, `issue_pg_cron_access`, `issue_pg_graphql_access`, `issue_pg_net_access`, `pgrst_ddl_watch`, `pgrst_drop_watch` | Followed up with C1 and C2. Technically acceptable (I2–I4). |
| 25 | `none` | Pass. No sign-up trigger on `auth.users`. |
| 26 | `rls_auto_enable()` (kind `f`, owner `postgres`, SECURITY DEFINER, no extension) | Followed up with C1. Technically acceptable (I4). |
| 27 | `none` | Pass. The bootstrap's ADMIN OPTION rule will hold. |
| 28–29 | `none` | Pass. |
| 30 | `pg_stat_statements, pgaudit, plpgsql, plpgsql_check, pg_cron, pg_net, pgsodium, auto_explain, pg_tle, plan_filter, supabase_vault` | `supautils` is not in this list; C3 shows it is loaded another way (I5). |

### C1: `public.rls_auto_enable()`

- Owner `postgres`; SECURITY DEFINER.
- `search_path` pinned to `pg_catalog` in the function's settings.
- Reads `pg_catalog.pg_class` and builds schema-qualified identifiers for its
  dynamic SQL.
- Acts on the command tags `CREATE TABLE`, `CREATE TABLE AS` and
  `SELECT INTO`, and only on tables in schema `public`.
- Runs `ENABLE ROW LEVEL SECURITY`. It does **not** force RLS.
- Catches `WHEN OTHERS` and logs the failure instead of aborting the DDL
  transaction.

### C2: event trigger mapping

- `ensure_rls` calls `rls_auto_enable()`.
- Event `ddl_command_end`; tags `CREATE TABLE`, `CREATE TABLE AS`,
  `SELECT INTO`; enabled `O` (fires in normal sessions).

### C3: `supautils`

- `session_preload_libraries = supautils`.

## Technical interpretation

These follow from the facts above and from the repository. They are
reasoning, not observations on staging.

**I1. Row 12 does not reach Dinsii objects.** PostgreSQL applies default
privileges by the new object's owner. The entries belong to `postgres` and
are limited to `public` and `storage`.
- Every object from migrations 000–007, `alembic_version` included, is owned
  by `dinsii_migrator` (`migrations/env.py` refuses any other role).
- Schema `app` is owned by `dinsii_migrator`
  (`scripts/db_bootstrap.sql:166`).
- The anchor schema and table are owned by `postgres` but live in
  `identity_anchor` (`db_bootstrap.sql:210–216`). The bootstrap creates no
  object in `public`; it only grants on the schema (`:148–149`).
- Defence in depth: the bootstrap revokes everything from PUBLIC and the
  three API roles on the anchor (`:218–233`) and asserts the exact grants
  (`:445–475`); the migrations revoke from the API roles on every table
  (`migrations/versions/003_rls.py:351`, `004_curriculum.py:259`,
  `005_lesson_content.py:375`, `007_learning.py:410`); H5 re-checks
  (`docs/db-checks.sql`, `supabase_api_roles_hold_table_rights`).

**I2. H3 (bootstrap): `ensure_rls` changes nothing.** The bootstrap's only
`CREATE TABLE` is `identity_anchor.auth_users` (`db_bootstrap.sql:211`),
outside `public`, which the function does not target. Its other statements
(roles, grants, schemas, policies) do not carry the trigger's tags.

**I3. H4 (migrations): `ensure_rls` fires but cannot interfere.**
- It fires once for every table and partition the migrator creates in
  `public`: 29 `CREATE TABLE` statements, `alembic_version` first, and 7
  `activity_log` partitions created through
  `app.create_activity_log_partition` (counted in the offline
  `alembic upgrade head --sql` output, runbook H2). The migrations use
  neither `CREATE TABLE AS` nor SQL `SELECT INTO`; the `SELECT … INTO` in
  `007_learning.py:257` and `:300` are PL/pgSQL assignments inside function
  bodies, not DDL.
- The function runs as `postgres`. `postgres` is not a superuser and does
  not own these tables, and the bootstrap gives it no INHERIT or SET on
  `dinsii_migrator` (only the ADMIN OPTION PostgreSQL records for a role's
  creator; `db_bootstrap.sql:160–170` and the assertions). So its
  `ALTER TABLE … ENABLE ROW LEVEL SECURITY` is expected to fail with an
  ownership error.
- That error is caught by `WHEN OTHERS`. A PL/pgSQL exception block rolls
  back only to its own internal savepoint, so the migration's transaction
  continues. `alembic_version`, created inside migration 000's transaction
  (see the runbook's H2 notes), is not affected.
- If the `ALTER` did succeed, the result would still be harmless: it only
  enables, never forces, so the owner keeps access to `alembic_version`,
  and every Dinsii table and partition is enabled **and forced** by the
  migrations themselves (`002_platform.py:201–202`, `003_rls.py:419–420`,
  `004_curriculum.py:249–250`, `005_lesson_content.py:365–366`,
  `007_learning.py:399–400`).
- Expected side effect: a logged failure from the function for each of
  those tables. If such messages appear in the H4 output or the logs, they
  are expected and are not an H4 failure. The log level used is not
  recorded.

**I4. No privilege escalation through `rls_auto_enable()`.** An event
trigger function runs in the session of whoever issued the DDL, and
`dinsii_migrator` holds CREATE on `public` (`db_bootstrap.sql:148`). With
`search_path` pinned to `pg_catalog` and every reference qualified, the
migrator's session `search_path` cannot redirect the function to an object
planted in `public`. This rests on the C1 properties as reported.

**I5. `supautils` is active in every session.** `session_preload_libraries`
loads it at the start of each backend session, which includes sessions
opened through the pooler. Row 30 alone could not show this. What it permits
`postgres` to do (role creation, `GRANT … WITH INHERIT/SET`, the
transaction-local `createrole_self_grant` setting) is still untested. H3 is
the first test, and it fails safely: one transaction, `ON_ERROR_STOP=1`, an
assertion block, so a refusal leaves nothing behind
(`docs/db/supabase-provisioning.md` §3a).

**I6. The administrator has BYPASSRLS.** This confirms the difference from
the local emulation noted in provisioning §2. It does not affect the
bootstrap, whose attribute checks cover only the Dinsii roles
(`db_bootstrap.sql:263–275`). It is one more reason why `postgres` is never
used by the API or by Alembic, which both refuse it.

## Unresolved risks and open items

**R1. DDL logging (row 18): decision C4, open.** With `log_statement = ddl`,
the bootstrap's `CREATE ROLE … PASSWORD 'SCRAM-SHA-256$…'` statements are
written to the server log. `pgaudit` is also loaded (row 30); its settings
were not checked, so assume it may log them too. A verifier is not the
password, but it can be attacked offline: `scripts/scram_verifier.py` uses
4,096 iterations (`:29`).
- Setting the passwords later with psql's `\password` does **not** avoid
  this. It keeps the cleartext password out of the logs, but it still sends
  the verifier in an `ALTER ROLE … PASSWORD` statement, which
  `log_statement = ddl` logs too.
- C4 is the owner's explicit decision, recorded with the date. It is not
  assumed. The options include:
  1. accept that verifiers are logged, with long, randomly generated
     passwords for `dinsii_migrator` and `dinsii_api` (far beyond the
     16-character minimum), and record the log retention and who can read
     the project's logs;
  2. change the logging for the run, if the platform allows it: a settings
     change, which needs its own approval.

**R2. `supautils` behaviour on the bootstrap's statements.** Untested until
H3 (I5).

**R3. Custom roles through the pooler and `verify-full`.** Untested until H3
(TLS as `postgres`) and the proposed H3-check (`dinsii_migrator`).

**R4. The function can change.** `rls_auto_enable()` and `ensure_rls` belong
to the platform and the project settings, not to this repository. Repeat C1
and C2, read-only and approved like any hosted step, on the day of H4, and
after any platform upgrade or change to the automatic-RLS setting. Any
difference from the facts above is a stop until it is reviewed.

**R5. Not covered by the tests.** The local emulation
(`tests/bootstrap/00_supabase_stubs.sql`) creates no event triggers, so the
interaction in I3 is reasoned, not tested. A separate code change could add
an emulated trigger; it is not part of this document.

## Decisions

| Item | Technical recommendation | Owner decision |
|---|---|---|
| Row 04 (administrator attributes) | Accept; no action | Pending |
| Row 12 (default privileges) | Accept; no action | Pending |
| Row 18 (DDL logging) | Decide C4 (R1) | **Pending: C4** |
| Rows 24 and 26 (`ensure_rls`, `rls_auto_enable()`) | Accept; leave both unchanged; repeat C1 and C2 before H4 (R4) | Pending |
| Row 30 and C3 (`supautils`) | Accept; H3 tests the behaviour (R2) | Pending |

The runbook gate (§2) requires a decision for each finding in rows 04, 18
and 24–30 before any hosted step. "Pending" means none has been recorded.

## What still blocks H3

From `docs/integration/DINSII_DEPLOYMENT_RUNBOOK.md` §2:
- the owner's decisions above, C4 in particular;
- development credentials F1/F2: rotation not recorded, or the owner's
  written decision on whether they block staging (runbook §5);
- the workstation checklist (runbook §5);
- staging credentials generated and stored independently (runbook §5a);
- the backup record (runbook §6);
- the owner's written G4 approval naming `lpopjhjlsunmpwuvlylh` for H3.

G7 is unchanged and is not needed for H3, which uses no real data.
