# 06 — January Demo Plan (Fri 8 Jan 2027, milestone M-Jan)

* **Environment:** staging only (Mumbai, paid org).
* **Data:** synthetic only.
* **Who runs it:** the founder (or someone other than the code authors), following Manual §18.2 trimmed to M-Jan scope.

## 1. What can be demonstrated

Manual journey **steps 1–6**:
1. Content: a two-person CMS publish.
2. Parent signup, then child creation.
3. Consent lock and unlock.
4. Child login (proxy, with lockout), then onboarding.
5. Lesson with a signed video, then a quiz with no answer keys in the browser.
6. Server grading, mastery, **XP exactly once**, and a revision row due tomorrow.

Plus the evidence that the foundation is secure:
* RLS and catalog tests;
* cross-family and tenant isolation;
* idempotency under 20 parallel submits;
* restore drill;
* secret scans.

## 2. Synthetic accounts and content

| Item | Created by | Notes |
|---|---|---|
| `editor@<staff-domain>` (content_editor) | `scripts/create_staff.py` | Staff are never self-registered |
| `publisher@<staff-domain>` (content_publisher) | script | Approves and publishes |
| `admin@<staff-domain>` (super_admin) | script | Audit queries |
| Parent A | Live during the demo (email signup) | Uses the `staff_verified` consent method |
| Child A (username + 6-digit PIN) | Live, by Parent A | Starts `pending_consent` |
| Parent B + Child B | Seeded before the demo through the same API | Isolation proof |
| Organization, board, grades, language | Seed | One platform org; CBSE; grades 5–10; `en` |
| Consent documents | Seed | terms v1, privacy v1, labelled "NOT LEGALLY REVIEWED. SYNTHETIC TESTING ONLY" |
| Content | Import script (as the editor) + CMS publish | ≥ 10 synthetic Class 8 CBSE Maths concepts; each with 3–8 key points and ≥ 5 questions; ≥ 3 with a placeholder video marked as such |

## 3. Exact script

| # | Actor | Action | Expected |
|---|---|---|---|
| 1 | Admin | Reset staging to seed; create staff accounts | Clean state |
| 2 | Editor | Import a new concept (translation, video registration, 3 key points, 5 questions) as a draft; open it in the CMS; submit | Status `in_review`; an incomplete concept returns the list of failed checks |
| 3 | Editor | Try to approve own concept | 403 "Author cannot approve own content" |
| 4 | Publisher | Approve, then publish in the CMS | Status `published`; audit rows written |
| 5 | Parent A | Sign up; create Child A with username and PIN | 201, `pending_consent` |
| 6 | Child A | Log in and open a lesson | Locked screen / 403 `consent_required` |
| 7 | Parent A | Read and accept terms and privacy (`staff_verified`) | Child A `active`; consent audit row |
| 8 | Child A | Enter a wrong PIN six times | Lockout (429 `rate_limited`); reset by script; log in correctly |
| 9 | Child A | Onboarding (3 questions) | Answers saved |
| 10 | Child A | Open the new concept; video plays from a signed URL; take the quiz; answer 4/5 correctly | Score, mastery, XP and next review date (tomorrow, Kolkata) shown; network log shows no answer keys before submit |
| 11 | Tester | Replay the submit with the same Idempotency-Key (curl), then 20 parallel | Same response; no extra XP; one ledger row |
| 12 | Parent B | Request Child A's data by id (consent, onboarding endpoints) | 404, no data |
| 13 | Admin | Query `audit_log` | Rows for publish, consent and child creation |
| 14 | Admin | Run the reconciliation query and the catalog checks | 0 rows each |
| 15 | Admin | Show the restore-drill record and the CI run for the `m-jan` tag | Evidence links |
| (stretch) | Parent A | Open the child summary (today only) | Own child's data; audit row per read; Child B → 404 |

## 4. Known limitations (state them at the demo)

* **Not in M-Jan:**
  * the next-day Today page;
  * the revision review flow (SM-2 apply, one log per day);
  * the clock-shift tool;
  * the parent summary, unless the stretch landed;
  * acceptance lines 9 and 10;
  * scenario 1.
* **Content editing:** done through the import tool, not CMS editor screens (C8).
* **Config workflow:** tested at service level only; no HTTP admin endpoints (C7); no client polling of `/app-config` (C5).
* **Onboarding:** reduced to 3 questions (C6).
* **Content volume:** 10 synthetic concepts, not 20; placeholder videos.
* **Monitoring:** alerts documented, not automated (C10).
* **Consent:** documents are placeholders; the method is `staff_verified` only. **Not usable with real children (L3 requires counsel).**
* **Data rights:** no export/deletion workflow.
* **Gaps from the missing Blueprint:** anything absent from the Blueprint, or approved as an interim spec, is listed in `docs/risks.md`.

## 5. Remaining work after 8 Jan

| Milestone | Work | Estimate (pair) |
|---|---|---|
| **M-L1** (full Manual L1) | Slice D: SM-2 apply + golden tests, `/revision/due`, revision logs, daily plan rules 1, 2 (chapter order) and 7, Today API + screen, clock-shift tool, parent summary + dashboard + audit per read (scenario 1); config HTTP workflow (scenarios 5 and 11 at API level); CMS editing screens; parent comparison columns; `/app-config` polling; remaining concurrency tests (plan, revision duplicate); 20 concepts; acceptance lines 8–10 and 12 complete | about 140–160 h → **22 Jan – 5 Feb 2027** |
| **L2** (pilot-ready) | Staff TOTP; SMS/DLT and real consent verification; production project on Pro with PITR; load test; Turnstile; DB-backed rate limits; AI recall and games if the founder wants them [MM §5.4] | Manual ch. 19: about 40–50 backend-lead days; with two developers, March or later |
| **L3** (real children) | Counsel's written view and all Blueprint §15.7 boxes | Founder and counsel; no engineering date |
