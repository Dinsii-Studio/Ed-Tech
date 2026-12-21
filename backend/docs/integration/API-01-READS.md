# API-01 v2 | Published learner reads

**Approved by D1 and D2.** Baseline `cd0900ab3d30180f840d3cda14eca042506f94a2`.
BE-01 uses existing curriculum discovery and adds two learner reads.
No write operations, quiz submission, tracking or new discovery endpoint.

## Read the examples

For C.6.11A see [D2 English handover](ENGLISH-HANDOVER.md). The original
`read-fixtures.json` remains a historical Mathematics example.
Each named success in `english-read-fixtures.json` is a separate HTTP 200 body. Each property
of `errors` is a separate failure body. The names and outer container never travel on
the wire. Examples are alternative snapshots. They use synthetic English
content for client tests only. Never use them as live fallback or as reviewed content.

Send GET with `Authorization: Bearer <access-token>` and `Accept: application/json`.
Use UUID path parameters. Send no request body or query parameters on learner reads.
The server must never use client-provided student, organization, board or grade overrides.
Return UTF-8 JSON. Require `Cache-Control: private, no-store` on learner responses.
All listed body properties are present. A trailing ? allows null, never omission.
Arrays are never null. UUIDs are JSON strings. Order numbers are positive integers.

## Discover authorized IDs through existing routes

1. GET `/api/v1/curriculum/subjects`. Read `subjects[].id` for the selected code
   (`english` for MVP learners). Shape `{subjects:[{id:uuid,code:string,name_en:string,icon:string?}]}`.
   Examples `subjects` and `noSubjects`.
2. GET `/api/v1/curriculum/subjects/{subject_id}/chapters` with that ID and the
   same identity. Shape `{subject_id:uuid,chapters:[{id:uuid,order_no:int,board:string,
   grade:int,concepts:[{id:uuid,code:string,difficulty:int,est_minutes:int,order_no:int}]}]}`.
   Examples `chapters` and `noChapters`. Students cannot widen scope through board
   or grade filters. Only offer returned chapters. Use `chapters[].id`, never the chapter
   number, a subject ID or a hardcoded fixture ID. A known subject can have no visible chapters.
3. Use that chapter UUID for the learner list, then its `concepts[].id` for detail.
   Discovery is also available to some parents and staff. A successful discovery call
   does not establish student permission. Recheck access even on deep links and retries.

## Authorization and consent

Use `get_current_user`, `get_user_id` and one caller-scoped `Database.request`
transaction with RLS. Enforce these conditions before returning content.

- Reject missing or invalid credentials and signed anonymous sessions. Require an
  existing active profile, a student role in the linked student's organization and
  exactly one non-deleted student linked by authenticated user ID. Reject missing or
  ambiguous scope. Extra roles cannot grant preview rights or widen student access.
- Require `students.status = active` on every request. The existing curriculum
  service returns 403 `consent_required` for any linked non-active row, including
  pending or suspended students. A soft-deleted row is excluded from lookup.
  A suspended profile instead returns 403 `account_suspended`. Never infer that
  a consent prompt alone can reactivate a suspended learner.
- The existing activation process must establish required consent before activation
  and remove eligibility on withdrawal. Do not grant access based on a token, UI
  flag, test fixture or arbitrary consent record. If consent is known invalid or
  eligibility cannot be established, deny access. Never activate or record consent on GET.
  The current read path checks activation status, not individual consent documents.
  Migration 003 limits ordinary consent reads to guardians. Do not elevate privileges
  to inspect them. Real-user rollout requires separate confirmation of consent policy
  and withdrawal propagation. No new policy is defined here.
- Require published board, grade, subject, chapter and concept and a visible mapping.
  Match the student's board and grade. Only English mappings for grades 1–10 qualify. Every tenant-bound chapter and concept must
  match the student's authorized organization. Global rows still require academic scope.
  Apply these restrictions explicitly even for mixed roles. No service-role bypass.
  Resolve hidden and unknown targets identically. Do not reveal excluded counts or IDs.

## GET /api/v1/learn/chapters/{chapter_id}/concepts

Return `{chapter:{id:uuid,order_no:int},concepts:Summary[]}`.
Summary is `{id:uuid,order_no:int,title_en:string?,est_minutes:int}`.
Chapter order comes from the chapter. Summary order comes from that chapter's
`chapter_concepts.order_no`. Sort by mapping order then concept UUID ascending.
Preserve gaps. Return 200 with [] for a visible chapter with no visible concepts,
404 for an inaccessible chapter. Do not fabricate titles. Use a numbered UI fallback.

Examples: `chapter`, `nullableChapter`, `empty`, `otherChapter`.

## GET /api/v1/learn/concepts/{concept_id}

Return the four Summary fields plus `summary_en:string?`, `video:Video?`,
`key_points:Point[]`, `questions:Question[]`. Field allowlists are exact.

| Type | Fields |
|---|---|
| Video | `provider:youtube or vimeo, external_id:string, duration_s:int?` |
| Point | `order_no:int, text:string` |
| Question | `id:uuid, order_no:int, prompt:string, options:Option[]` |
| Option | `id:uuid, order_no:int, text:string` |

