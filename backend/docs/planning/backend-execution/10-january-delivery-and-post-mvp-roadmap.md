# 10 — January Delivery and Post-MVP Roadmap

**Purpose:** what "done on 8 January" means, how it is proven, what follows, and what must be true before the first real student.

**Note:** this folder supersedes `docs/planning/january-delivery/`, which is kept unchanged as history. Its "missing Blueprint" statements are outdated: the Blueprint was found on `D:\` (01 §1).

## 1. Milestones

| Milestone | Date | Meaning | Users |
|---|---|---|---|
| **M-Jan** | Fri 8 Jan 2027 | Journey items 1–10 and 14 working on staging; items 11 and 15 partial (06 §1); secure foundation proven | Synthetic only |
| **M-L1** | ≈ 22 Jan – 5 Feb 2027 | Full Manual L1: SM-2 reviews, Today, parent summary + dashboard, config workflow, CMS editing, 20 concepts | Synthetic only |
| **L2** (pilot-ready) | March 2027 or later (estimate) | Production project, hardening list §4 part A, 1,000-user load test passed | Invited test families with real accounts **only after L3** |
| **L3** (real children) | Founder + counsel; no engineering date | §4 part B complete | Real students |

**Feasibility:**
- **M-Jan by 8 Jan:** achievable with the loads in 05 §3 (84–89 %). This is conditional on staging by 11 Dec, G1 by 16 Dec and full availability.
- **Full L1 (all 15 journey items) by 8 Jan:** **not** achievable with three people at these hours. It needs ≈ 140–160 more hours.
- **Real students in January:** **not** possible. Legal and hardening items in §4 cannot be completed in this window.

## 2. Acceptance script for 8 January (run by a non-author on staging)

| # | Actor | Action | Expected |
|---|---|---|---|
| 1 | Admin | Reset staging to seed; create staff by script | Clean state |
| 2 | Editor | Import a concept (translation, video, 3 key points, 5 questions); submit in the CMS | `in_review`; an incomplete concept shows failed checks |
| 3 | Editor | Approve own concept | 403 |
| 4 | Publisher | Approve and publish | `published`; audit rows |
| 5 | Parent A | Sign up; create Child A | 201; `pending_consent` |
| 6 | Child A | Log in; open a lesson | 403 `consent_required` / locked screen |
| 7 | Parent A | Accept documents (`staff_verified`) | Child A `active`; audit row |
| 8 | Child A | Six wrong PINs | 429 lockout; reset by script; correct login works |
| 9 | Child A | Onboarding (3 questions) | Saved |
| 10 | Child A | Open the concept; play the video; take the quiz (4/5 correct) | Score, mastery, XP, next review = tomorrow (Kolkata); no keys in the network log before submit |
| 11 | Tester | Replay the submit with the same key; then 20 parallel | Same response; one ledger row |
| 12 | Parent B | Request Child A's data | 404 |
| 13 | Admin | Query `audit_log`; run reconciliation and catalog checks | Rows present; 0 rows on checks |
| 14 | Admin | Show restore-drill record, CI run for `m-jan`, L01 report | Evidence |
| (S) | Parent A | Child summary via API | Own child only; audit row per read |

**Known limitations to state at the demo:**
- No Today page, no review flow, no parent dashboard screen.
- Content is entered by import, not through CMS editor screens.
- Consent documents are placeholders, not legally reviewed.
- Synthetic data only.

## 3. After 8 January

| Milestone | Work | Owner | Estimate |
|---|---|---|---|
| **M-L1** | SM-2 apply + golden tests; `/revision/due`; revision logs (one per day); plan rules 1, 2, 7; `/today` + screen; clock-shift tool; parent summary + dashboard (D-03 owner); config HTTP workflow; audit list; CMS editing screens; `/app-config` polling; concurrency tests for plan and revision; 20 concepts; gates G7–G9 | F1 (engine, API), F2 (screens, tests), you (CMS, content, DB changes) | ≈ 140–160 h → ≈ 22 Jan – 5 Feb |
| **L2** | Part A of §4 | All | ≈ 40–50 backend-lead days (Manual ch. 19); March or later |
| **Post-MVP** | Diamonds, leaderboards and leagues (using index R-9), games, AI recall, payments, mentors, institutes (multi-org already modelled), claim codes, second guardian, OTP consent, more languages, offline, video CDN | By product priority | After L3 |

## 4. Before the first real student (Blueprint §15.7, Manual L2/L3)

### Part A: engineering (L2)

| # | Item | Owner |
|---|---|---|
| A1 | Production project in Mumbai on a paid plan with PITR; Singapore project not used | You |
| A2 | Migrations applied by CI only; no dashboard DDL in production | You |
| A3 | Full load test at 1,000 users: spike + 4-hour soak passed (08 §4) | F2 |
| A4 | Two API containers; shared (DB-backed) rate limits | F1 |
| A5 | Staff TOTP; staff accounts by script only | F1 |
| A6 | Bot protection on parent signup; signup mode decided (N-07) | F1 |
| A7 | Alerts: error rate, p95, DB CPU, connections, reconciliation > 0, failed logins | F2 |
| A8 | Restore drill on production-like data; RPO/RTO written | You |
| A9 | Key and pepper rotation procedure tested | F1 |
| A10 | Dependency scan clean; external penetration test done; findings closed | F1 |
| A11 | Data-rights workflow: export and deletion for a child, by request | F1 + you |
| A12 | Retention jobs for `activity_log`, login attempts, idempotency | You |
| A13 | Incident runbook and on-call contact | F1 |

### Part B: legal and founder (L3, no engineering default)

| # | Item | Owner |
|---|---|---|
| B1 | Counsel's written view on consent method, DPDP obligations, PIN rules, retention, data minimisation | Founder + counsel |
| B2 | Real, verifiable parental consent method (replacing `staff_verified`) | Founder + F1 |
| B3 | Final terms and privacy documents published as new consent versions | Founder |
| B4 | Real curriculum content reviewed by a subject expert | Content owner |
| B5 | Support and grievance contact | Founder |

**No real child may be onboarded until every row in Parts A and B is signed.**
