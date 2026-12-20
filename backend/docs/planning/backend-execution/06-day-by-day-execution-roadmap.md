# 06 — Day-by-Day Execution Roadmap (Tue 8 Dec 2026 – Fri 8 Jan 2027)

**Purpose:** every task with owner, effort, dependencies, deliverable, acceptance criteria and risk; the daily grid; and the four-tier scope split.

**Basis:**
- Recommended scope: **Option B / milestone M-Jan** (decision D-02).
- 22 working days at 7 h/day; 25 Dec and 1 Jan off; weekends are buffer (05 §3).
- Nothing in this plan starts until you approve it. Steps that touch a shared database (dev or staging) need a **separate** approval at the time they run.

**Prefixes:**
- **D** = database (you).
- **C** = CMS (you).
- **B** = backend (F1 or F2).
- **T** = tests (F2).
- **I** = student/parent app integration (F2).
- **L** = load.

## 1. Journey coverage by 8 January

| # | Journey item | 8 Jan status | Tasks |
|---|---|---|---|
| 1 | Parent registration and auth | **Done** | B03, B08, I02 |
| 2 | Child creation | **Done** | B11, B15, I02 |
| 3 | Consent | **Done** (`staff_verified`, placeholder documents) | B13, I02 |
| 4 | Child login (username + PIN) | **Done** with lockout | B14, I03 |
| 5 | Onboarding | **Done** (3 questions) | B18, I03 |
| 6 | Curriculum | **Done** | B18, I04 |
| 7 | Signed video | **Done** (Supabase Storage, private bucket) | B18, I04 |
| 8 | Quiz + server grading | **Done** | B20, B21, I05 |
| 9 | Progress and mastery | **Done** | B21, B22, B18 |
| 10 | Exactly-once XP | **Done**, proven by T03 | B15, B21, T03 |
| 11 | SM-2 | **Partial**: first revision row is written on the first quiz. Applying a review is M-L1. | B21 |
| 12 | Today page | **Not in M-Jan** (M-L1) | — |
| 13 | Parent dashboard | **Stretch**: summary API + audit row only; there is no dashboard screen (D-03) | F1 stretch |
| 14 | CMS submit, approve, publish | **Done** | B16, C01–C05 |
| 15 | Audit and config | **Partial**: audit rows are written; config service + `/app-config` done; config HTTP workflow and audit list are M-L1 | B10, B19 |

## 2. Task register

