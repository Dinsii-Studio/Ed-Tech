# 09 — Risks, Dependencies and Decisions

**Purpose:** the decisions you must approve before or during the plan, the risks with owners, and the external dependencies.

**Default rule:** if a decision has no answer by its "needed by" date, the **default** column applies and is recorded in `docs/decisions.md`. A decision marked [LEGAL] or [FOUNDER] has **no** engineering default for real children.

## 1. Decisions requiring your approval

| ID | Decision | Options | Recommendation (default) | Needed by | Blocks |
|---|---|---|---|---|---|
| **D-01** | Who owns DDL, and how | (a) Alembic migrations authored by you, reviewed by F1; (b) dashboard SQL, copied into migrations later | **(a)**: dashboard DDL cannot be replayed on staging or production (04 §1) | Tue 8 Dec | D02 onward |
| **D-02** | January scope | Option A: identity only. **Option B**: journey steps 1–6 (06 §1). Option C: full L1 | **B**; full L1 = M-L1 ≈ 22 Jan – 5 Feb | Tue 8 Dec | Whole plan |
| **D-03** | Who builds the parent dashboard and the rest of the student app beyond the journey screens | Hire or assign a frontend person; or defer to M-L1 with F2 | **Defer to M-L1.** Name an owner by 4 Jan. | 4 Jan | Journey item 13 UI |
| **D-04** | Which CMS codebase to extend | `Ed-Tech_CMS` (git, HTML/JS); `Dinsii-CMS-React-Prototype.zip` (React, localStorage); the single-file HTML variants | **`Ed-Tech_CMS`** (has history; your current work) | Wed 9 Dec | C01 |
| **D-05** | `quiz_attempts.assessment_id` while `assessments` is cut | Drop the column; nullable column; store `config_version_id` | **Store `config_version_id`** (Manual §9.6) | Thu 17 Dec | D08b |
| **D-06** | Dev objects created since 8 Dec 00:40 IST (if any) | Capture into migrations and reset dev; ignore | **Capture and reset**, each step approved | Wed 9 Dec | D03 |
| **F-1** [FOUNDER] | Content owner for 10 synthetic concepts | Named person; you (+10 h) | Named person | Fri 18 Dec | G3 |
| **F-4** | API hosting (region near Mumbai) | Render, Railway, Fly, a VM in ap-south-1 | A container host with a Mumbai or Singapore region that meets the B05 RTT target | Thu 10 Dec | B05, B09 |
| **F-7** [LEGAL] | Child PIN rules | 6 digits; 6–12 digits | 6–12 digits for synthetic testing; legal view before real children | Before L3 | — |
| **F-8** | Video hosting | Supabase Storage; video CDN | **Storage** through M-L1; review at 500 GB/month (08 §5) | Before public launch | — |
| **F-9** [FOUNDER, cost] | Paid staging project in Mumbai | Paid org; free tier | **Paid** (backups for the restore drill, no pausing) | Tue 8 Dec | B09, B23 |
| **F-10** | Synthetic email domain for child Auth users | Owned domain subdomain; reserved `.invalid` style | A domain the company owns, with no mailbox | Mon 14 Dec | B11 |
| **N-06** | Singapore "Ed-Tech's Project" | Freeze; delete later | **Freeze, untouched.** Delete only by founder decision after the data is reviewed. | Now | Nothing in this plan touches it |
| **N-07** | Parent signup mode | Open signup; invite-only | **Invite-only on staging**; open only at L2 with Turnstile | Mon 14 Dec | I02 |
| **F-5** [LEGAL] | Counsel review of consent, retention, PIN, DPDP | — | Engage now; answer needed before L3 | Before L3 | L3 |
| **D-07** | Languages and class range at launch | `en` only, grades 5–10; English/Telugu/Kannada/Hindi, ages 10–16 | **`en`, grades 5–10** at L1; schema supports more | Fri 18 Dec | Seed |
| **D-08** | Availability and holidays | Confirm 7 h/day; list absences | Confirm on day 1 | Tue 8 Dec | Capacity (05 §3) |
| **D-09** | Branch protection on `main` | On; off | **On** (05 §1) | Wed 9 Dec | — |
| **D-10** | Load tool | k6; Locust | Pick at L01; either meets 08 §4 | 4 Jan | L01 |
| **D-11** | Old docs (`january-delivery/`, v2 audit) | Keep as history; mark superseded | **Keep untouched**; this folder supersedes them | Now | — |
| **D-12** | Approval to run `db_bootstrap.sql` and migrations on **dev** and **staging** | Per run; standing approval for staging CI | Per run on dev; standing approval for CI on staging after G1 | Wed 16 Dec | G1 onward |

