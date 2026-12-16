# Connecting the API to the Supabase databases (development and staging)

**Audience:** engineers setting up or reviewing the API's database connection.

**Status (2026-12-08; environments updated 2026-12-16):**

- The connection code and its unit tests are complete.
- No connection to Supabase has been made yet. Nothing in this repository records a connection to either project.
- The roles `dinsii_api`, `dinsii_migrator` and `dinsii_system` may not exist on either Supabase database. Creating them and applying the migrations are separate remote changes. Each needs explicit approval naming the project reference.

## Environments

| | Development | Staging |
|---|---|---|
| Project | `dinsii-studio-dev` | `dinsii-studio-staging` |
| Project reference | `fipatjxwpbmcvllbyxyl` | `lpopjhjlsunmpwuvlylh` |
| `DINSII_SUPABASE_URL` | `https://fipatjxwpbmcvllbyxyl.supabase.co` | `https://lpopjhjlsunmpwuvlylh.supabase.co` |
| API user | `dinsii_api.fipatjxwpbmcvllbyxyl` | `dinsii_api.lpopjhjlsunmpwuvlylh` |
| Migrator user | `dinsii_migrator.fipatjxwpbmcvllbyxyl` | `dinsii_migrator.lpopjhjlsunmpwuvlylh` |

`docs/db/supabase-provisioning.md` §0 is the reference for these values. It
also records what is verified and what is pending. **Check the project
reference before every database operation** (the rule in that section).

## The target

| Setting | Value |
|---|---|
| Mode | Supabase **Shared Session Pooler** |
| Host | `aws-1-ap-south-1.pooler.supabase.com`, shared by both projects (below) |
| Port | `5432` (session mode). `6543` is the transaction pooler and is refused. |
| Database | `postgres` |
| User | `dinsii_api.<project-ref>`, where `<project-ref>` is the subdomain of `DINSII_SUPABASE_URL`. For staging this is `dinsii_api.lpopjhjlsunmpwuvlylh`. |
| TLS | `verify-full`, using the Supabase root CA certificate |

**The host does not identify the project.** The Shared Session Pooler is
regional: development, staging and other projects on the same regional pooler all use the
same host and port. The pooler routes on the user name's `.<project-ref>`
suffix. The code's host allowlist therefore cannot tell staging from
development. What keeps a connection on the intended project is the reference
in `DINSII_SUPABASE_URL`, which the user name must match. Set it for the
intended project, and check it, every time.

## What the API enforces at startup

The rules live in `app/core/db_connection.py` and are applied by `Settings`.

1. **Host and user allowlist.**
   - On a loopback host, the user must be exactly `dinsii_api`.
   - On any other host, the host must be the approved pooler host and the port must be 5432.
   - The user must be exactly `dinsii_api.<project-ref>`. The project ref is taken from `DINSII_SUPABASE_URL`, never from the database URL.
   - Every other role is refused, including `postgres` and other privileged or internal roles.
2. **TLS.**
   - Every non-loopback host uses `verify-full`.
   - The client builds an explicit `ssl.SSLContext` that trusts **only** the CA file in `DINSII_DATABASE_SSL_ROOT_CERT`; system roots are not loaded.
   - The context requires a valid certificate, checks the hostname, and requires TLS 1.2 or later.
   - The weaker modes `disable` and `require` are refused off loopback.
   - The database URL may not carry query parameters, so `?sslmode=`, `?ssl=` and `?host=` cannot weaken or contradict these settings.
3. **Credentials.**
   - These passwords are refused: anything JWT-shaped, `sb_secret_…` and `sb_publishable_…` keys, and any value equal to the configured anon or service-role key.
   - Validation errors never echo the input (`hide_input_in_errors`).
   - Messages name the variable and the rule, never the URL, user, host or password.
4. **Environment.** In `staging` and `production`, a `DINSII_DATABASE_URL_API` found in a `.env` file makes startup fail. It must come from the real process environment, for example a secret manager.
5. **Pool.** Each worker process uses these settings:
   - `pool_pre_ping=True`
   - `pool_recycle` from `DINSII_DATABASE_POOL_RECYCLE_SECONDS`, default 1800
   - asyncpg connect timeout from `DINSII_DATABASE_CONNECT_TIMEOUT_SECONDS`, default 5
   - `application_name=dinsii-api`
   - prepared-statement caches disabled, with unique statement names, because the pooler may serve consecutive statements from different server connections
   - size and overflow configurable

   Pool size plus overflow, multiplied by the number of workers, must stay under the pooler's client limit.
6. **Readiness.** `GET /api/v1/readyz` returns `{"status": "...", "tls": true|false}`.
   - It reports TLS for the API-to-pooler hop, read from the client side of the connection. `pg_stat_ssl` would describe only the pooler's own link to PostgreSQL.
   - When `verify-full` is configured and the connection's certificate was not verified, it answers 503 `tls_required`.
   - Failures answer 503 `unavailable`, and log only the exception type.

## Placing the CA certificate

