# Dinsii database integration report

Date: 2026-12-09. Covers the local database work and readiness for hosted Supabase.
**No hosted database was contacted during this work.**

## 1. Tables and migrations involved

| Migration | Tables used by the new endpoints | Use |
|---|---|---|
| 001_identity | `profiles`, `user_roles`, `boards`, `grades` | caller context (every request); `/curriculum/reference` |
| 002_platform | `audit_log` | one row per CMS transition (INSERT as `dinsii_system`) |
| 003_rls | helper functions `app.current_user_id()`, `app.is_content_staff()`, `app.is_publisher()` | RLS |
| 004_curriculum | `subjects`, `chapters`, `concepts`, `chapter_concepts`, `concept_prerequisites` | CMS list, detail and transitions |

**No new migration.** Each new query runs as `dinsii_api` under the RLS
policies and grants that already existed:

- **Staff SELECT:** every status (`*_select … OR app.is_content_staff()`).
- **`concepts` UPDATE:** staff only. `WITH CHECK (status <> 'published' OR app.is_publisher())`,
  so the database refuses an editor who publishes, even if the API check failed.
- **`audit_log` INSERT:** only `dinsii_system`, reached by `SET LOCAL ROLE`
  inside the request transaction (`app/db/roles.py`).
- **Row lock:** `SELECT … FOR UPDATE` on the concept. Under RLS, `FOR UPDATE`
  needs the UPDATE policy, so only staff can lock.

Transaction handling: one request is one transaction (`Database.request()`).
The status update and the audit row commit together or not at all. The
tests confirm that a refused transition leaves both the status and
`audit_log` unchanged.

## 2. Local verification

- Database: Docker `postgres:17`, loopback only (`127.0.0.1:55432`).
- The harness creates a fresh `dinsii_test_<random>` database for each run. A
  non-superuser emulating Supabase runs the bootstrap; `dinsii_migrator` runs
  the migrations; every assertion uses `dinsii_api`. See `tests/integration/conftest.py`.
- Results: 357 database tests before the change and 379 after (22 new), all
  passing. They include migration up, down and up again, model drift, RLS,
  constraints, catalog checks, the bootstrap refusal matrix and security
  hardening.
- **Harness note:** the container's `POSTGRES_PASSWORD` no longer matches the
  real `postgres` password (the volume is older than the variable). Instead of
  changing your password, a separate local superuser `localtest_admin` was
  created for the harness. Its first name, `dinsii_test_admin`, was correctly
  flagged by `docs/db-checks.sql` as an "unexpected dinsii_ role", which
  confirms that check works. Remove it with `DROP ROLE localtest_admin;` when
  you no longer need it.

## 3. Constraint enforcement (verified)

| Constraint | Where verified |
|---|---|
| `difficulty 1–5`, `est_minutes 1–120`, unique `code`, `chapter_concepts` uniqueness | existing `test_constraints.py` |
| Only a publisher can write `published` (RLS) | existing `test_rls.py`; new transitions tests |
| Invalid state change refused, with nothing written | `test_invalid_transitions_conflict_and_change_nothing` |
| `audit_log` is append-only (trigger) | existing `test_rls.py` and `test_security_hardening.py` |

## 4. Hosted Supabase: preflight findings

Project `dinsii-studio-dev`, reference `fipatjxwpbmcvllbyxyl`, region ap-south-1
(Mumbai), PostgreSQL 17.12. The preflight that was run earlier was read-only.
The raw preflight output was **not available to this review**, so each
finding below states what it means and what to decide. None is resolved.

> **Scope note (2026-12-16).** This section covers the **development**
> project only. Staging is the separate project `dinsii-studio-staging`,
> `lpopjhjlsunmpwuvlylh`, created later. None of these findings carry over to
> staging. It needs its own read-only preflight and its own decisions. See
> `docs/db/supabase-provisioning.md` §0 for both project references.

