# 03 — Two-Developer Roadmap, Tue 8 Dec 2026 → Fri 8 Jan 2027

## Roles

| Role | Owns | Starting assumption to confirm [DEC N-02] |
|---|---|---|
| **D1, backend / database** | Architecture, contract, roles, Alembic, RLS, auth, child creation, consent, login proxy, permissions, CMS/learning APIs, quiz/XP/idempotency, audit, backend CI, staging deploy | Strong Python + SQL |
| **D2, CMS / frontend / integration** | CMS (real login, review/publish UI, media form), student and parent screens, API client + mocks, synthetic content, restore-drill script, end-to-end acceptance script, frontend hosting | JavaScript + Supabase JS. Can write simple Python/shell for the restore drill. Otherwise D1 keeps it (+6 h). |

## How the two developers avoid waiting on each other

* **Contract first.** D1 freezes **contract v0.1** on Fri 11 Dec:
  * Pydantic route stubs for every endpoint in Manual §12.1, all returning 501 with example responses;
  * `openapi.json` published as a CI artefact;
  * tagged `contract-v0.1`.
* **Mocks until the API is real.** D2 builds every screen against a **mock adapter** generated from `openapi.json` (`USE_MOCK` flag, Manual §11.2). D2 switches each area to the real API only at a scheduled integration checkpoint (**CP**).
* **Contract changes.** A change after the freeze needs both developers to agree at the checkpoint, a bump to v0.2, and a changelog line [MM §12.3].
* **Daily rhythm.** A 15-minute checkpoint at 11:00 with a line in `docs/standup.md`. Each developer reviews the other's PRs the same day.
* **Gates.** A failing gate stops later work [MM ch. 17].

## Daily plan

Load: H = heavy (≥ 7 h of planned work, no slack) · N = normal.

