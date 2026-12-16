# Dinsii integration audit

Date: 2026-12-09. Scope: `Ed-Tech_Backend`, `Ed-Tech_CMS`, `Dinsi-ed-main`.
Companion documents in this folder: API contract, database report, security
review, test report, deployment runbook.

## 1. Summary

| Area | Status |
|---|---|
| Backend (FastAPI) | CMS read and review-workflow endpoints added, plus a curriculum reference endpoint. Tested against local PostgreSQL 17 with RLS. |
| CMS | Connected to the backend through one API client. It has three modes: `demo` (unchanged prototype), `mock` (in-memory API that follows the contract) and `live` (FastAPI and Supabase Auth). |
| Main student/parent app (`Dinsi-ed-main`) | **Blocked: the repository is not available.** It is not on this machine, and `github.com/RaihanBasha7/Dinsi-ed-main` returns "Repository not found". No integration work was possible. The endpoints it needs exist and are tested at the HTTP level. |
| Local end-to-end | **Passed (16 of 16 checks).** The real CMS client was run against the real FastAPI and a fresh PostgreSQL 17 database with RLS. |
| Hosted Supabase (`fipatjxwpbmcvllbyxyl`) | **Not touched.** Nothing was read from or written to the hosted project. The execution gate is not satisfied (see section 8). |

**Main risk:** concepts and chapters have no human-readable titles in this
schema. Titles live in the translation tables, which were deferred
(`docs/db/INITIAL_AUDIT.md` S3). Both frontends can show only codes until
a product decision is made and a translation migration is approved.

## 2. Repository inventory

| | Backend | CMS | Main app |
|---|---|---|---|
| Path | `Desktop/Ed-Tech_Backend` | `Desktop/Ed-Tech_CMS` | not found |
| Branch | `feat/dinsii-six-step-database-foundation` (existing) | `feat/fastapi-integration` (new, from `day0/preflight`) | — |
| Working tree before | 126 staged or modified paths of earlier work, plus untracked review files. All preserved. | clean | — |
| Stack | FastAPI, Pydantic v2, SQLAlchemy 2 (async, asyncpg), Alembic, PyJWT (asymmetric JWKS) | Static HTML, CSS and vanilla JS. No build step. | — |
| Entry point | `app/main.py: create_app()` | `frontend/auth.html` → `frontend/index.html` | — |
| Tests | pytest unit tests; integration tests on a disposable local PG17; opt-in live smoke tests | none before; `node --test` added | — |

## 3. What existed

### Backend (`/api/v1`)

| Endpoint | Auth | Notes |
|---|---|---|
| `GET /health`, `GET /readyz` | none | Readiness checks the database role and TLS |
| `GET /me` | bearer | Profile, roles and children when the database is configured |
| `POST /me/bootstrap` | bearer | Creates the profile and parent role. Idempotent. Writes an audit row. |
| `GET /parents/children` | parent | Active guardian links only |
| `GET /consent-documents/current` | any profile | Read only. Recording consent is **blocked**: required document kinds are unspecified (S4). |
| `GET /curriculum/subjects`, `GET /curriculum/subjects/{id}/chapters` | parent, student, content staff | Published content only. A student sees only their own board and grade. A pending student gets 403 `consent_required`. |
| `/organizations`, `/batches`, `/attendance` | bearer (PostgREST) | Legacy attendance domain on a separate project. Outside the MVP. |

Database: migrations `000_baseline` to `004_curriculum`. These cover identity
(profiles, roles, students, links, consents), platform (audit_log,
idempotency, config, activity, login counters), RLS on every table, and a
reduced curriculum (subjects, chapters, concepts, chapter_concepts,
prerequisites).

### CMS

- Every record is generated in the browser (`js/dinsii-data.js` and the inline
  arrays `C`, `Q`, `QB`, `MEDIA`, `STU`, `PAR`, `STAFF` in `index.html`).
