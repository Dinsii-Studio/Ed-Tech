# Supabase provisioning: preflight, emulation and run order

Audience: the person who approves and runs database provisioning on a Dinsii
Supabase project (development or staging, §0), and reviewers of the bootstrap.
Status as of 2026-12-16: nothing in this repository records a bootstrap,
migration or preflight run on either Supabase project. This page describes
what to check first and what the local tests already prove.

## 0. Environments and project references

There are two Supabase projects. The values below were provided by the owner
from the Supabase dashboard; the staging values are as of 2026-12-16.

| | Development | Staging |
|---|---|---|
| Project name | `dinsii-studio-dev` | `dinsii-studio-staging` |
| Project reference | `fipatjxwpbmcvllbyxyl` | `lpopjhjlsunmpwuvlylh` |
| Region | ap-south-1 (Mumbai) | South Asia (Mumbai), ap-south-1 |
| PostgreSQL | 17.12 | 17.12.0.002 |
| Session Pooler | `aws-1-ap-south-1.pooler.supabase.com`, port 5432, database `postgres` | the same host, port and database |
| `DINSII_SUPABASE_URL` | `https://fipatjxwpbmcvllbyxyl.supabase.co` | `https://lpopjhjlsunmpwuvlylh.supabase.co` |
| Pooler user names | `<role>.fipatjxwpbmcvllbyxyl` | `<role>.lpopjhjlsunmpwuvlylh` (the dashboard shows `postgres.lpopjhjlsunmpwuvlylh`) |
| Purpose | Development | Staging demo, synthetic data only |
| Open questions | The dashboard labels it **PRODUCTION**, which is unexplained (security review F4). Its migration state is unknown. | Reported empty: the Table Editor shows no tables or views in `public`. The preflight has not confirmed this yet. |

Development is not staging. Never use `fipatjxwpbmcvllbyxyl` for a staging
step, and never use `lpopjhjlsunmpwuvlylh` for a development step.

### One pooler host serves both projects

The Shared Session Pooler host is regional, not per project. Both projects,
and other projects on the same regional pooler, are reached at
`aws-1-ap-south-1.pooler.supabase.com:5432`. **The host name alone does not
identify the project.** The pooler chooses the project from the suffix of the
user name: `dinsii_migrator.lpopjhjlsunmpwuvlylh` reaches staging, and
`dinsii_migrator.fipatjxwpbmcvllbyxyl` reaches development, both on the same
host and port.

What follows from this:
- The host allowlist in `app/core/db_connection.py` (`APPROVED_POOLER_HOSTS`)
  accepts this one host for both projects. It refuses other regions' poolers,
  the direct `db.<project-ref>.supabase.co` host and the transaction pooler on
  port 6543. It cannot tell staging from development.
- Alembic and the API take the project reference from `DINSII_SUPABASE_URL`
  and require the user name `<role>.<that reference>`. If
  `DINSII_SUPABASE_URL` names the wrong project, the guard accepts the wrong
  project's user name. The environment variables pick the target project; the
  host does not.
- For `psql` steps, `PGUSER` is set by hand and no code checks it.

### Rule: verify the project reference before every database operation

Before every hosted step (preflight, bootstrap, migration, catalog checks,
smoke test, seed, dump or restore), the person running it:

1. Opens the target project in the dashboard and reads its reference from
   the URL (`/project/<project-ref>`).
2. Checks that it is the reference in the table above for the environment the
   approval names.
3. Checks that `DINSII_SUPABASE_URL` and every user name in the session carry
   that same reference: `PGUSER`, and the user in `DINSII_DATABASE_URL_MIGRATOR`
   or `DINSII_DATABASE_URL_API`. Check the user name only, never the password.
   The CA file in `PGSSLROOTCERT` and `DINSII_DATABASE_SSL_ROOT_CERT` must be
   that project's file, named with the same reference. Its SHA-256
   (`Get-FileHash`, or `sha256sum` outside Windows) is recorded alongside the
   approval for the step, and must match the value recorded when the file
   was downloaded. The file is public, so its hash is not a secret.
4. Stops on any mismatch, or if the approval does not name the project
   reference.

An approval for one project never covers the other.

### Staging: verified and pending