1. Download the certificate from **each** project's own dashboard: **Project Settings → Database → SSL configuration → Download certificate**. Check the project reference in the dashboard URL before downloading.
2. Store one file per project, **outside the repository**, with the project reference in the file name:

   | Project | File (Windows) | File (elsewhere) |
   |---|---|---|
   | Staging | `%USERPROFILE%\.dinsii\supabase-ca-lpopjhjlsunmpwuvlylh.crt` | `~/.dinsii/supabase-ca-lpopjhjlsunmpwuvlylh.crt` |
   | Development | `%USERPROFILE%\.dinsii\supabase-ca-fipatjxwpbmcvllbyxyl.crt` | `~/.dinsii/supabase-ca-fipatjxwpbmcvllbyxyl.crt` |

   Keep them separate even if the two downloads turn out to be identical: the path then names the project, and a session that mixes a staging user with the development file is visible at a glance. Record each file's SHA-256 (`Get-FileHash`, or `sha256sum` outside Windows) when it is downloaded, and again alongside the approval for each step that uses it (`docs/db/supabase-provisioning.md` §0). The file is public, so its hash is not a secret. As a backstop, `.gitignore` excludes `*.crt`, `*.cer`, `*.pem` and `*.key`.
3. Point `DINSII_DATABASE_SSL_ROOT_CERT` (and `PGSSLROOTCERT` for `psql`) at the absolute path of the **target** project's file. Its reference must match `DINSII_SUPABASE_URL` and the user name. The certificate is public; the password is the secret.

## Secret management

- Never commit `DINSII_DATABASE_URL_API` with a real password. `.env` is git-ignored, and in staging and production the URL is accepted only from the process environment.
- `dinsii_api` has its own **database** password, set when the role is created with `scripts/db_bootstrap.sql -v api_verifier=...`. Only its SCRAM verifier is passed, which `scripts/scram_verifier.py` produces. It is never a Supabase API key.
- The service-role key is not used by the database code at all. `app/db` and `app/domain` never read it (there is a test for this).
- Development and staging credentials are independent: every password and key is the project's own, and none is copied, reused or tried against the other project. Which staging credentials exist and how they are protected is in `docs/integration/DINSII_DEPLOYMENT_RUNBOOK.md` §5a.

## Session setup (PowerShell, staging)

The values below are for staging, `lpopjhjlsunmpwuvlylh`. For development, use
`fipatjxwpbmcvllbyxyl` in **all three** places. The project reference in
`DINSII_SUPABASE_URL`, in the user name and in the CA file name must be the
same.

```powershell
$env:DINSII_SUPABASE_URL = "https://lpopjhjlsunmpwuvlylh.supabase.co"
$env:DINSII_DATABASE_URL_API = "postgresql://dinsii_api.lpopjhjlsunmpwuvlylh:<password>@aws-1-ap-south-1.pooler.supabase.com:5432/postgres"
$env:DINSII_DATABASE_SSL_MODE = "verify-full"
$env:DINSII_DATABASE_SSL_ROOT_CERT = "$env:USERPROFILE\.dinsii\supabase-ca-lpopjhjlsunmpwuvlylh.crt"
uvicorn app.main:app
```

Prefer reading the password from a prompt or a secret store over typing it into the shell history.

## Read-only smoke test (opt-in, never in CI)

```powershell
$env:DINSII_SUPABASE_SMOKE = "1"
$env:DINSII_SUPABASE_SMOKE_EXPECTED_HOST = "aws-1-ap-south-1.pooler.supabase.com"
python -m pytest -q -m supabase_smoke tests/supabase_smoke
```

The test builds the API's own `Settings`, so every rule above applies. It opens one connection and runs only these statements, then rolls back:

- `SET TRANSACTION READ ONLY`
- `SELECT 1`
- a read of `current_user`, `session_user`, `transaction_read_only` and the server version
- a read of its own `pg_roles` row

It checks four things:

- the TLS certificate was verified
- the role is `dinsii_api`
- the role is neither a superuser nor BYPASSRLS
- the server is PostgreSQL 17

A failure prints only `BLOCKED: <reason>`. An authentication failure ("Tenant or user not found", or a refused password) usually means `dinsii_api` has not been provisioned on Supabase yet.

## Migrations against Supabase

Not authorized at present. Off loopback, `migrations/env.py` (through `validate_migration_target` in `app/core/db_connection.py`) refuses the run unless all of these hold:

- `DINSII_ALEMBIC_ALLOW_REMOTE_HOST` equals the URL's host exactly, for that run;
- the host is the approved Session Pooler `aws-1-ap-south-1.pooler.supabase.com`, so another region's pooler, the direct `db.<project-ref>.supabase.co` host and any other server are refused. Development, staging and other projects on the same regional pooler share this host. The host check cannot pick the project; the user name check below does;
- the port is `5432`, and the `6543` transaction pooler is refused;
- the user is exactly `dinsii_migrator.<project-ref>`, where the ref comes from `DINSII_SUPABASE_URL` in the **process environment** (Alembic never reads `.env`);
- TLS is `verify-full` with the CA file in `DINSII_DATABASE_SSL_ROOT_CERT`.

After connecting it still refuses superuser and BYPASSRLS roles and any role other than `dinsii_migrator`.

On Supabase, `postgres` is expected to be refused (it has BYPASSRLS there, as far as is known). The migrator connects as `dinsii_migrator.<project-ref>`: on staging, `dinsii_migrator.lpopjhjlsunmpwuvlylh`.