- Login is simulated. Any email with an 8-character password is accepted, and
  the role comes from the chosen card, `?role=` or `sessionStorage`. It had no
  API adapter, no `fetch`, and no secrets.
- Its views expect concepts with titles, descriptions, key points, translation
  status, video and question counts, students, mentors, batches and
  attendance. Of these, the backend has concepts (without titles),
  placements, prerequisites and the review workflow.

## 4. What was implemented

### Backend

| Change | Files |
|---|---|
| CMS domain service: list (keyset), detail, transitions with the four-eyes rule, completeness check, row lock and audit row | `app/domain/cms/service.py` (new), `app/domain/cms/__init__.py` (new) |
| Routes `GET /cms/concepts`, `GET /cms/concepts/{id}`, `POST /cms/content/{type}/{id}/transitions` | `app/api/v1/routes/cms.py` (new), `app/api/v1/router.py`, `app/api/deps.py` |
| Schemas | `app/schemas/cms.py` (new) |
| `GET /curriculum/reference` (published boards and grades) | `app/domain/curriculum/service.py`, `app/schemas/content.py`, `app/api/v1/routes/curriculum.py` |
| Policies `can_manage_content` and `can_publish_content` | `app/domain/policies.py` |
| Domain errors `invalid_transition`, `approver_is_author` and `completeness_failed`; optional `details` on domain errors | `app/domain/errors.py`, `app/core/errors.py` |
| CMS origin added to the CORS example | `.env.example` |
| Tests | `tests/integration/test_cms_api.py` (22), `tests/unit/test_cms_rules.py` (10) |
| Local E2E launcher (loopback only, test environment only) | `tests/e2e/local_stack.py`, `tests/e2e/__init__.py` |
| Reports | `docs/integration/*.md` |

No migration was added. The new endpoints use tables, grants and RLS
policies that already existed in migration 004.

### CMS

| Change | Files |
|---|---|
| Central API client: modes, Supabase password grant, token refresh, bearer and `X-Request-ID`, error envelope, 401 handling, timeout, mock server | `frontend/js/api.js` (new) |
| Live adapter: role from `GET /me`, concepts from `/cms/concepts`, review actions sent to transitions, loading and error states, unsupported actions refused | `frontend/js/live.js` (new) |
| Configuration template (public values only) | `frontend/js/config.example.js` (new); `frontend/js/config.js` is git-ignored |
| Boot through `DinsiiLive.boot()`; script tags | `frontend/index.html` (2 lines) |
| Live mode ignores `?role=` and `?dev=1`; sign-out clears the API session | `frontend/js/workspaces.js` (2 lines) |
| Real sign-in in mock and live modes; "no CMS access" and "session expired" messages | `frontend/auth.html` |
| Tests and scripts | `package.json` (new), `tests/api.test.js` (15), `tests/live.test.js` (6), `tests/e2e/cms_backend_flow.js` |
| Ignore rules | `.gitignore` |

In demo mode the CMS behaves exactly as before. Without `js/config.js` it
starts in demo mode.

## 5. Authentication and authorization status

| Concern | Status |
|---|---|
| Token verification | Supabase JWT, asymmetric algorithms only (ES256/RS256) through JWKS. Issuer and audience are checked. Anonymous sessions are refused (403). Unchanged. |
| CMS sign-in | Supabase email and password grant from the browser, using the anon key only. Roles come from `GET /me`; the chosen card no longer decides anything in live mode. |
| CMS authorization | Enforced on the server. `content_editor` can list and submit. `content_publisher` and `super_admin` can approve, reject, publish, archive and restore. The submitter cannot approve. RLS also blocks non-publishers from writing `published`. |
| Mentor workspace (`mn`) | No backend role or data exists for it (batches, mentor_assignments and attendance are outside the MVP schema). In live mode no account maps to `mn`. |
| Super-admin dashboards | In live mode the super-admin home still shows the prototype's student, mentor and attendance figures. They are labelled "Demo data". No backend endpoint exists for them. |
| Blocked by design (not enabled) | Child creation, child login, recording consent, onboarding answers. All need product, legal or Auth-admin decisions (INITIAL_AUDIT S4 and S6). |

