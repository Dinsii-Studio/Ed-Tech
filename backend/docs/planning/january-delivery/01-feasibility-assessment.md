# 01 — Feasibility Assessment: Two Developers, Deadline 4–8 January 2027

* **Status:** plan. Nothing here is built.
* **Written:** Tue 8 Dec 2026.
* **Sources, in precedence order:**
  1. MVP Execution Manual (MM, 5 Dec 2026), with its `[DC]` design changes.
  2. Architecture Blueprint v1.0 (BP). **Not available.**
  3. Build Guide (BG).
* **Audit references:**
  * `Dinsii/audits/2026-12-08_v2_plan_reconciliation/` (files 06, 07 and 08);
  * `.../2026-12-08_v1_comprehensive_audit/`.
* **Tags:**
  * **[MM §x]**: taken from the Manual.
  * **[EST]**: this plan's estimate.
  * **[A]**: assumption.
  * **[DEC]**: needs a founder decision.

## 1. Verdict

| Question | Answer |
|---|---|
| Can the **complete L1 MVP** (all 8 journey steps, 41 tables, 15 acceptance lines) be done by 8 Jan with 2 developers? | **No.** It needs about 450 hours. Two developers have about 308 hours. |
| What can realistically be done by 8 Jan? | **Option B, steps 1–6 of the Manual journey.** <br>• Slices **A** (family identity and consent), **B** (content publishing) and **C** (lesson, quiz, grading, XP exactly once, revision row created). <br>• All 41 tables with forced RLS. <br>• Staging deployed. <br>• Restore drill passed. <br>• Slice D (revision review, Today, parent summary) completes in a second milestone. |
| Confidence | **About 50%.** Both developers sit at 90–100% load with no slack. The rating assumes three things: <br>(1) the Blueprint arrives by Fri 11 Dec; <br>(2) the student prototype exists and is usable; <br>(3) today's founder decisions are made today. <br>If (2) fails, confidence drops below 30% and the fallback is Option C. |
| Full L1 | **Late January to early February 2027.** This matches the earlier two-developer estimate. |

## 2. Capacity

| Item | Value | Basis |
|---|---|---|
| Calendar window | Tue 8 Dec 2026 – Fri 8 Jan 2027 | Request |
| Holidays | Fri 25 Dec, Fri 1 Jan | 25 Dec [MM A-02]; 1 Jan [A] |
| Working days | **22**: 8–11 Dec (4), 14–18 (5), 21–24 (4), 28–31 (4), 4–8 Jan (5) | Calendar. 24 Dec and 31 Dec counted as full days [A]. |
| Weekend reserve (not planned) | 12–13, 19–20, 26–27 Dec, 2–3 Jan = 8 days | The Manual keeps weekends as unplanned reserve [MM ch. 13] |
| Focused hours | 7 per person per day | [MM ch. 13, §14.1] |
| **Capacity** | **154 h per developer, 308 h in total** | 22 × 7 |
| Overheads inside capacity | 15-minute daily checkpoint; cross-review (nobody reviews their own code [MM §14.3]). With two people, each reviews all of the other's PRs. | About 8–10 h per person, included in the estimates below |

## 3. Demand

### 3.1 Full L1, from the Manual's own figures

| Manual role | Planned hours [MM §14.1] |
|---|---|
| Backend lead | 116 |
| Dev 2 (domain rules, services, import, synthetic seed) | 100 |
| Dev 3 (CMS, parent dashboard) | 108 |
| Dev 4 (student web app) | 112 |
| **Manual total** | **436** |
| Not in the Manual: repo restructure and archive, Day 0–1 catch-up | about 14 [EST] |
| **Full L1 demand** | **about 450 h, which is 146% of the 308 h available** |

The content owner is outside these figures [MM §14.1].

### 3.2 Recommended scope: Option B, journey steps 1–6

The estimate is built bottom-up from Manual modules 1–25. File 03 has the daily allocation.

| | Developer 1 (backend / DB) | Developer 2 (CMS / frontend / integration) |
|---|---|---|
| Estimated hours | **about 150 h (97%)** | **about 140 h (91%)** if the student prototype exists; **about 175 h (114%) if it does not** |
| Largest items | Migrations 000–005 and RLS (≈ 35 h) · auth, context, child creation, consent, login proxy, permissions (≈ 25 h) · CMS content API and workflow (≈ 14 h) · quiz, mastery, XP, idempotency (≈ 23 h) · concurrency tests (≈ 6 h) · rehearsal and fixes (≈ 10 h) · reviews (≈ 10 h) | CMS: real login, review/transition UI, media form (≈ 35 h) · student and parent journey screens wired to the API (≈ 50 h) · synthetic content (≈ 10 h) · restore-drill script (≈ 6 h) · end-to-end acceptance script and rehearsal (≈ 14 h) · reviews (≈ 10 h) |

These load levels match the Manual's own backend lead (97%) and Dev 4 (94%). There is no slack except the weekend reserve.

## 4. Critical path

