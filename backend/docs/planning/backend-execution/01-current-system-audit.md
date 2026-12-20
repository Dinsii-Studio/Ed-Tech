# 01 — Current System Audit (read-only, 8 Dec 2026)

**Purpose:** what exists today, verified from source, and what that means for backend work. Later documents rely on these facts and do not restate them.

**Labels:**

| Label | Meaning |
|---|---|
| **[FACT]** | Read in the code or a document |
| **[EXISTING]** | Implemented |
| **[ASSUMPTION]** | Assumed, not verified |
| **[REC]** | Recommendation |
| **[DECISION]** | Needs your approval |

**What was inspected (nothing was modified):**
- Backend `Ed-Tech_Backend` at HEAD `1560752`.
- CMS `Ed-Tech_CMS` at HEAD `22642dc`.
- Student frontend `D:\Dinsi-ed-main.zip`, extracted to a temporary folder outside every repository.
- The Dinsii documents on `D:\`.

The development database was **not** queried in this pass. Its last verified state, read-only at 00:40 IST on 8 Dec 2026, was an **empty `public` schema**. If you have created objects since then, they must be captured into migrations (see 04).

## 1. Source documents and hierarchy

| Document | Date | Location | Role in this plan |
|---|---|---|---|
| MVP Execution Manual | 5 Dec | `D:\Dinsii_MVP_Execution_Manual_December_2026.pdf` (SHA-256 `2136afc5…`, identical to the copy reviewed in the v2 audit) | **Working plan.** Its `[DC]` design changes override the Blueprint where they say so (Manual §3.2, R-1…R-15). |
| **Production Architecture Blueprint v1.0** | 2 Dec | `D:\Dinsii_Production_Architecture_Blueprint.md` (`3858f419…`) and `.pdf` (`9c500595…`) | **Primary specification.** Table specs (§10.5), SQL examples (§10.6), API (§13), RLS and permissions (§14), learning engine (§16), scale (§22), tests (§24), prototype plan (§25). |
| Database and API review | 4 Dec | `D:\Dinsii database and API review (1,000 registered users).pdf` | Already folded into the Manual (§3.3) |
| Build Guide / Database Plan | 26 Nov | `D:\Dinsii Build Guide.html`, `D:\Dinsii Database Plan.docx` | Product intent. Lower precedence than the Blueprint, as the Manual's §3.1 rule states. |
| Final MVP Architecture guide, 72-Hour Playbook, Day-0 CMS checklist, First Seven Days plan | 2–3 Dec | `D:\` | Superseded by the Manual |
| Backend Architecture Handoff | 6 Dec | `D:\Dinsii_Backend_Architecture_Handoff.md` | Describes the **legacy** attendance/PostgREST backend. It is not a plan. |
| Full Product Architecture v1 + "Architecture Review: Major Changes Needed" | 6 Dec | `D:\` | Frontend-oriented draft; the review rejects its backend and database halves. Use it only for frontend conventions (one API layer, 401/403/503 handling). |
| v2 reconciliation reports 06, 07, 08 | 8 Dec | `Desktop\Dinsii\audits\2026-12-08_v2_plan_reconciliation\` | Corrected roadmap, journey and decisions |

**Correction to earlier planning [FACT]:**
- The v2 audit and `docs/planning/january-delivery/` both say the Blueprint is missing. It is **not**: it is on `D:\`, and §10.5 gives column-level specifications for every Phase 1 table.
- The "missing Blueprint" blocker (V2-01) is therefore **resolved**.
- The two-developer plan in `docs/planning/january-delivery/` is **superseded** by this three-person plan. It is left untouched as history.

## 2. Backend (`Ed-Tech_Backend`)

### 2.1 What exists [EXISTING]

| Component | File / symbol | Verdict |
|---|---|---|
| App factory | `app/main.py` `create_app()` (46), `lifespan()` (19) | **Reuse pattern**, after changes |
| CORS | `app/main.py:74-79`: `allow_credentials=True`; `allow_headers=["Authorization","Content-Type"]` | **Change:** add `Idempotency-Key`, expose `X-Request-ID`, exact origins |
| OpenAPI docs | No `docs_url`/`openapi_url` override in `create_app`, so `/docs` is public everywhere | **Change:** disable outside local, publish the `openapi.json` artefact from CI |
| Settings | `app/core/config.py` `Settings` (31), `env_prefix="DINSII_"`, URL/issuer/JWKS/audience/algorithm validators (64–227) | **Reuse** the validation approach; replace the variable set with Manual §7.3 |
| Supabase URL validation | `app/core/supabase_urls.py` `validate_supabase_project_url` (179), `validate_supabase_endpoint_url` (231) | **Reuse** |
| JWT verification | `app/services/auth.py` `SupabaseAuthService.verify_access_token` (66): signature via JWKS, iss, aud, exp, kid, ES256/RS256, 5-minute cache | **Reuse.** Move to `app/core/security.py`. **Fix F-12:** an unknown `kid` forces a JWKS fetch on every request (v1 probe: 20 tokens gave 21 fetches). |
| Current user dependency | `app/api/deps.py` `get_current_user` (52), `get_access_token` (96) | **Rewrite.** It must open the DB transaction and set request context (Manual §6.3). |
| Errors | `app/core/errors.py` `AppError` (41), handlers (79–127); custom envelope `app/schemas/errors.py` | **Replace** with RFC 9457 + `code` + `request_id` |
| Health | `GET /api/v1/health`, `app/services/health.py:13`, exposes the environment name | **Replace** with `/healthz`, `/readyz` (no version or secrets) |
| Data access | `app/db/postgrest.py` `PostgrestRepository` (28) over PostgREST with the user JWT and anon key; non-2xx (incl. 401/403) becomes `DataAccessError`, returned as 503 | **Archive.** It contradicts Manual T8 / §8.5 and cannot do atomic multi-table writes. |
| Domain | `app/services/attendance.py` `AttendanceService`; routes `/organizations`, `/batches`, `/attendance/summary`; models `app/db/models.py` | **Archive** (batch attendance is priority 3, Manual ch. 19) |
| Migrations | `db/migrations/001–004_*.sql`, `db/seed/development_seed.sql` | **Archive. Never apply** (decision N-05) |
| Tests | 406 offline (≈100 product, ≈306 harness safety); 4 gated integration tests | Keep the JWT/config tests. Archive the PostgREST, attendance and harness tests. |
| CI / deployment | None: no remote, no workflow, no Dockerfile | Build (02, 06) |
| Dependencies | `pyproject.toml`: `httpx2` (provenance unverified at the time of this audit; verified 18 Dec 2026, see the update below), no SQLAlchemy/asyncpg/Alembic/mypy, no lockfile | **Keep** `httpx2>=2.17,<3.0` (decision 18 Dec 2026; replaces the earlier "replace `httpx2` with `httpx`"); add the Manual Day 1 stack; hashed pip-tools lockfile merged in PR #18 |

**Update 18 Dec 2026: B01 HTTP dependency decision.** The earlier recommendation to replace `httpx2` with `httpx` is withdrawn; `httpx2>=2.17,<3.0` is retained. `httpx2` is published on PyPI by the Pydantic organisation, with signed provenance from `github.com/pydantic/httpx2`, as a continuation of HTTPX. Starlette's test client (used through FastAPI's `TestClient`; Starlette 1.10.0 in the verified environment) imports `httpx2` first; with only `httpx` installed it falls back to it and raises a deprecation warning. The 15 PostgREST repository tests (`tests/test_postgrest_repository.py`) pass with `httpx2` 2.18.1. This settles only the HTTP-dependency part of B01 and does not by itself complete B01. PR #18 subsequently added the hashed pip-tools lockfile in backend/requirements.txt. Follow the regeneration instructions in backend/README.md.

### 2.2 Technically incorrect or insecure (relative to the agreed architecture)

| # | Issue | Evidence | Severity |
|---|---|---|---|
| A1 | Data access through PostgREST as the `authenticated` role, with `GRANT SELECT … TO authenticated` | `db/migrations/002_*`; `app/db/postgrest.py` | High: violates T8 and §8.7 |
| A2 | RLS enabled but **not forced**; helper calls are not wrapped in `(SELECT …)` | 001/002 | High (if ever applied) |
| A3 | JWKS fetch amplification on an unknown `kid` | `app/services/auth.py:129-152` | Medium |
| A4 | Upstream 401/403 surfaced as 503 | `app/db/postgrest.py:281-288` | Low (removed with PostgREST) |
| A5 | No rate limits, body-size limit, security headers or request IDs; `/docs` public | `app/main.py` | Medium |
| A6 | `.env` contains the `postgres` connection string. `postgres` has BYPASSRLS. File is on a OneDrive-synced Desktop. | v1 inspection (values not printed) | Medium: rotate after the roles exist |

## 3. Student frontend (`D:\Dinsi-ed-main.zip`)

**[FACT]** The ZIP contains:
- `prototype_v38.html` (5,069 lines, 960 KB);
- `get-detailes ui.html` (3,045);
- `login-ui.html` (712);
- `Help&Support ui.html` (327);
- a 10-byte `README.md`;
- a nested copy of the same files (`Dinsi-ed-main (1).zip`, identical to `D:\Dinsi-ed-main (1).zip` and `(2).zip`).

It is not a Git repository.

### 3.1 Verified behaviour

| Area | Evidence | Meaning for the backend |
|---|---|---|
| Network | 0 occurrences of `fetch(`, `XMLHttpRequest`, `axios`, `supabase`, `createClient`, `WebSocket` in all four HTML files | **No API client exists.** Every journey needs integration work. |
| Quiz | `prototype_v38.html:2138` `openQuiz()`: the correct answer is `q[1]` of the in-page `QZ` table; grading in the browser | Violates "keys never reach the browser". Quiz must move to `POST /v1/quizzes` + `/submit`. |
| XP / level | `xpUI()` (2269): level = `floor(xp/500)`; `award()` (2307) mutates a JS variable | Replace with `GET /me/xp` and server responses |
| Day boundary | `tdKey()` (2912) uses `new Date()` (device clock) | Replace with server `/today` and the Kolkata day (T7) |
| Persistence | `localStorage` keys `ma_cgt`, `ma_arthm`; the Today state `TD` | Remove authority from `localStorage` |
| Parent portal | `login-ui.html`: fake OTP flow (`startOtp`, 573), `sessionStorage.setItem('a','1')` (564, 581); line 623 shows "Dashboard is not connected in this demo" | **Parent dashboard does not exist.** Parent auth must become Supabase email/password. |
| Child login | No username + PIN screen exists | **New screen needed** (small) |
| Consent | No consent screens or step | **New screens needed** (small) |
| Onboarding | `get-detailes ui.html`: DOB (1041, 2119), school, board, **selfie capture** (`capture="user"`, 1300) and file upload; no save call | Drop selfie and upload (Blueprint §15.7); save via `PUT /students/{id}/onboarding-answers` |

**Conclusion [FACT + INFERENCE]:** "the student frontend is already built, only minor UI changes" does **not** match the code.
- **What is built:** the *visual* app is built and reusable.
- **What is missing:**
  - the whole API layer;
  - real authentication;
  - consent screens;
  - the child login screen;
  - the parent dashboard;
  - removal of client-side authority over grading, XP and dates.
- **Size:** this is the Blueprint §25.2 staged plan (S0–S5). The Manual budgets 112 h for it (Dev 4), plus the parent dashboard (part of Dev 3's 108 h).
- **Plan impact:** the plan budgets **≈ 65 h** of journey-only integration for January (06) and flags the rest as a staffing decision (09, D-03).

## 4. CMS (`Ed-Tech_CMS`)

| Part | Evidence | Verdict |
|---|---|---|
| Frontend | `frontend/auth.html` (demo note line 200: "does not check accounts"), `index.html` (55 KB), `js/dinsii-data.js` (generated data), `js/workspaces.js` (role from `?role=` / `sessionStorage`, lines 102–105, "PROTOTYPE ONLY" line 2) | Reusable UI shell. **Auth, data and permissions are fake.** |
| Network | 0 `fetch(`. "Supabase" appears only as UI text (`index.html:147`) | No integration |
| Workflow | 3 states (`draft`, `in_review`, `published`) in `index.html` | Must become 5 states, driven by the API (Manual §10.2) |
| Backend | `backend/` folder is **empty**; `docs/`, `tests/` empty; `.gitignore` is 0 bytes | **No CMS backend exists. The CMS backend *is* the FastAPI `/v1/cms/*` module.** Do not build a second backend. |
| Alternates on `D:\` | `Dinsii-CMS-React-Prototype.zip` (React/Vite, `localStorage`, "not connected to Supabase"), `Dinsii Studio — Admin CMS.html`, `Ed-Tech Studio · Dinsii CMS.html` (0 network calls) | **[DECISION D-04]** Confirm which CMS codebase you are extending. This plan assumes `Ed-Tech_CMS`. |

## 5. Supabase integration (all codebases)

| Item | State |
|---|---|
| Dev project `fipatjxwpbmcvllbyxyl` (Mumbai, PG 17.12, ES256 JWKS) | Exists. `public` was empty when last verified. 0 Auth users, 0 buckets. |
| Staging project | **Does not exist** |
| Singapore project labelled PRODUCTION | Exists. Out of scope. **Do not touch.** |
| Supabase JS in any frontend | None |
| Service/secret key in code | None (backend key empty, correct) |

## 6. Feature-to-implementation map (MVP journey)

Status codes:

| Code | Meaning |
|---|---|
| **R** | Reusable code exists |
| **UI** | Visual only, no data |
| **N** | Nothing exists |
| **X** | Exists but conflicts with the design |

| # | Journey capability | Backend today | DB today | Student app today | CMS today | Work owner (05) |
|---|---|---|---|---|---|---|
| 1 | Parent registration / auth | JWT verify **R**; `/me` **X** | N | Parent signup **UI** (mock OTP) | — | F1 API · F2 integration |
| 2 | Parent creates child | N | N | N (no screen) | — | F1 · F2 |
| 3 | Consent acceptance and enforcement | N | N | N | — | You (tables) · F1 · F2 |
| 4 | Child login, username + PIN | N | N | N | — | F1 · F2 |
| 5 | Onboarding | N | N | Onboarding **UI** (selfie must go) | — | F2 |
| 6 | Curriculum and concept retrieval | N | N | Learn path **UI** (fixed in-page content) | Curriculum **UI** | F2 API · F2 integration |
| 7 | Lesson + signed video | N | N | Video step **UI** | Media library **UI** | F2 · You (bucket) |
| 8 | Quiz creation, server grading | N | N | Quiz **X** (keys in page) | Question bank **UI** | F1 · F2 |
| 9 | Progress and mastery | N | N | Progress **UI** (synthetic history) | Progress **UI** | F1 (+ F2 pure fn) |
| 10 | Exactly-once XP | N | N | XP **X** (JS variable) | — | F1 · F2 tests |
| 11 | SM-2 revision | N | N | N | — | F2 (pure fn) · F1 (M-L1) |
| 12 | Today page | N | N | Today **X** (device clock) | — | M-L1 |
| 13 | Parent dashboard / summaries | N (`/attendance/summary` unrelated) | N | **N (does not exist)** | — | F1 API (stretch); UI owner **D-03** |
| 14 | CMS submit / approve / publish | N | N | — | Workflow **UI** (3 states, fake) | F1 API · You (CMS UI) |
| 15 | Audit log, configuration | N | N | — | Audit list **UI** (sample) | You (tables) · F1 · F2 |

## 7. Reuse, archive and refactor-first list

| Action | Items |
|---|---|
| **Reuse** | JWT verifier; config and URL validation; app-factory pattern; ruff config; unit-test style with fakes; CMS visual shell and completeness-check UI logic; student app visuals, learn path, quiz and onboarding screens |
| **Archive** (tag `archive/attendance-postgrest-v0`, then remove from `main` in one reviewed PR) | `app/db/postgrest.py`, `app/db/protocols.py`, `app/db/models.py`, `app/services/attendance.py`, attendance/batches/organizations routes and schemas, `db/migrations/001–004`, `db/seed/`, harness-safety and PostgREST tests; Stage 3D runner in `%TEMP%` |
| **Refactor before new work** | Layout to Manual §7.2; errors → RFC 9457; health → `/healthz`, `/readyz`; CORS; F-12; dependencies (keep `httpx2`, see the §2.1 update of 18 Dec 2026; SQLAlchemy async, asyncpg, Alembic, mypy, pytest-asyncio) |
| **Duplicated / competing** | 4 CMS variants (D-04); 3 copies of the student ZIP (identical content); role taxonomies (backend owner/admin/teacher…, CMS content-manager/super-admin/admin-mentor; canonical list = Blueprint §14.2) |