| Finding | Why it matters | Decision needed |
|---|---|---|
| **Dashboard label "PRODUCTION"** | Every hosted step in this repository assumes a disposable development project. | The owner confirms in writing what this project is for. If it holds or will hold real users, the runbook needs a staging project first. |
| **Role attributes** (preflight rows 04, 27, 28) | The bootstrap refuses if any role without CREATEROLE or SUPERUSER can use `postgres`'s ADMIN OPTION on the Dinsii roles (row 27 must be `none`). On Supabase, `postgres` normally has CREATEROLE and BYPASSRLS but not SUPERUSER. | Paste rows 04, 27 and 28. If row 27 lists a role, decide whether to revoke that membership (Supabase support may be needed) or accept a documented exception. The script will not work around it. |
| **Event triggers** (row 24) | Supabase's own event triggers (for example `issue_pg_graphql_access`, `issue_pg_net_access` and `pgrst_ddl_watch`, plus any project-added ones) fire on every DDL statement the migrator runs. | List them with owner, function and enabled state. Confirm that none re-grants privileges on new `public` tables to `anon`, `authenticated` or `service_role`. Migrations 003 and 004 revoke those grants after creating each table, and `docs/db-checks.sql` re-checks afterwards, so a re-grant would show up as a finding, not silently. |
| **`public.rls_auto_enable()` SECURITY DEFINER** | This is most likely the function behind Supabase's "enable RLS automatically on new tables" event trigger. Because it is SECURITY DEFINER in `public`, its safety depends on (a) its owner, (b) a fixed `search_path` in `proconfig`, and (c) nobody else being able to replace it. `dinsii_migrator` has CREATE on `public` but cannot replace a function it does not own. | Run, read-only: `SELECT p.proowner::regrole, p.proconfig, p.prosecdef, pg_get_functiondef(p.oid) FROM pg_proc p WHERE p.oid = 'public.rls_auto_enable()'::regprocedure;`. Accept it only if the owner is a Supabase administrator and `search_path` is pinned. It is compatible with Dinsii, because every Dinsii table already does `ENABLE` and `FORCE ROW LEVEL SECURITY`. Do not drop or alter it as part of this work. |
| **DDL logging** (`log_statement`, row 18) | With `ddl` or `all`, the bootstrap's `CREATE ROLE … PASSWORD 'SCRAM-SHA-256$…'` statements appear in the server logs. They hold the verifier, not the password, but a verifier can be attacked offline. | Setting the role passwords afterwards with psql's `\password` does **not** avoid this: it keeps the cleartext out of the logs, but still sends the verifier in an `ALTER ROLE … PASSWORD` statement, which `log_statement = ddl` logs too. Decide explicitly: accept verifier-in-logs with long random passwords and limited log retention, or change the logging for the run (a settings change with its own approval). Note the log retention on the plan. (Corrected 2026-12-16; for staging see `docs/db/staging-h1-assessment-2026-12-16.md`, decision C4.) |

## 5. Role separation and access pattern (as designed; verified locally only)

| Role | Login | Purpose | Key restrictions |
|---|---|---|---|
| `postgres` (Supabase) | yes | runs the bootstrap only | never used by the API or Alembic |
| `dinsii_migrator` | yes | Alembic DDL | NOSUPERUSER, NOBYPASSRLS, NOINHERIT; owns schema `app`; refused for DML at run time |
| `dinsii_api` | yes | the API (Session Pooler, port 5432, verify-full TLS) | under RLS; `SET` (not `INHERIT`) into `dinsii_system` |
| `dinsii_system` | no | narrow writes: audit, bootstrap, consents | reached only through `SET LOCAL ROLE` inside a transaction |
| `anon`, `authenticated`, `service_role` | — | Supabase Data API | **all privileges revoked** on Dinsii tables, so PostgREST cannot read them |

The frontends never access the database directly. The CMS calls FastAPI only;
the only Supabase call it makes is the Auth password grant, which uses the
anon key.

## 6. Backup and rollback (for the hosted run)

- **Before:** confirm the plan's backup (daily backups or PITR) and take note of
  the latest restore point. On the free plan there is no PITR, so take a
  schema and data dump with `pg_dump` as `postgres` and store it encrypted,
  outside OneDrive.
- **Bootstrap rollback:** it is one transaction, so a failure leaves nothing.
  After a successful run, the roles and schemas can be removed only by an
  administrator. That procedure must be written and approved separately; it
  is deliberately not scripted here.
- **Migration rollback:** `alembic downgrade <rev>`. **Downgrading migration
  004, 003 or 001 drops tables and their data**, so it is forbidden on any
  project with real data. Restore from backup instead.