```
Decisions + Blueprint (8–11 Dec)
 → roles / pooler spike / migration 000 (10–11 Dec)
 → 001 identity (14 Dec, needs BP §10.6)
 → 002 platform (15 Dec)
 → 003 RLS → G1 (16 Dec)
 → context, /me, child creation, consent, child login → G2 (21 Dec)
 → 004 content + CMS API → G3 (23 Dec)
 → 005 learning + curriculum → G4 (24/28 Dec)
 → quiz submit transaction → G5 (29 Dec)
 → XP exactly once, concurrency → G6 (30 Dec)
 → restore drill → G10 (31 Dec)
 → rehearsal (6–7 Jan) → acceptance (8 Jan)
```

**Every step on this path belongs to Developer 1.**

## 5. Single-person bottlenecks

| Bottleneck | Why | Mitigation |
|---|---|---|
| Developer 1 owns every migration, every RLS policy and every transactional service | The Manual assigns all migration and RLS work to the backend lead [MM §7.4] | Move work that is off the critical path to Developer 2: content template and synthetic content, restore-drill script [MM §14.1 suggestion], CMS staff script wiring. Developer 2 reviews every migration PR. |
| Developer 2 owns both frontends | The Manual splits this across Dev 3 and Dev 4 | Screens are limited to journey steps 1–6. CMS editing screens are replaced by the import path [MM §10.3]. |
| Review | Each developer is the only possible reviewer of the other | Reviews are scheduled each day; a PR waits at most half a day |

## 6. What is blocked

| Blocked item | Blocker | Latest date before slip | If it is not resolved |
|---|---|---|---|
| Migration 001 (11 tables), `audit_log` and config tables in 002, content tables (004), most learning tables (005) | **Blueprint §10.5 and §10.6** (column definitions) [MM §8.4, Day 3] | **Fri 11 Dec** | Stop 001. The founder chooses either to provide the BP, or to approve an interim schema spec written by Developer 1 from MM + BG and recorded as a design change. **This plan does not invent the definitions.** |
| Permission matrix test | BP §14.4 | 18 Dec | Use the role list in MM §5.1 and §8.3; any extra permission needs founder sign-off |
| Mastery and SM-2 golden tests | BP §16.6 | 28 Dec (mastery); SM-2 is not needed until M2 | Mastery uses MM A-13 (first attempt = round(100 × accuracy)); the BP moving average comes later |
| Scenario text for 1–12 | BP §24.2 | Per scenario | Use the MM §15.4 titles and the MM §18.1 lines as the criteria |
| Staging project | F-9 (paid organization) | 15 Dec | No staging deployment, so G2 onward cannot be checked on staging |
| Student journey screens | Location and condition of the student prototype (not found on the audit machine) | **8 Dec (today)** | Developer 2 builds a minimal journey client (+≈ 35 h); switch to Option C |
| Hosting | F-4 after the round-trip probe | 10 Dec | Staging deploy slips |
| Child creation | Auth admin key type, synthetic email domain (F-10) [MM App. B] | 18 Dec | G2 slips |
| Content for G4 | F-1 content owner | 22 Dec | Developer 2 produces 10 synthetic concepts (already in this plan) |

## 7. Comparison with the earlier estimate

* The v2 reconciliation estimated **early February 2027** for full L1 with two developers.
* This plan agrees: at about 146% of capacity, full L1 needs about 140–160 h beyond 8 Jan. For two people that is roughly 2–3 more working weeks, finishing around **22 Jan – 5 Feb**.
* **What 8 Jan can carry is a narrower, honest milestone, M-Jan.** It is not a compressed L1.

## 8. Options

| Option | What 8 Jan delivers | Demand vs capacity | Pros | Cons | Verdict |
|---|---|---|---|---|---|
| **A**: complete L1 by 8 Jan | All 8 steps, 15 acceptance lines | about 450 h vs 308 h (146%) | Matches the Manual | Possible only by planning every weekend and cutting never-cut items. Not credible. | **Rejected** |
| **B**: secure end-to-end vertical slice (steps 1–6) | Two-person CMS publish → parent signup, child, consent → child login, onboarding → lesson with signed video → quiz graded on the server → mastery, XP exactly once, revision row due tomorrow. All 41 tables with forced RLS, staging, restore drill. | about 290 h (94%) | A real end-to-end demo. Every never-cut control is exercised. The rest of L1 is additive (slice D). | Zero slack. Depends on the BP and the prototype. Next-day Today and parent summary are not shown on 8 Jan. | **Recommended** |
| **C**: strongest foundation, journey in milestone 2 | Slices A + B fully (identity, consent, child login, CMS publish) plus learning APIs without student UI; the full journey later | about 220 h (71%) | Real slack; lowest risk | No learner-facing demo on 8 Jan; risk of frontend integration surprises later | **Fallback.** Switch to it if G2 is not green by Tue 22 Dec or the prototype is unusable. |

**Recommendation: Option B, with a predefined switch to Option C at Tue 22 Dec.** Stop/go rules are in file 05.
