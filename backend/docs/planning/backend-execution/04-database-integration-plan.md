# 04 — Database Integration Plan

**Purpose:** how your Supabase database work and the backend stay one source of truth. It covers:
- ownership;
- migration flow;
- the 41-table scope;
- the specification source for each table;
- the role and RLS model;
- the checks that keep the schema and the code aligned.

## 1. The ownership conflict, and the recommendation [DECISION D-01]

**Facts:**
- You own database development in Supabase.
- The Blueprint (§11.5) and the Manual (§7.4, §8) require **Alembic** to own every table, grant and policy, run as `dinsii_migrator`, with roles created once by `scripts/db_bootstrap.sql`.
- Dashboard edits create schema that no file describes. They break CI's "empty database → head" test, and they cannot be replayed on staging or production.

**Recommendation:**

| Rule | Detail |
|---|---|
| **You author the schema; Alembic carries it** | You write each migration as hand-written SQL inside Alembic revision files (`op.execute(...)`) in `Ed-Tech_Backend/migrations/versions/`. No autogenerate as a source of truth (Manual §7.4). |
| **Supabase dev is your sandbox** | You may prototype in the dev project. Nothing counts until it exists as a migration that passes CI on an empty Postgres 17 database. |
| **Staging is migration-only** | No dashboard DDL on staging, ever. CI applies migrations on merge to `main` (Blueprint §11.5). |
| **SQLAlchemy models mirror migrations** | F1/F2 write `domain/*/models.py` as a **mapping** of your tables (no `create_all`). A CI test compares the model metadata with the migrated database and fails on drift. |
| **Review** | Every migration PR: you author, **F1 reviews** (Manual: backend lead reviews all migration and RLS changes). RLS policy PRs also need **F2** as second reviewer. |
| **Capture what already exists** | If you created objects in dev after 8 Dec 00:40 IST, export the DDL, rewrite it as migration 001+ and reset dev from migrations. Never "adopt" an undocumented dev schema. |

## 2. Specification sources: what the documents give you, per table

| Migration | Tables | Count | Column and constraint source | Manual changes to apply |
|---|---|---|---|---|
| bootstrap (not Alembic) | Roles `dinsii_migrator`, `dinsii_api`, `dinsii_system` + role timeouts | — | Manual §8.2 (full SQL) | PG17: `GRANT dinsii_system TO dinsii_api WITH INHERIT FALSE, SET TRUE` |
| 000 baseline | schema `app`; `app.current_user_id`, `current_org_ids`, `has_role`, `is_content_staff`, `is_publisher`, `is_guardian_of`, `is_mentor_of` (false at L1), `set_updated_at`, `forbid_change` | — | Manual §8.3, §8.4 (full SQL) | SECURITY INVOKER |
| 001 identity | organizations, profiles, user_roles, boards, grades, languages, students, parent_student_links, invitations, consent_documents, consents | 11 | **Blueprint §10.5 table + §10.6 SQL** (organizations, profiles, user_roles, students, parent_student_links, invitations, consents); §10.5 for boards, grades, languages, consent_documents | Students: fillfactor 80; index `(organization_id, grade_id, xp_total DESC)` (R-9); `status` default `pending_consent`; `REVOKE ALL … FROM PUBLIC, anon, authenticated`; `ALTER DEFAULT PRIVILEGES FOR ROLE dinsii_migrator …` |
| 002 platform | audit_log, idempotency_keys, config_items, config_versions, config_epoch, activity_log (partitioned monthly Dec 2026–Jun 2027), login_attempts (UNLOGGED) | 7 | Manual §8.4 SQL (config_epoch, idempotency_keys, activity_log, login_attempts); Blueprint §10.6 (audit_log, config_items, config_versions) | **No** `config_epoch_seq` (R-4); idempotency `status` column; RLS forced on **each partition** through one helper function |
| 003 RLS identity | Policies for 001–002, append-only triggers (audit_log, activity_log) | — | Manual §8.5, §8.5a; Blueprint §14.3 examples | One permissive SELECT policy per table per role; `(SELECT app.fn())` wrapping; acyclic policy graph |
| 004 content | subjects, chapters, concepts, chapter_concepts, concept_prerequisites, subject_/chapter_/concept_translations, media_assets, video_lessons, concept_key_points, questions, question_translations + policies | 13 | Blueprint §10.5 (+ §10.6 SQL for chapters, concepts, chapter_concepts) | Status-only 5-state workflow; `content_revisions`/`assessments` **not created** (R-10); staff update policy with publisher check (Manual §8.5) |
| 005 learning | student_onboarding_answers, student_concept_progress, quiz_attempts, quiz_attempt_answers, revision_schedule, revision_logs, daily_summaries, xp_events, daily_plans, daily_plan_items + policies | 10 | Blueprint §10.5 (+ §10.6 SQL for xp_events, revision_schedule) | `xp_events CHECK (amount <> 0)` (R-5); `revision_logs UNIQUE (student_id, concept_id, reviewed_on, source)`; `daily_summaries UNIQUE (student_id, summary_date)`; append-only on xp_events and revision_logs; `quiz_attempts.assessment_id` removed or nullable because `assessments` is cut [**D-05: confirm**] |
| **Total** | | **41** + partitions | | |

