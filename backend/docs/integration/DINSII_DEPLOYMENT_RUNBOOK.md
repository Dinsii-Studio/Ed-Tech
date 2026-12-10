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

- [ ] Owner confirms in writing that `fipatjxwpbmcvllbyxyl` may be changed for
      this integration, and explains the dashboard's **PRODUCTION** label.
- [ ] Preflight rows 04, 18, 24–30 are pasted and each finding in the database
      report §4 has a decision. This includes the event triggers,
      `public.rls_auto_enable()` and DDL logging.
- [ ] The `postgres` password was rotated after the earlier DSN exposure, and
      the service-role key in the OneDrive `.env` was rotated and removed
      (security review F1, F2).
- [ ] A backup or restore point is recorded (database report §6).
- [ ] You approve the exact list of steps in §3.

## 3. Hosted steps (each one needs explicit approval)

| # | Step | Runs as | Writes | Verify |
|---|---|---|---|---|
| H1 | Re-run the read-only preflight | `postgres` (SQL editor) | none | 30 rows; row 27 = `none` |
| H2 | Review `alembic upgrade head --sql` offline | local | none | the reviewer signs off |
| H3 | `scripts/db_bootstrap.sql` | `postgres.<ref>` through psql with verify-full | roles, `app`, `identity_anchor` | psql exits 0 and the output ends with `COMMIT` |
| H4 | `alembic upgrade head` | `dinsii_migrator.<ref>` | DDL for 000–004 | `alembic current` = `004_curriculum (head)` |
| H5 | `docs/db-checks.sql` | `dinsii_migrator.<ref>` | none (READ ONLY, ROLLBACK) | every check returns 0 rows |
| H6 | `tests/supabase_smoke` | `dinsii_api.<ref>` | none | passes |
| H7 | Seed synthetic staff and content (script to be written and reviewed) | admin script | data | CMS live sign-in works; `/cms/concepts` lists the seed |
| H8 | Run `cms_backend_flow.js` against a staging API | — | workflow data (synthetic) | 16 of 16 |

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
| Local test role | `DROP ROLE localtest_admin;` in the local container |