Filter eligible mappings **before** choosing detail order. No eligible mapping means
404. With multiple mappings choose the first ascending tuple
`(chapters.order_no, chapters.id, chapter_concepts.order_no)` using UUID ordering.
Return its mapping order as detail `order_no`. In `chapter` and `otherChapter` the
same concept has positions 1 and 3. With both visible, `lesson` returns 1.
If only the second qualifies, `otherLesson` returns 3. Keep the selected chapter's
list order for navigation. Detail cannot infer the originating chapter.

Sort key points by their per-concept order. Sort questions and options by order
then UUID ascending. Bind all children to visible parents. Read published questions
only. Return only learner-safe option IDs, text and position. No answer flags,
correct IDs, explanations, grading data, staff fields or draft metadata.

Only expose a published video with a usable non-placeholder ID. An eligible lesson
with no video row returns `video:null`. An unpublished, archived or unusable video
also returns null, with no metadata or reason. An unpublished **concept** or hidden
ancestor with no other eligible mapping returns 404, never a partial lesson.
Hide unknown duration or summary. Render text as text and build embeds only from
validated provider IDs on approved hosts. Show unavailable on null or playback failure.

Examples: `lesson`, `otherLesson`, `nullableLesson`, `missingVideo` (also the
wire body for a hidden video), `emptyChildren`. Empty child arrays and null media
are defensive read cases for incomplete historical data. They do not authorize
publication. CMS still requires a chapter link, title, real video, 3-8 key points
and at least five questions with one correct option each. A missing or unplayable
video fails demonstration acceptance. The fixture video is a stub only.

## Failures and client handling

The FastAPI handlers emit `application/json` with
`{"error":{"code":"...","message":"...","details":null}}`.
The HTTP status is authoritative. Branch on status and stable code, not message text.
`error.details` is **required on the wire** and is either null or an array of
objects. The Python model defaults to None and the handler serializes that null.
Request-validation entries contain `location:string` and `message:string`.
Messages can vary with validation-library versions. Never echo raw credentials,
request bodies, SQL or exception text.

[RFC 9457](https://www.rfc-editor.org/rfc/rfc9457.html) defines a separate Problem
Details representation. This API preserves its existing envelope and does not
advertise `application/problem+json`. There is no top-level `type`, `title`,
`status`, `detail` or `instance`. The validation array is distinct from RFC
9457's singular detail string. A client may use message for safe display.

| Fixture | HTTP | error.code | Condition |
|---|---:|---|---|
| `errors.401` | 401 | `authentication_required` | Missing or empty Bearer credentials. |
| `errors.invalid` | 401 | `invalid_token` | Invalid or expired token, including a non-UUID subject. |
| `errors.anonymous` | 403 | `anonymous_not_allowed` | Signed anonymous session. |
| `errors.profile` | 403 | `profile_required` | Authenticated user without a profile. |
| `errors.suspended` | 403 | `account_suspended` | Inactive profile, distinct from student status. |
| `errors.role` | 403 | `forbidden` | Learner denial for no student role or ambiguous membership. |
| `errors.unlinked` | 403 | `forbidden` | Missing or soft-deleted student link. |
| `errors.403` | 403 | `consent_required` | Linked non-active student, including pending consent. Stop access. |
| `errors.404` | 404 | `not_found` | Same body for unknown, hidden or out-of-scope learner resource. |
| `errors.subject` | 404 | `not_found` | Existing chapter discovery with an unknown or hidden subject. |
| `errors.route` | 404 | `not_found` | Unmatched route, including a missing required segment. |
| `errors.method` | 405 | `method_not_allowed` | Unsupported method on a matched route. |
| `errors.oversize` | 413 | `content_too_large` | Request exceeds the configured size limit. |
| `errors.422` | 422 | `validation_error` | Malformed path UUID (`bad`) for `subject_id`. |
| `errors.chapterId` | 422 | `validation_error` | Malformed path UUID (`bad`) for `chapter_id`. |
| `errors.conceptId` | 422 | `validation_error` | Malformed path UUID (`bad`) for `concept_id`. |
| `errors.500` | 500 | `internal_error` | Unexpected failure, including a guarded database exception before response start. |
| `errors.503` | 503 | `database_unavailable` | Missing database configuration. |
| `errors.authConfig` | 503 | `authentication_unavailable` | Missing authentication configuration. |
| `errors.authProvider` | 503 | `authentication_unavailable` | Verifier or JWKS unavailable. |

Both 401 examples carry `WWW-Authenticate: Bearer`. Obtain credentials if missing.
Refresh an invalid session at most once, then sign in. Stop on 403. Show a common
unavailable state on 404. Fix malformed IDs before retrying. Offer a bounded retry
on transient dependency failures. Missing configuration requires operator action.
Do not treat all database failures as 503. Never switch to demo data.

## Evidence boundary

Existing behavior comes from `backend/app/api/deps.py`, `core/errors.py`,
`schemas/errors.py`, `api/v1/routes/curriculum.py`, `schemas/content.py`,
`domain/curriculum/service.py`, `domain/consent/service.py` and
`domain/cms/service.py` under backend/app, plus migrations 003-005.
Learner-specific role denials, opaque resource errors, projections, cache policy
and ordering are covered in `tests/integration/test_learner_reads.py`.

## Synthetic MVP only

Migration 008 is required before these reads are enabled. Withdrawal demotes
active students in the same transaction. Activation requires an effective,
published consent and a later unwithdrawn grant for every withdrawn kind.
Renewal uses another document record and never activates a student on its own.
Required kinds and real-user eligibility remain separate decisions.
Downgrade removes enforcement without reversing status corrections.
