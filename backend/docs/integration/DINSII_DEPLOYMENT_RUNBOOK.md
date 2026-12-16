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
   `content_publisher` or `super_admin`). No API creates staff. Staff are
   seeded by an administrator script, which is not built yet (contract S5);
   this is a gap to plan.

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
- [ ] The target project reference is written down and checked before every
      run, following the rule in `docs/db/supabase-provisioning.md` §0:
      - against the dashboard URL;
      - against `DINSII_SUPABASE_URL`;
      - against every user name in the session.

      Both projects (and others on the same regional pooler) share the host
      `aws-1-ap-south-1.pooler.supabase.com`, so the host does not identify
      the target project. Only the `.<project-ref>` suffix of the user name does.
- [ ] The `postgres` password was rotated after the earlier DSN exposure, and
      the service-role key in the OneDrive `.env` was rotated and removed
      (security review F1, F2; checklists in §5).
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
| H4 | `alembic upgrade head` | `dinsii_migrator.<ref>` | DDL for 000–007 | `alembic current` = `007_learning (head)` |
| H5 | `docs/db-checks.sql` | `dinsii_migrator.<ref>` | none (READ ONLY, ROLLBACK) | psql exits 0, ends with `ROLLBACK`, every check returns 0 rows |
| H6 | `tests/supabase_smoke` | `dinsii_api.<ref>` | none | passes |
| H7 | Seed synthetic staff and content (script to be written and reviewed) | admin script | data | CMS live sign-in works; `/cms/concepts` lists the seed |
| H8 | Run `cms_backend_flow.js` against a staging API | — | workflow data (synthetic) | 16 of 16 |

This table is the **full setup** of an empty project (bootstrap, then
000–007). For a project that is already at `006_people_admin`, use §3a
instead. The two paths are different; do not mix their steps.

`<ref>` is the target project's reference. For staging it is
`lpopjhjlsunmpwuvlylh`, so the users are `postgres.lpopjhjlsunmpwuvlylh`,
`dinsii_migrator.lpopjhjlsunmpwuvlylh` and `dinsii_api.lpopjhjlsunmpwuvlylh`.
Staging is reported empty, so this full-setup path is the one expected to
apply to it, once preflight rows 19–23 confirm the project is empty (§2).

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
| A failed H4 | Alembic stops at the failing revision, and that revision's transaction rolls back. Fix and re-run, or **restore from backup**. Do not downgrade once there is data. |
| A failed G4-4 | 007 runs in one transaction, so the database stays at `006_people_admin`. Re-run G4-1 to confirm, fix, and re-run with a new approval. No restore is needed. |
| 007 succeeded but is wrong | Fix forward with a new migration (recovery rule A6). **Downgrading 007 drops both quiz tables and every attempt.** Allowed only with the owner's approval for that run and only with no pilot data. |
| 006 | Its downgrade removes only the two policies and the grant; rows created through them stay. Still needs approval. |
| 005 | **Its downgrade drops the four lesson tables, three columns and their data.** Never once there is content: restore from backup instead. |
| Restore from backup | A separate action with its own approval and a named operator. Not part of any G4 step. |
| Local test role | `DROP ROLE localtest_admin;` in the local container |

## 5. Credential rotation checklist (F1, F2; owner: Raihan)

Completed before any hosted staging step. Record the date, the person and
the method only. Never record, paste or print a key or password value.
Rotating keys is the owner's own action in the dashboard, not a step of this
runbook (the "never touch JWT keys" rule above applies to the runbook steps).

**F1, service-role key**
- [ ] The service-role key named in the security review is rotated in the
      dashboard, or the legacy JWT keys are disabled.
- [ ] If the legacy JWT secret was rotated, the anon key changed too: update
      the CMS `frontend/js/config.js` (anon key only). The API verifies tokens
      with the ES256 key set, so confirm it with H6 or G4-6.
- [ ] The OneDrive `.env` no longer has a `DINSII_SUPABASE_SERVICE_ROLE_KEY`
      line. Check the variable name only, without printing values.
- [ ] The folder is out of OneDrive, or `.env` is excluded from sync; older
      synced copies of `.env` are removed from version history.
- [ ] A `gitleaks` scan of the folder reports no Supabase keys, and any old
      `gitleaks-report.json` (it can hold matched values) is deleted.

**F2, `postgres` password**
- [ ] Reset in the dashboard (Database settings) after the earlier exposure.
      The new password is only in the secret store.
- [ ] The old administrator connection string is not in any `.env`, shell
      history, note or synced copy (check names and patterns, not values).
- [ ] No step tests the old password against Supabase; that would be a hosted
      connection.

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
