# 05 — Risk and Decision Register (M-Jan)

* **Owners:** **F** = founder · **D1** = backend/DB developer · **D2** = CMS/frontend developer.
* **Decision ids:** F-x come from Manual Appendix C; N-x come from the v2 audit, file 08.

## 1. Missing Blueprint details

**This plan does not fill any of these gaps by invention.**

| Needed from Blueprint v1.0 | Used for | Needed by | If absent |
|---|---|---|---|
| §10.6 SQL for organizations, profiles, user_roles, students, parent_student_links, invitations, consents (+ boards, grades, languages, consent_documents) | Migration 001 | **Fri 11 Dec** | Stop/go S1 (below) |
| §10.5–10.6 `audit_log`, `config_items`, `config_versions` | Migration 002 | 14 Dec | Same |
| Content model (13 tables) | Migration 004 | 21 Dec | Same |
| Learning tables: columns beyond those given in MM §8.4/§9.6 | Migration 005 | 23 Dec | Same |
| §14.4 permission matrix | RBAC test | 18 Dec | Use the MM §5.1 roles and §12.1 "Auth and role" column; record the gap |
| §16.6 golden tables (mastery, SM-2) | Mastery and SM-2 tests | 28 Dec (mastery) | Mastery per MM A-13; SM-2 in M-L1 |
| §24.2 scenario text | Scenario tests | Per scenario | Use the MM §15.4 titles and the §18.1 lines |
| §15.7 13 boxes | L3, not M-Jan | — | — |

## 2. Founder decisions

| Id | Decision | Recommendation | Needed by | Blocks |
|---|---|---|---|---|
| **N-01** | Source hierarchy; **provide the Blueprint**, the 4 Dec review and the Database Plan in `docs/` | Manual `[DC]` > BP > BG | **Tue 8 Dec** | Migrations from 14 Dec |
| **N-02** | Confirm the two developers, their skills (D2 for Python/shell?) and availability (holidays 24 and 31 Dec?) | — | **Tue 8 Dec** | Whole plan |
| **N-03** | Accept **Option B** (M-Jan = steps 1–6) and cuts C2, C7, C8, C10, C11 (file 02) | Accept | **Tue 8 Dec** | Scope |
| **N-04 / N-05** | Keep and restructure `Ed-Tech_Backend`; archive attendance/PostgREST under a tag; **never apply 001–004**; Stage 3D decisions A–H closed | Accept | **Tue 8 Dec** | D1 on 8–9 Dec |
| **N-06** | Freeze the Singapore "production" project; no one uses it for this work | Freeze | **Tue 8 Dec** | Safety |
| **N-09** | Platform: FastAPI + Dinsii Studio CMS (not Edge Functions + Directus/Refine) | Accept | **Tue 8 Dec** | Everything |
| **F-1** | Content owner (or accept D2 producing 10 synthetic concepts) | Name one; synthetic as fallback | **Tue 8 Dec** | G4 |
| **F-9** | Paid Supabase organization; staging project in Mumbai | Approve | **Wed 9 Dec** | Staging from 17 Dec |
| **N-15** (new) | Where is the student/parent prototype, and may D2 modify it? | Provide its location today | **Tue 8 Dec** | Steps 3–6 UI |
| **N-07** | Sign-up mode: email signup on; `/me/bootstrap` grants only `parent`; staff by script | Accept | Wed 9 Dec | Auth settings |
| **F-7** | Child PIN 6–12 digits via the server **[LEGAL before L3]** | Accept the default | Wed 9 Dec | Child creation |
| **F-10** | Domain for synthetic child emails; CORS origins | Dedicated subdomain with no MX | Wed 9 Dec | Child creation |
| **F-4** | Hosting, from the RTT probe | D1 recommends from data | Thu 10 Dec | Staging v0 |
| **N-11** | Python version pin; CI on Postgres 17 | Pin one; PG 17 | Tue 8 Dec | CI |
| **F-8** | Video hosting: Supabase Storage vs external | Storage | Tue 22 Dec | Signed URLs |
| **Interim schema** | Only if the BP is unavailable by 11 Dec: approve a D1-written interim spec as a recorded design change, or delay | Prefer getting the BP | Fri 11 Dec | 001–005 |
| **F-5** | Engage counsel **[LEGAL]** | Start now | — | L3 only |

