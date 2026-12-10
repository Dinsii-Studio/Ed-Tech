# 05 — Three-Person Responsibility Matrix

**Purpose:** exactly who owns, reviews and approves each piece of work, and how much time each person really has. Task details (dependencies, deliverables, acceptance, risks) are in 06.

**Names used:**
- **You** — database (Supabase schema as Alembic migrations), CMS, database contract owner, coordination and integration approval.
- **F1** — Friend 1: backend architecture, auth/authz, core API, business logic, DB integration.
- **F2** — Friend 2: backend API, frontend and CMS API integration, all automated testing (unit, integration, regression, performance).

## 1. Ownership rules

1. **One owner per task.** Every task in 06 has exactly one owner. "Pairing" is recorded as review time, not shared ownership.
2. **Reviewer is never the author.**

| Change type | Author | Required reviewer(s) | Approver to merge |
|---|---|---|---|
| Migration (tables, constraints, indexes, triggers) | You | F1 | F1 |
| RLS policy, grant, role, helper function | You | F1 **and** F2 | F1 |
| `db_bootstrap.sql` (roles) | You | F1 | **You**, and only run after explicit approval per environment |
| Core/auth/security, quiz submit, idempotency, child login, admin adapter | F1 | F2 | F2 |
| API endpoints, config service, health, import script, test suites | F2 | F1 | F1 |
| Student app integration code | F2 | F1 (security-sensitive parts: token handling, keys) | You (integration approval) |
| CMS code | You | F2 (API usage) | You |
| Contract (`openapi.json`) change after v0.1 | F1 or F2 | the other | **You** |
| Any change to the secret-key modules (`integrations/*`) | F1 | F2 + import test green | F2 |

3. **Branch protection on `main`:** one approving review, CI green (lint, types, unit, integration, RLS, contract, catalog, secret scan). No direct pushes. Proposed; enabling it is a repository-settings change that needs your approval.
4. **Gate owner:** the person who runs and signs each gate (G1–G12) is named in §4. A gate fails if any of its criteria fail; there is no partial pass.

## 2. RACI by domain

R = does the work, A = accountable (final say), C = consulted, I = informed.

| Domain | You | F1 | F2 |
|---|---|---|---|
| Schema, migrations 000–005, seed data | **R/A** | C (review) | I |
| Roles, grants, RLS policies | **R/A** | C (review) | C (review + tests) |
| SQLAlchemy model mapping, drift test | C | **R/A** | C |
| Backend architecture, package layout, conventions T1–T10 | C | **R/A** | C |
| JWT verification, permissions matrix, suspension | I | **R/A** | C (tests) |
| Child creation, consent, child login, idempotency | C | **R/A** | C (tests) |
| Quiz start/submit, grading, mastery, XP, revision row | C | **R/A** | C (tests) |
| Curriculum, concept, signed video, progress, XP read, health | C | C | **R/A** |
| Config service, `/app-config`, mastery/level pure functions | C | **R/A** | C (tests) |
| Content import script, seed data | **R/A** | C (review) | I |
| CMS content API and transitions | C (consumer) | **R/A** | C (tests) |
| CMS UI | **R/A** | I | C |
| Student/parent app integration | A (approve) | C | **R** |
| Contract freeze and changes | **A** | R | R |
| Test strategy, CI pipeline tests, load tests | I | C | **R/A** |
| Staging deployment, Dockerfile | I | C | **R/A** |
| Restore drill | **R/A** (DB part) | I | R (verification) |
| Logging, runbook, secret scans | I | **R/A** | C |
| Decisions D-01…D-12, founder/legal escalation | **R/A** | C | C |
| Daily coordination, risk register | **R/A** | I | I |
| Production readiness sign-off (L2/L3 lists) | **A** | R (backend) | R (tests, load) |

## 3. Capacity (real numbers)

**Calendar:** 8 Dec 2026 – 8 Jan 2027 = 32 calendar days.
- Weekdays: 24. Holidays excluded: 25 Dec, 1 Jan → **22 working days**.
- Weekends are **not** planned. They are the buffer.
- **Assumption [U]:** each person can give 7 focused hours per working day. If anyone has exams, a job or travel in this period, the numbers change; confirm on day 1.

| | You | F1 | F2 |
|---|---|---|---|
| Gross hours (22 × 7) | 154 | 154 | 154 |
| Planned task hours (06 §2), incl. your ≈ 22 h coordination | 121 | 103 (+5 stretch) | 111 |
| Reviews | 0 (CMS reviewed by F2) | 20 | 10 |
| Rehearsals and demo | 8 | 14 | 14 |
| **Total planned** | **≈ 129** | **≈ 137** (142 with stretch) | **≈ 135** |
| **Load** | **≈ 84 %** | **≈ 89 %** (92 %) | **≈ 88 %** |
| Unplanned slack | ≈ 25 h | ≈ 17 h (12 h) | ≈ 19 h, of which ≈ 13 h is reserved for student-app integration fixes (03 §5) |

**Rebalancing already applied** (relative to a naive split by job title):
- config service (B19) and mastery/level pure functions (B22) moved to **F1**, who owns business logic;
- content import script (B17) moved to **you**, as content/data owner;
- this keeps F2's student-app integration (≈ 52 h + 13 h fixes, 03 §5) inside capacity.

The F1 stretch (parent summary API + audit row) starts only if G6 is green by 30 Dec. It is the first thing dropped.

**If no separate content owner exists (F-1):** you also write 10 synthetic concepts (≈ 10 h) → ≈ 135 h, ≈ 88 %.

**What 85–90 % load means:** there is room for about 2–3 days of trouble per person, not more. Anything beyond that is absorbed by the stop/go cuts in 09 §4, not by weekend work.

## 4. Gate owners

| Gate | Date | What it proves | Runs it | Signs |
|---|---|---|---|---|
| G1 | Wed 16 Dec | Migrations 000–003 green on empty PG17; catalog test; RLS harness green; pooled isolation ≥ 2,000 checks | F2 | You + F1 |
| G2 | Tue 22 Dec | Parent signup → child → consent → child login with lockout → onboarding on staging | F2 | You |
| G3 | Thu 24 Dec | CMS two-person publish; author ≠ approver; failed checks | You | F1 |
| G4 | Mon 28 Dec | Curriculum, concept, signed video; no unpublished content visible | F2 | You |
| G5 | Tue 29 Dec | Quiz start/submit; no keys before submit; mastery and revision row correct | F2 | F1 + you |
| G6 | Wed 30 Dec | 20 parallel submits → 1 effect; ledger reconciliation 0 rows | F2 | F1 + you |
| G10 | Thu 31 Dec | Restore drill + migration with data | You | F2 |
| G11 | Wed 6 Jan | Rehearsal 1 by a non-author following 10-…§3 | You | — |
| G12 | Fri 8 Jan | Acceptance demo, tag `m-jan` | You | Founder |

(G7–G9 belong to M-L1: SM-2 apply, Today, parent dashboard. See 10.)

## 5. Communication

| Ritual | When | Who | Output |
|---|---|---|---|
| Standup (15 min) | Every working day 10:00 IST | All | Updated task board; blockers named with an owner |
| Integration check | At each checkpoint CP1–CP9 (03 §4) | Area owner + you | Pass / fail recorded |
| Decision log | As needed | You | Line in `docs/decisions.md` (proposed new file) |
| Weekly risk review | Fridays | All | 09 updated; stop/go call |