## 6. Data-flow test results (local)

See `DINSII_TEST_REPORT.md`. In short: 16 of 16 end-to-end checks passed, the
backend suite reported 1158 passed, 5 skipped (opt-in live or destructive tests) and 0 failed,
and the CMS suite passed 21 of 21.

## 7. Gaps and blockers

| # | Blocker | Owner | Effect |
|---|---|---|---|
| B1 | `Dinsi-ed-main` repository not available | Project owner | Phase 4 (main app integration) not started |
| B2 | No titles for concepts or chapters (translation tables deferred) | Product and tech lead | Both frontends show codes such as `syn-concept-pub` |
| B3 | Required consent document kinds not specified | Product and legal | `POST /students/{id}/consents` stays blocked, so a new child can never become `active` through the API |
| B4 | Child creation and child login need the Supabase Auth admin API | Security and product | `POST /parents/children` and `/auth/child-login` not built |
| B5 | Hosted Supabase execution gate not satisfied | Project owner | No hosted bootstrap, migrations or connectivity test |
| B6 | No endpoints for key points, questions, media, activities, settings, audit list, students, mentors or attendance | Backlog (contract items marked L) | These CMS actions are refused in live mode with "no backend endpoint" |
| B7 | Content creation and editing (`POST/PATCH /cms/{entity}`) not built | Backlog | The plan defers editing screens (cut C8). Content enters through the import script. |

## 8. Hosted Supabase status

Not started, by design. See `DINSII_DATABASE_INTEGRATION_REPORT.md` §4 for each
preflight finding and `DINSII_DEPLOYMENT_RUNBOOK.md` for the gated steps.
Remote work requires all of the following, explicitly:

1. Owner authorization for project `fipatjxwpbmcvllbyxyl` (dashboard shows **PRODUCTION**).
2. A decision on each preflight finding.
3. A backup or restore point.
4. Confirmation that the previously exposed admin DSN password has been rotated.
5. Your approval of the exact steps in the runbook.

> **Update (2026-12-16).** This audit predates the staging project. Item 1
> above concerns the **development** project. Staging is the separate project
> `dinsii-studio-staging`, `lpopjhjlsunmpwuvlylh`. A hosted step on either
> project needs the owner's written approval naming that project's reference.
> The current gate is `DINSII_DEPLOYMENT_RUNBOOK.md` §2, and the references
> are in `docs/db/supabase-provisioning.md` §0.

## 9. Rollback

- **Backend:** nothing is committed. Delete the new files listed in §4 and
  revert the edited ones with `git diff` against the index. The earlier
  staged work is separate and untouched. No database change was made on any
  shared system.
- **CMS:** all changes are on `feat/fastapi-integration`, not committed.
  `git checkout day0/preflight` and discard, or delete `js/config.js` to fall
  back to demo mode at run time.
- **Local database:** an extra superuser `localtest_admin` was added to the
  local Docker cluster for the test harness, because the container's stored
  password did not match. Remove it with `DROP ROLE localtest_admin;`. Test
  databases are dropped automatically.

## 10. Next actions

1. **You:** provide `Dinsi-ed-main` (path or repository access) so Phase 4 can start.
2. **Product:** decide on titles. Approve the `concept_translations` and
   `chapter_translations` migration (B2), or approve a `title_en` column as a
   stop-gap.
3. **You:** review and commit both branches (nothing is committed; see the Git notes in the test report).
4. **Owner:** confirm whether `fipatjxwpbmcvllbyxyl` is really a development
   project. The dashboard label PRODUCTION needs explaining before any write.
5. **Owner:** rotate the Supabase keys in the OneDrive-synced `.env`, and
   confirm the earlier admin DSN password was rotated (security review F1–F2).
6. Then follow `DINSII_DEPLOYMENT_RUNBOOK.md` §3, step by step, each with explicit approval.
