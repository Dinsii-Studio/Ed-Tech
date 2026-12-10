# 08 — Capacity and Performance Plan (≈ 1,000 users in the first 6 months)

**Purpose:** model the load, size the system, and set performance targets with a way to test each one.

**Status of numbers:**
- The **moderate** scenario is the Blueprint §22 load model.
- The conservative and high scenarios are **assumptions** for planning, chosen to bracket it.
- Video figures are **estimates**: no real video exists yet.
- Supabase plan limits must be confirmed from the dashboard in D01 [U].

## 1. Scenarios at 1,000 registered users

| Quantity | Conservative | **Moderate (Blueprint)** | High |
|---|---|---|---|
| Registered users | 1,000 | 1,000 | 1,000 |
| MAU (share of registered) | 50 % → 500 | 60 % → 600 | 80 % → 800 |
| DAU (share of registered) | 10 % → 100 | 20 % → 200 | 35 % → 350 |
| Peak concurrent (share of DAU) | 15 % → 15 | 25 % → **50** | 40 % → 140 |
| Requests per active user | 1 per 10 s | 1 per 8 s | 1 per 5 s |
| Peak API RPS | ≈ 1.5 | ≈ **6.2** | ≈ 28 |
| DB queries per request | 3 | 3 | 3 |
| Peak DB QPS | ≈ 5 | ≈ **19** | ≈ 85 |
| 3× spike, 10 min (test target) | ≈ 5 RPS | ≈ 19 RPS | ≈ 84 RPS |

The "registered" count mixes parents and children. In this model, one parent with one child is two accounts. Children generate almost all the learning traffic, so the per-user figures above are applied to everyone as a safety margin.

## 2. Traffic mix (per active child session, estimate)

| Action | Per session | DB work | Notes |
|---|---|---|---|
| `/me`, `/app-config` | 2 | 2–3 reads | `/app-config` is cacheable (ETag) |
| `/curriculum` | 2 | 3–4 reads | Indexed by grade, subject, status |
| `/concepts/{id}` | 2 | 3 reads + Storage signing outside the transaction | — |
| `video-progress` | 3 | 1 upsert | — |
| `POST /quizzes` | 1 | 3 reads, 1 insert | — |
| `POST /quizzes/{id}/submit` | 1 | ≈ 12 statements in one transaction | Heaviest request; budget 600 ms p95 |
| `/progress/concepts`, `/me/xp` | 1–2 | 1–2 reads | Keyset |

**Quiz submits at peak (moderate):** 50 users × 1 submit per ≈ 4 min ≈ 0.2 submits/s.

## 3. Database connections and compute

- **Little's law:** busy connections = arrival rate × time held. For example, 19 QPS (moderate) × ≈ 50 ms ≈ 1 connection.
  - Moderate: ≈ 0.3–1.4 busy connections; ≈ 4 at a 3× spike.
  - High: ≈ 4–6 busy connections; ≈ 15 at spike.
- **Pool per API container:** `pool_size=5, max_overflow=5, pool_timeout=3 s` → at most 10 client connections per container to the transaction pooler.
- **Containers:** 1 at L1 (M-Jan, staging). 2 before real students for availability (Blueprint §22.3) → ≤ 20 pooler clients.
- **Server-side connection limit:** the instance limit on Micro is [U], about 60 direct. The pooler multiplexes, so the app holds far fewer server connections. Confirm in D01. Rule: app pool total ≤ 50 % of the pooler's server-side limit.
- **Compute:**
  - The Micro instance is expected to suffice for the moderate scenario.
  - Upgrade to Small if p95 targets fail in the load test, or if CPU stays above 70 % for 5 minutes.
  - Decide from measurements, not in advance.
- **API container:** 1 vCPU / 1 GB, 2 Uvicorn workers (Manual §6.5). This is enough for ~30 RPS of mostly short DB requests. Verify in L01 and in the L2 load test.

## 4. Performance targets (Blueprint §24.4, Manual Day 2)

| Target | Value | Measured by | When |
|---|---|---|---|
| DB round trip from the API host | `SELECT 1` p50 ≤ 15 ms | `scripts/rtt_probe.py` (B05) | Day 3; again on the production host |
| 12-statement transaction | p50 < 25 ms | Probe | Day 3 |
| Read endpoints | p95 < 400 ms | Load tool | L01 (50 VUs); L2 full |
| Write endpoints (incl. submit) | p95 < 600 ms | Load tool | same |
| Error rate | < 0.5 % (excluding expected 4xx) | Load tool | same |
| Spike | 3× moderate peak for 10 min, targets still met | Load tool | L2 |
| Soak | 4 h at moderate peak; no connection or memory growth; no `idle in transaction` | Load tool + `pg_stat_activity` sampling | L2 |
| Correctness under load | Ledger reconciliation 0 rows after every run | `db-checks.sql` | every run |
| `/app-config` cache | ≥ 90 % 304 responses in steady state | Logs | M-L1 |