## 2. Risk register

Probability (P) and impact (I) are rated H/M/L.

| ID | Risk | P | I | Owner | Mitigation | Trigger to act |
|---|---|---|---|---|---|---|
| R-01 | Student app integration is larger than "minor UI changes" (client-only prototype; no parent dashboard) | H | H | F2 / you | Journey screens only (≈ 65 h); D-03 for the rest | I02 not on real APIs by 18 Dec |
| R-02 | Foundation (roles, RLS, pooler isolation) takes longer than planned | M | H | You / F1 | G1 stop/go; all three fix the foundation first | G1 red on 16 Dec |
| R-03 | Paid staging not approved, or late | M | H | You | Request on day 1; local Docker until then | No project by 11 Dec |
| R-04 | Holidays and availability (25 Dec – 1 Jan week) | H | M | You | Weekends are buffer; gates before 24 Dec carry most risk | Any absence > 1 day |
| R-05 | Quiz submit transaction bugs (XP twice, wrong mastery) | M | H | F1 | Golden tests; T03; same-day review | T03 red on 30 Dec |
| R-06 | Synthetic content not ready | M | M | You | F-1; import script; 10 concepts minimum | < 5 concepts by 23 Dec |
| R-07 | DB round trip too slow from the chosen host | M | M | F1 | B05 on day 3; choose region by data | p50 > 15 ms |
| R-08 | Spec gaps (Blueprint vs Manual) cause rework | M | M | You | Manual overrides apply (02 §9); open gaps in 04 §2; no invention | New gap found → log + decide within 1 day |
| R-09 | Secret leaked (key in repo, logs or client) | L | H | F1 | Import test, gitleaks, log scrub, publishable key only in clients | Any scan hit → rotate same day |
| R-10 | Someone runs old attendance migrations 001–004 or touches Singapore | L | H | You | Archived code; runbook warning; never in CI | — |
| R-11 | Single points of knowledge (F1 owns most core logic) | M | M | F1 | F2 reviews all F1 code; runbook | — |
| R-12 | Supabase Auth limits for admin user creation or password grant | L | M | F1 | Record limits in D01; lockout counters | 429 from Auth in tests |
| R-13 | Video egress cost higher than estimated | L | L | You | Measure; F-8 trigger at 500 GB/month | Monthly bill |
| R-14 | Scope pressure to add diamonds, games, leaderboards before January | M | M | You | Tier 3 list (06 §5); change needs D-02 revision | Any new feature request |
| R-15 | Demo staged with fake data or bypassed checks | L | H | You | Acceptance script on real API; non-author runs G11 | — |

## 3. Dependencies

| Dependency | Needed for | Owner | Date |
|---|---|---|---|
| Plan approval | Everything | You | 8 Dec |
| Paid staging project (Mumbai) | B09, deploys, B23 | You / founder | by 11 Dec |
| API host account (F-4) | B05 region test, B09 | F2 | by 10 Dec |
| Synthetic email domain (F-10) | B11 | Founder | by 14 Dec |
| Placeholder consent documents | B13, G2 | You | by 17 Dec |
| 10 synthetic concepts + placeholder videos | G3, G4 | F-1 owner | by 23 Dec |
| Test non-author for G11 | Rehearsal | You | by 6 Jan |
| Counsel engagement | L3 | Founder | start now |

## 4. Cut list (in order, if the plan slips)

1. **S01** — parent summary stretch.
2. **L01** — reduced to a 20-VU run.
3. **C03** — CMS media form; register video by script.
4. **I06** — remaining hardening of non-journey screens. Touched journey screens keep it.
5. **C02 preview pane** — keep the transition bar.

**Never cut:**
- forced RLS;
- the three roles;
- idempotency on submit and child creation;
- family-isolation tests;
- no answer keys in the client;
- secret-key confinement;
- the restore drill.