| ID | Task | Owner | h | Depends on | Deliverable | Acceptance | Risk |
|---|---|---|---|---|---|---|---|
| D00 | Decision session: D-01…D-06 (09 §3) | You | 2 | plan approval | `docs/decisions.md` | Each decision has an answer and a name | Founder unavailable → defaults in 09 apply and are written down |
| D01 | `docs/limits.md` (Supabase plan limits, pooler, Auth rate limits); request a paid staging project in Mumbai | You | 3 | F-9 decision | File; staging project exists | Limits cited from the dashboard; no secrets in the file | Paid org not approved → staging slips; see R-03 |
| B01 | Archive tag on the old attendance code, remote, CI on Postgres 17, keep the `httpx2` dependency (decided 18 Dec 2026, see 01 §2.1; no swap to `httpx`), lockfile | F1 | 7 | approval | CI green on an empty PR | CI runs lint, types, unit, PG17 service | Regenerate the hashed requirements.txt when dependencies change and verify a clean CI install |
| B04 | RFC 9457 errors, request ID, JSON logs, body limit, security headers, `/docs` only when local, `/healthz`, `/readyz` | F2 | 7 | — | Middleware + tests | Unit tests for each header and error shape; `/docs` returns 404 outside local | — |
| D02 | `scripts/db_bootstrap.sql` (three roles, NOBYPASSRLS, timeouts, PG17 grant) | You | 3 | D-01 | SQL file, **not run** | F1 review; runs clean on local Docker PG17 | Running it on dev/staging needs your explicit approval per environment |
| B02 | Restructure to the 02 §2 layout; archive PR for attendance/PostgREST code | F1 | 6 | B01 | PR | No import of `app/db/postgrest.py` remains; tests green | Hidden coupling → keep the archive tag |
| C01 | CMS mock/real data switch; real Supabase login; navigation from `/me`; remove the `?role=` gate | You | 14 | B07 (mock), B08 (real) | CMS build | Role from `/me` only; staff without a role see nothing | D-04 unanswered → default: extend `Ed-Tech_CMS` |
| B05 | Connection spike: `db/session.py`, RTT probe, pooled isolation ≥ 2,000 checks, timeouts; check `rls_auto_enable` interference | F1 | 7 | D02 on local | Code + numbers in `docs/limits.md` | `SELECT 1` p50 ≤ 15 ms; 12-statement transaction p50 < 25 ms from the chosen host region; 0 leaked `app.user_id` in 2,000 checks | Region far from Mumbai → host decision F-4 forced early |
| B06a | Alembic environment (migrator URL, offline SQL, no autogenerate) | F1 | 3 | B02 | `migrations/env.py` | `alembic upgrade head` on empty PG17 in CI | — |
| D03 | Migration 000: schema `app`, helper functions | You | 3 | B06a, D02 | Revision file | CI applies; functions SECURITY INVOKER | — |
| T01 | RLS test harness + `tests/bootstrap/00_supabase_stubs.sql` | F2 | 7 | B01 | Fixtures: two families, staff, anon | Harness runs a policy check as `dinsii_api` with `app.user_id` set | Stubs drift from Supabase → compare once against dev (read-only, approved) |
| B07 | Contract v0.1: stubs for every 03 §2 route; `openapi.json` artefact | F1 | 5 | B02, B04 | Tag `contract-v0.1` | F2 reviews (2 h); you approve; schema test: no `correct_key` in student schemas | Late freeze blocks F2 and you |
| I01 | Student app: flags, API client, mock adapter; selfie, upload, shop, friends, duels flagged off | F2 | 6 | B07 draft | Module in the app | App runs fully on mocks; no camera prompt | — |
| D04 | Migration 001 identity (11 tables) + seed + constraint tests | You | 8 | D03 | Revision + `scripts/seed.py` | All CHECK/UNIQUE constraints have a failing-insert test; seed idempotent | Spec gaps (04 §2) → use the proposals; log |
| D05 | Migration 002 platform (7 tables, partitions) | You | 7 | D04 | Revision | Partitions Dec 2026–Jun 2027 exist, each with FORCE RLS | — |
| D06 | Migration 003 RLS for 001–002 + append-only triggers + catalog test | You | 7 | D05 | Revision | Catalog test 0 rows; F1 **and** F2 approve | Policy recursion → acyclic rule from Manual §8.5 |
| B03 | Move JWT code to `core/security.py`; fix F-12 (unknown `kid` refresh limit); JWT tests | F1 | 4 | B02 | PR | Expired, wrong-aud, wrong-iss, unknown-kid, `alg=none` → 401 | — |
| B08 | Request context, `/me`, `/me/bootstrap`, suspension check | F1 | 7 | D04, B05 | Endpoints | Suspended → 403; bootstrap twice → same result; bootstrap never grants staff roles | — |
| B09 | Dockerfile, staging deploy v0, CORS allow-list | F2 | 5 | B04, D01 | Staging URL | `/readyz` green on staging; CORS rejects unknown origin | Hosting not decided (F-4) → default host in 09 |
| B10 | Audit service | F1 | 3 | D05 | `domain/audit` | Audit row in the same transaction as the effect | — |
| B12 | Permission matrix + RBAC test | F2 | 6 | B08 | `core/permissions.py` + test | Every role × action pair in Blueprint §14.4 (MVP rows) is tested | — |
| T02 | Concurrent pooled RLS test | F2 | 3 | B05, D06 | Test | 50 parallel requests with different users; 0 cross-reads | — |
| B11 | Child creation: `supabase_admin` adapter, compensation, import-isolation test | F1 | 7 | B08, B10 | `POST /parents/children` | Auth user removed if the DB insert fails; only 2 modules import the secret key | Auth admin rate limits → note in limits |
| B13 | Consent: documents, accept, student → `active` | F1 | 5 | D04, B10 | Endpoints | Before consent: learning endpoints → 403 `consent_required`; audit row | Placeholder documents must say "NOT LEGALLY REVIEWED" |
| B15 | Idempotency middleware (A/B/C transactions, `processing` state) | F1 | 6 | D05 | `core/idempotency.py` | Same key + same body → replay; same key + other body → 422; in progress → 409 | Deadlocks → tests in T03 |
| B14 | Child login proxy + DB lockout counters | F1 | 6 | B11, D05 | `POST /auth/child-login` | 5 wrong PINs → 429 with `retry_after_s`; generic 401 text; no body logging | PIN length is legal decision F-7 |
| D08a | Migration 004 content (13 tables + policies) | You | 7 | D06 | Revision | Unpublished rows invisible to students in the RLS suite | Must land before D08b (FKs) |
| D08b | Migration 005 learning (10 tables + policies) | You | 6 | D08a | Revision | `xp_events CHECK (amount <> 0)`; uniques in 04 §2; append-only triggers | D-05 (`assessment_id`) open → proposal applies |
| I02 | Parent signup/sign-in, add child, consent screens | F2 | 12 | I01, B08, B11, B13 | Screens | Works on staging; fake OTP removed | — |
| I03 | Child login + onboarding screens | F2 | 7 | I01, B14 | Screens | Lockout message shown; 3 answers saved | — |
| B18 | Onboarding answers, curriculum, concept, signed URL, video progress, `/progress/concepts`, `/me/xp` | F2 | 9 | D08b, B13 | Endpoints | Published-only; URL TTL from config; keyset paging | Storage signing latency → outside the transaction |
| B22 | Mastery and level pure functions + table tests | F1 | 4 | — | `domain/progress/rules` | Manual A-13 first-attempt rule; golden cases from Blueprint §16 | — |
| B16 | CMS content API, completeness checks, transitions, media registration, `scripts/create_staff.py` | F1 | 10 | D08a, B10, B12 | Endpoints + script | Author ≠ approver → 403; publish without completeness → 422 with check list | Largest F1 item → watch on 23 Dec |
| B17 | Content import script (runs as the editor, through the API) | You | 4 | B16 | `scripts/import_content.py` | Re-running does not duplicate | — |
| B19 | Config service + `/app-config` (ETag) + config-epoch poll | F1 | 6 | D05 | `domain/config` | Unknown key → 500 at startup; epoch change visible in ≤ 15 s | — |
| C02–C05 | CMS concept list/preview, transition bar, media form, wiring, staff flows; publish 10 synthetic concepts | You | 22 | B16, B17 | CMS + content | G3 passes | Content owner missing (F-1) → +10 h for you |
| I06 | Remove device clock and `localStorage` authority on touched screens; error and 401/403/503 handling | F2 | 7 | I02 | Screens | No `new Date()` decides "today" on touched paths | — |
| B20 | Quiz start | F1 | 4 | D08b, B19 | `POST /quizzes` | Response never contains keys | — |
| I04 | Learn path, concept, video player | F2 | 8 | B18 | Screens | Video plays from a signed URL; expired URL refetched | — |
| B21 | Quiz submit transaction: grading, mastery, progress, revision row, XP, level, daily summary, activity log | F1 | 10 | B15, B20, B22 | Endpoint | One transaction; first statement `FOR NO KEY UPDATE`; T03 green | Most complex code → F2 reviews same day |
| I05 | Quiz + result + XP/level display | F2 | 12 | B21 | Screens | Network log shows no keys before submit; level from server | — |
| T03 | Concurrency suite (20 parallel submits, double child creation, lockout race) | F2 | 7 | B21 | Tests | 1 effect each; reconciliation 0 rows | Flaky → run 20× in CI before G6 |
| T04 | Scenario tests (cross-family, tenant, consent, workflow, expired token) | F2 | 8 | B13, B16 | Tests | All pass in CI | — |
| D09 | Verify all 41 tables + `db-checks.sql` on staging | You | 3 | all D | Report | 0 rows on every check | — |
| B23 | Restore drill + migration with data | You 4 h, F2 2 h | 6 | D09 | `docs/restore-drill.md` | Restored DB passes D09; timing recorded | Needs backup on staging plan |
| B24 | Logging review, runbook, secret scans | F1 | 3 | — | `docs/runbook.md` | Gitleaks clean on full history; no secrets in logs | — |
| L01 | Load smoke: 50 concurrent virtual users, journey mix | F2 | 5 | RC on staging | Report | Targets in 08 §4 at 50 VUs | Staging smaller than production → state it |
| S01 | **Stretch:** parent summary API + audit row per read | F1 | 5 | G6 green by 30 Dec | Endpoint | Other family's child → 404; audit row per read | First item dropped |

