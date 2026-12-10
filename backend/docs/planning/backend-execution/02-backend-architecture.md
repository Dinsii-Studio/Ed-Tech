# 02 — Backend Architecture

**Purpose:** the target design of the FastAPI service, and where it comes from. API detail is in 03, database detail in 04, tests in 07.

**Sources:** Blueprint §7, §12, §14 as amended by the Manual's design changes (§3.2). Each amendment is listed in §9.

## 1. Shape: a modular monolith [Blueprint §12, Manual §6.1]

```
Browsers (Dinsii Studio CMS, student/parent app)
   │  Supabase Auth (parents, staff: email+password; publishable key only)
   │  Child login → POST /v1/auth/child-login (server-side, counters)
   ▼
FastAPI  /v1   — one container at L1 (Manual §6.5), persistent host in or near Mumbai
   routers → services → repositories (SQLAlchemy async) ; policies (pure) ; integrations (adapters)
   │ asyncpg via Supabase shared pooler, transaction mode :6543, statement_cache_size=0
   ▼
Supabase PostgreSQL (ap-south-1)
   roles: dinsii_api  ─SET LOCAL ROLE→  dinsii_system   (both NOBYPASSRLS); dinsii_migrator owns objects
   RLS ENABLED + FORCED on every table; no rights for anon/authenticated/PUBLIC
Supabase Storage (private bucket) ← signed URLs from integrations/video_cdn.py
```

There are no microservices, no queue broker, no Redis and no ML. At about 50 peak concurrent users (08), one process with a small pool is enough. Two containers are added for availability before real students (Blueprint §22.3).

## 2. Package layout (Manual §7.2, MVP subset of Blueprint §12.1)

```
app/
  main.py                      create_app(): middleware, routers, lifespan (engine, JWKS cache, config poller)
  core/   config.py  security.py  permissions.py  errors.py  logging.py  ratelimit.py  idempotency.py
  db/     session.py (engine, begin_request)  base.py  roles.py (system-role helper)
  api/    deps.py   v1/router.py   v1/routers/{auth_me, children, consent, curriculum, quizzes,
          progress, revision, today, parent, cms_content, cms_config, health, dev}
  domain/ identity/ consent/ curriculum/ content/ progress/ revision/ rewards/ plan/ config/ audit/
          each: models.py schemas.py repository.py service.py policies.py ; pure rules in rules/ or sm2.py
  integrations/ supabase_admin.py  video_cdn.py        ← the ONLY importers of SUPABASE_SECRET_KEY (T9)
migrations/versions/ 000_baseline 001_identity 002_platform 003_rls_identity 004_content 005_learning
scripts/ db_bootstrap.sql  rtt_probe.py  seed.py  import_content.py  create_staff.py  restore_drill.sh
tests/ unit/ integration/ api/ rls/ security/ migrations/ concurrency/ bootstrap/ load/
```

## 3. Request lifecycle (Manual §6.3; conventions T1–T10)

