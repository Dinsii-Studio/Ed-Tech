# 02 — Scope and Cut Decisions (Milestone M-Jan, 8 Jan 2027)

Milestone names used in this plan:
* **M-Jan**: 8 Jan 2027, Option B.
* **M-L1**: the Manual's full L1, after M-Jan.
* **L2 / L3**: as defined in the Manual.

Every reduction below is listed with its impact. Nothing in the Manual's "never cut" list is reduced.

## 1. Never cut [MM §5.6]

These are all **in M-Jan**:

| Requirement | How M-Jan satisfies it |
|---|---|
| RLS on every table | All 41 tables (+ partitions) with ENABLE + FORCE RLS; zero grants to anon/authenticated/PUBLIC; catalog test in CI [MM §8.5, §8.7] |
| Consent gate | Child `pending_consent` until all required documents are accepted; learning routes return `403 consent_required` [MM §4.1 step 3, §18.1 line 4] |
| Audit log | Append-only `audit_log`. Rows for CMS changes, consent and child creation. Parent-read rows arrive with the parent summary (M-L1) because that endpoint is part of slice D. |
| Idempotency | Full middleware with the `processing` state [MM §8.6] on child creation and quiz submit |
| XP ledger | `xp_events` with `CHECK (amount <> 0)`, append-only, `ON CONFLICT DO NOTHING` [MM §8.4, §8.6] |
| Locking convention | `SELECT … FOR NO KEY UPDATE` on the student row as the first statement of every student-scoped write (T3) |
| Concurrent RLS test | Pooled isolation spike (≥2000 checks) and the concurrent pooled RLS test [MM Day 2, module 8] |
| Restore drill | Gate G10 on Thu 31 Dec |

Also not cut:
* Three database roles, all NOBYPASSRLS.
* Secret key imported by two modules only (T9), enforced by a CI test.
* Child login proxy with lockout.
* Answer keys never sent to the client.
* Synthetic data only.
* No production deployment.

## 2. Must have by 8 Jan

| # | Item | Manual ref |
|---|---|---|
| M1 | Private remote, protected `main`, CI (ruff, mypy, pytest, Postgres 17 service, secret scan, dependency audit), `openapi.json` artefact | §7.3a, module 1 |
| M2 | Repo restructured to the §7.2 layout; attendance/PostgREST code archived under a tag; **migrations 001–004 never applied** | v2 audit 06 §1 |
| M3 | Roles bootstrap; Alembic 000–005; **41 tables**; seed (platform org, CBSE, grades 5–10, `en`, placeholder consent documents, config keys) | §8.1–8.4 |
| M4 | JWT/JWKS (F-12 fixed), request context, RFC 9457 errors, request ID, body limit, `/healthz`, `/readyz` | §6.3, §12 |
| M5 | `/me`, `/me/bootstrap` (grants only `parent`), staff script, permission matrix for 5 roles | modules 9, 14 |
| M6 | Child creation (Auth admin, synthetic email, PIN HMAC, compensation) | §9.4 |
| M7 | Consent documents + acceptance with `staff_verified` | module 12 |
| M8 | Child login proxy, counters, lockout | §9.5 |
| M9 | Content schema; CMS API (entities, media, completeness, transitions; author ≠ approver) | modules 17, 18 |
| M10 | Content import script through the service layer [MM §10.3]; 10 synthetic concepts | §10.3 |
| M11 | Curriculum, concept page, signed video URL | module 19 |
| M12 | Config tables, effective values, epoch; activation and rollback **as a service + script** | module 16 (reduced, see C7) |
| M13 | Quiz start (no keys) and submit (single transaction §9.6, steps 1–10) | module 20 |
| M14 | Progress and mastery; XP ledger with level; revision row created at first pass (due next Kolkata day) | modules 21, 22; §9.6 step 7 |
| M15 | Concurrency tests: 100 duplicate submits (20 parallel) → 1 ledger row; deadlock test with control; ledger reconciliation; epoch race; direct write as the API role denied | §15.5, §18.1 lines 7, 12 |
| M16 | Staging (Mumbai, paid org), backend + both frontends deployed, CORS with exact origins | module 30 |
| M17 | Restore drill + migration-with-data test (scenario 12) | G10 |
| M18 | CMS: real Supabase login, `/me`-driven navigation, concept list and preview, transition bar (submit, approve, reject with note, publish), video registration form | §10.1 S0–S2, S3 (reduced) |
| M19 | Student/parent screens for steps 3–6: parent signup, add child, consent, child login, onboarding (3 questions), learn path, concept with video, quiz, result with XP and next review date | §11.4 |
| M20 | `docs/risks.md`, `docs/january-backlog.md`, `docs/limits.md`, `docs/verified-paths.md`, runbook draft | §18.1 line 15 |