| Date | D1 (backend / DB) | D2 (CMS / frontend) | Checkpoint / gate | Done when |
|---|---|---|---|---|
| **Tue 8 Dec** | Tag current HEAD `archive/attendance-postgrest-v0`; private remote; protect `main`; CI skeleton (ruff, pytest, Postgres 17 service, secret scan, dependency audit); keep `httpx2` (decided 18 Dec 2026, see `backend-execution/01-current-system-audit.md` §2.1; replaces the earlier `httpx2` → `httpx` swap); hashed pip-tools lockfile delivered in PR #18 | Locate and inspect the student/parent prototype; start `docs/verified-paths.md` (CMS + student app: entry files, build tool, how data loads); CMS S0 mock/real switch begins | **CP0** founder decisions (file 05 §2) | CI green on `main`; prototype located or N-15 raised |
| **Wed 9 Dec** | Restructure to the Manual §7.2 layout; archive PR (attendance, PostgREST, `db/migrations/001–004`, harness tests); move the verifier to `app/core/security.py` + fix F-12; RFC 9457; `/healthz`, `/readyz`; `X-Request-ID`; body limit; start `docs/limits.md` (H) | CMS S0 finished, S1 started (data layer, auth and API client as ES modules; demo mode intact); student app S0: flags file, list of embedded assets | Founder creates the staging project (paid org, Mumbai) | Offline tests green; layout matches §7.2 |
| **Thu 10 Dec** | `scripts/db_bootstrap.sql` on **dev and staging** (roles NOBYPASSRLS); RTT probe (laptop + candidate hosts); pooled isolation spike (≥ 2000 checks); role timeouts through the pooler; check `rls_auto_enable` interaction; `docs/adr/001-hosting.md` (H) | CMS S1 finished; student app `api/client.js` skeleton with Idempotency-Key handling and RFC 9457 parsing; concept JSON template | F-4 hosting decided from the measurements | Isolation test: 0 mismatches |
| **Fri 11 Dec** | Alembic async env + **migration 000** (schema `app`, helpers, `set_updated_at`) on dev; **contract v0.1** stubs + `openapi.json` + tag (H) | Generate mock adapters from v0.1; review the contract and list missing fields; synthetic concepts 1–3 in the template | **CP1** contract freeze · **Blueprint in hand?** (stop/go S1) | `alembic current` = 000; contract tagged |
| *Sat 12 – Sun 13* | *reserve* | *reserve* | | |
| **Mon 14 Dec** | **Migration 001 identity** (11 tables, from BP §10.6) + review fixes; seed (platform org, CBSE, grades 5–10, `en`, consent placeholders); constraint tests; up/down/up (H) | CMS S2: Supabase email/password login, `/me`-driven navigation (mock `/me`); parent signup screen (mock) | | Constraint tests green; seed idempotent |
| **Tue 15 Dec** | **Migration 002 platform** (7 tables: `audit_log`, `idempotency_keys`, `config_items`, `config_versions`, `config_epoch`, partitioned `activity_log`, `login_attempts`); config seed; tests (N) | Add-child form (username/PIN validation per §12.1); consent screens (mock) | | 18 tables; partition test; epoch single-row test |
| **Wed 16 Dec** | **Migration 003 RLS** (FORCE everywhere, zero client grants, `(SELECT app.fn())`, `dinsii_system` policies §8.5a, append-only triggers); catalog test; sequential RLS suite (H) | Child login + onboarding (3 questions) screens (mock); locked screen for a pending-consent child; synthetic concepts 4–6 | **G1** (D2 reviews) | Catalog test 0 rows; RLS suite green |
| **Thu 17 Dec** | Request context (`set_config` + status/roles read per request); `/me`, `/me/bootstrap` (grants `parent` only); concurrent pooled RLS test; Dockerfile; **staging v0** deploy with CORS (H) | Frontend hosting on staging (exact origins); CMS login against the real `/me` on staging; staff accounts via script (D1 provides) | **CP2** CMS ↔ real `/me` | `/readyz` 200 on staging |
| **Fri 18 Dec** | Audit service; **child creation** (`integrations/supabase_admin.py`, synthetic email, PIN HMAC, compensation, max 6/day); secret-key import-isolation CI test; permission matrix + RBAC test (H) | Wire parent signup + bootstrap + add child to staging | **CP3** parent → child on staging | Child, link and Auth user exist; compensation test |
| *Sat 19 – Sun 20* | *reserve* (first candidate if G2 is at risk) | *reserve* | | |
| **Mon 21 Dec** | **Consent** (documents current, accept-all-in-one-call, activates the student, audit row); **child login proxy** (buckets, lockout, identical 401); **idempotency middleware** (A/B/C transactions) (H) | Wire consent + child login + onboarding; walk through G2 by hand | **G2** (D2 + founder watch) | Consent lock, lockout and RBAC tests green |
| **Tue 22 Dec** | **Migration 004 content** (13 tables) + RLS (drafts hidden: scenario 4); content service and transitions (N) | CMS concept list, preview and transition bar (mock); synthetic concepts 7–10 | **Stop/go S2:** G2 green? Otherwise switch to Option C | Scenario 4 green |
| **Wed 23 Dec** | CMS API: entities, completeness checks (≥5 questions, 3–8 key points, key in options), media registration, transitions with author ≠ approver (scenario 3); **import script** via the service layer; staff script (H) | Wire the CMS transition bar + media form; import 10 concepts as the editor on staging; publish as the publisher | **G3** (API + UI) | Scenarios 3 and 4 green; 10 published concepts |
| **Thu 24 Dec** | **Migration 005 learning** (10 tables + RLS, `xp_events CHECK (amount <> 0)`, unique constraints); curriculum API; concept page; signed video URL (`integrations/video_cdn.py`) (H) | Learn path + concept page + video player (mock → staging in the afternoon) | | 41 tables; catalog test still 0 rows |
| *Fri 25 Dec* | *holiday* | *holiday* | | |
| *Sat 26 – Sun 27* | *reserve* | *reserve* | | |
| **Mon 28 Dec** | Config: effective values, epoch read/re-read, activation + rollback service (scenarios 5 and 11 at service level); **quiz start** (no keys; schema test for forbidden fields) (H) | Wire learn path to staging; quiz screens on mock (Idempotency-Key per tap, reused on retry) | **G4**: first lesson in the student app | Child sees a published concept with video |
| **Tue 29 Dec** | **Quiz submit** single transaction (§9.6): lock, grade, answers, mastery (MM A-13 rule), progress, revision row due the next Kolkata day, XP ledger (quiz_pass, concept_complete) + level + `daily_summaries`, `activity_log`, idempotency response (H) | Wire quiz to staging; result screen (score, mastery, XP, next review date, explanations only after submit) | **G5** | Keys absent from all pre-submit responses; double submit → 409 / replay |
| **Wed 30 Dec** | Concurrency suite: 100 duplicate submits (20 parallel) → 1 ledger row; deadlock test with control; ledger reconciliation query; epoch race; direct write as `dinsii_api` denied (N) | XP/level display from `GET /me/xp`; remove localStorage authority from touched screens; network check for keys | **G6** | Acceptance lines 6, 7, 12 (partial) green |
| **Thu 31 Dec** | Logging (JSON, PII scrubbing), runbook draft, secret scans (backend + both frontends' build output); support the restore drill (N) | **Restore-drill script** (`scripts/restore_drill.sh`); run the dump → scratch restore; counts + ledger check; `docs/restore-drill-2026-12-31.md`; migration-with-data test (scenario 12) with D1 | **G10** | Restore document shows equal counts and a clean ledger |
| *Fri 1 Jan* | *holiday* | *holiday* | | |
| *Sat 2 – Sun 3* | *reserve* | *reserve* | | |
| **Mon 4 Jan** | Integration fixes; full CI on the release candidate; **stretch decision:** if G1–G6 and G10 are green → parent summary API (today only) + audit per read (N) | End-to-end acceptance script (file 06 journey); fixes; flags off for games/shop/friends | **CP4** release candidate | Full CI green |
| **Tue 5 Jan** | Stretch: minimal parent summary wiring **or** fixes; `docs/risks.md`, `docs/january-backlog.md` (N) | Stretch: minimal parent view **or** fixes; demo accounts reset script | | Backlog lists every cut in file 02 §4 |
| **Wed 6 Jan** | Support rehearsal 1 | Support rehearsal 1 | **G11-Jan:** founder runs the file 06 script | P0 list |
| **Thu 7 Jan** | Fix P0 only | Fix P0 only; rehearsal 2 | | No P0 open |
| **Fri 8 Jan** | Acceptance + tag `m-jan` | Demo | **G12-Jan** | File 04 checklist signed |

## Gate summary (M-Jan)

| Gate | Date | Status in M-Jan |
|---|---|---|
| G1 foundation | Wed 16 Dec | In |
| G2 auth and RLS verified | Mon 21 Dec | In |
| G3 CMS publishing | Wed 23 Dec | In (editing screens reduced, C8) |
| G4 first lesson | Mon 28 Dec | In |
| G5 quiz submission | Tue 29 Dec | In |
| G6 XP exactly once | Wed 30 Dec | In |
| G7 revision schedule | — | Partial: row created; review flow in M-L1 |
| G8 Today page | — | M-L1 |
| G9 parent summary | — | M-L1 (stretch on 4–5 Jan) |
| G10 restore drill | Thu 31 Dec | In |
| G11 / G12 | 6 / 8 Jan | For the M-Jan scope |

## After 8 Jan: milestone M-L1 (estimate)

About 140–160 h:
* slice D, backend + screens;
* cuts C4, C5, C7, C8 restored;
* SM-2 golden tests;
* scenario 1;
* 20 concepts.

That is roughly **2–3 working weeks for the pair → 22 Jan – 5 Feb 2027.**