**Verified:**
- From the dashboard, by the owner (2026-12-16):
  - the project name, reference, region and PostgreSQL version;
  - the Session Pooler host, port 5432 and database `postgres`;
  - the administrator's pooler user name, `postgres.lpopjhjlsunmpwuvlylh`.
- In this repository:
  - the host is in `APPROVED_POOLER_HOSTS`, so no code change is needed to
    reach it;
  - the reference matches the reference pattern that the connection guards
    accept.
- On staging, read-only, by the owner (2026-12-16): the preflight (§1, H1)
  and the follow-up checks C1–C3 (§1, "Follow-up checks"). Results and
  assessment: `docs/db/staging-h1-assessment-2026-12-16.md`. The project
  is empty; `ensure_rls` and `rls_auto_enable()` are technically
  acceptable; `supautils` is loaded through `session_preload_libraries`.

**Pending.** Each item below is a stop until it is settled:
- The owner's decisions on the preflight findings (rows 04, 18 and 24–30)
  are not recorded. Row 18 needs the explicit decision C4 on DDL logging
  (`docs/db/staging-h1-assessment-2026-12-16.md`, R1).
- On any Supabase project, it is still unproven that:
  - the pooler accepts the custom login roles `dinsii_migrator.<ref>` and
    `dinsii_api.<ref>`;
  - `verify-full` succeeds against the pooler's certificate using the
    project's CA file;
  - `supautils` permits the bootstrap's role and membership statements.

  H3 is the first step that tests `supautils` and `verify-full` through the
  pooler; it is one transaction, so a refusal leaves nothing. The proposed
  H3-check (runbook §3) then tests the custom migrator role, the pooler and
  `verify-full` before any DDL.
- The Auth settings (§4) and the JWT signing key type (ES256 or RS256) are
  not recorded.
- The runbook's gate (`docs/integration/DINSII_DEPLOYMENT_RUNBOOK.md` §2) is
  open:
  - the owner's written approval naming `lpopjhjlsunmpwuvlylh` for each step
    (G4);
  - the credential checklists: development F1/F2 (runbook §5) and staging's
    independent credentials (runbook §5a). The owner's statement that the
    development credentials are restricted to the owner's access is recorded
    in runbook §5; it is not rotation and does not settle F1/F2;
  - the backup record (runbook §6).

G7 (real data) is a separate gate, and preparing an empty staging project
does not need it. Every step uses synthetic data only. The owner's written
confirmation that the project holds no real learner data is needed only
before a step that reads table data, such as a `pg_dump` (runbook §6).

## 1. Read-only preflight (run this first)

`scripts/supabase_preflight_readonly.sql` is a single SELECT over the system
catalogs and privilege functions. It writes nothing, creates nothing and grants
nothing. A CI test runs it inside a READ ONLY transaction to prove that.

**How to run it**
1. Open the Supabase Dashboard SQL Editor for the **target** project. Check its
   reference against §0 first. The script's own header still says
   "DEVELOPMENT project"; that comment predates staging.
2. Paste the whole file and run it as the default `postgres` role.
3. Copy the 30-row result table back for review. It contains role names, object
   names and privilege flags only: no passwords, keys or row data.

