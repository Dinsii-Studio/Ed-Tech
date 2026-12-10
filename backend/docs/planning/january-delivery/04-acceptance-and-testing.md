# 04 — Acceptance and Testing (M-Jan)

## Where the criteria come from

Every criterion comes from the Manual:
* §18.1 acceptance lines;
* ch. 17 gates;
* §15.4 scenarios;
* §15.5 concurrency tests;
* §8.7 checks;
* §12 contract.

Criteria marked **[derived]** apply a Manual rule to a specific case and name the rule. **No new acceptance criteria are invented.** Where the Blueprint would define test detail (BP §24.2 scenario text, §16.6 golden tables, §14.4 matrix), that is stated.

## 1. Manual acceptance lines (§18.1) and their status at M-Jan

| # | Line (abridged) | M-Jan | Evidence |
|---|---|---|---|
| 1 | Staging: `/readyz` 200 in Mumbai; env vars name STAGING; Alembic head = repository head | **Full** | CI run + `curl` output |
| 2 | Concept created by the editor, published by a different user, appears in the student app with no code change; video plays from an expiring signed URL | **Reduced (C8):** creation through the import tool under the editor's identity | Script log + screen recording |
| 3 | `pytest tests/security tests/rls` passes; RBAC matrix covers every role; unauthenticated → 401; suspending a profile → 403 on the next request | **Full** (matrix from MM §5.1 roles; BP §14.4 detail pending) | CI |
| 4 | New child cannot call any learning route (403 `consent_required`) until all required documents are accepted; automated + by hand | **Full** | CI + rehearsal |
| 5 | Scripted journey passes end to end, run by someone who did not write the code | **Partial:** §18.2 steps 1–10, 13 (without the parent-read row) and 14 | Rehearsal record |
| 6 | Attempt, answers, mastery and concept status persist across reload; keys never in any response before submit | **Full** | CI + network capture |
| 7 | 100 submits (20 parallel) → 1 ledger row; ledger sum = `xp_total`; direct SQL write as the API role denied | **Full** | CI |
| 8 | Passing creates a schedule row due the next Kolkata day; after the clock shift it appears first; one log per day | **Partial:** first clause only | CI |
| 9 | Today: one plan under 20 parallel opens; reasons; device clock irrelevant | **Not in M-Jan** (C2) | — |
| 10 | Parent sees only their own child; another family's child → 404; audit row per read | **Not in M-Jan** (stretch 1) | — |
| 11 | Catalog, RLS, tenant isolation and pooled isolation tests pass on the release commit | **Full** | CI |
| 12 | Deadlock (with control), idempotency, epoch race, daily plan and revision-duplicate tests | **Partial:** daily plan and revision-duplicate tests come with slice D | CI |
| 13 | Secret scans clean; no `sb_secret` / `service_role` in either frontend or build output; secret key imported only by 2 modules | **Full** | CI |
| 14 | Restore into scratch with equal counts and a clean ledger | **Full** | `docs/restore-drill-2026-12-31.md` |
| 15 | `docs/risks.md`, `docs/january-backlog.md`; deferred scenarios recorded | **Full** (also lists the M-Jan cuts) | Files |

**M-Jan totals:** 9 full · 4 reduced or partial · 2 not in scope.

## 2. Tests by area

