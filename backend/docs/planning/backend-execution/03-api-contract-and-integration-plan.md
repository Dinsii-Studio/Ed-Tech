# 03 — API Contract and Integration Plan

**Purpose:** the exact endpoint set for January, who builds each endpoint, which frontend screen consumes it, and how the CMS and student app switch from mock to real data without anyone waiting.

## 1. Contract rules (Manual §12, Blueprint §13.3)

- All paths are under `/v1`.
- `Authorization: Bearer <JWT>` is required everywhere except `/healthz`, `/readyz` and `/auth/child-login`.
- Errors are RFC 9457 with a stable `code` (see 02 §7).
- IDs are UUIDs. Times are ISO 8601 UTC. "Today" is the Asia/Kolkata day.
- `openapi.json` is generated from the Pydantic schemas and published by CI on every merge. Contract tests fail on drift.
- **Contract v0.1 freezes on Fri 11 Dec.** After that, any change needs:
  1. F1 and F2 to agree;
  2. **you** to approve as integration owner;
  3. a version bump with a changelog line.
- Student-facing schemas never contain `correct_key`, explanations before submit, hashes, contact details or other students' ids. A schema test enforces this.

## 2. Endpoint inventory (Manual §12.1 L1 scope)

**Column values:**
- **Jan** values:
  * **M**: must be delivered by 8 Jan.
  * **S**: stretch goal for 8 Jan.
  * **L**: milestone M-L1, after 8 Jan.
- **Builder**: F1 = Friend 1, F2 = Friend 2.
- **Consumer**: the screen that calls the endpoint.

| Endpoint | Purpose | Auth / role | Key rules | Jan | Builder | Consumer |
|---|---|---|---|---|---|---|
| `GET /healthz`, `GET /readyz` | Liveness, readiness (DB + config) | none | No version or secret in body | M | F2 | uptime monitor |
| `GET /me` | Identity, roles, children | signed-in | Suspended → 403 | M | F1 | CMS nav, student app, parent app |
| `POST /me/bootstrap` | Create profile + **parent** role on first login | signed-in, no profile | Idempotent; 409 on role conflict | M | F1 | parent app after signup |
| `GET /consent-documents/current` | Current published documents | signed-in | — | M | F1 | consent screen (new) |
| `POST /parents/children` | Create child (Auth user + rows) | parent; **Idempotency-Key** | username `^[a-z0-9_]{4,24}$`; PIN 6–12 digits [F-7]; grade and board exist; avatar < 2 KB from vocabulary; max 6/day | M | F1 | add-child screen (new) |
| `GET /parents/children` | List own children | parent | — | M | F1 | parent app |
| `POST /students/{id}/consents` | Accept all required documents → student `active` | active guardian | Current versions; all required in one call; method on the approved list (`staff_verified`) | M | F1 | consent screen (new) |
| `POST /auth/child-login` | Child sign-in | none | Generic 401; lockout 5/username, 20/IP per 15 min; 429 with `retry_after_s` | M | F1 | child login screen (new) |
| `PUT /students/{id}/onboarding-answers` | Save onboarding | student or guardian | Keys from an allow-list (3 questions at L1, cut C6) | M | F2 | onboarding (`get-detailes ui.html`) |
| `GET /app-config` | Effective config + epoch | signed-in | ETag / 304 | M (server); client polling L | F1 | student app |
| `GET /curriculum?grade&subject&lang` | Chapters + published concepts with lock state | student, guardian, staff | Published only; `consent_required` before consent | M | F2 | learn path |
| `GET /concepts/{id}` | Concept page + signed video URL | student, guardian, staff | Published only; TTL from config | M | F2 | concept/video step |
| `POST /concepts/{id}/video-progress` | Watched percentage | student | 0–100, monotonic | M | F2 | video step |
| `POST /quizzes` | Start quiz | active student | No keys in response; source ∈ lesson, revision, today | M | F1 | quiz sheet |
| `POST /quizzes/{id}/submit` | Grade and update | active student; **Idempotency-Key** | Answers only for the attempt's questions; double submit → 409 / replay | M | F1 | quiz result |
| `GET /progress/concepts` | Status and mastery per concept | student, guardian | — | M | F2 | progress tab |
| `GET /me/xp?cursor=` | XP ledger page | student | Keyset pagination | M | F2 | XP / level display |
| `POST /cms/{entity}`, `PATCH /cms/{entity}/{id}` | Chapters, concepts, questions, key points, translations | content staff | Completeness on submit | M (API); CMS editing screens L | F1 | import script; CMS (later) |
| `POST /cms/media` | Register uploaded video | content staff | Path prefix, size, mime | M | F1 | CMS media form |
| `POST /cms/content/{type}/{id}/transitions` | submit, approve, reject, publish, archive, restore | by transition | Author ≠ approver; publisher role to publish; 422 with failed checks | M | F1 | CMS transition bar |
| `POST /cms/config/{key}/versions` + submit / approve / activate / rollback | Config workflow | config permission | Value validated per key schema; author ≠ approver | **L** (service + script in Jan, cut C7) | F1 | script (Jan), CMS (later) |
| `GET /revision/due` | Due reviews | student | Cap from config | S / L | F1 | revision screen |
| `GET /today` | Today plan | student, guardian | One plan per day | L | F1 | Today tab |
| `GET /parents/children/{id}/summary` | Parent summary + **audit row per read** | active guardian | 404 if not own child | **S** (API) / L (UI) | F1 | parent dashboard (**does not exist**, D-03) |
| `GET /cms/audit` | Audit list | audit.read | Keyset | L (Category B) | — | CMS |
| `POST /dev/shift-student-clock` | Simulated next day | super_admin, staging only | 404 unless `APP_ENV` ∈ {staging, local} | S / L | F2 | acceptance script |

