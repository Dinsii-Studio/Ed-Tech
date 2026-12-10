# 07 — Testing and Security Strategy

**Purpose:** what is tested, how, by whom, and the measurable pass criteria per module. It also sets the security controls that must hold before each milestone.

**Owner:** F2 owns the test suites and the CI pipeline. F1 owns the security code. You own the database checks. Sources: Blueprint §24, Manual §8.7, §13, §15.

## 1. Test layers

| Layer | Runs against | Where | Owner | Gate |
|---|---|---|---|---|
| Unit (pure rules: grading, mastery, level, SM-2 later, permissions, validators) | Nothing external | `tests/unit` | F1 writes the rules' table tests; F2 owns the suite | Every PR |
| Migration | Empty PG17 → head; head → downgrade where defined | `tests/migrations` | You | Every PR |
| Catalog / DB checks | Migrated DB: FORCE RLS everywhere, no anon/authenticated/PUBLIC rights, role flags | `docs/db-checks.sql` via pytest | You | Every PR |
| RLS | Migrated DB as `dinsii_api` / `dinsii_system` with `app.user_id` set | `tests/rls` | F2 (fixtures), you (expected matrix) | Every PR |
| Integration (services + DB) | Migrated DB; Supabase admin adapter mocked | `tests/integration` | F2 | Every PR |
| API (HTTP through FastAPI, real JWTs signed by a test key) | Migrated DB | `tests/api` | F2 | Every PR |
| Contract | `openapi.json` vs committed copy; forbidden-field scan | `tests/contract` | F2 | Every PR |
| Security | Secret-key import test, JWT edge cases, headers, body limit, log scrubbing | `tests/security` | F2 (tests), F1 (code) | Every PR |
| Concurrency | Parallel requests on a pooled connection | `tests/concurrency` | F2 | Nightly + before G6 |
| End-to-end (journey script) | Staging | `tests/e2e` script + manual checklist | F2 | CP9, G11, G12 |
| Load | Staging | `tests/load` (k6 or Locust; choose one at L01) | F2 | Jan smoke; full test before real students |
| Restore | Staging backup → new project | `docs/restore-drill.md` | You | G10 |

**CI pipeline order (fail fast):**
1. lint and types;
2. secret scan;
3. unit;
4. migrations on PG17;
5. catalog checks;
6. RLS;
7. integration and API;
8. contract;
9. security.

Concurrency runs nightly and on demand. CI never connects to Supabase dev, staging or production.

## 2. Mandatory negative tests (every protected endpoint)

For **each** endpoint in 03 §2 except health, a parametrised test checks:

| Case | Expected |
|---|---|
| No token | 401 `unauthenticated` |
| Expired token | 401 |
| Token with wrong `aud` / `iss` / unknown `kid` / `alg=none` | 401 |
| Valid token, no profile (except `/me/bootstrap`) | 403 |
| Suspended profile | 403 |
| Wrong role (e.g. student calling `/cms/*`, parent calling `/quizzes`) | 403 |
| Another family's child id | **404** (never 403, so existence does not leak) |
| Another organization's row | 404 |
| Student before consent, on a learning endpoint | 403 `consent_required` |
| Body over the size limit | 413 |
| Unknown field / bad enum / over-length string | 422 `validation_error` |

## 3. Module acceptance criteria (measurable)

| Module | Criteria |
|---|---|
| Identity (`/me`, bootstrap) | Bootstrap twice → one profile, one `parent` role; never a staff role; `/me` lists only own children |
| Child creation | Username rules enforced; duplicate username → 409; 7th child per day → 429; Auth failure → no DB row; DB failure → Auth user deleted (compensation test); same Idempotency-Key twice → one child |
| Consent | All required documents in one call or 422; old document version → 422; student `active` only after consent; one audit row |
| Child login | Correct PIN → session; wrong PIN → generic 401; 5 failures in 15 min → 429 with `retry_after_s`; 20 failures per IP → 429; no request body in logs |
| Onboarding | Only allow-listed keys; guardian of another family → 404 |
| Curriculum / concept | Drafts, in-review and archived rows never returned to students (API **and** RLS test); signed URL expires at the configured TTL |
| Quiz start | Response schema has no key, no explanation; questions only from published content |
| Quiz submit | Score equals the server grade for a fixed answer set; mastery matches the golden table; one `xp_events` row, one `revision_schedule` row (due = tomorrow, Kolkata); replay returns the identical body; 20 parallel submits → 1 effect; answers for questions not in the attempt → 422 |
| XP | `students.xp_total` = sum of `xp_events` (reconciliation 0 rows); level = server rule |
| CMS workflow | Author cannot approve own item (403); publish requires the publisher role; incomplete item → 422 with the failed checks; every transition writes an audit row |
| Config | Value outside the key schema → 422; epoch change visible in `/app-config` within 15 s |
| Audit | Append-only: UPDATE or DELETE on `audit_log` fails even as `dinsii_system` |
| RLS | For each table: anon 0 rows; parent sees own family only; student sees self only; staff sees content only; `dinsii_api` cannot write ledger tables |

## 4. Concurrency and duplicate tests (T03)

| Test | Setup | Pass |
|---|---|---|
| Double submit | 20 parallel `POST /quizzes/{id}/submit`, same key | 1 effect; 19 replays or 409 `request_in_progress`; reconciliation 0 rows |
| Different keys, same attempt | 2 parallel submits, different keys | 1 succeeds, 1 → 409 `conflict` |
| Double child creation | 10 parallel, same key | 1 child, 1 Auth user |
| Login race | 30 parallel wrong PINs | Lockout triggers at the configured count ± 0 |
| Pooled isolation | 2,000 alternating-user requests through the transaction pooler | 0 requests see another user's `app.user_id` |
| Long transaction guard | Any test leaving `idle in transaction` > 5 s | Fails the run |

## 5. Security controls checklist

| Control | Where | Verified by | By |
|---|---|---|---|
| No answer keys before submit | Schemas + student app | Contract scan + browser network log at G5 | M-Jan |
| No secret key outside `integrations/supabase_admin.py`, `integrations/video_cdn.py` | Code | Import test (T9) | M-Jan |
| No secrets in repo or history | Repo | Gitleaks full-history scan | M-Jan |
| No PII or bodies in logs for auth/consent routes | Logging | Log-scrub test | M-Jan |
| Forced RLS, zero anon/authenticated rights | DB | Catalog test | M-Jan |
| Roles NOBYPASSRLS; app never connects as `postgres` | DB + config | Catalog test; config validator refuses a `postgres` user | M-Jan |
| CORS allow-list, security headers, `/docs` hidden | App | Security tests | M-Jan |
| PIN hashing (HMAC with server pepper), lockout | Child login | Tests in §3 | M-Jan |
| Staff accounts by script only; TOTP | Auth | Manual check | TOTP at L2 |
| Shared rate limits across containers | Infra | Load test | L2 |
| Bot protection (Turnstile) on parent signup | App | Manual | L2 |
| Dependency vulnerability scan | CI | `pip-audit` | M-L1 |
| External penetration test | — | Report | Before L3 |
| Key and pepper rotation procedure | Runbook | Drill | L2 |

## 6. Regression and release

- Every bug found at a gate gets a test before its fix is merged.
- The release candidate (CP9, 4 Jan) is frozen: only P0 fixes, each with a test.
- **P0** means: a security or data-isolation failure, wrong XP or grading, or a blocked journey step.
- `m-jan` is tagged only after all three are true:
  1. CI is green.
  2. G11 has passed.
  3. The acceptance script in 10 §2 has passed on staging.