| Area | Test | Source | Gate / date |
|---|---|---|---|
| **Role safety** | Three `dinsii_*` roles, `rolbypassrls = f`, `rolsuper = f` | MM §8.2 | 10 Dec |
| **Pooled isolation** | 50 coroutines, pool of 10, unique `set_config(..., true)` value, `pg_sleep`, read back, **0 mismatches over ≥ 2000 checks**; no "prepared statement already exists" | MM Day 2 | 10 Dec |
| **Role timeouts** | As `dinsii_api`: `SHOW statement_timeout` = 5s; `pg_sleep(6)` fails | MM Day 2 | 10 Dec |
| **Catalog: RLS** | Every `public` table *and partition* has `relrowsecurity AND relforcerowsecurity` → 0 rows | MM §8.7 | G1, every CI run |
| **Catalog: grants** | No table rights for anon, authenticated or PUBLIC → 0 rows | MM §8.7 | G1, every CI run |
| **RLS isolation (sequential suite)** | Per MM §8.5 policies: a guardian reads only children linked by an active `parent_student_links` row; a student reads only itself; students read only `published` content of their org or global; a plain editor cannot set `published` | MM §8.5 [derived]; scenario 4; scenario 3 | G1 (16 Dec), G3 |
| **Cross-family prevention** | Family B's parent receives no row for family A's child, through RLS (sequential suite) and through every M-Jan endpoint that takes a student id (`/students/{id}/consents`, onboarding); response is 404 where existence would leak | MM §8.5; §12 "not_found 404 … instead of 403 when existence would leak" [derived] | G2 (21 Dec). API scenario 1 with the parent summary in M-L1. |
| **Tenant isolation** | Another organization cannot access students, content or progress | Scenario 8 | G1 / 30 Dec |
| **Concurrent pooled RLS** | Interleaved requests as different users never see each other's rows | MM module 8 | 17 Dec |
| **JWT** | Expired, wrong-audience, wrong-issuer and unknown-`kid` tokens rejected; F-12: unknown-`kid` floods cause bounded JWKS fetches | MM module 7; v1 F-12 | 9 / 17 Dec |
| **Bootstrap** | `/me/bootstrap` creates a profile + `parent` role only; second call idempotent; roles conflict → 409 | MM §12.1 | 17 Dec |
| **Suspension** | Profile status not active → 403 on the next request (no role cache) | MM §6.3, line 3 | 17 Dec |
| **Child creation** | Child row, link row and Auth user exist; DB failure deletes the Auth user (compensation); username regex; max 6/day; synthetic email not derived from the username | MM §9.4, §12.1 | 18 Dec |
| **Secret isolation** | CI fails if anything under `app/db/` or `app/domain/` imports the secret key | MM R-1, T9 | 18 Dec |
| **Consent enforcement** | Before acceptance every learning route → 403 `consent_required`; accept requires current versions, all required documents in one call, method in `consent.approved_methods`; afterwards the student is `active`; audit row written | MM §12.1, line 4 | G2 |
| **Child login** | Identical 401 for an unknown username and a wrong PIN; lock after 5 failures per username / 20 per IP per 15 minutes; 429 with `retry_after_s` without calling Auth; success resets the username bucket | MM §9.5 | G2 |
| **RBAC matrix** | Every role × every endpoint in M-Jan scope | MM module 14 (BP §14.4 for full detail) | G2 |
| **CMS workflow** | Author cannot approve own content (403); completeness failure → 422 with checks; draft invisible to students | Scenarios 3 and 4; MM §10.2 | G3 |
| **Quiz** | Start response and schema contain no `correct_key`, `explanation_before_submit`, hashes or other students' ids; answers outside the attempt's questions rejected; second submit → 409 or replay | MM §9.2, §9.6, line 6 | G5 |
| **Idempotency / exactly-once XP** | 100 identical submits, 20 parallel → one `xp_events` row per rule key; same response replayed; different body with the same key → 409 `idempotency_conflict`; in-flight → 409 `request_in_progress` + `Retry-After` | MM §8.6, scenario 6, line 7 | G6 |
| **Balances** | Ledger sum = `students.xp_total` for every student; direct UPDATE of `xp_total` as `dinsii_api` denied | Scenario 7, MM §8.7 | G6 |
| **Deadlock** | Parallel student-scoped writes with the `FOR NO KEY UPDATE` lock: no deadlock; control run with `FOR UPDATE` shows the hazard | MM §8.6, §15.5 | G6 |
| **Revision scheduling (M-Jan part)** | First pass creates `revision_schedule` with next review = Kolkata today + 1, EF 2.5, interval 1, repetitions 0; a repeat pass creates no second row | MM §9.6 step 7 | G5 |
| **Config** | One active version per item; author ≠ approver (except the seeded emergency rows); activation increments the epoch in the same transaction; rollback restores the previous value; epoch race | Scenarios 5 and 11 (service level, C7) | 28 Dec |
| **Audit** | Rows for publish, consent and child creation; `audit_log` UPDATE/DELETE raises 42501 | MM §8.4, §18.2 step 13 | G3 / G2 |
| **Parent audit logging** | Each parent summary read writes one audit row | Line 10 | **M-L1** (stretch on 4–5 Jan) |
| **Migration safety** | up/down/up on an empty DB; upgrade over seeded data loses nothing (scenario 12) | MM §8.1 | G10 |
| **Restore** | Dump → restore into scratch; counts equal; reconciliation query 0 rows | G10 | 31 Dec |

## 3. CI and staging verification

| Check | Pass condition |
|---|---|
| CI pipeline | ruff, mypy, Postgres **17** service with the Supabase stubs, bootstrap, `alembic upgrade head` as migrator, then unit, integration, api, rls, security, concurrency and migrations suites; secret scan; dependency audit; `openapi.json` artefact |
| Contract drift | A contract test fails when the schemas diverge from the tagged contract |
| Staging | `/readyz` 200; staging-named variables; Alembic head = repo head; CORS exact origins; secret key absent from frontends |
| Release commit | All of the above green on the commit tagged `m-jan` |

## 4. Who signs

Per MM §4.2 and ch. 17:
* **G11-Jan:** the founder runs the script.
* **G12-Jan:** the founder signs each line with an evidence link.
* **Neither developer** signs their own work.
