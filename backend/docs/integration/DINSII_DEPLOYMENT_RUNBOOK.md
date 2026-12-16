# Dinsii deployment runbook

Audience: the person who runs the backend and CMS locally, and the project
owner who approves hosted steps. The detailed provisioning commands are in
`docs/db/supabase-provisioning.md` §5. This runbook adds the order, the gates
and the frontend steps.

## 1. Local stack (no approval needed)

1. **Database:** run `docker compose up -d postgres` (the password comes from
   `DINSII_LOCAL_PG_PASSWORD`). Bootstrap and migrate as described in the
   README section "Six-step MVP database foundation".
2. **Backend:** copy `.env.example` to `.env`. Set `DINSII_DATABASE_URL_API` (local
   `dinsii_api`) and `DINSII_SUPABASE_URL` (with `https://`). Set
   `DINSII_CORS_ORIGINS` to include `http://127.0.0.1:8000`. Then run:
   `uvicorn app.main:app --reload`. Check `/api/v1/health`, `/api/v1/readyz` and `/docs`.
3. **CMS:**
   1. In `Ed-Tech_CMS`, copy `frontend/js/config.example.js` to `frontend/js/config.js`.
   2. Choose a mode:
      - `mock`: no backend needed. Sign in as `editor@example.test`,
        `publisher@example.test` or `admin@example.test`, with any password of
        8 or more characters.
      - `live`: set `apiBaseUrl` and `supabaseUrl`, and the **anon** key only.
   3. Run `npm run serve`, then open `http://127.0.0.1:8000/auth.html`.
