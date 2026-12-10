# Dinsii API contract (v0.2, 2026-12-09)

This is the single contract for both frontends. The source of truth is the
generated `GET /openapi.json`. This page adds the field mapping and the rules.

## Conventions

- Base path: `/api/v1`. JSON only. Identifiers are UUID strings. Timestamps are
  ISO-8601 with a timezone.
- Auth: `Authorization: Bearer <Supabase access token>`. Optional
  `X-Request-ID` header matching `[A-Za-z0-9._:-]{1,128}`. On writes it is
  stored in `audit_log.request_id`.
- Every error has the same envelope:
  `{"error": {"code": str, "message": str, "details": [..] | null}}`.

| Status | Codes |
|---|---|
| 401 | `authentication_required`, `invalid_token` (the client must sign in again) |
| 403 | `forbidden`, `profile_required`, `consent_required`, `account_suspended`, `anonymous_not_allowed`, `approver_is_author` |
| 404 | `not_found` |
| 409 | `conflict`, `invalid_transition` |
| 422 | `validation_error` (`details`: location and message), `completeness_failed` (`details`: check and message) |
| 503 | `database_unavailable`, `authentication_unavailable` |
| 500 | `internal_error` (never contains database text) |

- Pagination: keyset. The response carries `next_cursor`; pass it back as
  `after`. It is `null` on the last page.

## Endpoints by consumer

S = student, P = parent, E = content_editor, Pub = content_publisher, SA = super_admin.

| Endpoint | Roles | Main app | CMS | Status |
|---|---|---|---|---|
| `GET /health`, `GET /readyz` | none | ✓ | ✓ | existing |
| `GET /me` | any signed-in | ✓ | ✓ (role mapping) | existing |
| `POST /me/bootstrap` `{full_name}` | signed-in, no profile | ✓ parent sign-up | — | existing |
| `GET /parents/children` | P | ✓ | — | existing |
| `GET /consent-documents/current?language=` | any profile | ✓ | — | existing |
| `GET /curriculum/reference` | S, P, E, Pub, SA | ✓ pickers | ✓ filters | **new** |
| `GET /curriculum/subjects` | S (active), P, staff | ✓ | — | existing |
| `GET /curriculum/subjects/{id}/chapters?board=&grade=` | S (own scope), P, staff | ✓ | — | existing |
| `GET /cms/concepts?status=&after=&limit=` | E, Pub, SA | — | ✓ | **new** |
| `GET /cms/concepts/{id}` | E, Pub, SA | — | ✓ | **new** |
| `POST /cms/content/concepts/{id}/transitions` | submit: E, Pub, SA; all others: Pub, SA | — | ✓ | **new** |
| `POST /parents/children`, `POST /students/{id}/consents`, `POST /auth/child-login`, onboarding | — | — | — | **blocked** (needs approval) |

## New schemas

`GET /curriculum/reference`
```json
{"boards": [{"id": "uuid", "code": "CBSE", "name_en": "CBSE"}],
 "grades": [{"id": "uuid", "number": 8, "label": "Class 8"}]}
```

`GET /cms/concepts` returns `{"items": [CmsConcept], "next_cursor": "code" | null}`. `limit` is between 1 and 100 (default 50).
```json
{"id": "uuid", "code": "syn-concept-pub", "difficulty": 2, "est_minutes": 10,
 "status": "draft|in_review|approved|published|archived",
 "organization_id": "uuid|null", "updated_at": "…",
 "placements": [{"chapter_id": "uuid", "chapter_order": 1, "position": 1,
                 "chapter_status": "published", "board": "CBSE", "grade": 8,
                 "subject_code": "maths", "subject_name": "Mathematics"}],
 "prerequisite_ids": ["uuid"]}
```

`POST /cms/content/{content_type}/{id}/transitions`. `content_type` accepts only `concepts`.
- Request: `{"action": "submit|approve|reject|publish|archive|restore", "note": "…"}`.
  Unknown fields are refused. `note` is at most 300 characters, and `reject`
  requires at least 5.
- Response: `{"concept_id", "action", "from_status", "to_status", "updated_at"}`

| Action | From | To | Who | Checks |
|---|---|---|---|---|
| submit | draft | in_review | any content staff | linked to at least one chapter; records the submitter |
| approve | in_review | approved | Pub, SA | approver is not the submitter (`approver_is_author`) |
| reject | in_review, approved | draft | Pub, SA | note required; stored in `audit_log.reason` |
| publish | approved | published | Pub, SA | linked to at least one chapter |
| archive | published | archived | Pub, SA | — |
| restore | archived | draft | Pub, SA | — |

Every successful transition writes exactly one `audit_log` row in the same
transaction. A refused transition writes nothing.

## Field mapping and reconciliation

| Entity | Backend (source of truth) | CMS today | Main app (expected) | Resolution |
|---|---|---|---|---|
| Staff identity | `profiles` + `user_roles` (`content_editor`, `content_publisher`, `super_admin`) | `ce`, `sa`, `mn` from `?role=` | — | Live mode: SA → `sa`; editor and publisher → `ce`; publish rights from the role. `mn` has no backend equivalent. |
| Parent | `profiles` + `user_roles.parent` | `PAR` demo rows | sign-up through Supabase, then `/me/bootstrap` | No CMS parent list endpoint. Stays demo. |
| Student | `students` (status `pending_consent` or `active`), linked through `parent_student_links` | `STU` / `DD.students` demo | `/me.children`, `/parents/children` | CMS student views stay demo |
| Consent | `consent_documents`, `consents` | `PAR[3]` text | `/consent-documents/current` | Recording is blocked (S4) |
| Subject | `subjects(code, name_en, icon, status)` | `c.s` string | `/curriculum/subjects` | `s` ← `placements[0].subject_name` |
| Chapter | `chapters(board, grade, subject, order_no)` without a title | `"CBSE · Class 8 · Maths · Ch 6"` | `/curriculum/…/chapters` | Built from the placement |
| Concept | `concepts(code, difficulty 1–5, est_minutes 1–120, status)` without a title | `{id 'CON-001', n title, d, m (1–90), st dr/rev/pub, ds, kp, tr}` | concepts within chapters | `id`, `n` ← code; `d` ← difficulty; `m` ← est_minutes; `st`: draft → dr, in_review and approved → rev, published → pub, archived hidden; `ds`, `kp`, `tr` empty (no tables yet) |
| Prerequisite | `concept_prerequisites` | `pre` (indexes) | — | Mapped from ids to list indexes |
| Lesson, video, key point, question, media | **not in schema** (deferred) | `MEDIA`, `QB`, `kp` | concept page, quiz | Not available; the CMS refuses edits in live mode |
| Progress, XP, quiz | **not in schema** (migration 005 and later) | demo | progress tab | Not available |
| Support requests | **no requirement found** in any repository or plan | — | — | Excluded |
| Questionnaires | onboarding answers (contract: `PUT /students/{id}/onboarding-answers`) | — | onboarding | Not built; depends on a child that can be created (B4) |

Mismatches fixed in the CMS adapter: the CMS limit of 1–90 minutes against the
database limit of 1–120 (the server value is shown unchanged), the 3-state
CMS model against the 5-state workflow (approved shows as "In review" with an
"Approved ·" label, and archived concepts are hidden), and numeric CMS ids
against UUIDs (`apiId` is kept on each item).
