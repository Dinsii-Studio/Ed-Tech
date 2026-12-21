# Dinsii Studio Backend

FastAPI backend for the Dinsii Studio platform. The API verifies Supabase Auth
access tokens and exposes organization-scoped attendance reads backed by
PostgreSQL Row Level Security (RLS).

## Implemented scope

Phase 1 foundation:

- FastAPI application factory with a versioned API under `/api/v1`
- Environment-driven configuration using Pydantic Settings
- `GET /api/v1/health` with a non-secret health payload
- Consistent JSON error envelope for HTTP, validation, and unexpected errors
- CORS configured from environment variables, with wildcard origins rejected

Phase 2 authentication:

- Supabase access-token verification using the project's published JWKS
- Asymmetric signature verification with issuer, audience, expiry, and key-ID checks
- JWKS caching and signing-key rotation support
- Reusable `get_current_user` dependency returning a typed user object
- `GET /api/v1/me` protected endpoint returning a minimal user response

Phase 3 organization-scoped attendance reads:

- PostgreSQL schema for organizations, memberships, batches, students,
  attendance sessions, and attendance records
- Fail-closed schema migration: RLS is enabled and client privileges are
  revoked inside migration 001 before it commits
- Transactional migrations for schema, RLS policies, and an attendance summary RPC
- Read-only authenticated database access: no client INSERT, UPDATE, or DELETE
  grants or policies in Phase 3
- User-token PostgREST access: every data request sends the verified user token
  and the public anon key, never the service-role key
- Database-backed role authorization plus RLS as an independent authorization boundary
- Audit fields enforced by PostgreSQL triggers
- Composite batch keys that block student/session batch reassignment once
  attendance records exist
- `GET /api/v1/organizations`
- `GET /api/v1/batches?organization_id=<uuid>`
- `GET /api/v1/attendance/summary?organization_id=<uuid>&batch_id=<uuid>`
- Development-only, explicitly guarded seed data
- Static SQL contract tests, mocked API/client tests, optional disposable
  PostgreSQL tests, and optional skipped live Supabase tests

### Current rollout status

The migration and seed files are included in this repository but have **not**
been applied to a live Supabase project. Migration 001 is fail-closed: it
enables RLS and revokes client privileges before it commits. Migration 002 adds
read-only SELECT grants and policies and revokes `CREATE` on the `public`
schema from `public`, `anon`, and `authenticated`.

Phase 3.2 hardens every SQL function with `SET search_path = pg_catalog,
pg_temp` and fully schema-qualified references. The `SECURITY DEFINER` helpers
`is_org_member` and `has_org_role` therefore cannot resolve attacker-created
objects from `public` or `pg_temp`.

Phase 3.3 makes the `service_role` boundary explicit. Supabase bootstrap
default privileges can grant `ALL` on new `public` tables and functions to
`service_role`. Migrations 001 and 002 now revoke all application-table
privileges from `service_role`, remove its default table/function grants for
objects created by the migration role, and deny it `EXECUTE` on the RLS helper
functions and attendance summary RPC. The runtime API still uses only the anon
key plus each user's verified access token. The destructive isolation test now
also covers students and attendance sessions, and cleanup failures are reported
without hiding an original test failure. No live Supabase project was contacted
for this phase.

Phase 3.4 hardens the optional destructive live test. It now requires an exact
expected Supabase project reference plus a separate disposable-environment
confirmation, and validates those settings before creating any Auth users or
database fixtures. Project names containing `dev` or `test` are never treated as
proof that a project is disposable. The test also passes PostgreSQL connection
settings to `psql` through libpq `PG*` environment variables instead of putting a
password-bearing DSN in the subprocess argument list. No live Supabase project
was contacted for this phase either.

Phase 3.6 binds the destructive test's effective PostgreSQL target to the
expected project. The DSN and `DINSII_SUPABASE_URL` must independently identify
the same configured project reference before any user or fixture is created.
Direct `db.<project-ref>.supabase.co` connections and Supabase pooler
connections using `*.pooler.supabase.com` with the `postgres.<project-ref>` user
are supported. URI query overrides are applied before validation. Target-changing
indirection such as `service`, `servicefile`, `hostaddr`, host lists, and Unix
sockets is rejected. Only URI-format DSNs are supported; keyword/value
connection strings fail closed. Both the live and local migration harnesses now
build a minimal child environment containing only `PATH`, platform-specific
variables needed on Windows, and libpq `PG*` settings. The parent environment's
Supabase keys, access tokens, original DSN, and unrelated secrets are not
inherited. The local migration harness no longer places the DSN in `psql` argv.
No live Supabase project was contacted for this phase.

Phase 3.10 adds `004_harden_default_privileges.sql`. It must run as the same
migration owner that owns `public.attendance_records`; the migration fails closed
if it is executed by a different role. It revokes per-schema and global default
privileges for tables, sequences, and functions from `PUBLIC`, `anon`,
`authenticated`, and `service_role` for future objects created by that owner.
It also revokes direct `EXECUTE` on the trigger functions, reasserts the minimum
`authenticated` grants for the RLS helpers and summary RPC, and denies schema
`CREATE` to every application role while requiring the migration owner to retain
it. The local PostgreSQL test now creates future table, sequence, function, and
trigger probes and proves that triggers still execute after direct trigger
function `EXECUTE` is revoked. No live Supabase project was contacted for this
phase.

The automated suite validates the SQL files statically and tests the API and
PostgREST client with fakes and mocked HTTP transports. It does not prove that
RLS policies work against a real Supabase database. Apply and verify the
migrations in a disposable development Supabase project before relying on this
phase. Local PostgreSQL smoke verification is useful but is not a substitute
for a real Supabase/PostgREST RLS test. In this phase the static and mocked
suites passed and the migration contract passed against a disposable
PostgreSQL 16 database. No live Supabase project was contacted. The live
two-organization test has **not** been run; it is skipped until disposable
development credentials are supplied.

## Not implemented yet

- API endpoints that create or update attendance records, sessions, students,
  batches, memberships, or organizations
- Authenticated database write grants and write policies; direct client DML is
  denied in Phase 3
- Organization onboarding and membership provisioning
- Automatic profile creation from `auth.users`
- Custom login, password storage, token issuance, or token refresh
- Deployment or production infrastructure (CI: `.github/workflows/backend.yml` at the repository root)

The backend verifies tokens; it does not issue them. The JWKS is fetched only
when a protected endpoint verifies a token, then cached by key ID. The health
endpoint reports configuration presence but does not test Supabase connectivity.

## Project structure

```text
.
├── app/
│   ├── main.py                 # Application factory, lifespan, service wiring
│   ├── api/
│   │   ├── deps.py             # Auth, token forwarding, and data dependencies
│   │   └── v1/
│   │       ├── router.py       # Version 1 router
│   │       └── routes/
│   │           ├── attendance.py
│   │           ├── batches.py
│   │           ├── health.py
│   │           ├── organizations.py
│   │           └── users.py
│   ├── core/
│   │   ├── config.py           # Pydantic Settings
│   │   └── errors.py           # Error envelope and exception handlers
│   ├── db/
│   │   ├── errors.py           # Data access exception types
│   │   ├── models.py           # Internal record types and role constants
│   │   ├── postgrest.py        # User-token PostgREST repository
│   │   └── protocols.py        # Repository contract
│   ├── schemas/
│   │   ├── attendance.py       # Organization, batch, and summary schemas
│   │   ├── auth.py             # Verified claims and user schemas
│   │   ├── errors.py           # ErrorResponse schemas
│   │   └── health.py           # HealthResponse schemas
│   └── services/
│       ├── attendance.py       # Authorization and percentage logic
│       ├── auth.py             # JWKS-backed JWT verification
│       └── health.py           # Health business logic
├── db/
│   ├── migrations/
│   │   ├── 001_create_attendance_schema.sql
│   │   ├── 002_enable_rls_and_policies.sql
│   │   ├── 003_attendance_summary_rpc.sql
│   │   └── 004_harden_default_privileges.sql
│   └── seed/
│       └── development_seed.sql
├── tests/
│   ├── fixtures/
│   │   └── test-ca-cert.pem
│   ├── auth_helpers.py
│   ├── conftest.py
│   ├── fakes.py
│   ├── test_auth.py
│   ├── test_config.py
│   ├── test_health.py
│   ├── test_live_supabase.py
│   ├── test_live_supabase_safety.py
│   ├── test_migrations.py
│   ├── test_phase3_api.py
│   ├── test_postgres_migrations.py
│   ├── test_postgres_migrations_safety.py
│   ├── test_postgres_target_binding.py
│   ├── test_postgres_tls_policy.py
│   ├── test_postgrest_repository.py
│   └── test_startup.py
├── .env.example
├── .gitignore
├── pyproject.toml
└── README.md
```