## 3. External dependencies

| Dependency | Owner | Needed by | Check |
|---|---|---|---|
| Supabase paid org + staging project | F | 9 Dec | Dashboard shows ap-south-1 |
| CI host (GitHub Actions or equivalent), private remote | D1 | 8 Dec | Green run |
| API container host near Mumbai | D1 / F | 10 Dec | RTT p50 targets [MM Day 2] |
| Static hosting for the CMS and student app | D2 | 17 Dec | CORS succeeds |
| Supabase unknowns: custom-role pooler user format; Data API disable; Auth admin key type; synthetic email domain accepted; Storage upload limit and signed URL options | D1 | 10–18 Dec | Recorded in `docs/limits.md` |

## 4. Risks

Ranked by likelihood × impact.

| # | Risk | L | I | Owner | Mitigation | Trigger / deadline |
|---|---|---|---|---|---|---|
| **R1** | Blueprint not available, so migrations stall | M | **H** | F | Deliver it today; interim spec only by founder decision | Not in hand by Fri 11 Dec |
| **R2** | D1 is the single critical path at ~97% load | **H** | **H** | D1 / F | Move restore drill, synthetic content and the end-to-end script to D2; weekend reserve 19–20 Dec is the first buffer; cut ladder | Any gate more than 1 day late |
| **R3** | Student prototype missing or unusable | M | **H** | F / D2 | Locate today. Otherwise D2 builds a minimal journey client (+≈ 35 h) and the plan switches to Option C. | Not located by end of 8 Dec |
| **R4** | Staging or hosting delayed (F-9, F-4, RTT failure) | M | H | F / D1 | Decide 9–10 Dec; the RTT probe runs before any migration | No staging by 16 Dec |
| **R5** | Supabase behaviour differs from the Manual (custom roles through the pooler, PG17 grant syntax, Auth admin key, `rls_auto_enable` trigger) | M | M | D1 | Day 2 spike tests each one; workarounds go in `docs/limits.md` | Spike fails 10 Dec |
| R6 | Holiday availability (24, 31 Dec, 1 Jan) | M | M | F | Confirm in N-02 | 8 Dec |
| R7 | No content owner; synthetic content not ready for G3/G4 | M | M | F / D2 | Template on 10 Dec; 10 concepts by 22 Dec | Fewer than 6 concepts by 16 Dec |
| R8 | Scope creep from Build Guide items | M | M | F | File 02 §5 is binding for M-Jan | Any new request |
| R9 | Contract churn after the freeze | M | M | D1 / D2 | v0.2 only by joint agreement | More than 2 changes per week |
| R10 | Accidental use of the Singapore project or old migrations | L | **H** | D1 | Staging-named variables; CI asserts the project ref; 001–004 removed from `main` | Any connection string without an env name |
| R11 | Real data enters staging | L | **H** | F | Synthetic only; consent text labelled as synthetic | — |

## 5. Stop/go criteria

| Point | Date | Go if | Otherwise |
|---|---|---|---|
| **S0** | Tue 8 Dec (end of day) | N-01, N-02, N-03, N-04/05, N-06, N-09, F-1, N-15 answered; CI green | Hold DB work; re-plan on 9 Dec |
| **S1** | Fri 11 Dec | Blueprint in hand; RTT acceptable; pooled isolation 0 mismatches; contract v0.1 tagged | No migration 001. Founder decides on the interim spec or a delay. Every day lost moves M-Jan scope toward Option C. |
| **G1** | Wed 16 Dec (latest Thu 17) | Catalog + RLS suite green | Fix before any API work [MM ch. 17]. If after 17 Dec → Option C. |
| **S2** | Tue 22 Dec | G2 green on staging | **Switch to Option C:** M-Jan = slices A + B + learning APIs, no student learning UI |
| **G6** | Wed 30 Dec | Exactly-once XP + deadlock test green | Block the release candidate; use reserve 2–3 Jan |
| **G10** | Thu 31 Dec | Restore drill passed | Fix before rehearsal (never cut) |
| **CP4** | Mon 4 Jan | G1–G6 and G10 green | No stretch work; fixes only |
| **G12-Jan** | Fri 8 Jan | File 04 checklist (M-Jan column) signed | Demo the passing portion and state each failure [MM ch. 17] |