### Load-test method

1. **Data:**
   - Synthetic: 1,000 accounts on staging, created through the API by a script (never by SQL inserts that skip business rules).
   - 20+ published concepts.
2. **Script:**
   - A weighted journey mix per §2, with real JWTs from child-login.
   - Ramp 0 → target over 5 minutes, hold 15 minutes.
   - Then spike and soak, at L2 only.
3. **Observe:**
   - p50/p95/p99 per route, error codes;
   - DB CPU, connections, lock waits;
   - pooler client and server counts.
4. **Pass/fail:** the table above. Any reconciliation row is an automatic fail.
5. **January (L01):** a 50-VU smoke run only, on staging. Results are recorded; a miss is a risk item, not a launch blocker for the M-Jan demo. **It is a blocker before the first real student.**

## 5. Video traffic and storage (estimates; decision F-8)

| Quantity | Assumption | Moderate | High |
|---|---|---|---|
| Videos watched per DAU per day | 2 × 5 min | — | — |
| Bitrate | ≈ 1 Mbps (720p, efficient encode) | — | — |
| Data per DAU per day | ≈ 75 MB | — | — |
| Monthly egress | DAU × 75 MB × 30 | ≈ 450 GB | ≈ 790 GB |
| Supabase Pro included egress | 250 GB [U: confirm current plan terms] | over by ≈ 200 GB | over by ≈ 540 GB |
| Estimated overage | ≈ $0.09/GB [U] | ≈ $18 / month | ≈ $49 / month |
| Library storage | 600 concepts × 2 languages × ≈ 37 MB | ≈ 45 GB | same |

**Conclusion:**
- Supabase Storage with signed URLs is acceptable for M-Jan and the first months, because the costs are small.
- Decide F-8 (CDN or video host) before public launch if egress passes ≈ 500 GB/month, or if users report buffering.
- The video adapter (`integrations/video_cdn.py`) keeps the switch to one module.

## 6. Data growth (first 6 months, moderate)

| Table | Growth driver | Estimate | Action |
|---|---|---|---|
| `activity_log` | ≈ 25 events per DAU per day | ≈ 1.2 GB/year | Monthly partitions; drop or archive after the retention period (counsel) |
| `xp_events` | ≈ 3 per DAU per day | < 100 MB | Index `(student_id, created_at)` |
| `quiz_attempt_answers` | ≈ 10 per quiz | < 300 MB | — |
| `idempotency_keys` | Per keyed POST | Small | Weekly purge script (> 7 days) |
| `login_attempts` | Per login | Small, UNLOGGED | Purge > 24 h |

The database stays well under 8 GB in 6 months.

## 7. Background processing

| Job | Frequency | How (L1) | Later |
|---|---|---|---|
| Config epoch poll | 15 s | In-process task | Same |
| Partition creation | Monthly | Pre-created to Jun 2027; script | Scheduled job (L2) |
| Idempotency and login-attempt purge | Weekly / daily | Script run by an operator | Scheduled job |
| Ledger reconciliation | Daily | Script; alert on > 0 rows | Scheduled + alert |
| Daily plan generation | On first `/today` call (lazy) | In request | Same at this scale |

There is no queue or worker until a measured need exists.

## 8. Indexes that matter for these targets

Per Blueprint §10.9 and Manual R-9. You add them in the migrations; F2 checks the plans in the load test.

| Table | Index | Used by |
|---|---|---|
| `concepts` / `chapter_concepts` | `(chapter_id, position)`, `(status)` partial on published | `/curriculum` |
| `student_concept_progress` | PK `(student_id, concept_id)` | progress, submit |
| `revision_schedule` | `(student_id, due_on)` | revision, Today |
| `xp_events` | `(student_id, created_at DESC)`; unique `(student_id, source_type, source_id)` | `/me/xp`, exactly-once |
| `quiz_attempts` | `(student_id, created_at DESC)` | history |
| `students` | `(organization_id, grade_id, xp_total DESC)` | leaderboards later |
| `parent_student_links` | `(parent_id, status)`, `(student_id)` | guardian checks |
| `user_roles` | `(user_id)` | every request |
| `audit_log` | `(entity_type, entity_id, created_at)` | audit list |