## Prerequisites

- Windows 10 or 11
- Python 3.11 or newer (3.12 recommended)
- PowerShell 7 or Windows PowerShell 5.1
- A Supabase project for authentication and PostgreSQL/PostgREST data access
- VS Code with the Python extension (recommended)

Verify Python from PowerShell:

```powershell
py --version
```

## Windows PowerShell setup

The workspace currently lives at the path below. If you rename the folder to
`Dinsii-Backend`, use that name in the `cd` command instead.

```powershell
cd "C:\Users\hp\OneDrive\Desktop\Ed-Tech_Backend"
```

Create and activate a virtual environment:

```powershell
py -3.12 -m venv .venv
Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass
.\.venv\Scripts\Activate.ps1
```

If `py -3.12` is unavailable, replace it with `python` in the first command.
The `Set-ExecutionPolicy` command only affects the current PowerShell process.

Install dependencies in editable mode with development tools:

```powershell
python -m pip install --upgrade pip
python -m pip install -e ".[dev]"
```

CI installs from the hashed lockfile `requirements.txt` instead; see
[Dependency lockfile](#dependency-lockfile). It is resolved for Linux, so on
Windows keep using the command above.

Create your local environment file:

```powershell
Copy-Item .env.example .env
```

`.env` is ignored by Git. Keep all real credentials there and never commit them.
The application and default test suite start without Supabase credentials.
Protected endpoints require a configured Supabase project and a valid user
access token. Attendance endpoints also require the Phase 3 migrations.

## Dependency lockfile

`pyproject.toml` declares the direct dependencies and their allowed ranges, and it
stays the only place to edit them. `requirements.txt` is the lockfile compiled
from it with [pip-tools](https://pip-tools.readthedocs.io/): every runtime and
development dependency, transitive ones included, pinned to one version with
SHA-256 hashes, plus `setuptools`, the build backend of the editable install.
CI installs only from it:

```bash
pip install --require-hashes -r requirements.txt
pip install --no-deps --no-build-isolation -e .
pip check
```

The project itself is not in the lockfile: pip refuses editable requirements in
hash-checking mode ("there is no single file to hash"), and pip-compile would
record the editable line as an absolute path of the machine that generated it.

**Target platform.** The lockfile is resolved for CI: Linux (Ubuntu 24.04),
CPython 3.12. pip-compile resolves for the interpreter it runs on and writes no
environment markers, so the file contains Linux-only packages (for example
`uvloop`) and omits Windows-only ones (for example `colorama`). Do not install
it on Windows; use `python -m pip install -e ".[dev]"` there. That install is
not locked: pip resolves the newest versions allowed by `pyproject.toml`, so a
Windows environment can run newer versions than CI. Compare with
`requirements.txt` (`python -m pip freeze`) when a failure appears in only one
of the two.

**Tool versions.** Generated with pip-tools 7.7.0 (pip 26.3) on CPython 3.12.3.
Regenerate with the same pip-tools version, so that changes in the file come
from dependencies, not from the tool.

**Regenerate** in `backend/`, on Linux with Python 3.12 (for example WSL Ubuntu
24.04; there `python3 -m virtualenv` works when `python3-venv` is not installed):

```bash
python3.12 -m venv /tmp/piptools
/tmp/piptools/bin/pip install "pip-tools==7.7.0"
/tmp/piptools/bin/pip-compile --extra dev --generate-hashes --allow-unsafe \
  --build-deps-for editable --strip-extras --output-file requirements.txt pyproject.toml
```

The same command is recorded at the top of `requirements.txt`. Without
`--upgrade`, pip-compile keeps every existing pin that still satisfies
`pyproject.toml`, so regenerating does not move versions by itself.

**Changing dependencies on purpose:**

- Add or remove a dependency, or change a range, in `pyproject.toml`, then
  regenerate. CI's `pip check` fails if `pyproject.toml` requires something the
  lockfile does not satisfy.
- Upgrade one package within its range: add `--upgrade-package <name>`
  (repeatable).
- Upgrade everything within the ranges: add `--upgrade`.
- Commit `pyproject.toml` and `requirements.txt` together, and review the pin
  changes in the pull request.

## Six-step MVP database foundation (local PostgreSQL 17)

This is a new database foundation for the six-step journey: parent sign-up, child profile, consent, child login, onboarding and curriculum. It is built with SQLAlchemy 2.x, asyncpg and Alembic, and runs against a **local** PostgreSQL 17 only. Nothing here connects to Supabase.

The legacy `db/migrations/*.sql` attendance files are unchanged and are not run by Alembic.

**Design and status documents:**

- [docs/db/INITIAL_AUDIT.md](docs/db/INITIAL_AUDIT.md): the repository audit, plus specification gaps S1–S11.
- [docs/db/schema-notes.md](docs/db/schema-notes.md): tables, roles, policies, additions and the API path mapping.
- [docs/db-checks.sql](docs/db-checks.sql): catalog checks. Every check must return zero rows; the one `-- info:` block lists unrelated objects in `public` and is not a check.

### Architecture

| Layer | Location |
|---|---|
| Routes (HTTP only) | `app/api/v1/routes/{users,parents,consent,curriculum,health}.py` |
| Explicit authorization, rules and queries | `app/domain/<area>/service.py`, `app/domain/policies.py` |
| Engine, request transaction, RLS context | `app/db/session.py` |
| System-role writes | `app/db/roles.py` (`SET LOCAL ROLE dinsii_system`) |
| ORM models (mirror only; never create tables) | `app/db/orm/` |
| Schema changes, grants and policies | `migrations/versions/000–007` (Alembic) |
| Role bootstrap (one time, per environment) | `scripts/db_bootstrap.sql` (SCRAM verifiers from `scripts/scram_verifier.py`) |
| Supabase read-only preflight | `scripts/supabase_preflight_readonly.sql` ([docs/db/supabase-provisioning.md](docs/db/supabase-provisioning.md)) |

Every request runs in one transaction as `dinsii_api`, starting with:

```sql
set_config('app.user_id', <verified sub>, true)
```

RLS enforces isolation in the database. The services check roles, consent state and scope again in Python.

### Local setup

Docker is required.

1. Start PostgreSQL 17. It listens on 127.0.0.1:55432 only. Choose your own password.

   ```powershell
   $env:DINSII_LOCAL_PG_PASSWORD = Read-Host "Local postgres password"
   docker compose up -d --wait
   ```

2. Create the roles, once per database. On plain PostgreSQL, run the stubs first. They create `auth.users`, the Supabase roles and a non-superuser stand-in for Supabase's `postgres`, so the setup matches Supabase.

   The bootstrap takes SCRAM verifiers, never plaintext passwords. `scripts/scram_verifier.py` prompts for each password without echoing it and prints only the verifier.

   ```powershell
   docker compose exec -T postgres psql -U postgres -d dinsii_local -v ON_ERROR_STOP=1 -f /dinsii/bootstrap/00_supabase_stubs.sql
   $migratorVerifier = python scripts/scram_verifier.py   # 16+ printable ASCII characters
   $apiVerifier = python scripts/scram_verifier.py
   docker compose exec -T postgres psql -U postgres -d dinsii_local -v ON_ERROR_STOP=1 -v migrator_verifier="$migratorVerifier" -v api_verifier="$apiVerifier" -f /dinsii/scripts/db_bootstrap.sql
   ```

   Locally the bootstrap runs as the superuser. The tests and CI run it as the non-superuser `supabase_postgres_emu`, as it must run on Supabase. The script also creates `identity_anchor.auth_users`, the only link to `auth.users` ([docs/db/identity-anchor.md](docs/db/identity-anchor.md)).

3. Migrate as `dinsii_migrator`. Alembic refuses superuser and BYPASSRLS roles.

   ```powershell
   $env:DINSII_DATABASE_URL_MIGRATOR = "postgresql://dinsii_migrator:<password>@127.0.0.1:55432/dinsii_local"
   alembic upgrade head        # also: alembic current, alembic history, alembic downgrade -1
   alembic upgrade head --sql  # print the SQL without connecting
   ```

4. Run the API as `dinsii_api`. The settings accept only `dinsii_api` on loopback, or `dinsii_api.<project-ref>` on the approved Supabase Session Pooler.

   ```powershell
   $env:DINSII_DATABASE_URL_API = "postgresql://dinsii_api:<password>@127.0.0.1:55432/dinsii_local"
   uvicorn app.main:app --reload
   ```

   `GET /api/v1/readyz` returns 200 `{"status": "ready", "tls": false}` locally. It returns 200 only when the database answers, the API's role is neither a superuser nor BYPASSRLS, and any required TLS is verified.

5. Verify the catalog:

   ```powershell
   psql "$env:DINSII_DATABASE_URL_MIGRATOR" -f docs/db-checks.sql
   ```

   Every check must return zero rows. The final `unrelated_public_objects` block
   is informational: it lists objects in `public` that are not Dinsii's.

### Supabase development and staging databases (Session Pooler)

There are two Supabase projects. They are separate; development is not staging:

| | Development | Staging |
|---|---|---|
| Project | `dinsii-studio-dev` | `dinsii-studio-staging` |
| Project reference | `fipatjxwpbmcvllbyxyl` | `lpopjhjlsunmpwuvlylh` |
| API user | `dinsii_api.fipatjxwpbmcvllbyxyl` | `dinsii_api.lpopjhjlsunmpwuvlylh` |

The API connects to either one through the Shared Session Pooler:

- Host `aws-1-ap-south-1.pooler.supabase.com`, port 5432. Both projects share this host.
- User `dinsii_api.<project-ref>`, matching `DINSII_SUPABASE_URL`. For staging this is `dinsii_api.lpopjhjlsunmpwuvlylh`.
- `verify-full` TLS with the Supabase root CA in `DINSII_DATABASE_SSL_ROOT_CERT`.

The host name does not identify the project; the `.<project-ref>` suffix of
the user name does. Check the project reference before every database
operation. The rule, and what is verified and what is pending for staging,
are in [docs/db/supabase-provisioning.md](docs/db/supabase-provisioning.md) §0.

Anything else is refused at startup. Setup, CA placement, secret handling and the opt-in read-only smoke test are described in [docs/db/supabase-connection.md](docs/db/supabase-connection.md).

Alembic refuses remote hosts unless `DINSII_ALEMBIC_ALLOW_REMOTE_HOST` names the exact host. Migrations against Supabase are not authorized at present.

### Endpoints

| Endpoint | Status |
|---|---|
| `GET /api/v1/me` | Built: profile, roles and linked children. Without a database it returns `{id, email}`. |
| `POST /api/v1/me/bootstrap` | Built: creates the parent profile and role, with an audit row. Idempotent. Does not store the token's email; anonymous sessions get 403 ([supabase-provisioning.md](docs/db/supabase-provisioning.md) §4). |
| `GET /api/v1/parents/children` | Built. |
| `GET /api/v1/consent-documents/current` | Built. |
| `GET /api/v1/curriculum/subjects` | Built. |
| `GET /api/v1/curriculum/subjects/{subject_id}/chapters` | Built. |
| `POST /parents/children` | Blocked (see schema-notes). |
| `POST /consent` | Blocked (see schema-notes). |
| child login | Blocked (see schema-notes). |
| onboarding | Blocked (see schema-notes). |
| `GET /api/v1/cms/concepts`, `GET /api/v1/cms/concepts/{id}` | Built (content staff). The detail includes the lesson: `title_en`, `summary_en`, `video`, `key_points`, `questions` with options and `is_correct`. |
| `GET /api/v1/cms/staff` | Built (super_admin only): `{items: [{id, full_name, roles, created_at}]}`. No email or phone. |
| `GET /api/v1/cms/students` | Built (super_admin only): keyset pages of `{id, display_name, board, grade, status, created_at}` (`after` = previous `next_cursor`). Every call writes an audit_log row. |
| `POST /api/v1/cms/content/concepts/{id}/transitions` | Built. `publish` requires a title, one real video, 3–8 key points and 5+ questions with exactly one correct option each. |

### Importing lesson content

`scripts/import_content.py` loads one chapter of lessons from a JSON file (format `dinsii-content/1`; example: [content/demo/class8_maths_ch1_rational_numbers.json](content/demo/class8_maths_ch1_rational_numbers.json), synthetic demo content). It runs as `dinsii_api` on behalf of a content publisher, so RLS, the approval lock and the audit trail apply. Concepts are upserted as drafts. Approved and published concepts are never changed. The board, grade and subject must already exist.

```powershell
$env:DINSII_DATABASE_URL_API = "postgresql://dinsii_api:<password>@127.0.0.1:55432/dinsii_local"
python scripts/import_content.py content/demo/class8_maths_ch1_rational_numbers.json --actor <publisher profile id> --dry-run
python scripts/import_content.py content/demo/class8_maths_ch1_rational_numbers.json --actor <publisher profile id>
```

### Staff accounts and demo data (scripts)

There is no admin UI for these. Both scripts run as `dinsii_api` (least privilege; RLS and the audit log apply) and support `--dry-run`. Each docstring explains the role choice.

1. Create the user in the Supabase dashboard (Authentication → Users → Add user, email and password). Copy its UUID.
2. Link it to Dinsii. The first super_admin needs no `--actor`; every later run names an existing super_admin:

   ```powershell
   python scripts/provision_staff.py <auth user uuid> --name "Full Name" --role super_admin
   python scripts/provision_staff.py <auth user uuid> --name "Full Name" --role content_publisher --actor <super_admin uuid>
   ```

   Only `super_admin`, `content_publisher`, `content_editor` and `mentor` are accepted. `mentor` opens the CMS Admin / Mentor workspace (sample data, badged) and grants no data access yet; an account with both `mentor` and a content role opens the mentor workspace.
3. Seed the synthetic demo data (board CBSE, grades 1–10, language en, subject English, the "Demo School (synthetic)" organization and 12 fake Grade 8 students without logins). For an existing synthetic organization, `--students 0` skips student creation. Existing Maths rows are retained. Persistent execution remains blocked.

Keep academic drafts, keys, rights evidence and signed reviews in restricted, unsynced storage outside Git. Verify the exact revision checksum before review and again after any transfer. Never use private files in CI. The English API-01 examples are sanitized client snapshots. Importer tests use independent synthetic content.

The shared chapter importer refuses tenant-owned chapters and concepts. It preserves the spelling of ASCII concept codes. Reuse an existing code exactly. It refuses case-only variants and ambiguous historical matches. Authorized imports serialize with a transaction advisory lock under PostgreSQL READ COMMITTED, including dry runs. Direct SQL and independent writers do not participate in this protocol. Resolve any historical conflicts by separate staff review, never automatic renaming.

   ```powershell
   python scripts/seed_demo.py --actor <super_admin uuid> --dry-run
   ```

### Tests

```powershell
python -m pytest -q                      # unit + API contract + static migration checks
$env:DINSII_TEST_PG_ADMIN_URL = "postgresql://postgres:<password>@127.0.0.1:55432/postgres"
python -m pytest -q tests/integration    # migrations, constraints, RLS, catalog, API
ruff check . ; mypy
```

How the integration suite works:

- It accepts loopback hosts only.
- It creates and drops its own `dinsii_test_*` databases.
- It generates random role passwords.
- It checks every RLS rule by connecting as `dinsii_api` or `dinsii_system`, never as a superuser.

CI (`.github/workflows/backend.yml` at the repository root) runs all of this against a throwaway PostgreSQL 17 container; `.github/workflows/secrets.yml` runs gitleaks over the whole history on every pull request. The required checks on main are `backend-tests`, `cms-tests` and `secrets-gitleaks`.

## Supabase setup

1. Create or select the Supabase project for the backend.
2. Copy the project URL from the Supabase dashboard, for example
   `https://<project-ref>.supabase.co`, into `DINSII_SUPABASE_URL`.
3. Copy the public anon (or publishable) key into `DINSII_SUPABASE_ANON_KEY`.
   This key is used for PostgREST requests together with each user's token.
   It is not an authorization bypass; RLS still applies.
4. Confirm the project uses asymmetric JWT signing keys (ES256 or RS256).
   Supabase publishes the matching public keys at:
   `https://<project-ref>.supabase.co/auth/v1/.well-known/jwks.json`
5. Set `DINSII_SUPABASE_JWT_AUDIENCE=authenticated`. This is the audience for
   normal signed-in users. Anonymous and service-role tokens are rejected.
6. Leave `DINSII_SUPABASE_JWT_ISSUER` and `DINSII_SUPABASE_JWKS_URL` blank to
   derive them from `DINSII_SUPABASE_URL`, or set them explicitly when using a
   custom domain or non-standard deployment.
7. Restart the API after changing `.env`.

The backend does not use the service-role key for normal requests. Leave
`DINSII_SUPABASE_SERVICE_ROLE_KEY` blank unless a separately reviewed
administrative process needs it. Never send a service-role key to a client.

## Legacy attendance migrations (`db/migrations`): do not apply to `dinsii-studio-dev` or `dinsii-studio-staging`

> **Legacy. Do NOT apply these files to the `dinsii-studio-dev` or
> `dinsii-studio-staging` Supabase databases.**
>
> - The current Dinsii database foundation is created only by
>   `scripts/db_bootstrap.sql` followed by the Alembic migrations
>   `migrations/versions/000_baseline.py` to `007_learning.py`. See
>   [Six-step MVP database foundation](#six-step-mvp-database-foundation-local-postgresql-17),
>   [docs/db/supabase-provisioning.md](docs/db/supabase-provisioning.md) and
>   [docs/db/supabase-connection.md](docs/db/supabase-connection.md).
> - The legacy files below create `public.profiles`, `public.organizations` and
>   `public.students`, the same names that Alembic migration `001_identity`
>   creates. Applying them to either project makes the Alembic migrations
>   fail and leaves a schema the foundation does not expect.
> - The legacy attendance and PostgREST endpoints (`/attendance`, `/batches`,
>   `/organizations`, which read through `{DINSII_SUPABASE_URL}/rest/v1`) are
>   **not** part of the current Dinsii database foundation. On a project
>   provisioned with the foundation they have no tables to read and answer with
>   errors. Nothing from these files has been migrated into Alembic.
>
> The legacy files are kept unchanged for reference only. The text below
> describes them as they were written for a separate, disposable attendance
> project.

These files are version-controlled but are not run automatically at application
startup. No migration has been applied to Supabase in this repository's current
history. They were written to be applied in order to a separate, disposable
development Supabase project that does **not** use the Alembic foundation.
Migration 004 is a forward hardening migration; do not edit migrations
001-003 in an environment that has already applied them.

1. `db/migrations/001_create_attendance_schema.sql`
2. `db/migrations/002_enable_rls_and_policies.sql`
3. `db/migrations/003_attendance_summary_rpc.sql`
4. `db/migrations/004_harden_default_privileges.sql`
5. `db/seed/development_seed.sql` only after the explicit seed guard is enabled

Migration 004 must be applied by the same migration owner that owns the
application tables created by 001-003. It checks the owner of
`public.attendance_records` and fails closed if `current_user` is different.
`ALTER DEFAULT PRIVILEGES` without `FOR ROLE` applies only to the role executing
the statement, so using the wrong role would leave the real migration owner's
future-object defaults unchanged. The runtime application is not the migration
owner: PostgREST queries run as `authenticated` with the anon key plus the
user's verified JWT. `service_role` is not an application data-access role.

Each file is individually transactional. Migration 001 is intentionally
fail-closed: it creates the tables, enables RLS on all of them, and revokes
access from `public`, `anon`, and `authenticated` before committing. Therefore:

- If 001 fails, its transaction rolls back and no tables remain.
- If 002 fails, the tables remain RLS-enabled and inaccessible to clients.
- If 003 fails, the read tables remain protected, but the summary RPC is absent.
- If 004 fails, the tables and RPC remain functional, but the future-object
  default privileges are not hardened; fix the migration-role error and rerun it.
- Do not apply 001 alone and leave 002 for later without understanding that it
  is a locked-down schema state, not an open one.

In that separate legacy project, open each file in the Supabase SQL editor and
run the whole file. A PostgreSQL connection from a secure machine is also
possible. Use the Session Pooler (port 5432; the transaction pooler on 6543 is
not used anywhere in this repository) and verify the server certificate
against the project's CA certificate. That certificate is downloaded from the
dashboard (Project Settings → Database → SSL configuration) and stored outside
the repository. Prefer libpq environment variables so that no DSN appears in a
command-line argument list, and let psql prompt for the password:

```powershell
# Set these only in the current process. Use placeholders, never committed values.
$env:PGHOST = "aws-1-ap-south-1.pooler.supabase.com"   # Session Pooler of THAT legacy project
$env:PGPORT = "5432"
$env:PGUSER = "postgres.<legacy-project-ref>"
$env:PGDATABASE = "postgres"
$env:PGSSLMODE = "verify-full"
$env:PGSSLROOTCERT = "$env:USERPROFILE\.dinsii\supabase-ca-<legacy-project-ref>.crt"   # that project's own CA file
# No PGPASSWORD: psql prompts for the password (-W) and does not echo it.
psql -X -q -W -v ON_ERROR_STOP=1 -f db/migrations/001_create_attendance_schema.sql
psql -X -q -W -v ON_ERROR_STOP=1 -f db/migrations/002_enable_rls_and_policies.sql
psql -X -q -W -v ON_ERROR_STOP=1 -f db/migrations/003_attendance_summary_rpc.sql
psql -X -q -W -v ON_ERROR_STOP=1 -f db/migrations/004_harden_default_privileges.sql
```

Do not put the database connection string or credentials in source files,
screenshots, tickets, or chat. The service-role API key is not a substitute for
a PostgreSQL connection string.

The migrations create tables in the `public` schema, retain RLS, grant only
SELECT to `authenticated`, deny client DML, and create the invoker-scoped
`get_attendance_summary` RPC. They also revoke `CREATE` on schema `public` from
`public`, `anon`, and `authenticated`, and all functions use `SET search_path =
pg_catalog, pg_temp` with schema-qualified `public`/`auth` references. Migration
004 additionally revokes direct `EXECUTE` on the trigger functions and denies
schema `CREATE` to `service_role` while requiring the migration owner to retain
it. If the Supabase API does not immediately see the new function, refresh the
PostgREST schema cache in the dashboard or restart the API.

The intended database privilege model is:

| Role | Existing application tables | Future tables / sequences / functions | RLS helpers / summary RPC | Trigger functions |
| --- | --- | --- | --- | --- |
| `PUBLIC` | No privileges | No default privileges | No `EXECUTE` | No `EXECUTE` |
| `anon` | No privileges | No default privileges | No `EXECUTE` | No `EXECUTE` |
| `authenticated` | `SELECT` only, filtered by RLS | No default privileges; grant explicitly | `EXECUTE` on read helpers/RPC only | No `EXECUTE` |
| `service_role` | No privileges | No default privileges | No `EXECUTE` | No `EXECUTE` |
| Migration owner | Owns the tables | Creates future objects; explicit grants required | Owns the functions | Owns the functions; triggers still execute |

Supabase default privileges are not treated as a deny rule. Supabase commonly
grants `ALL` on new `public` tables and functions to `anon`, `authenticated`,
and `service_role`. Migration 004 revokes the matching per-schema defaults and
also applies global default-privilege revokes. The global revokes are necessary
because a per-schema `REVOKE` cannot remove a global default, and PostgreSQL
grants `EXECUTE` on new functions to `PUBLIC` globally by default. The global
revokes apply to future objects created by the migration owner in every schema,
so future objects must receive explicit, reviewed grants in the migration that
creates them. In particular, a future extension function outside `public` may
need an explicit grant if application roles must call it.

Trigger functions are invoked by PostgreSQL's trigger mechanism without
requiring the invoking role to hold direct `EXECUTE` on the trigger function.
Migration 004 therefore revokes direct execution from every application role
while leaving the triggers operational. The local PostgreSQL contract test
proves both existing-trigger behavior and a future trigger fired by a non-owner
role after function `EXECUTE` was revoked.

`service_role` is not a data-access role for this application; it is used only
by the optional destructive live test's Auth Admin API calls. Keep service-role
credentials server-side. If a future administrative workflow needs
`service_role` table access, review and grant it explicitly in a new migration.

For repeatable deployments, use the Supabase CLI migration workflow or another
migration-history mechanism before the first remote application. Plain SQL
files without a migration table rely on the operator applying them exactly once
and in order.

### Development seed (legacy attendance schema)

Legacy, like the migrations above: **do not run it on `dinsii-studio-dev` or
`dinsii-studio-staging`**. It needs the legacy attendance tables, which those
databases do not have.

`db/seed/development_seed.sql` is development-only and must never be run in
production. It is separate from the migrations and is never executed by the
application at startup. It inserts fixed organization, batch, student, session,
and attendance IDs using the real IDs of two **synthetic development** Supabase
Auth users.

The seed refuses to run unless the current SQL session explicitly opts in:

```sql
set dinsii.seed = 'development-only';
```

Then run the whole seed file in the same SQL session. The guard is an
accidental-execution safeguard, not a security boundary.

Setup:

1. Create synthetic users `owner@example.test` and `teacher@example.test` in the
   separate, disposable legacy attendance project's Auth service (never
   `dinsii-studio-dev` or `dinsii-studio-staging`). Do not use real production identities or IDs.
2. Apply all four legacy migrations in order to that legacy project.
3. In the SQL editor or psql session, run `set dinsii.seed = 'development-only';`
   followed by `db/seed/development_seed.sql`.
4. Run it again if needed. Seed inserts use `on conflict ... do nothing`, so an
   existing membership role is never elevated or changed by a rerun.

The seeded January 2026 summary has three present, one absent, one late, and
one excused record. Its attendance percentage is 80.0 because excused records
are excluded from the percentage denominator. Unmarked attendance is not
treated as absent.

## Data access and RLS

Every data request is sent to `{DINSII_SUPABASE_URL}/rest/v1` with:

- `apikey: <DINSII_SUPABASE_ANON_KEY>`
- `Authorization: Bearer <verified user access token>`

The API first verifies the JWT locally using Supabase's JWKS. It then asks
PostgREST for data as the `authenticated` database role. RLS remains an
independent authorization boundary, so an application authorization bug cannot
silently grant access to another organization's rows.

Role behavior for Phase 3 database/API access is read-only:

| Resource | Owner | Admin | Teacher | Staff | Student | Parent |
| --- | --- | --- | --- | --- | --- | --- |
| List own organizations | yes | yes | yes | yes | yes | yes |
| List batches | yes | yes | yes | yes | no | no |
| Read attendance summary | yes | yes | yes | yes | no | no |
| Read students and sessions | yes | yes | yes | yes | no | no |
| Direct INSERT/UPDATE/DELETE | no | no | no | no | no | no |

Teachers are **organization-wide** for the current MVP: a teacher can read
attendance for any batch in an organization where the teacher has the
`teacher` role. There is no per-batch teacher assignment model yet.

Students and parents can list only their own organizations. They cannot read
batches, students, sessions, attendance records, or attendance summaries.

Client writes to every application table are denied by both missing grants and
missing write policies. Future attendance write endpoints must add their own
reviewed grants, policies, validation, and tests. Membership and organization
provisioning must use a trusted server-side administrative workflow in a later
phase. The runtime API does not use the service-role key.

`service_role` is not a data-access role for this application. The migrations
explicitly revoke all application-table privileges from it, and migration 004
removes both per-schema and global default table/sequence/function grants for
objects created by the migration role. It also cannot execute the RLS helper
functions, the attendance summary RPC, or the trigger functions, and it has no
`CREATE` privilege on schema `public`. Service-role credentials stay
server-side and are never sent by the API or the PostgREST repository.

RLS helper functions use `SET search_path = pg_catalog, pg_temp`, schema-qualify
every application and authentication object, and are executable only by the
`authenticated` role. Untrusted roles cannot create objects in `public`, so an
unqualified name cannot be hijacked there either. The attendance summary
function is `security invoker`; it applies RLS and also checks the caller's
organization role.

### Audit enforcement

`attendance_sessions.created_by` and `attendance_records.recorded_by` are
required and reference `auth.users`. A PostgreSQL trigger enforces them:

- On insert, `created_at` is set by the database.
- On insert through an authenticated request, the creator/recorder is forced to
  `auth.uid()`; a client cannot impersonate another user.
- Trusted server-side seed/import code without a JWT must provide a valid Auth
  user ID explicitly.
- On update, `created_at`, `created_by`, and `recorded_by` are immutable.
- Auth users with attendance history cannot be hard-deleted because the foreign
  keys use `on delete restrict`. This preserves attribution; a future privacy
  workflow must anonymize rather than delete those users.

Future correction workflows should add a separate `updated_by`/audit-log table
rather than mutating the original creator fields.

### Batch integrity

`attendance_records` stores the `batch_id` of both its session and student. Two
composite foreign keys require the record batch to match both the session and
student batch. As a result, changing a student's or attendance session's
`batch_id` while records exist is rejected by PostgreSQL foreign-key
enforcement. This is concurrency-safe because PostgreSQL enforces the
constraint under row locks; a separate application check is not the only
protection.

Changing a student or session batch is allowed only while no attendance records
reference it. Any future write endpoint must preserve this rule and set
`attendance_records.batch_id` correctly.

### Unmarked attendance

The percentage denominator is:

```text
present_count + absent_count + late_count
```

The numerator is:

```text
present_count + late_count
```

Excused records are excluded from both numerator and denominator. A student
with no attendance record for a session is **UNMARKED**: unmarked attendance is
not absent and does not enter the denominator.

The current schema does **not** return an `unmarked_count`. A reliable count
needs historical enrollment: `students.batch_id` is current state, and there is
no enrollment-date history. Counting today's batch roster against historical
sessions would invent enrollment data. Until enrollment history exists, the API
reports only recorded counts and the percentage; clients must not infer
unmarked attendance from `total_sessions * current_roster_size`.

Minimum schema change for reliable unmarked counts:

- Add a `student_batch_enrollments` table with `student_id`, `batch_id`,
  `organization_id`, `enrolled_from date`, and `enrolled_to date`.
- Prevent overlapping enrollment ranges for the same student.
- Maintain it whenever a student is created or moves between batches.
- For each session, count students enrolled in that batch on
  `session_date`, then subtract the session's attendance records to get
  unmarked. Do not backfill invented history.

Once that table exists, add `unmarked_count` to the summary RPC and response.
Do not change the percentage formula: unmarked still stays out of the
denominator.

## Run the API

```powershell
python -m uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

Open these URLs:

- Health: <http://127.0.0.1:8000/api/v1/health>
- Current user: <http://127.0.0.1:8000/api/v1/me>
- Organizations: <http://127.0.0.1:8000/api/v1/organizations>
- OpenAPI docs: <http://127.0.0.1:8000/docs>
- OpenAPI JSON: <http://127.0.0.1:8000/openapi.json>

The documentation routes (`/docs`, `/redoc`, `/openapi.json`) exist only when
`DINSII_ENVIRONMENT=development` is set (`.env.example` sets it). In every other
environment, and when the variable is not set at all, they answer 404.

Example health response:

```json
{
  "status": "ok",
  "service": "Dinsii Studio API",
  "version": "0.1.0",
  "environment": "development",
  "timestamp": "2026-01-01T00:00:00+00:00",
  "checks": {
    "api": "ok",
    "supabase_configuration": "not_configured"
  }
}
```

Example error response:

```json
{
  "error": {
    "code": "not_found",
    "message": "The requested resource was not found.",
    "details": null
  }
}
```

## Obtain a test access token safely

Create and confirm a dedicated Supabase test user. Do not use production
administrator credentials. The backend never receives the password; the token
request goes directly to Supabase Auth.

In PowerShell, keep the token only in process environment variables:

```powershell
$env:SUPABASE_URL = "https://<project-ref>.supabase.co"
$env:SUPABASE_ANON_KEY = "<anon-key>" # public client key, not service role

$body = @{
    email = "<test-user-email>"
    password = "<test-user-password>"
} | ConvertTo-Json

$session = Invoke-RestMethod `
    -Method Post `
    -Uri "${env:SUPABASE_URL}/auth/v1/token?grant_type=password" `
    -Headers @{
        apikey = $env:SUPABASE_ANON_KEY
        "Content-Type" = "application/json"
    } `
    -Body $body

$env:DINSII_TEST_TOKEN = $session.access_token
```

Do not paste the token into source files, tickets, screenshots, or chat. Clear
it when finished:

```powershell
Remove-Item Env:DINSII_TEST_TOKEN
Remove-Item Env:SUPABASE_ANON_KEY
```

## Use the attendance endpoints

`GET /api/v1/organizations` returns every organization in which the token's
user has a membership:

```powershell
Invoke-RestMethod `
    -Uri "http://127.0.0.1:8000/api/v1/organizations" `
    -Headers @{ Authorization = "Bearer $env:DINSII_TEST_TOKEN" }
```

```json
[
  {
    "id": "11111111-1111-4111-8111-111111111111",
    "name": "Dinsii Development Academy",
    "role": "owner"
  }
]
```

`GET /api/v1/batches` requires an organization ID:

```powershell
Invoke-RestMethod `
    -Uri "http://127.0.0.1:8000/api/v1/batches?organization_id=11111111-1111-4111-8111-111111111111" `
    -Headers @{ Authorization = "Bearer $env:DINSII_TEST_TOKEN" }
```

`GET /api/v1/attendance/summary` requires organization and batch IDs. The date
bounds are optional and inclusive:

```powershell
Invoke-RestMethod `
    -Uri "http://127.0.0.1:8000/api/v1/attendance/summary?organization_id=11111111-1111-4111-8111-111111111111&batch_id=22222222-2222-4222-8222-222222222222&date_from=2026-01-01&date_to=2026-01-31" `
    -Headers @{ Authorization = "Bearer $env:DINSII_TEST_TOKEN" }
```

Example response:

```json
{
  "organization_id": "11111111-1111-4111-8111-111111111111",
  "batch_id": "22222222-2222-4222-8222-222222222222",
  "date_from": "2026-01-01",
  "date_to": "2026-01-31",
  "total_sessions": 3,
  "total_attendance_records": 6,
  "present_count": 3,
  "absent_count": 1,
  "late_count": 1,
  "excused_count": 1,
  "attendance_percentage": 80.0
}
```

Attendance percentage is:

```text
(present + late) / (present + absent + late) * 100
```

Excused records are excluded from both the numerator and denominator. The
percentage is `0.0` when there are no present, absent, or late records, and is
rounded to two decimal places.

Endpoint behavior:

- Missing or invalid token: `401`
- No membership, or an insufficient role: `403`
- Batch does not belong to the requested organization: `404`
- Missing, malformed, or inverted date range: `422`
- Supabase authentication or database access unavailable: `503`

## Run tests and lint

```powershell
python -m pytest
python -m ruff check .
```

The test suite has four distinct layers:

1. **Static SQL contract tests** in `tests/test_migrations.py` inspect migration
   text for fail-closed RLS, read-only grants, audit triggers, batch foreign
   keys, and seed guards. They do not execute SQL.
2. **Mocked API/client tests** in `tests/test_phase3_api.py` and
   `tests/test_postgrest_repository.py` use a fake repository and mocked
   PostgREST transport. They prove application behavior, token forwarding, and
   percentage calculations, not database RLS.
3. **Optional real PostgreSQL tests** in `tests/test_postgres_migrations.py`
   apply all four migrations to a **disposable** local database and check
   fail-closed RLS, simulated Supabase per-schema and global default privileges,
   migration 004 rejection when executed by a non-owner role, future
   table/sequence/function/trigger probes, migration-owner schema `CREATE`,
   trigger execution after direct function `EXECUTE` revocation,
   `service_role` table/function/schema privilege denial, audit immutability,
   batch reassignment, seed behavior, and unmarked attendance. The probes use
   dedicated `privilege_probe` and `trigger_probe` roles so application-role
   privileges are not broadened for testing. The tests use a dedicated
   local-test configuration and are skipped unless
   `DINSII_TEST_LOCAL_POSTGRES_ALLOW_WRITES=1` is set together with a disposable
   target and `psql` availability. Targets are restricted to `localhost`,
   `127.0.0.1`, and `::1` unless a separate expected-host variable exactly
   matches an explicitly approved remote disposable host. They never reuse the
   live Supabase DSN. Never point them at a shared or production database.
4. **Optional live Supabase tests** in `tests/test_live_supabase.py` are split
   into read-only and destructive suites. They are skipped unless the required
   environment variables are set. The anonymous test requires an actual
   PostgREST 401/403 authorization failure, not an empty array. The
   two-organization isolation test creates and deletes synthetic Auth users and
   organization data; it requires the service-role key, an explicit write
   opt-in, an exact expected project reference, and a separate disposable
   environment confirmation, and must only target a disposable development
   project. Its safety configuration, PostgreSQL target binding, TLS policy,
   direct/pooler username validation, DSN format handling, and subprocess
   credential/environment handling are covered by unit tests in
   `tests/test_live_supabase_safety.py`,
   `tests/test_postgres_target_binding.py`, and
   `tests/test_postgres_tls_policy.py`, which run without contacting Supabase.
   Local migration gating is covered by
   `tests/test_postgres_migrations_safety.py`.

The default suite uses generated EC/RSA signing keys, a mocked JWKS endpoint, a
fake data repository, and mocked PostgREST transports. It does not contact
Supabase and does not contain real user credentials.

The optional real PostgreSQL test applies migrations to a disposable database
only when explicitly configured with its own isolated variables:

```powershell
$env:DINSII_TEST_LOCAL_POSTGRES_DSN = "postgresql://postgres:<password>@localhost:5432/disposable"
$env:DINSII_TEST_LOCAL_POSTGRES_ALLOW_WRITES = "1"
$env:DINSII_TEST_LOCAL_POSTGRES_CONFIRM_DISPOSABLE = "1"
python -m pytest -m integration tests/test_postgres_migrations.py
```

Set `DINSII_TEST_PSQL` if `psql` is not on `PATH`. It must name a single
executable path or executable name; extra psql arguments are rejected so the
validated `PG*` connection settings and stdin SQL cannot be overridden. This test creates Supabase-like
`anon`/`authenticated`/`service_role` roles, dedicated `privilege_probe`,
`trigger_probe`, and `migration_probe` roles, an `auth.users`/`auth.uid()` shim,
and simulated per-schema and global Supabase default grants. It creates and
drops temporary
future-object probes but leaves the bootstrap roles and seeded fixtures in
place, so run it only against an empty disposable database.

The local test is skipped by default and never falls back to
`DINSII_TEST_POSTGRES_DSN`. Once the write opt-in is enabled, missing or unsafe
configuration fails closed before any bootstrap SQL or migration runs. By
default the effective database host must be exactly `localhost`, `127.0.0.1`,
or `::1`. A private IP address is not treated as disposable merely because it is
private. Any other host is rejected unless
`DINSII_TEST_LOCAL_POSTGRES_EXPECTED_HOST` is set to the exact normalized
hostname of an explicitly approved disposable remote instance:

```powershell
$env:DINSII_TEST_LOCAL_POSTGRES_DSN = "postgresql://postgres:<password>@db.disposable.example.test:5432/disposable"
$env:DINSII_TEST_LOCAL_POSTGRES_EXPECTED_HOST = "db.disposable.example.test"
$env:DINSII_TEST_LOCAL_POSTGRES_ALLOW_WRITES = "1"
$env:DINSII_TEST_LOCAL_POSTGRES_CONFIRM_DISPOSABLE = "1"
```

The expected host is compared against the effective host after URI query
parameters are applied, so a `host` override is part of the validated target
and cannot bypass the allowlist. The expected-host value must be a bare
hostname; URLs, wildcards, host lists, socket paths, and values containing a
port are rejected. The DSN itself also rejects host lists, `hostaddr`,
`service`, and `servicefile`. The comparison is exact after lowercasing and
removing one trailing dot; a hostname that merely contains the approved value
is not accepted. Setting the expected host records operator approval only; it
does not prove that the remote database is disposable. Supabase-hosted
endpoints (`*.supabase.co`, `*.supabase.com`, or their bare domains) are always
rejected, even if the expected host names the same endpoint. Both
`DINSII_TEST_LOCAL_POSTGRES_ALLOW_WRITES` and
`DINSII_TEST_LOCAL_POSTGRES_CONFIRM_DISPOSABLE` must be enabled with the
case-insensitive values `1`, `true`, or `yes`.

The local harness translates the DSN into libpq `PG*` environment variables and
passes a minimal child environment to `psql`. The DSN and password never appear
in the `psql` argument list, and the parent process's Supabase keys, access
tokens, original DSN, and unrelated secrets are not inherited. `psql` runs with
`-X`, `-q`, `-w`, `-v ON_ERROR_STOP=1`, `-A`, and `-t`. Failure messages redact
the DSN and both raw and percent-encoded password forms.

The DSN must be a `postgresql://` or `postgres://` URI with a host, user, and
database. Keyword/value connection strings are not supported and are rejected
with a clear error. For the destructive live test, the effective target must
also bind to the expected Supabase project and satisfy the TLS policy described
below.

### Live Supabase tests (legacy attendance schema)

> **Do not run these against `dinsii-studio-dev` or `dinsii-studio-staging`.** `tests/test_live_supabase.py`
> exercises the legacy attendance schema (`batches`, `organizations`,
> attendance fixtures) through PostgREST and, for the destructive test, through
> the project's `postgres` connection. They belong to the separate legacy
> attendance project described in
> [Legacy attendance migrations](#legacy-attendance-migrations-dbmigrations-do-not-apply-to-dinsii-studio-dev-or-dinsii-studio-staging).
> The only live check intended for `dinsii-studio-dev` and `dinsii-studio-staging` is the opt-in,
> read-only `tests/supabase_smoke` test, run as `dinsii_api`
> ([docs/db/supabase-connection.md](docs/db/supabase-connection.md)).
> These tests read only process environment variables, never `.env`. They
> also skip unless the run sets the explicit opt-in
> `DINSII_TEST_LIVE_SUPABASE=legacy-attendance-project`, and they never run in
> CI. This matters because editors such as VS Code load `.env` into test runs
> by default: Supabase settings in `.env` alone can never trigger a live
> request. Never put the opt-in in `.env`.

The read-only membership test and the anonymous denial test are skipped unless
these variables are set:

```powershell
$env:DINSII_TEST_LIVE_SUPABASE = "legacy-attendance-project"   # per-run opt-in
$env:DINSII_SUPABASE_URL = "https://<project-ref>.supabase.co"
$env:DINSII_SUPABASE_ANON_KEY = "<anon-key>"
$env:DINSII_TEST_ACCESS_TOKEN = "<test-user-access-token>"
python -m pytest -m integration tests/test_live_supabase.py
```

`DINSII_TEST_ACCESS_TOKEN` must be a real Supabase Auth access token. The test
asks `/auth/v1/user` to validate it; it never decodes a JWT with signature
verification disabled. The anonymous test expects HTTP 401 or 403 with a
PostgREST JSON error such as `permission denied for table batches`. A 200
empty array is not accepted as proof of denial.

The two-organization isolation test is destructive by design. It is skipped by
default and every precondition must be satisfied explicitly:

```powershell
$env:DINSII_TEST_LIVE_SUPABASE = "legacy-attendance-project"   # per-run opt-in
$env:DINSII_SUPABASE_URL = "https://<project-ref>.supabase.co"
$env:DINSII_SUPABASE_ANON_KEY = "<anon-key>"
$env:DINSII_TEST_SUPABASE_SERVICE_ROLE_KEY = "<service-role-key>"
# Legacy attendance project only (never dinsii-studio-dev or dinsii-studio-staging). Every DSN must use
# verify-full with the project's CA certificate, downloaded from the dashboard
# (Project Settings -> Database -> SSL configuration) and stored outside the
# repository. Use the Session Pooler on port 5432; the transaction pooler
# (6543) is not used in this repository. The direct host db.<project-ref>.supabase.co
# is also accepted by the test but may be IPv6-only.
# Set this only for the current process, from a secret store; never in .env.
$env:DINSII_TEST_POSTGRES_DSN = "postgresql://postgres.<legacy-project-ref>:<password>@<region>.pooler.supabase.com:5432/postgres?sslmode=verify-full&sslrootcert=<absolute path to the project CA .crt>"
$env:DINSII_TEST_EXPECTED_PROJECT_REF = "<project-ref>"
$env:DINSII_TEST_CONFIRM_DISPOSABLE_DEV_ENV = "1"
$env:DINSII_TEST_LIVE_ALLOW_WRITES = "1"
# Optional when psql is not on PATH:
$env:DINSII_TEST_PSQL = "psql"
python -m pytest -m integration tests/test_live_supabase.py::test_live_two_organization_isolation
```

`DINSII_TEST_EXPECTED_PROJECT_REF` must be the bare project reference from the
Supabase URL. It is independently configured and never derived from the DSN.
The test extracts the reference from `DINSII_SUPABASE_URL` and requires an exact
match. It also validates the effective PostgreSQL target:
`DINSII_TEST_POSTGRES_DSN` must resolve to either
`db.<project-ref>.supabase.co` with the `postgres` database user, or a Supabase
pooler host under `*.pooler.supabase.com` with the exact
`postgres.<project-ref>` user. URI query parameters are applied before
validation, so a `host`, `port`, `user`, `dbname`, or `password` override is part
of the effective target. `service`, `servicefile`, `hostaddr`, host lists, and
Unix socket targets fail closed because they cannot be positively associated
with the expected project. A hostname that merely contains the expected
reference is not accepted.

Destructive live PostgreSQL connections also require `sslmode=verify-full` and
a readable PEM CA bundle in `sslrootcert`. Missing TLS, `disable`, `allow`,
`prefer`, `require`, `verify-ca`, and query overrides that attempt to weaken
`verify-full` are rejected before `psql` runs. The validated policy is exported
as `PGSSLMODE=verify-full` and `PGSSLROOTCERT=<ca path>`; certificate paths are
kept out of error messages.

Both `DINSII_TEST_LIVE_ALLOW_WRITES` and
`DINSII_TEST_CONFIRM_DISPOSABLE_DEV_ENV` are enabled by the case-insensitive
values `1`, `true`, or `yes`. Any other value, including `0`, `false`, `no`, or
blank, leaves the destructive test disabled. The separate human confirmation
means a project name containing `dev` or `test` is never accepted as evidence.
Once `DINSII_TEST_LIVE_ALLOW_WRITES=1` is set, missing or inconsistent safety
configuration fails the test before any Auth user or database fixture is
created rather than silently skipping. With the write opt-in unset, the test is
skipped.

It creates two synthetic Auth users through the Supabase Admin API, signs both
in through the password grant to obtain real Supabase Auth access tokens, and
creates two isolated organizations plus batch/student/session/attendance
fixtures through the disposable project's direct PostgreSQL connection. The
fixtures are written in one transaction. The test verifies that each user can
read only their own organization, batches, students, attendance sessions, and
attendance records, while the other organization's rows are invisible. A
cross-organization read is expected to return an empty PostgREST result, not a
401/403 authorization error. The test also verifies that anonymous access fails
with 401/403.

Cleanup always attempts database deletion and synthetic Auth user deletion,
even if the test body or one cleanup phase fails. Cleanup failures are logged,
attached to the original test failure when one exists, or raised as a test
failure when the test body otherwise passed. Cleanup targets only primary-key
IDs generated for the unique run; it never deletes by slug, email, or wildcard.
Never point this test at production or a shared project. Use a privileged
disposable development connection that can write the fixtures (for example, the
project's `postgres` connection), and keep the service-role key and database URL
in the test process environment only.

The test translates the PostgreSQL URI into libpq `PGHOST`, `PGPORT`, `PGUSER`,
`PGPASSWORD`, `PGDATABASE`, `PGSSLMODE`, `PGSSLROOTCERT`, and related `PG*`
environment variables. The `psql` subprocess receives no DSN or password in its
argument list, and failure messages redact the DSN and both raw and
percent-encoded password forms. The child process receives a minimal
environment containing only `PATH`,
Windows-specific platform variables when applicable, and the libpq `PG*`
settings; it does not inherit Supabase keys, access tokens, the original DSN, or
unrelated secrets. `psql` runs with `-X`, `-q`, `-w`, and `ON_ERROR_STOP=1`.

Only URI-format DSNs are accepted. Keyword/value connection strings are rejected
with a clear error, and query parameters that could redirect the connection
through an unvalidated service definition or address are rejected rather than
silently ignored.

If the write opt-in is absent, the tests are reported as skipped and no live
verification is claimed. Only run live tests against a disposable development
project with reviewed migrations. Do not use production credentials.

Local PostgreSQL can validate migration syntax, constraints, and simulated role
behavior if a disposable database is available. That is **not** Supabase
testing: Supabase's Auth helper functions, PostgREST role switching, JWT
handling, and schema cache must still be verified in a disposable Supabase
project.

## Configuration

Settings are read from environment variables prefixed with `DINSII_` and from
`.env`. Do not hard-code configuration in source files.

| Variable | Default | Purpose |
| --- | --- | --- |
| `DINSII_APP_NAME` | `Dinsii Studio API` | Service name shown in docs and health |
| `DINSII_APP_VERSION` | `0.1.0` | Application version |
| `DINSII_ENVIRONMENT` | `development` | `development`, `test`, `staging`, or `production`. **Set it explicitly in every deployment.** API docs are served only when it is set to `development` |
| `DINSII_REQUEST_MAX_BYTES` | `10000000` | Largest accepted request body in bytes (1 to 100,000,000); larger bodies get 413 |
| `DINSII_DEBUG` | `false` | Debug flag available to future code |
| `DINSII_API_V1_PREFIX` | `/api/v1` | Versioned API mount path |
| `DINSII_CORS_ORIGINS` | `http://localhost:3000` | Comma-separated allowed browser origins |
| `DINSII_SUPABASE_URL` | empty | Supabase project URL; required for JWT and data access |
| `DINSII_SUPABASE_ANON_KEY` | empty | Public client key used with user tokens for PostgREST |
| `DINSII_SUPABASE_SERVICE_ROLE_KEY` | empty | Server-only administrative key; not used by the API or data repository |
| `DINSII_SUPABASE_JWT_ISSUER` | derived | Optional issuer override; default is `<url>/auth/v1` |
| `DINSII_SUPABASE_JWKS_URL` | derived | Optional JWKS override; default is `<url>/auth/v1/.well-known/jwks.json` |
| `DINSII_SUPABASE_JWT_AUDIENCE` | `authenticated` | Required audience for signed-in user tokens |
| `DINSII_SUPABASE_JWT_ALGORITHMS` | `ES256,RS256` | Comma-separated asymmetric algorithms |

CORS never defaults to `*`. The application rejects wildcard origins at startup.
Set exact frontend origins for staging and production.

JWT verification supports only asymmetric algorithms from the configured list:
`ES256`, `ES384`, `ES512`, `RS256`, `RS384`, `RS512`, `PS256`, `PS384`,
`PS512`, and `EdDSA`. Symmetric algorithms such as `HS256` and `none` are
rejected by configuration and by the verifier. Supabase projects normally use
`ES256` or `RS256`.

## Authentication and authorization limitations

- The backend verifies Supabase access tokens; it does not implement login,
  password storage, token issuance, or token refresh.
- `app_metadata` is retained as signed application data, but authorization uses
  organization membership rows. `user_metadata` and role claims are never
  trusted for access control.
- Organization roles are database-backed. Membership changes are not exposed by
  the API in this phase.
- RLS is the final database authorization boundary. It must still be verified
  in a real development Supabase project after the migrations are applied.
- JWKS keys are cached for five minutes and refreshed when a new key ID appears.
  A cached key may still be used during a transient JWKS outage. There is no
  token revocation or introspection check beyond signature, issuer, audience,
  expiry, and standard claim validation.
- If authentication settings are missing, or the JWKS is unavailable and no
  cached key can be used, protected endpoints return `503` instead of treating
  the token as valid.
- If Supabase data access is not configured or PostgREST is unavailable,
  attendance endpoints return `503` with a generic error. Raw upstream errors
  and access tokens are not returned to clients.
- Supabase projects that still sign tokens with the legacy symmetric HS256
  shared secret are not supported. Migrate to asymmetric JWT signing keys.
- Use HTTPS for Supabase and for the API in production. Plain HTTP URLs are
  accepted only to support local Supabase development.

## Security notes

- `.env` files, keys, certificates, and virtual environments are ignored by Git.
- Secrets are stored as Pydantic `SecretStr` values and are never returned by
  the health endpoint or written to application logs.
- Access tokens are never logged or included in error responses.
- The service-role key is not used by normal API requests. Never expose it to a
  browser or mobile client.
- `service_role` has no privileges on application tables, RPCs, trigger
  functions, or schema `public`. Supabase per-schema and global default
  privileges are explicitly revoked rather than assumed absent; future objects
  require explicit grants.
- Direct `EXECUTE` on trigger functions is denied to application roles. Trigger
  execution does not depend on that grant, and the PostgreSQL contract test
  verifies existing and future triggers still fire.
- All authenticated client writes are denied in Phase 3: there are no INSERT,
  UPDATE, or DELETE grants or policies on application tables.
- Audit fields are enforced by PostgreSQL triggers, not by client convention.
- The health endpoint reports API liveness and Supabase configuration presence;
  it does not test Supabase connectivity.

## Frontend login integration

The frontend should authenticate directly with Supabase Auth and send the
resulting access token to this API:

1. Install the Supabase JavaScript client in the frontend project.
2. Configure it with the Supabase project URL and the public anon key. Never use
   the service-role key in a browser or mobile app.
3. Sign in with `signInWithPassword`, an OAuth provider, or another Supabase
   Auth flow. Supabase owns credential handling and session refresh.
4. Attach the session's `access_token` to backend requests as
   `Authorization: Bearer <access_token>`.
5. On a `401`, refresh the Supabase session or sign the user out. On a `403`,
   show an access-denied state. On a `503`, show a temporary unavailable state
   rather than forcing logout.
6. Send the frontend origin in `DINSII_CORS_ORIGINS` and restart the backend.
7. Do not log tokens. Do not store service-role credentials in client code.

Example request after Supabase login:

```js
const { data } = await supabase.auth.getSession();
const response = await fetch("http://127.0.0.1:8000/api/v1/organizations", {
  headers: {
    Authorization: `Bearer ${data.session.access_token}`,
  },
});
```

## Next phase

After the Phase 3 migrations are reviewed and verified in a development
Supabase project, the next work can add trusted membership provisioning,
attendance/session write endpoints, and broader organization management. Those
features are intentionally out of scope for this phase.
