# Initial audit: database foundation for the six-step MVP journey

**Date:** 8 December 2026
**Branch:** `feat/dinsii-six-step-database-foundation`, created from `main` at `1560752` ("Initialize Dinsii backend baseline").
**Working tree before the change:** clean, except an untracked `docs/` folder (`docs/planning/**`). It was left untouched.
**Scope:** a local implementation only. Nothing in this audit or in this branch connected to Supabase or to any remote database.

---

## 1. Source documents

All three sources named in the task were found and read. They were not found in the repository. They are on the `D:\` drive, as `docs/planning/backend-execution/01-current-system-audit.md` already recorded.

| Document | Location | SHA-256 (first 8) | Sections read |
|---|---|---|---|
| Dinsii Production Architecture Blueprint v1.0 | `D:\Dinsii_Production_Architecture_Blueprint.md` | `3858f419` (matches the planning docs) | §10 (all of it, including 10.5 and 10.6), §11.4–11.5, §13, §14 |
| Dinsii MVP Execution Manual, December 2026 | `D:\Dinsii_MVP_Execution_Manual_December_2026.pdf` | `2136afc5` (matches) | §3.2, §4–§6, §7.2–7.4, §8.1–8.7, §9.3–9.5, §10.3, §12, Day 4, Day 8 and Day 11 plans |
| Dinsii Database Execution Plan | `D:\Dinsii_Database_Execution_Plan.md` | (not recorded earlier) | All |

Order of precedence, as the documents state it: the Manual's `[DC]` design changes override the Blueprint (Manual §3.2). The Database Execution Plan sets the reduced scope, and it says the exact columns come from the Blueprint and the Manual.

## 2. Existing architecture (verified from the files)

| Area | What exists | Evidence |
|---|---|---|
| Web framework | FastAPI app factory `create_app()`, CORS without wildcards, a shared error envelope `{"error": {code, message, details}}` | `app/main.py`, `app/core/errors.py` |
| Settings | `pydantic-settings`, prefix `DINSII_`, reads `.env`, validates Supabase URLs and allows asymmetric JWT algorithms only | `app/core/config.py`, `app/core/supabase_urls.py` |
| Authentication | Supabase JWT verification through JWKS: `kid` lookup, a 5-minute key cache, `iss`, `aud`, `exp`, `iat` and `sub` required, HS* and `none` rejected | `app/services/auth.py`, `app/api/deps.py` |
| Data access | **PostgREST over HTTP** with the user's own JWT and the anon key (`app/db/postgrest.py`). No SQLAlchemy, no asyncpg, no Alembic | `app/db/*`, `pyproject.toml` |
| Endpoints | `GET /api/v1/health`, `GET /api/v1/me` (returns `{id, email}` from the token), organizations, batches, attendance summary | `app/api/v1/routes/*.py` |
| Migrations | Four raw SQL files for an **attendance** domain, applied by hand with `psql` | `db/migrations/001–004_*.sql` |
| Seed | `db/seed/development_seed.sql` (attendance domain) | |
| Tests | 410 tests: 406 pass and 4 skip (live Supabase and the optional local `psql` migration test). `ruff` is clean. No mypy configuration | `tests/` |
| CI | None. `.github/` contains only third-party tool hooks, no workflow | |
| Docker | None | |

## 3. Current database implementation (legacy)

The legacy SQL creates `public.profiles`, `organizations`, `organization_memberships`, `batches`, `students`, `attendance_sessions` and `attendance_records`. It:

- grants `SELECT` on every table to `authenticated` and reads them through the Supabase Data API (PostgREST);
- uses **`SECURITY DEFINER`** helpers (`is_org_member`, `has_org_role`) and `SECURITY DEFINER` triggers;
- has no `dinsii_migrator`, `dinsii_api` or `dinsii_system` roles, and no `FORCE ROW LEVEL SECURITY`.

This conflicts with Manual T8 and §8.5 (no rights for `anon` or `authenticated`; forced RLS) and with Manual §8.3 (helpers are `SECURITY INVOKER`). The Database Execution Plan says: "Do not reuse the legacy PostgREST migrations or repository."

## 4. Missing components (against the task and the sources)

- PostgreSQL 17 local environment (Docker Compose) and an Alembic setup.
- The SQLAlchemy 2.x async engine, sessions, request context (`set_config('app.user_id', …, true)`) and the `SET LOCAL ROLE dinsii_system` helper.
- `scripts/db_bootstrap.sql` and the CI stub `tests/bootstrap/00_supabase_stubs.sql` (Manual §7.3a, §8.2).
- Migrations 000–004 with forced RLS, grants and append-only triggers.
- `docs/db-checks.sql` (Manual §8.7) and `docs/db/schema-notes.md`.
- A CI workflow, and tests that connect as the restricted roles.

## 5. Compatibility risks

| # | Risk | Impact | Handling in this branch |
|---|---|---|---|
| C1 | Legacy and new schemas use the same table names (`profiles`, `organizations`, `students`) with different columns | The new migrations cannot run on a database where the legacy SQL was applied | Alembic targets a fresh database. The legacy SQL is kept, not executed, and marked legacy. Reconciling the Supabase dev project is a separate, approved step (Database Execution Plan Step 0.3) |
| C2 | The attendance endpoints depend on PostgREST and the legacy tables | They stop working against a database built by the new migrations | The endpoints and their tests are left unchanged. Attendance is out of scope for the MVP (Database Execution Plan §3.B) |
| C3 | The existing `GET /api/v1/me` returns `{id, email}`; the Blueprint contract returns `user_id, full_name, roles, children` | Changing the shape breaks clients and existing tests | Fields are added only. `id` and `email` stay, and the profile fields appear only when the database is configured |
| C4 | Manual paths (`/v1/...`, `/students/{id}/consents`, `/auth/child-login`, `/curriculum`) differ from the paths proposed in the task (`/api/v1/consent`, `/children/login`, `/curriculum/subjects`) | Frontends built against frozen contract v0.1 (Manual §12.3) would break | Implemented endpoints keep the repository's `/api/v1` prefix. Each path difference is listed in `schema-notes.md` §7 for a decision |
| C5 | `app.main` calls `create_app()` at import time and reads `.env` | Importing the app reads local Supabase values | Unchanged. The new database settings stay optional, and the tests pass `_env_file=None` |
| C6 | `.env` holds real Supabase values | They could leak into commits or tests | `.env` is git-ignored. The new tests use only `DINSII_TEST_PG_ADMIN_URL`, restricted to loopback hosts, and never fall back to `.env` |

## 6. Specification conflicts and gaps found

| # | Finding | Source | Effect |
|---|---|---|---|
| S1 | `student_onboarding_answers` is required by journey step 5, but the Manual creates it in **migration 005 (learning)**, and the Database Execution Plan's scope table omits it | Manual §8.1, Day 11; Blueprint §10.5; Database Execution Plan §3.A | Not created. Onboarding endpoints are **BLOCKED** until the scope decision is made |
| S2 | The onboarding allow-list of keys is not specified ("Keys from an allow-list") | Manual §12.1 | Onboarding is **BLOCKED** |
| S3 | Chapter and concept titles exist only in `chapter_translations` and `concept_translations`, which the Database Execution Plan defers | Blueprint §10.5; Database Execution Plan §3.A | The curriculum endpoints return codes and ordering only, with no titles |
| S4 | Which consent document kinds are "required" is not specified | Blueprint §13.1, Manual Day 8 | `POST` consent is **BLOCKED** |
| S5 | `config_versions.created_by` is `NOT NULL REFERENCES profiles(id)`, yet Day 4 asks for config seeds inside migration 002 | Blueprint §10.6, Manual Day 4 | A migration cannot seed config without a profile, and a profile needs a Supabase Auth user. Config seeding is deferred to a script |
| S6 | Child creation and child login need the Supabase Auth admin API and the password grant (Manual §9.4–9.5) | Manual §3.2 R-1, R-2 | Out of bounds for this task. Only the database side (lockout counters) is implemented |
| S7 | Blueprint §10.5 says every table has `id`, `created_at` and `updated_at`, while the §10.6 SQL omits some of them (`consents`, `chapter_concepts`, `user_roles.updated_at`, `invitations.updated_at`) | Blueprint | The §10.6 SQL is followed where it exists (Manual §8.4 says to use it). The §10.5 legend is applied only to tables without SQL. Listed per table in `schema-notes.md` |
| S8 | Migration 000 must create schema `app`, but the bootstrap gives `dinsii_migrator` no `CREATE` on the database | Manual §8.1, §8.2 | The bootstrap creates `app` with `AUTHORIZATION dinsii_migrator`. Migration 000 only verifies the schema and its owner, so the migrator holds no `CREATE` on the database (resolved 2026-12-09) |
| S9 | `profiles.id REFERENCES auth.users(id)` needs `REFERENCES` on `auth.users` for `dinsii_migrator` | Manual §8.4 | Not possible on Supabase: a custom role cannot reference `auth.users`. **Resolved 2026-12-09** with the administrator-owned `identity_anchor.auth_users` (`docs/db/identity-anchor.md`) |
| S10 | Manual §7.3 names unprefixed variables (`DATABASE_URL_API`); the repository uses the `DINSII_` prefix | Manual §7.3 | The repository convention is kept: `DINSII_DATABASE_URL_API`. The migrator URL is read only by Alembic |
| S11 | The Manual's Day 1 says "Postgres 15 or 16 to match Supabase"; the task mandates PostgreSQL 17 | Manual Day 1 | PostgreSQL 17 is used, and the role grant uses the PG16+ `WITH INHERIT FALSE, SET TRUE` syntax. The bootstrap therefore requires PostgreSQL 16 or later; on 15 it stops before changing anything ([supabase-provisioning.md](supabase-provisioning.md) §3a) |

## 7. Files requiring modification or creation

| File | Action |
|---|---|
| `pyproject.toml` | Add SQLAlchemy, asyncpg, Alembic, pytest-asyncio and mypy; configure mypy and pytest-asyncio |
| `app/core/config.py` | Add the optional `database_url_api` and pool settings |
| `app/main.py` | Create and dispose of the database engine in the lifespan |
| `app/api/deps.py`, `app/api/v1/router.py` | Request-scoped database context; new routers |
| `app/api/v1/routes/users.py` | Extend `GET /me` with additive fields |
| New: `app/db/{base,session,roles}.py`, `app/db/models/`, `app/domain/{identity,consent,curriculum}/` | Infrastructure and domain code |
| New: `alembic.ini`, `migrations/` | Migration runner and revisions 000–004 |
| New: `docker-compose.yml`, `scripts/db_bootstrap.sql`, `tests/bootstrap/00_supabase_stubs.sql` | Local PostgreSQL 17 |
| New: `docs/db-checks.sql`, `docs/db/schema-notes.md`, `.github/workflows/ci.yml` | Checks, notes, CI |
| `README.md`, `.env.example` | Documentation |
| `db/migrations/*.sql`, `db/seed/*.sql`, `app/db/postgrest.py` | **Not modified** (legacy, kept) |

## 8. Recommended migration strategy

1. Treat `db/migrations/*.sql` as frozen history. Never run them together with the Alembic chain.
2. Alembic, as `dinsii_migrator`, is the only path for schema changes. Revisions `000_baseline` → `001_identity` → `002_platform` → `003_rls` → `004_curriculum` follow Manual §8.1 and the order in the task.
3. Before the first Alembic run against the Supabase dev project, export its current DDL (Database Execution Plan Step 0.3). If the legacy tables are present, an approved, separate decision chooses between a fresh project and an expand/contract rename. This branch does not make that decision.
4. Every revision has a real `downgrade()`. `001` and `004` destroy data on downgrade, and their docstrings say so.
5. `migrations/env.py` refuses to run as a superuser or as a role with `BYPASSRLS`. That prevents objects from being owned by the wrong role.