1. **Middleware:** accept or generate `X-Request-ID`; enforce the body-size limit (`REQUEST_MAX_BYTES`); add security headers; start a JSON log line.
2. **`core/security.py`:** verify the JWT against the cached JWKS (signature, iss, aud, exp, kid). No DB access yet. Unknown `kid` refreshes are rate-limited (F-12 fix).
3. **`db/session.begin_request`:** open **one transaction** as `dinsii_api` and run `SELECT set_config('app.user_id', :uid, true)`.
4. **Second statement:** read `profiles.status` and `user_roles`.
   - Missing profile: only `POST /me/bootstrap` may continue.
   - Status not `active`: 403.
   - No role cache (Manual R-7 replaces the Blueprint's 60-second cache).
5. **Router:** declares a permission dependency (`core/permissions.py`) and calls one service.
6. **Service:** applies the pure policy and does the work.
   - For ledgers, progress, schedules, consents and links it runs `SET LOCAL ROLE dinsii_system` (and `SET LOCAL statement_timeout` if needed).
   - Its first statement is `SELECT id FROM students WHERE id=:sid FOR NO KEY UPDATE` (T3).
7. **End of request:** commit or roll back in the dependency's `finally`. The idempotency record is written in the same transaction as the effect.
8. **Response:** a hand-written Pydantic schema. Errors are RFC 9457 (`type, title, status, detail, code, request_id`).

**Never** hold a transaction across a network call (T4). Auth admin, Storage signing and any AI call happen before or after the DB transaction (Manual §9.4).

## 4. Authentication

| Actor | How they sign in | What FastAPI sees |
|---|---|---|
| Parent | Supabase Auth email + password from the browser (publishable key) | Bearer JWT; `POST /v1/me/bootstrap` on first login creates the `profiles` row and the **`parent` role only** |
| Staff (editor, publisher, super_admin) | Supabase Auth; accounts created by `scripts/create_staff.py` only. TOTP before L2. | Bearer JWT; roles from `user_roles` |
| Child | `POST /v1/auth/child-login {username, pin}` → server maps the username to an unguessable synthetic email, password = HMAC-SHA256(`CHILD_PIN_PEPPER`, pin), calls Auth's password grant, keeps DB counters (Manual §9.5) | Returns Supabase session tokens; the client calls `setSession`. Refresh goes to Auth directly. |

The child Auth user is created by `integrations/supabase_admin.py` **outside** the DB transaction, with compensation if the DB insert fails (Manual §9.4).

## 5. Authorization: three layers, all mandatory

| Layer | Mechanism | Test |
|---|---|---|
| Permission | `core/permissions.py`: matrix of role × action (Blueprint §14.4, MVP roles: parent, student, content_editor, content_publisher, super_admin; mentor/org_admin rows exist without screens) | RBAC matrix test |
| Relationship and tenant | Pure policies: guardian-of (active link), self, assigned mentor (returns false at L1). Repositories always filter `organization_id`. | API tests: 404 for another family's child |
| Database | RLS policies `TO dinsii_api` / `TO dinsii_system` using `app.*` helpers wrapped as `(SELECT app.fn())` | RLS suite + catalog test |

**Multi-tenancy:**
- B2C runs on one seeded platform organization.
- Every tenant-owned row carries `organization_id`.
- Content with `organization_id IS NULL` is global.
- Organization isolation is tested (scenario 8) even with one organization, so an institute customer later does not need a redesign.

## 6. Supabase integration boundaries

| Capability | Used through | Never |
|---|---|---|
| Auth (sign-in, refresh) | Browser with the publishable key | Secret key in any client |
| Auth admin (create child user) | `integrations/supabase_admin.py` with `SUPABASE_SECRET_KEY` | Any DB connection with the secret key |
| Storage signed URLs | `integrations/video_cdn.py` | Public video bucket |
| Database | SQLAlchemy/asyncpg as `dinsii_api` | `postgres`, `service_role`, PostgREST, Data API |
| Data API (PostgREST) | **Not used.** All grants to anon/authenticated revoked; disable in the dashboard if the project allows [U] | — |

## 7. Cross-cutting decisions

| Topic | Decision | Source |
|---|---|---|
| Versioning | Path `/v1`; breaking changes go to `/v2`; contract v0.1 frozen, then bumped by agreement | Blueprint §12.3, Manual §12.3 |
| Validation | Pydantic v2 for every input; allow-listed enums; length limits; no HTML in child-visible text | Blueprint §14.6 |
| Errors | RFC 9457 with a stable `code` set: unauthenticated, forbidden, consent_required, not_found (also instead of 403 when existence would leak), validation_error, conflict, idempotency_conflict, request_in_progress, rate_limited | Manual §12 |
| Logging | JSON: request_id, user UUID, route, status, duration. **No bodies** on consent, child-login or recall routes. PII scrubbing. | Blueprint §12.3 |
| Idempotency | `Idempotency-Key` required on child creation and quiz submit (and every later reward or money POST). Three short transactions A/B/C with `processing` state. | Manual §8.6 |
| Pagination | Keyset `cursor`, `limit` 1–100 (default 25) for ledgers, audit and timelines | Blueprint §12.3 |
| Rate limiting | DB-backed counters for child login (Manual §9.5); per-process limits elsewhere at L1 (one container); shared limits at L2 | Manual §6.5, Review 13 |
| Time | Server clock only; "today" = `(now() AT TIME ZONE 'Asia/Kolkata')::date` computed in SQL | T7 |
| Background jobs | None at L1 except an in-process config-epoch poll (15 s). Partitions Dec 2026–Jun 2027 pre-created. Idempotency purge weekly by script. Ledger reconciliation by script. | Manual §6.6 |
| API documentation | `openapi.json` generated from schemas, published by CI; `/docs` only in `APP_ENV=local` | Manual §12.3 |
| Config | `pydantic-settings`; startup fails if a required variable is missing; variables named per environment (`…_STAGING`) | Manual §7.3 |
| Connection budget | `pool_size=5, max_overflow=5, pool_timeout=3`; role timeouts statement 5 s, lock 3 s, idle-in-transaction 10 s | Manual §6.5, §8.2 |

## 8. Logic ownership (single rule)

| Logic | Owner |
|---|---|
| Grading, mastery, SM-2, plan rules, XP amounts, consent gating, workflow transitions | FastAPI services and pure functions (config-driven values) |
| Atomic ledger writes | FastAPI service under `dinsii_system`, protected by DB constraints (unique keys, `CHECK amount <> 0`, append-only triggers) |
| Row visibility | RLS (defence in depth), never the only control |
| Content and configuration | CMS calls FastAPI `/v1/cms/*`. The CMS never writes to the DB directly. |

## 9. Where the Manual overrides the Blueprint (apply the Manual)

| Blueprint says | Manual design change | Id |
|---|---|---|
| API never uses the secret key (§11.8) | Secret key in exactly two adapter modules; CI import test | R-1 |
| Clients call Auth directly; FastAPI rate-limits | Child login through FastAPI proxy with DB counters | R-2 |
| Alembic owns roles | One-time `scripts/db_bootstrap.sql` creates roles; Alembic owns everything else | R-3 |
| `config_epoch_seq` sequence | One-row `config_epoch` table | R-4 |
| `xp_events CHECK (amount > 0)` | `CHECK (amount <> 0)`; corrections are compensating rows | R-5 |
| `FOR UPDATE` on the student row | `FOR NO KEY UPDATE` as the first statement | R-6 |
| 60-second role cache | No cache; status and roles read per request | R-7 |
| `activity_log` partitioned later | Partitioned monthly from the first migration | R-8 |
| Index `students (xp_total DESC)` | `(organization_id, grade_id, xp_total DESC)`, fillfactor 80 | R-9 |
| `assessments`, `content_revisions` in Phase 1 | Cut at L1; quiz defaults from config; status-only workflow, author ≠ approver | R-10 |
| Claim codes, student-first, second guardian | Deferred; parent-first with credentials; `invitations` table still created | R-12 |
| Diamonds ledger | Deferred; column exists, never written | R-13 |
| OTP consent verification | `staff_verified` only at L1 | R-14 |
| Videos on a video CDN, not Supabase Storage (§11.6) | Storage at L1 by default; external host is decision F-8 | F-8 |