**Not created at L1** (Manual §8.4):
- diamond, leaderboard, league, recall and games tables;
- `assessments`, `content_revisions`;
- `mentor_assignments`, `study_sessions`;
- batches and attendance;
- payments, `data_requests`.

### Gaps the documents leave open (do not invent; decide)

| Gap | Where | Proposal for approval |
|---|---|---|
| `quiz_attempts.assessment_id` / `assessment_version` refer to the cut `assessments` table | Blueprint §10.5 vs Manual R-10 | Store `config_version_id` of `quiz.defaults` instead (Manual §9.6: "ids of those versions are stored") [D-05] |
| `students.date_of_birth`, `referral_source`; `consents.ip` | Blueprint §10.6 vs data-minimisation review (D:\DINSII_REVIEW_STATE F8) | Keep the columns nullable and do not collect them at L1. Counsel to confirm before L3. |
| `concepts.current_revision_id` | Points to the cut `content_revisions` | Omit at L1; add with `content_revisions` later |
| Languages at seed | Manual seeds `en`; review lists English, Telugu, Kannada, Hindi | Seed `en` only; schema supports more |

## 3. Roles, grants and RLS model (who can do what in the database)

| Role | Login | BYPASSRLS | Rights |
|---|---|---|---|
| `dinsii_migrator` | yes (CI and you, via `DATABASE_URL_MIGRATOR`) | **no** | Owns objects; DDL; `USAGE, CREATE ON SCHEMA public` |
| `dinsii_api` | yes (API only, transaction pooler) | **no** | SELECT under RLS; INSERT/UPDATE only where a policy allows (e.g. onboarding answers, video progress). **No writes** to ledgers, schedules, progress, consents. |
| `dinsii_system` | **no** (entered with `SET LOCAL ROLE` by `dinsii_api`) | **no** | Writes the tables in Manual §8.5a only; policies `FOR ALL TO dinsii_system USING (true) WITH CHECK (true)` on those tables only |
| `postgres` | break-glass only | yes | Runs `db_bootstrap.sql` once per environment. **Never** used by the app, CI tests or migrations afterwards. |
| `anon`, `authenticated`, `PUBLIC` | — | — | **Zero** table rights (catalog test) |
| `service_role` (secret key) | — | yes | Used only by Supabase Auth admin and Storage API calls from two adapter modules. Never a DB connection. |

## 4. Data contract between you and the backend

| Artefact | Owner | Consumers | Gate |
|---|---|---|---|
| Migration files 000–005 | You | CI, F1 (models), F2 (tests) | Pass CI on empty PG17; F1 review |
| `docs/db/schema-notes.md`: per table, purpose, write role, read rules, Blueprint/Manual reference | You | F1, F2 | Updated in the same PR as the migration |
| `docs/db-checks.sql` (Manual §8.7) | You | CI | 0 rows on every check |
| Seed script `scripts/seed.py` (platform org, CBSE, grades 5–10, `en`, consent placeholders, config keys) | You | Everyone | Idempotent |
| SQLAlchemy models | F1 | Services | Drift test green |
| RLS test fixtures (who sees what) | F2 | CI | Suite green |

**Change process after a migration is applied anywhere shared:**
- Never edit it; add a new migration (Manual §7.4).
- Use expand/contract for any rename or drop (Blueprint §11.5).

## 5. Environments and connections

| Environment | Project | Who applies migrations | Connection for the API |
|---|---|---|---|
| Local / CI | Docker Postgres 17 + `tests/bootstrap/00_supabase_stubs.sql` (auth.users stub; anon, authenticated, service_role roles) | CI and developers | local |
| Dev | `fipatjxwpbmcvllbyxyl` (Mumbai) | You, by `alembic upgrade head` as `dinsii_migrator`, **after approval of each run** | Shared Session Pooler `aws-1-ap-south-1.pooler.supabase.com:5432` as `dinsii_api.<ref>`, `verify-full` TLS (6543 transaction mode is refused; see `docs/db/supabase-connection.md`) |
| Staging | **To create** in a paid org, Mumbai (F-9) | CI on merge to `main` | same |
| Singapore "production" | **Untouched** | nobody | — |

## 6. Database verification checklist (run in CI and before every gate)

1. Roles: three `dinsii_*` rows, `rolbypassrls = f`, `rolsuper = f`.
2. Every `public` table and partition: `relrowsecurity AND relforcerowsecurity` → 0 rows failing.
3. No table rights for `anon`, `authenticated`, `PUBLIC` → 0 rows.
4. Ledger reconciliation: `xp_total` = sum of `xp_events` → 0 rows.
5. No session `idle in transaction` longer than 5 s → 0 rows.
6. Alembic head equals the repository head.
7. Platform trigger `ensure_rls` / `rls_auto_enable` does not interfere with `dinsii_migrator`-owned tables. Check once in the Day-2 spike [U]; record the result in `docs/limits.md`.