| Row | What it tells us | Needed for a clean bootstrap |
|---|---|---|
| 01–03 | PostgreSQL version, current user, database | **16 or later** (17.x expected), `postgres`, `postgres`. On 15 or older the bootstrap stops at its second statement and changes nothing (section 3a). |
| 04 | The administrator's attributes | `superuser=f createrole=t`. The bootstrap needs no SUPERUSER and no BYPASSRLS. On staging the administrator also has CREATEDB, BYPASSRLS, REPLICATION and INHERIT (2026-12-16); the bootstrap does not depend on them. |
| 05 | `createrole_self_grant` | Informational. Whatever it is, the bootstrap sets it to empty for its own transaction, so creating the roles never gives the administrator SET or INHERIT on them. |
| 06 | `password_encryption` | `scram-sha-256` (the bootstrap passes SCRAM verifiers) |
| 07–08 | Database owner; CREATE on the database | CREATE = `true` (the administrator creates schemas `app` and `identity_anchor`) |
| 09–11 | Owner of `public`; USAGE and CREATE on it WITH GRANT OPTION | Both `true`. If not, the bootstrap stops at its assertions with "dinsii_migrator lacks USAGE and CREATE on schema public". |
| 12 | The administrator's default privileges | Informational. The bootstrap revokes anything they grant on the anchor. |
| 13–17 | Ownership of `auth`; REFERENCES on `auth.users`; the auth owner's USAGE | 16 = `true` (the anchor's foreign key) and 17 = `true` |
| 18 | `log_statement` | **Needs a decision.** No plaintext password is ever logged, but with `ddl` or `all` the bootstrap's `CREATE ROLE … PASSWORD 'SCRAM-SHA-256$…'` statements, verifiers included, are. Setting passwords later with psql's `\password` does not avoid this: it still sends the verifier in an `ALTER ROLE` statement. Staging shows `ddl`: decision C4. |
| 19–20 | Existing `dinsii*` roles; existing `app` and `identity_anchor` schemas | `none` on a first run |
| 21–23 | Name clashes in `public`, all `public` tables, and foreign keys from `public` to `auth.users` | 21 = `none`. Anything in 21 makes migration 001 fail and roll back. 22 and 23 show whether the legacy attendance migrations were applied. |
| 24 | Event triggers | Informational (Supabase's own triggers will also fire on Dinsii DDL). The row does not show which function a trigger calls: check C2. |
| 25 | Non-internal triggers on `auth.users`: name, enabled state, function, whether it is SECURITY DEFINER, its owner | `none` expected. A sign-up trigger (for example one that inserts into a `public.profiles` table) would fire on every new Supabase user and could collide with Dinsii's `profiles` and identity anchor; review it before the bootstrap. The anchor's own foreign-key triggers are internal and not listed. `MISSING` means there is no `auth.users`. |
| 26 | Functions defined in schema `public`: signature, kind, owner, SECURITY DEFINER, owning extension | Informational. Dinsii defines no functions in `public` (its helpers live in `app`), so everything here belongs to someone else. A SECURITY DEFINER function here deserves a look: check C1. |
| 27 | Roles without CREATEROLE or SUPERUSER that can use the administrator's rights (by inheriting them, or by `SET ROLE` to a role that does) | **`none`**. This is exactly the bootstrap's ADMIN OPTION rule (section 3). Any name here means the bootstrap will refuse with `can use the ADMIN OPTION that postgres holds`; stop and decide before provisioning. Reports `n/a` on PostgreSQL 15 or older. |
| 28 | Direct members of the administrator: name, ADMIN OPTION, CREATEROLE, SUPERUSER, grantor | Informational context for row 27. Members that are themselves CREATEROLE or SUPERUSER administrators are permitted. |
| 29 | Existing memberships into or out of any `dinsii*` role | `none` on a first run. On a re-run, see the membership rules in section 3. |
| 30 | `shared_preload_libraries` | Informational. `supautils` changes what the `postgres` role may do (for example role creation), but it may be loaded through `session_preload_libraries` instead, so its absence here does not mean it is inactive: check C3. `not visible or empty` is also acceptable. |

### Follow-up checks C1–C3 (read-only)

The preflight shows owners and flags, not what a function does. Three more
read-only checks settle rows 24, 26 and 30. Each is a hosted read and needs
the same approval as the preflight; run them in the SQL Editor of the target
project, as `postgres`.

| Check | Query | Acceptable when |
|---|---|---|
| C1 | `SELECT p.proowner::regrole, p.prosecdef, p.proconfig, pg_get_functiondef(p.oid) FROM pg_proc p WHERE p.oid = 'public.rls_auto_enable()'::regprocedure;` | `search_path` is pinned in `proconfig` and every reference is qualified; it only enables RLS, never forces it; a failure on a table it does not own is caught, not raised. |
| C2 | `SELECT evtname, evtevent, evtfoid::regprocedure, evttags, evtenabled FROM pg_event_trigger;` | Every trigger's function and tags are known, and none can block or re-grant on Dinsii's DDL. |
| C3 | `SHOW session_preload_libraries;` | Records whether `supautils` is loaded per session. Its effect is still first tested by H3. |

Staging results (2026-12-16) and their assessment are in
`docs/db/staging-h1-assessment-2026-12-16.md`. Repeat C1 and C2 on the day
of the migration run: the function and trigger belong to the platform and
can change.

## 2. Emulation used by the tests and CI

Hosted Supabase cannot be reproduced exactly, so the tests reproduce its
restrictions. `tests/bootstrap/00_supabase_stubs.sql` is run by a superuser that
plays Supabase's `supabase_admin`. It creates:

- `anon`, `authenticated`, `service_role`.
- Schema `auth`, owned by the superuser, and `auth.users`, owned by
  `supabase_auth_admin`, which has USAGE on `auth`.
- **`supabase_postgres_emu`**, a stand-in for Supabase's `postgres`. It has
  `LOGIN CREATEROLE` and is NOT a superuser, with no BYPASSRLS. It also has:
  - CREATE on the database, **without** the grant option;
  - USAGE and CREATE on `public` **with** the grant option;
  - USAGE on `auth`, **without** the grant option;
  - SELECT and REFERENCES on `auth.users`, **without** the grant option.

Every integration test database is bootstrapped by `supabase_postgres_emu`
(`tests/integration/conftest.py`). CI also runs the real script through real
`psql` as that role, twice, and checks that a missing variable fails. The tests
confirm the emulation is faithful:
- the role cannot run `ALTER ROLE … NOSUPERUSER`, which is the failure the old
  bootstrap would have hit;
- it cannot `SET ROLE` to the migrator;
- it keeps no usable membership in any Dinsii role: only the ADMIN OPTION that
  PostgreSQL records for a role's creator (section 3).

**Where the emulation may differ from hosted Supabase** (preflight rows 04, 07–11
and 16 settle each point):
- the exact grant options of hosted `postgres`;
- whether hosted `postgres` has BYPASSRLS (the bootstrap does not need it);
- the database owner.

## 3. What the bootstrap now guarantees

Everything in this section is verified on local PostgreSQL 17.12 and 16.16 by
the emulation above, not on Supabase (2026-12-09).

- **PostgreSQL 16 or later.** The membership rules below rely on the per-grant
  INHERIT and SET options that PostgreSQL 16 introduced.
- **One transaction.** It ends with an assertion block. Any silent no-op, such as
  a GRANT reduced to a WARNING, becomes an error and rolls the whole run back.
- **Name resolution pinned.** The first statement is
  `SET LOCAL search_path = pg_catalog, pg_temp`. `dinsii_migrator` holds CREATE
  on `public`, so without this a function, operator or type it planted there
  could run with the administrator's rights on a re-run, or falsify the
  assertions. The setting is transaction-local: it ends at COMMIT or ROLLBACK
  and never reaches another session.
- **Roles created with explicit attributes.** Every safe attribute is stated
  when the role is created. Existing roles are checked, never altered. An unsafe
  existing role stops the run. All three roles must be NOSUPERUSER, NOCREATEDB,
  NOCREATEROLE, NOREPLICATION, NOBYPASSRLS and NOINHERIT; `dinsii_migrator` and
  `dinsii_api` must be LOGIN and `dinsii_system` NOLOGIN.
- **Memberships checked in both directions.** Every row of `pg_auth_members`
  that involves a Dinsii role counts, whoever granted it.

  | Membership | Rule |
  |---|---|
  | `dinsii_api` → `dinsii_system` | Required, with SET and without INHERIT or ADMIN, in every row. `dinsii_api` can `SET LOCAL ROLE dinsii_system` but holds none of its rights, and cannot grant itself INHERIT. |
  | ADMIN OPTION alone (no INHERIT, no SET) on a Dinsii role | Permitted only for a role with CREATEROLE or SUPERUSER that is not a Dinsii role, and only if no other role without CREATEROLE or SUPERUSER can use it (see below). |
  | Anything else | Refused. No role, the administrator included, may inherit or `SET ROLE` to `dinsii_migrator`, `dinsii_api` or `dinsii_system`. No Dinsii role may be a member of any other role, predefined roles such as `pg_read_all_data` included. |

  **Why the ADMIN exception exists.** Since PostgreSQL 16, creating a role as a
  non-superuser records the creator as a member of it WITH ADMIN OPTION. On
  Supabase, `postgres` therefore necessarily holds that on all three roles, and
  it is how the administrator manages their passwords. ADMIN alone confers none
  of the role's privileges and no `SET ROLE`. It does let its holder, and any
  role that inherits from the holder or can `SET ROLE` to a role that does, grant
  itself SET later. So every role that can use it must be an administrator too.
- **Existing memberships are never re-granted.** `GRANT` on an existing
  membership silently rewrites its INHERIT and SET options. The bootstrap grants
  `dinsii_system` to `dinsii_api` only when the two have no membership at all;
  an existing one is judged by the assertions, not repaired.
- **No plaintext passwords.** It takes SCRAM-SHA-256 verifiers
  (`scripts/scram_verifier.py`), so no password reaches the server, its logs or
  psql's output. Plaintext values, equal verifiers and fewer than 4096
  iterations are refused.
- **Schema `app` without database-level CREATE.** The administrator creates
  `app` owned by `dinsii_migrator`, using a SET membership that it takes for
  that one statement and returns immediately. Migration 000 only verifies the
  schema and its owner, so **no Dinsii role holds CREATE on the database**.
- **Identity anchor.** The anchor is created and locked down as described in
  [identity-anchor.md](identity-anchor.md). No Dinsii role gets any privilege on `auth`.

## 3a. When the bootstrap refuses

A refusal is the intended outcome whenever something is not exactly as above.
The whole run is one transaction, so nothing from it remains: no role, password,
role setting, membership, schema, table, grant or policy. With
`-v ON_ERROR_STOP=1`, psql exits with a non-zero status (3).

| What you see | Cause | What to do |
|---|---|---|
| `bootstrap verification failed; nothing was committed`, with a DETAIL line for every problem found | The assertion block, for example `role dinsii_api has an unsafe attribute: INHERIT`, `unexpected membership: <role> holds dinsii_migrator with SET; only ADMIN OPTION alone is permitted`, or `unexpected membership: <role> can use the ADMIN OPTION that postgres holds on dinsii_api` | A person reviews each line and decides. The script never repairs an existing role or membership. Re-run only after the cause is resolved. |
| `permission denied to alter role` or `permission denied to grant role "dinsii_migrator"`, with `Only roles with the SUPERUSER attribute may …` | A Dinsii role is SUPERUSER. The non-superuser administrator may not touch it, so PostgreSQL stops the run before the assertions. | Treat it as a compromised or misconfigured role. Run under a superuser, the assertion block reports it as `has an unsafe attribute: SUPERUSER`. |
| `unrecognized configuration parameter "createrole_self_grant"` | PostgreSQL 15 or older (checked locally on 15.20) | Not supported. The project must run PostgreSQL 16 or later. |
| `migrator_verifier and api_verifier must be SCRAM-SHA-256 verifiers …`, `… at least 4096 iterations`, or `… must differ` | A plaintext password or a weak or reused verifier | Regenerate with `scripts/scram_verifier.py`. Values are never echoed in the message. |

**Not yet known for hosted Supabase.** If any role without CREATEROLE or
SUPERUSER inherits from `postgres` or can `SET ROLE` to it, the bootstrap will
refuse with the `can use the ADMIN OPTION` message. Preflight row 27 applies the
same test beforehand (row 28 lists the direct members of `postgres`), so a
refusal is visible before anything is attempted. A non-empty row 27 needs a
decision before provisioning. Nothing here has been run on Supabase.

## 4. Supabase Auth settings the API depends on

Check these in the Supabase Dashboard (Authentication → Sign In / Providers)
before any real user signs in. The API does not rely on them alone, but they
keep Supabase Auth from issuing sessions the API would have to refuse.

| Setting | Required value | What the API does regardless |
|---|---|---|
| Anonymous sign-ins | **Off** | Every token with `is_anonymous: true` gets 403 `anonymous_not_allowed` on every route. The claim is required: a missing, null or non-boolean value is an invalid token (401), so only an explicit `false` is accepted. |
| Confirm email | **On** | `POST /me/bootstrap` never stores the token's `email` in `profiles.email`. |

**Why the email is not stored.** A Supabase access token carries `email` but no
trustworthy confirmation flag. `email_confirmed_at` is not an access-token claim,
and `user_metadata` (including `email_verified`) can be edited by the user
themselves. Storing the token's email under the unique `profiles_email_uq` index
would let an unconfirmed sign-up claim another person's address, and lock the
real owner out of bootstrap with 409. So the API fails closed: `profiles.email`
stays NULL. `GET /me` still shows the token's email, read from the token, not
from the database.

Filling `profiles.email` later needs a confirmation source the API can trust,
for example a server-side lookup of the user's `email_confirmed_at` through the
Supabase Auth admin API. That is a separate, approved change; it is not built.

## 5. Run order for a future, approved provisioning run

This is for reference only. Each step needs its own approval, and that
approval names the project reference. The commands below are written for
**staging**, `dinsii-studio-staging` (`lpopjhjlsunmpwuvlylh`). Before every
run, apply the rule in §0: check the reference against the dashboard, and
check it again in `DINSII_SUPABASE_URL` and every user name.

Development (`fipatjxwpbmcvllbyxyl`) is not a staging target. Its migration
state is unknown, and its PRODUCTION label is unexplained. Running these steps
on development needs its own approval naming that reference. Substitute the
reference everywhere; the host stays the same.

**Two different paths.** This section is the **full setup** of an empty
project: preflight, bootstrap, then migrations 000–007 in one `alembic upgrade
head`. A project that is already at `006_people_admin` and only needs 007
follows the **incremental path** in `docs/integration/DINSII_DEPLOYMENT_RUNBOOK.md`
§3a instead: no bootstrap, `alembic current` must first show exactly
`006_people_admin`, and the baseline checks use the 006-era file (below).
Never run the bootstrap against a project that already has the Dinsii roles
without reading the membership rules in section 3.

### Accounts

The user name is `<role>.<project-ref>`. For staging it is the role followed
by `.lpopjhjlsunmpwuvlylh`.

| Account (staging) | Used for | Never used for |
|---|---|---|
| `postgres.lpopjhjlsunmpwuvlylh` (Supabase's administrator, not a superuser) | Step 3 only: `scripts/db_bootstrap.sql`. The read-only preflight runs as `postgres` in the Dashboard SQL Editor (section 1). | Alembic, `docs/db-checks.sql`, the API |
| `dinsii_migrator.lpopjhjlsunmpwuvlylh` | Step 4 (`alembic upgrade`) and step 5 (`docs/db-checks.sql`) | The API at runtime |
| `dinsii_api.lpopjhjlsunmpwuvlylh` | Step 6 onwards: the API and the read-only smoke test | Migrations, diagnostics |

### TLS and passwords for every `psql` step

Every `psql` command below connects to the **Shared Session Pooler**,
`aws-1-ap-south-1.pooler.supabase.com`, port **5432**, database `postgres`. It
verifies the server certificate against the project's CA certificate, which is
downloaded from Project Settings → Database → SSL configuration and stored
**outside the repository**, one file per project with the project reference
in its name (`docs/db/supabase-connection.md`, "Placing the CA
certificate"). The connection comes entirely from libpq
environment variables. No connection string, password or certificate path
appears in a command line, and no password is stored in a variable, a file or
`.env`. With `PGPASSWORD` unset, `-W` makes `psql` prompt for the password
without echoing it.

```powershell
# Once per PowerShell session. Placeholders only; no secrets here.
Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue   # never set it
$env:PGHOST        = "aws-1-ap-south-1.pooler.supabase.com"
$env:PGPORT        = "5432"                                  # Session Pooler; never 6543
$env:PGDATABASE    = "postgres"
$env:PGSSLMODE     = "verify-full"                           # never require/prefer
$env:PGSSLROOTCERT = "$env:USERPROFILE\.dinsii\supabase-ca-lpopjhjlsunmpwuvlylh.crt"   # staging CA file
```

`verify-full` checks both the certificate chain and that the certificate names
`aws-1-ap-south-1.pooler.supabase.com`. If `psql` reports a certificate or host
name error, **stop**. Do not weaken `PGSSLMODE` to get past it.

### Steps

1. Review the preflight result (section 1) and the Auth settings (section 4).
2. Generate two verifiers locally. `scripts/scram_verifier.py` prompts for each
   password without echo and prints only the verifier, which stays in this
   PowerShell session's memory and is never written to disk. Store the two
   passwords themselves in the secret store, never in `.env`.
   ```powershell
   $migratorVerifier = python scripts/scram_verifier.py   # prompts: dinsii_migrator password
   $apiVerifier      = python scripts/scram_verifier.py   # prompts: dinsii_api password
   ```
3. **Bootstrap, as `postgres.lpopjhjlsunmpwuvlylh`** (writes: three roles, schemas
   `app` and `identity_anchor`, the anchor table). One transaction; a failure
   leaves nothing behind.
   ```powershell
   $env:PGUSER = "postgres.lpopjhjlsunmpwuvlylh"
   psql -X -W -v ON_ERROR_STOP=1 -v migrator_verifier="$migratorVerifier" -v api_verifier="$apiVerifier" -f scripts/db_bootstrap.sql
   Remove-Variable migratorVerifier, apiVerifier
   ```
   Success means `psql` exits 0 and the last thing it prints is `COMMIT`.
4. **Migrations, as `dinsii_migrator.lpopjhjlsunmpwuvlylh`** (writes: DDL). Alembic
   does not use the `PG*` variables or `.env`; it reads its own process
   variables and refuses anything but the approved Session Pooler host, port
   5432, the user `dinsii_migrator.<ref of DINSII_SUPABASE_URL>` and
   `verify-full`. It also refuses every role but `dinsii_migrator`, and
   migrations 000–007 check the role in SQL too. Its URL holds the password, so
   build it from a hidden prompt and remove it when done. Review `alembic
   upgrade head --sql` offline first (runbook H2).

   First, the read-only connection check (runbook H3-check, proposed). It
   writes nothing:
   ```powershell
   $env:DINSII_SUPABASE_URL              = "https://lpopjhjlsunmpwuvlylh.supabase.co"
   $env:DINSII_ALEMBIC_ALLOW_REMOTE_HOST = "aws-1-ap-south-1.pooler.supabase.com"
   $env:DINSII_DATABASE_SSL_MODE         = "verify-full"
   $env:DINSII_DATABASE_SSL_ROOT_CERT    = $env:PGSSLROOTCERT
   $pw = Read-Host -AsSecureString "dinsii_migrator password"
   $plain = [System.Net.NetworkCredential]::new("", $pw).Password
   $env:DINSII_DATABASE_URL_MIGRATOR = "postgresql://dinsii_migrator.lpopjhjlsunmpwuvlylh:$([uri]::EscapeDataString($plain))@aws-1-ap-south-1.pooler.supabase.com:5432/postgres"
   Remove-Variable plain, pw
   alembic current
   ```
   It must exit 0 and print no revision. On any error, or if it prints a
   revision, **stop**: clear the variables (`Remove-Item
   Env:DINSII_DATABASE_URL_MIGRATOR, Env:DINSII_ALEMBIC_ALLOW_REMOTE_HOST`)
   and report before going on.

   Then, in the same session and only once the check has passed:
   ```powershell
   alembic upgrade head
   alembic current   # success: 007_learning (head)
   Remove-Item Env:DINSII_DATABASE_URL_MIGRATOR, Env:DINSII_ALEMBIC_ALLOW_REMOTE_HOST
   ```
   Success means the `alembic current` line, run before the variables are
   removed, shows `007_learning (head)`.
5. **Catalog checks, as `dinsii_migrator.lpopjhjlsunmpwuvlylh`, and only as that
   role** (read-only):
   ```powershell
   $env:PGUSER = "dinsii_migrator.lpopjhjlsunmpwuvlylh"
   psql -X -W -v ON_ERROR_STOP=1 -f docs/db-checks.sql
   ```
   Do not run them as `postgres`, in the Dashboard SQL Editor, or as any other
   administrator. The file opens a `READ ONLY` transaction, pins
   `search_path` to `pg_catalog, pg_temp` for it, and ends with `ROLLBACK`, so
   it writes nothing and an operator or function planted in `public` cannot
   change a result. That pin covers name resolution only; it does not make the
   file safe to run as an administrator, because `dinsii_migrator` can create
   objects in `public`. The run is valid only if `psql` exits 0, every block
   printed, and the last thing it printed is `ROLLBACK`. Every check must return zero rows.
   The checks that scan `public` look only at Dinsii relations (owned by a Dinsii
   role, or tied to a table on the explicit Dinsii list), so unrelated objects in
   the shared schema, such as the legacy attendance tables, are not findings.
   The last block, `unrelated_public_objects`, is marked `-- info:`: it lists
   those unrelated objects for review, and rows there are expected.
   Five checks re-verify, after provisioning, what the bootstrap asserted, so
   that later drift is caught too (section 5a).

   **The file must match the database's migration.** `docs/db-checks.sql` at
   the current head expects migration 007's objects. Run against a database
   that is still at `006_people_admin` (the baseline before an incremental 007
   run), its `append_only_triggers_missing` check casts `'public.quiz_attempts'`
   to `regclass`, which raises an error, and `ON_ERROR_STOP` ends the run. For
   that baseline, use the 006-era file from commit `8a0e2ac`
   (`git show 8a0e2ac:backend/docs/db-checks.sql`), saved outside the
   repository; the runbook's §3a, step G4-2, has the commands. After 007, use
   the current file.
6. Point the API at `dinsii_api.lpopjhjlsunmpwuvlylh` (`docs/db/supabase-connection.md`)
   and run the opt-in, read-only `tests/supabase_smoke` test as that role.
   Afterwards, clear the session: `Remove-Item Env:PGUSER, Env:PGHOST, Env:PGPORT,
   Env:PGDATABASE, Env:PGSSLMODE, Env:PGSSLROOTCERT`.

## 5a. Role, membership and ownership checks in `docs/db-checks.sql`

The bootstrap refuses an unsafe role setup only at the moment it runs. These
checks look for the same problems at any later time, for example after someone
alters a role by hand. Like every check, each must return zero rows; each row
names what is wrong. They read only the system catalogs, so the migrator can
run them, and run them it must (step 5): the whole file runs as
`dinsii_migrator` in a read-only transaction with `search_path` pinned.

| Check | Finding when | Row shows |
|---|---|---|
| `dinsii_roles_missing_or_privileged` | A Dinsii role is missing, or has SUPERUSER, BYPASSRLS, CREATEDB, CREATEROLE, REPLICATION or INHERIT; or an unexpected `dinsii_` role exists | role; `unsafe attributes: …` listing each one |
| `system_role_can_log_in` | `dinsii_system` has LOGIN (only it must be NOLOGIN: the API and Alembic log in as the other two) | role |
| `api_system_membership_not_set_only` | `dinsii_api` is not a member of `dinsii_system`, or any membership row has INHERIT, lacks SET, or has ADMIN | `missing: …` or `options must be SET only, found: …`; grantor |
| `unexpected_dinsii_role_memberships` | Any other membership into or out of a Dinsii role, by the rules in section 3, including a role holding SET on `dinsii_migrator` and `dinsii_api` as a member of `pg_read_all_data` | member; role; grantor; the rule broken |
| `runtime_roles_own_objects` | `dinsii_api` or `dinsii_system` owns anything in this database, in any schema (`public`, `app` or another): a table, view, sequence, function or procedure (SECURITY DEFINER or not), type, domain or schema, or the database itself | owner; the object, e.g. `table app.x`, `function public.f()`, `schema s` |

**Not a finding:** the ADMIN OPTION alone that an administrator (CREATEROLE or
SUPERUSER) holds on a Dinsii role, which PostgreSQL 16+ records for the role's
creator (`postgres` on Supabase). It becomes a finding if a role without
CREATEROLE or SUPERUSER can use it, by inheriting from the administrator or by
`SET ROLE` to a role that does. Grants to and policies for the runtime roles
are not ownership and are not reported by `runtime_roles_own_objects`.

**Limits.** `runtime_roles_own_objects` sees the current database and shared
objects only: run the file in each database. Role attributes and memberships
are cluster-wide and are the same in every database. The membership check
judges who can use an administrator's ADMIN OPTION, not who can act as the
administrator itself. These checks are tested on local PostgreSQL 17 only; none
has been run on Supabase.