4. **Staff accounts in live mode:** a staff user needs a Supabase Auth user, a
   `profiles` row and a `user_roles` row (`content_editor`,
   `content_publisher`, `super_admin` or `mentor`). No API creates staff. A
   person creates the Auth user in the dashboard, and
   `scripts/provision_staff.py` adds the profile and role (README, "Staff
   accounts and demo data (scripts)"; for staging, see H7 in §3).

## 2. Gate before any hosted Supabase step

Do not proceed until **every** box is ticked by the named person:

- [ ] The owner confirms in writing which project the run targets, by
      reference, and that it may be changed for this integration. The
      references are listed in `docs/db/supabase-provisioning.md` §0:
      - staging is `dinsii-studio-staging`, `lpopjhjlsunmpwuvlylh`;
      - development is `dinsii-studio-dev`, `fipatjxwpbmcvllbyxyl`. It is
        not staging and never a staging target. A development run also needs
        the owner to explain that project's **PRODUCTION** label.
- [ ] The preflight is run on **the target project itself**. Rows 04, 18 and
      24–30 are pasted, and each finding has a decision, including the event
      triggers, `public.rls_auto_enable()` and DDL logging. The database report
      §4 covers development only. Its findings do not carry over to staging.

      Staging: H1 and the follow-up checks C1–C3 were run on 2026-12-16, and
      the findings are assessed in
      `docs/db/staging-h1-assessment-2026-12-16.md`. The owner's decisions
      are not yet recorded, and DDL logging (row 18) needs the explicit
      decision C4.
      **Staging H3 stays NO-GO** until every box in this list is ticked.
- [ ] The target project reference is written down and checked before every
      run, following the rule in `docs/db/supabase-provisioning.md` §0:
      - against the dashboard URL;
      - against `DINSII_SUPABASE_URL`;
      - against every user name in the session.

      Both projects (and others on the same regional pooler) share the host
      `aws-1-ap-south-1.pooler.supabase.com`, so the host does not identify
      the target project. Only the `.<project-ref>` suffix of the user name does.
- [ ] **Development credentials (security review F1, F2; checklist in §5).**
      The development `postgres` password was rotated after the earlier DSN
      exposure, and the development service-role key in the OneDrive `.env`
      was rotated and removed. The owner's statement that these credentials
      are restricted to the owner's access (§5) is recorded, but it does not
      tick this box: restricting access is not rotation. Required before any
      hosted step on development. It also stays required before any hosted
      staging step, as before, unless the owner records otherwise in writing
      (§5).
- [ ] **Workstation (§5, "Workstation, both projects").** Complete before any
      hosted step on either project: the same machine will hold staging
      credentials.
- [ ] **Staging credentials (§5a).** Generated independently of development,
      stored only in the secret store, recorded without values. Required
      before any hosted staging step.
- [ ] A backup or restore point is recorded (database report §6; checklist in §6).
- [ ] The target's current migration state is known. An unknown state is not
      a pass.
      - A provisioned project: §3a, step G4-1.
      - A project reported empty, like staging: preflight rows 19–23 show no
        `dinsii*` roles, no `app` or `identity_anchor` schemas and no name
        clashes. An empty Table Editor alone is not enough.
- [ ] You approve the exact list of steps in §3 or §3a.

Two gates stay separate and neither implies the other:

- **G4, hosted migration:** approval to change the schema of one named
  project, for the steps listed. Restore and deployment each need their own
  approval as well.
- **G7, real data:** real learner or pilot data stays prohibited. Every hosted
  step here uses synthetic data only. Passing G4 does not open G7, and before
  any step that reads table data (for example a `pg_dump`), the owner confirms
  in writing that the project holds no real learner data.

## 3. Hosted steps (each one needs explicit approval)

| # | Step | Runs as | Writes | Verify |
|---|---|---|---|---|
| H1 | Re-run the read-only preflight | `postgres` (SQL editor) | none | 30 rows; row 27 = `none` |
| H2 | Review `alembic upgrade head --sql` offline | local | none | the reviewer signs off |
| H3 | `scripts/db_bootstrap.sql` | `postgres.<ref>` through psql with verify-full | roles, `app`, `identity_anchor` | psql exits 0 and the output ends with `COMMIT` |
| H3-check | **Proposed.** `alembic current`, read-only connection check (below) | `dinsii_migrator.<ref>` | none | exits 0 and prints no revision | any error: stop before H4 |
| H4 | `alembic upgrade head` | `dinsii_migrator.<ref>` | DDL for 000–007 | `alembic current` = `007_learning (head)` |
| H5 | `docs/db-checks.sql` | `dinsii_migrator.<ref>` | none (READ ONLY, ROLLBACK) | psql exits 0, ends with `ROLLBACK`, every check returns 0 rows |
| H6 | `tests/supabase_smoke` | `dinsii_api.<ref>` | none | passes |
| H7 | Seed synthetic staff, reference data and content with the existing scripts (below) | dashboard (Auth users), then `dinsii_api.<ref>` | data (synthetic) | each script's `--dry-run` passes first; CMS live sign-in works; `/cms/concepts` lists the seed |
| H8 | Run `cms_backend_flow.js` against a staging API | — | workflow data (synthetic) | 16 of 16 |

This table is the **full setup** of an empty project (bootstrap, then
000–007). For a project that is already at `006_people_admin`, use §3a
instead. The two paths are different; do not mix their steps.

`<ref>` is the target project's reference. For staging it is
`lpopjhjlsunmpwuvlylh`, so the users are `postgres.lpopjhjlsunmpwuvlylh`,
`dinsii_migrator.lpopjhjlsunmpwuvlylh` and `dinsii_api.lpopjhjlsunmpwuvlylh`.
Staging is reported empty, so this full-setup path is the one expected to
apply to it, once preflight rows 19–23 confirm the project is empty (§2).

### H2: what the offline review covers

`alembic upgrade head --sql` connects to nothing: `migrations/env.py` uses a
placeholder URL in offline mode and needs no credentials. Its output is for
reading only. **Never run it with psql**: the online run adds what the file
does not contain, namely the role guard, `lock_timeout` and `TIME ZONE 'UTC'`
(`migrations/env.py`). Generate it outside the repository, record its
SHA-256 with the review, and check at least:

- one `BEGIN` … `COMMIT` per revision, 000 to 007, each ending with its
  `alembic_version` update;
- every revision, 000 to 007, stops unless the current user is
  `dinsii_migrator`, and 000 also stops unless schema `app` exists and is
  owned by `dinsii_migrator`;
- no `DROP`, `TRUNCATE` (other than the triggers that forbid it), `CREATE
  ROLE`, `ALTER ROLE`, `CREATE EXTENSION` or `SECURITY DEFINER`, and nothing
  written to schema `auth`;
- the only data rows are the platform organization (001) and the
  `config_epoch` row (002);
- every `GRANT` goes to `dinsii_api` or `dinsii_system` only, and the
  statements that mention `anon`, `authenticated` and `service_role`
  revoke privileges from them.

Tables are created without a schema prefix, so they land in the first
existing schema on the migrator's `search_path`, normally `public`. This is
not silent: migrations 002 and 003 refer to `public.activity_log` explicitly
and fail if it is elsewhere, and several H5 checks name `public` tables
directly, so a table created elsewhere makes H5 fail.

### H3-check: read-only connection check (proposed)

Between H3 and H4, run `alembic current` with exactly the variables of H4
(`docs/db/supabase-provisioning.md` §5, step 4). It needs the same
approval as any hosted step.

- **What it proves before any DDL:** the pooler accepts the custom role
  `dinsii_migrator.<ref>` and its password; `verify-full` succeeds against
  the pooler's certificate with the project's CA file; and the connected
  role passes the guard in `migrations/env.py` (not a superuser, no BYPASSRLS,
  exactly `dinsii_migrator`).
- **What it writes:** nothing. `alembic current` runs with Alembic's
  `dont_mutate` option, so it does not create `alembic_version` on an empty
  database (checked in the Alembic 1.20.1 source). The guard's session
  settings end with the session.
- **Pass:** it exits 0 and prints no revision.
- **Stop:** any error. A certificate or host-name error is a stop; never
  weaken `DINSII_DATABASE_SSL_MODE` to get past it. An authentication error
  ("Tenant or user not found", "password authentication failed") means the
  pooler does not accept the role or the password is wrong; do not change
  the role by hand, and report it before H4.
- **Limits:** it does not prove that `dinsii_api.<ref>` can connect; H6 does.

### H7: synthetic data with the existing scripts

All three scripts run as `dinsii_api` through the API's own settings, so
the pooler host, `verify-full`, the `.<ref>` user-name rule and the
`DINSII_SUPABASE_URL` match apply to them exactly as to the API. Each one
refuses `postgres`, `dinsii_migrator` and any Supabase API key, supports
`--dry-run` (every write inside a transaction that is rolled back), and
writes `audit_log` rows for what it changes. Order for staging:

1. **Staff Auth users, in the dashboard** (Authentication → Users → Add
   user). Use synthetic addresses only, such as `@example.test`, which can
   receive no mail. With "Confirm email" on (provisioning guide §4), such a
   user can sign in only if it is created already confirmed; use the
   dashboard's auto-confirm option for that. Never use a real person's
   address.
2. **`scripts/provision_staff.py <auth user uuid> --name … --role …`.**
   The first `super_admin` runs without `--actor`; every later run names
   that `super_admin`. Run `--dry-run` first.
3. **`scripts/seed_demo.py --actor <super_admin uuid>`:** board CBSE,
   grade 8, language `en`, subject maths, the organization "Demo School
   (synthetic)" and fake students with no login, no guardian, no date of
   birth and no contact data. It creates only what is missing.
4. **`scripts/import_content.py content/demo/class8_maths_ch1_rational_numbers.json --actor <publisher or super_admin uuid>`.**

Not for staging: `db/seed/development_seed.sql` (the legacy attendance
schema; see the README). No script creates student logins; seeded
students stay `pending_consent` without an Auth account.

### What 005, 006 and 007 add

| Migration | Adds | Notes |
|---|---|---|
| `005_lesson_content` | `concept_videos`, `concept_key_points`, `questions`, `question_options`; `chapters.title_en`, `concepts.title_en`, `concepts.summary_en` | `dinsii_api` cannot read `question_options.is_correct` (column grant); staff read it through `dinsii_system` |
| `006_people_admin` | Policy `students_super_admin_select`; `dinsii_system` INSERT on `organizations` (institute only, super admin only) | No tables or columns |
| `007_learning` | `quiz_attempts`, `quiz_attempt_answers`, view `learner_concept_progress`; grading trigger and deferred totals checks; read policies for `dinsii_system` on `questions` and `concepts`; the answer-key grading policy on `question_options` | Needs PostgreSQL 15+ (the bootstrap already needs 16+). Grading needs a flag bound to the current transaction (`docs/db/quiz-attempt-integrity.md`). Briefly locks `questions`, `concepts` and `question_options`; the migration's `lock_timeout` makes it fail cleanly rather than wait |

## 3a. Incremental path: 006 to 007 only (G4 scope "007 only")

For a project that is already provisioned and at `006_people_admin`. It is
not expected to apply to staging (`lpopjhjlsunmpwuvlylh`), which is reported
empty and follows §3. Each step needs explicit approval, like §3, and that
approval names the project reference. Connection setup is the same as
`docs/db/supabase-provisioning.md` §5 (Session Pooler, port 5432,
`verify-full`).

**Prerequisites, all confirmed before G4-1 (an unknown one is a stop):**

1. Bootstrap done: `dinsii_migrator`, `dinsii_api` and `dinsii_system` exist as
   the bootstrap creates them.
2. `questions`, `concepts` and `question_options` are owned by
   `dinsii_migrator` (007 adds policies and grants on them).
3. None of 007's objects exist yet: `quiz_attempts`, `quiz_attempt_answers`,
   `learner_concept_progress`, `app.grade_answer()`,
   `app.check_attempt_totals()`.
4. The gate in §2 is complete, including §5 and §6.

| # | Step | Runs as | Writes | Verify | Stop if |
|---|---|---|---|---|---|
| G4-1 | `alembic current` | `dinsii_migrator.<ref>` | none | exactly `006_people_admin` | anything else, including no version, an older one or `007_learning` |
| G4-2 | Baseline checks with the **006-era** file (see below) | `dinsii_migrator.<ref>` | none (READ ONLY, ROLLBACK) | psql exits 0, ends with `ROLLBACK`, every **check** returns 0 rows | any row in a `-- check:` block, any error, or no `ROLLBACK`. Rows in the `-- info: unrelated_public_objects` block are expected: review them, they are not a stop |
| G4-3 | `alembic upgrade 006_people_admin:007_learning --sql`, reviewed offline | local | none | the reviewer signs off | the SQL contains anything but 007's objects |
| G4-4 | `alembic upgrade 007_learning` (an explicit target, not `head`) | `dinsii_migrator.<ref>` | DDL for 007 only | `alembic current` = `007_learning (head)` | any error (007 rolls back by itself; see §4) |
| G4-5 | `docs/db-checks.sql` from the merged head | `dinsii_migrator.<ref>` | none (READ ONLY, ROLLBACK) | psql exits 0, ends with `ROLLBACK`, every **check** returns 0 rows | any row in a `-- check:` block, any error, or no `ROLLBACK` (info rows as in G4-2) |
| G4-6 | `tests/supabase_smoke` | `dinsii_api.<ref>` | none | passes | any failure |

**The baseline in G4-2 must use the 006-era checks.** The current
`docs/db-checks.sql` expects 007's objects. On a database at 006, its
`append_only_triggers_missing` check casts `'public.quiz_attempts'` to
`regclass`, which raises an error, and with `ON_ERROR_STOP` the whole run
stops. Use the file as it was before 007, at commit `8a0e2ac`, written
outside the repository:

```powershell
git show 8a0e2ac:backend/docs/db-checks.sql > "$env:TEMP\db-checks-006.sql"
$env:PGUSER = "dinsii_migrator.<project-ref>"
psql -X -W -v ON_ERROR_STOP=1 -f "$env:TEMP\db-checks-006.sql"
```

**Never, at any step:**
- drop schemas or tables;
- reset the database;
- disable RLS;
- touch `auth.users` triggers or JWT keys;
- run a downgrade;
- print or commit credentials;
- use real children's data.

## 4. Rollback

| What | How |
|---|---|
| Backend code | Revert the files listed in the audit §4. Nothing is committed. |
| CMS | Delete `frontend/js/config.js` (back to demo), or switch back to `day0/preflight`. |
| A failed H3 | Nothing to do: it is one transaction. |
| A failed H4 | Alembic stops at the failing revision, and that revision's transaction rolls back. Fix and re-run, or **restore from backup** (staging: see §4a). Do not downgrade once there is data. |
| A failed G4-4 | 007 runs in one transaction, so the database stays at `006_people_admin`. Re-run G4-1 to confirm, fix, and re-run with a new approval. No restore is needed. |
| 007 succeeded but is wrong | Fix forward with a new migration (recovery rule A6). **Downgrading 007 drops both quiz tables and every attempt.** Allowed only with the owner's approval for that run and only with no pilot data. |
| 006 | Its downgrade removes only the two policies and the grant; rows created through them stay. Still needs approval. |
| 005 | **Its downgrade drops the four lesson tables, three columns and their data.** Never once there is content: restore from backup instead. |
| Restore from backup | A separate action with its own approval and a named operator. Not part of any G4 step. |
| Local test role | `DROP ROLE localtest_admin;` in the local container |

### 4a. Staging recovery: rebuild from the repository

Staging (`lpopjhjlsunmpwuvlylh`) holds synthetic data only, and everything
in it can be recreated from this repository: the bootstrap, migrations
000–007 and the H7 scripts. So the recovery plan for staging is to **re-run
or rebuild, not to restore**. This applies only while no real learner data
is there (G7). It does not replace the backup record in §6: that record is
still required, even if it only says that the plan offers no restore
points.

| Situation | State after it | What to do |
|---|---|---|
| H3 fails | Nothing remains: one transaction | Fix the cause, then run H3 again with a new approval. |
| H3-check fails | The bootstrap's roles and schemas exist; nothing from Alembic | Stop. Report the error; do not change the roles by hand and do not weaken TLS. H4 waits. |
| H4 fails at revision N | Revisions before N are committed. N rolled back by itself (one transaction per revision). | `alembic current` shows the revision before N. Fix the cause, then run `alembic upgrade head` again with a new approval. It resumes from there. No downgrade and no restore. |
| H5 reports a finding | Migrated, but not as expected | Stop before H6 and H7. Fix forward with a new migration (rule A6), or rebuild (below). |
| H7 seed is wrong | Synthetic rows | The scripts create only what is missing, so re-running is safe. Removing rows is not scripted; if the data must go, rebuild. |
| Staging must be rebuilt from empty | — | See below. |

**Rebuild from empty.** This is a destructive operation. It needs its own
written approval naming the project reference and the method, and the
repository does not script it. The options, for the owner to choose:

1. **A new Supabase project** (preferred). The old project is left
   untouched until it is deleted on purpose. The new project has a new
   reference, so `docs/db/supabase-provisioning.md` §0 and every document
   that names the staging reference are updated first, and the whole gate in
   §2 applies again, starting with the preflight.
2. **Clear the same project.** `alembic downgrade base` is tested locally,
   not on Supabase, and the bootstrap's roles, schemas and anchor table have
   no scripted removal. This option needs a separate reviewed plan before
   anyone uses it.

What a rebuild loses: the H7 seed (re-run the scripts), the staff Auth
users created in the dashboard (create them again; their UUIDs change, so
every `--actor` changes too), and any quiz attempts made during a demo.

## 5. Development credentials: F1, F2 (owner: Raihan)

Record the date, the person and the method only. Never record, paste or
print a key, password, token or connection string. Rotating keys is the
owner's own action in the dashboard, not a step of this runbook (the "never
touch JWT keys" rule above applies to the runbook steps).

### Owner statement (2026-12-16)

The owner states that the existing **development** credentials are
restricted to the owner's access. This is recorded as the owner's statement;
nothing in this repository verifies it. It answers one question, not three:

| Question | Status |
|---|---|
| **Access today:** who can read the development credentials now | Restricted to the owner, per the owner's statement. |
| **Historical exposure:** were they copied before | **Not disproven.** The security review found the service-role key in a OneDrive-synced `.env` (F1), and an earlier administrator connection string was reported exposed the same way (F2). A synced file can remain in the cloud copy, on other synced devices and in version history, whoever can read the folder today. |
| **Rotation:** has a new value replaced the old one | **Not recorded.** Only rotation makes an exposed value useless. Until the boxes below are ticked, treat the old development values as possibly exposed. |

So the statement does not tick the development-credentials box in §2. That
box stays required before any hosted step on development, and before any
hosted staging step unless the owner records otherwise in writing. Such a
record names who decided, the date, and that staging credentials are
independent (§5a).

### F1, development service-role key (dashboard)
- [ ] The service-role key named in the security review is rotated in the
      development dashboard, or the legacy JWT keys are disabled.
- [ ] If the legacy JWT secret was rotated, the anon key changed too: update
      the CMS `frontend/js/config.js` (anon key only). The API accepts only
      asymmetric tokens (ES256 or RS256), so confirm sign-in afterwards with
      H6 or G4-6.

### F2, development `postgres` password (dashboard)
- [ ] Reset in the development dashboard (Database settings) after the
      earlier exposure. The new password is only in the secret store.
- [ ] No step tests the old password against Supabase; that would be a hosted
      connection.

### Workstation, both projects

These come from F1 and F2, but they protect every credential used on this
machine, staging's included. Complete them before any hosted step on either
project.
- [ ] The OneDrive `.env` no longer has a `DINSII_SUPABASE_SERVICE_ROLE_KEY`
      line. Check the variable name only, without printing values.
- [ ] The folder is out of OneDrive, or `.env` is excluded from sync; older
      synced copies of `.env` are removed from version history.
- [ ] The old administrator connection string is not in any `.env`, shell
      history, note or synced copy (check names and patterns, not values).
- [ ] A `gitleaks` scan of the folder reports no Supabase keys, and any old
      `gitleaks-report.json` (it can hold matched values) is deleted.

## 5a. Staging credentials: generated independently (owner: Raihan)

Staging (`lpopjhjlsunmpwuvlylh`) shares no credential with development
(`fipatjxwpbmcvllbyxyl`). No value is copied, reused or derived from one
project to the other, and a credential of one project is never tried against
the other. Nothing done for F1 or F2 counts for staging, and nothing done
here counts for development. Record the date, the person, the method and
the name of the secret-store entry, never a value.

| Staging credential | Generated | Used by | Rules |
|---|---|---|---|
| `postgres` administrator database password | Set when the project was created, or reset in the staging dashboard | H3 only, as `postgres.lpopjhjlsunmpwuvlylh` (the preflight runs in the SQL Editor and needs no password) | Unique to staging. Only in the secret store. If it has ever been in a `.env`, a synced folder, a chat, a ticket or a shell history, reset it before H3. |
| `dinsii_migrator` database password | New for staging, before H3 | H3-check, H4, H5 | Unique to staging and different from every other password. Only its SCRAM verifier reaches the server (`scripts/scram_verifier.py`). The bootstrap refuses two equal verifiers in one run; uniqueness across projects is this checklist's job. |
| `dinsii_api` database password | New for staging, before H3 | H6, H7 and the API | As for `dinsii_migrator`. Never a Supabase API key; the settings refuse one. |
| Service-role (secret) API key | Exists in the staging dashboard | Nothing: the API and the scripts never use it | Not copied out of the dashboard, not in any `.env`. Any later use needs its own reviewed decision. |
| Anon (publishable) API key | Exists in the staging dashboard | The CMS in live mode; the API's `DINSII_SUPABASE_ANON_KEY`, if set (legacy PostgREST client, health status) | Public by design, but staging's own: never the development key. |
| JWT signing keys | Managed by Supabase | Supabase Auth; the API reads only the public JWKS | Never exported. The runbook steps never touch them. |

The CA certificate is public, not a credential. It still follows the
per-project file rule (`docs/db/supabase-connection.md`).

- [ ] Each staging password above exists only in the secret store, under an
      entry named for staging. None is in `.env`, a synced folder, a script,
      a note or a chat.
- [ ] None of the three staging database passwords equals, or is derived
      from, a development password or another staging password.
- [ ] The staging service-role key is not on this machine.
- [ ] If any staging credential is exposed (pasted, synced, logged or sent),
      it is rotated before the next hosted step, and the exposure and the
      rotation are recorded.

## 6. Backup and restore checklist (owner: Raihan)

Completed before any hosted staging step.

- [ ] The plan type and what Dashboard → Database → Backups lists (daily
      backups, point-in-time recovery, retention) are recorded.
- [ ] The latest restore point just before H4 or G4-4 is recorded.
- [ ] A `pg_dump` reads every row, so it is taken only after the owner confirms
      in writing that the project holds no real learner data (G7). Until then,
      rely on Supabase-managed backups only.
- [ ] If a dump is approved: as the administrator, through the Session Pooler
      with `verify-full`, custom format (`-Fc`), schemas `public`, `app` and
      `identity_anchor`; encrypted, stored outside OneDrive and the
      repository, with its SHA-256 recorded.
- [ ] Restore drill (if a dump was taken): restore into a disposable local
      PostgreSQL 17 container; `alembic_version` and row counts match the
      record, the matching `db-checks.sql` returns 0 rows; remove the
      container afterwards.
- [ ] The person allowed to restore is named. A restore needs its own approval.

For staging, the recovery plan is the rebuild in §4a. Record what the
dashboard shows here anyway. If the plan offers no restore points, write
that down; it does not waive this checklist.