**Never built:**
- any endpoint that writes XP, diamonds or totals directly;
- a photo or selfie upload;
- any endpoint that returns answer keys before submit.

## 3. Mock-first integration model

| Step | What | Owner | When |
|---|---|---|---|
| 1 | Route stubs for every endpoint above (501 + example responses); tag `contract-v0.1` | F1 (F2 reviews; you approve) | Fri 11 Dec |
| 2 | Mock adapter generated from `openapi.json` with a `USE_MOCK` switch (Manual §11.2) in the **student app** | F2 | 10–11 Dec |
| 3 | Same switch in the **CMS** data layer | You | 9–14 Dec |
| 4 | Screens built or adapted against mocks | F2 (student/parent), you (CMS) | from 11 Dec |
| 5 | Switch an area to the real staging API only at its integration checkpoint (table below) | Area owner; you approve | per checkpoint |

**Student app API client (new module, Manual §11.2):**
- `api(method, path, {body, idempotencyKey})`;
- attaches the Supabase session token;
- parses RFC 9457 errors and shows `request_id` on error screens;
- generates one `Idempotency-Key` per user action and reuses it on retry.

The large `prototype_v38.html` is **not** rewritten. Following the strangler approach (Manual R-11), only the screens the journey touches are connected.

## 4. Integration checkpoints

| CP | Date | Real APIs switched on | Demonstrated by | Approver |
|---|---|---|---|---|
| CP1 | Fri 11 Dec | Contract v0.1; mocks running in the student app and the CMS | F2, you | You |
| CP2 | Thu 17 Dec | `/me`, `/me/bootstrap` on staging; CMS real login | You (CMS), F1 | You |
| CP3 | Fri 18 Dec | `POST /parents/children`, consent | F2 | You |
| CP4 (= **G2**) | Tue 22 Dec | Consent, child login with lockout, onboarding | F2 (screens), F1 (API) | You |
| CP5 (= **G3**) | Thu 24 Dec | CMS transitions + media; 10 synthetic concepts published by a second user | You | F1 reviews |
| CP6 (= **G4**) | Mon 28 Dec | Curriculum, concept, signed video in the student app | F2 | You |
| CP7 (= **G5**) | Tue 29 Dec | Quiz start/submit; result screen | F2 | You |
| CP8 (= **G6**) | Wed 30 Dec | XP display from the ledger; concurrency suite green | F2 | F1 + you |
| CP9 | Mon 4 Jan | Release candidate on staging, full journey steps 1–6 | all | You |

## 5. Student app integration work (Friend 2, journey screens only)

| Screen | File today | Change | Est. h |
|---|---|---|---|
| Flags, rename, API client, mock adapter; hide selfie, report upload, shop, friends, duels | `prototype_v38.html`, `get-detailes ui.html` | Add a module; flag off | 6 |
| Parent sign-up / sign-in | `login-ui.html` (mock OTP, `sessionStorage`) | Supabase JS email + password; `/me/bootstrap`; remove fake OTP | 5 |
| Add child | none | **New** small form | 3 |
| Consent | none | **New** screen: documents list + accept; locked state for a pending child | 4 |
| Child login | none | **New** username + PIN screen calling `/auth/child-login`; `setSession` | 3 |
| Onboarding | `get-detailes ui.html` | Keep 3 questions; remove selfie and upload; save via API | 4 |
| Learn path + concept + video | `prototype_v38.html` learn tab | Data from `/curriculum`, `/concepts/{id}`; signed URL player | 8 |
| Quiz + result | `openQuiz()` (2138) | `POST /quizzes`, `/submit`; delete the in-page `QZ` answer table for the touched path | 8 |
| XP / level, next review date | `xpUI()` (2269), `award()` (2307) | From the submit response and `/me/xp`; server level | 4 |
| Remove device-clock and `localStorage` authority on touched screens | `tdKey()` (2912), `ma_*` keys | Use server values | 4 |
| Error, 401/403/503 handling, `request_id` display | — | Per the frontend conventions | 3 |
| **Total** | | | **≈ 52 h** (+≈ 13 h integration fixes = **≈ 65 h**) |

**Not in January** (no owner yet, decision D-03): the parent dashboard (new build), the Today tab from `/today`, the revision screen, and the full modularisation of the prototype.

## 6. CMS integration work (you)

| Item | Est. h |
|---|---|
| Mock/real switch in the data layer; keep demo mode | 6 |
| Real Supabase login; delete `?role=` / `sessionStorage` role gate; navigation from `/me` roles | 8 |
| Concept list, preview, 5-state transition bar with reject note; failed-check display | 12 |
| Media registration form (path, duration, size, checksum) | 4 |
| Wire to staging, fix | 6 |
| **Total** | **≈ 36 h** |

Content editing screens are deferred to M-L1 (cut C8). Content enters through `scripts/import_content.py` under the editor's identity.