## 3. Should have (stretch, only if gates G1–G6 and G10 are green by Mon 4 Jan)

These run in this order:
1. Parent summary API (today only) with an audit row per read, plus a minimal parent view. This brings forward scenario 1 and acceptance line 10.
2. `GET /revision/due` + clock-shift tool (staging only).

## 4. Cuts and deferrals, with their impact

**Type** values:
* **Ladder**: an item already on the Manual's cut ladder [MM §5.6].
* **Explicit**: a new reduction made by this plan.

All of these move to **M-L1** unless stated otherwise.

| # | Cut / deferral | Type | Impact on acceptance (MM §18.1) | Restored in |
|---|---|---|---|---|
| C1 | Every Category B item (weak-spot quiz, streak, audit viewer, leaderboard, game, config screens, TOTP enrolment) | Ladder 1 | None (optional) | Post-L1 |
| C2 | **Slice D:** revision review flow (SM-2 apply, `revision_logs`, `/revision/due`), daily plan + Today, clock-shift tool, parent summary | **Explicit** | Line 8 partial (schedule row only); line 9 **not met**; line 10 **not met** unless stretch 1 lands; journey steps 7–8 not demonstrated; scenario 1 deferred | M-L1 (≈ 1.5 weeks for the pair) |
| C3 | Plan rule 2 prerequisites check → chapter order only | Ladder 2 | None at M-Jan (Today deferred) | Chosen for M-L1 |
| C4 | Parent summary comparison columns → today only | Ladder 3 | Journey step 8 "today vs yesterday" reduced | M-L1 if time, else January backlog |
| C5 | `GET /app-config` client polling (server config kept) | Ladder 4 | None | M-L1 |
| C6 | Onboarding answers → 3 questions | Ladder 5 | None | M-L1 |
| C7 | Config workflow **HTTP** endpoints (`/cms/config/{key}/versions…`). The tables, DB constraints (one active version, author ≠ approver) and activation/rollback service with the epoch stay. | **Explicit** | Scenarios 5 and 11 tested at **service level**, not API level; the API test is pending | M-L1 |
| C8 | CMS **editing** screens (chapter/concept/question/key-point/translation editors). Content enters as drafts through the import script under the editor's identity [MM §10.3, G3 fallback]. Review and publishing happen in the CMS. | **Explicit** | Line 2 reduced: "created by the editor" is met through the import tool, not the CMS editor UI | M-L1 / January |
| C9 | Content target: 10 synthetic concepts (≥3 with marked placeholder video) | Ladder 6 | None for L1 (minimum 10) | 20 concepts for L2 |
| C10 | Monitoring alerts in §15.6: defined in the runbook, not automated | **Explicit** | None in §18.1; runbook owner remains open | M-L1 |
| C11 | Dev 2's 30-student synthetic seed → 2 families (enough for isolation proofs) | **Explicit** | None | M-L1 if load checks need it |
| C12 | SM-2 golden tests and `sm2.apply` | Moves with C2 | None at M-Jan: the first-pass schedule uses fixed initial values [MM §9.6 step 7] | M-L1 |

## 5. Explicitly excluded from M-Jan and M-L1 (Manual Category C and BG items)

* **Payments:** Razorpay, subscriptions; scenarios 9 and 10.
* **AI:** active recall.
* **Signup variants:** student-first signup, claim codes, second guardian.
* **Mentor and attendance:** mentor workspace, **batches and attendance** (the archived repo domain).
* **Gamification:** leagues, diamonds ledger, skill history, habits, badges, chests, stickers, spin, quests, teasers.
* **Social and commerce:** friends, cheers, duels, shop, delivery.
* **Messaging and reports:** WhatsApp, weekly PDFs.
* **Data rights:** export and deletion workflow (manual fulfilment for the pilot).
* **Content tables:** `assessments`, `content_revisions`.
* **BG items the Manual does not map:** `notifications`, `referrals`, `interests`, `study_sessions` [DEC N-08].

## 6. Requirements needing founder or legal approval

| Item | Why | Approval |
|---|---|---|
| Cuts C2, C7, C8, C10, C11 | They reduce the Manual's L1 acceptance for the 8 Jan milestone | **Founder** |
| PIN policy 6–12 digits (F-7) | Child credential | Founder; counsel before L3 **[LEGAL]** |
| Consent placeholder text, `staff_verified` method | Synthetic only; real text and method need counsel | Founder; counsel before L3 **[LEGAL]** |
| Sign-up mode (email signup on; bootstrap grants only `parent`) | The Manual contradicts itself (§10.2 vs §4.1) | Founder |
| Interim schema spec, if the Blueprint is unavailable | Would be a design change from the primary specification | Founder |