**Coordination (you):** ≈ 1 h per working day for standup, triage, decisions and the board.

## 3. Daily grid

| Day | You | F1 | F2 | Checkpoint |
|---|---|---|---|---|
| Tue 8 Dec | Plan review; D00; D01 | B01 | B04 | — |
| Wed 9 | D02; C01 (mock switch) | B02 | T01 | — |
| Thu 10 | D03; C01 | B05; B06a | I01 | — |
| Fri 11 | D04 | B05; B07 freeze | B07 review; I02 on mocks | **CP1** (contract v0.1) |
| Mon 14 | D04; D05 | B03; B08 | B09; I02 | — |
| Tue 15 | D05; D06 | B08; B10 | B12 | — |
| Wed 16 | D06; sign G1 | B11; review D06 | T02; RLS suite run | **G1** |
| Thu 17 | D08a; C01 real login | B13; B15 | I02 (real APIs) | **CP2** |
| Fri 18 | D08b | B15; B14 | I03 on mocks | **CP3** |
| Mon 21 | C02 | B14; B22 | B18 (onboarding part); I02/I03 switch to real | — |
| Tue 22 | B17; C02 | B16 | G2 run; I06 | **G2 / CP4** |
| Wed 23 | C03; C04 | B16; B19 | I04 on mocks | — |
| Thu 24 | C05; publish 10 concepts | B19; B20 | B18 (curriculum, video) | **G3 / CP5** |
| Fri 25 | *Holiday* | | | |
| Mon 28 | D09; CMS fixes | B21 | I04 real; I05 | **G4 / CP6** |
| Tue 29 | B23 prep; CMS acceptance | B21; fixes | I05 | **G5 / CP7** |
| Wed 30 | CMS acceptance | Review T03; fixes | T03 | **G6 / CP8** |
| Thu 31 | B23 restore drill | B24; S01 if G6 green | T04; B23 verification | **G10** |
| Fri 1 Jan | *Holiday* | | | |
| Mon 4 Jan | Acceptance script prep | S01 or fixes | L01; end-to-end run | **CP9** (release candidate) |
| Tue 5 | Rehearsal prep | Fixes | I06 remainder; T04; regressions | — |
| Wed 6 | Rehearsal 1 | Rehearsal 1 | Rehearsal 1 | **G11** |
| Thu 7 | P0 fixes; rehearsal 2 | P0 fixes | P0 fixes; regression run | — |
| Fri 8 | Acceptance demo; tag `m-jan` | Support | Support | **G12** |

**Gate dates (single source; 03 and 05 use these):**
- G1 Wed 16 Dec.
- G2 Tue 22 Dec.
- G3 Thu 24 Dec.
- G4 Mon 28 Dec.
- G5 Tue 29 Dec.
- G6 Wed 30 Dec.
- G10 Thu 31 Dec.
- G11 Wed 6 Jan.
- G12 Fri 8 Jan.

## 4. Stop/go points

| Date | Question | If "no" |
|---|---|---|
| Fri 11 Dec | Contract frozen? Staging requested? | Freeze what exists; F2 mocks the rest |
| Wed 16 Dec (G1) | Migrations 000–003 + RLS green? | Stop feature work; all three fix the foundation (never skip RLS) |
| Tue 22 Dec (G2) | Identity journey on staging? | Drop CMS media form to M-L1; video registered by script |
| Wed 30 Dec (G6) | Exactly-once XP proven? | Drop S01 and L01 scope; nothing else proceeds to the demo without G6 |
| Mon 4 Jan | Release candidate complete? | Demo steps that pass; report the others as not done. Do not fake data. |

## 5. Four-tier scope

| Tier | Contents |
|---|---|
| **1. Must-have by 8 Jan (M-Jan)** | Journey 1–10, 14; first revision row (11); audit rows; config service; all 41 tables with forced RLS; three roles; idempotency; family isolation tests; staging; restore drill; secret scans; 50-VU smoke |
| **2. Deferrable to M-L1 (≈ 22 Jan – 5 Feb)** | SM-2 apply on review + golden tests; `/revision/due`; daily plan rules 1, 2, 7; Today API + screen; parent summary + dashboard screen (D-03); config HTTP workflow; audit list; CMS editing screens; `/app-config` polling; clock-shift tool; 20 concepts |
| **3. Post-MVP (L2 and later)** | Diamonds, leaderboards, leagues, games, AI recall; payments; mentors and institutes; claim codes and second guardian; OTP/SMS consent; more languages; offline; video CDN migration (F-8) if egress demands |
| **4. Hardening before the first real student (L2/L3)** | See 10 §4: counsel, real consent, production project with PITR, staff TOTP, 1,000-user load test, alerts, data-rights workflow, shared rate limits, two containers, pen test, key rotation |
