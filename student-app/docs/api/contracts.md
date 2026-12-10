# API transport contract

This foundation defines the transport envelope and provisional API DTOs only. These
contracts do not define or imply database tables.

## Request

- Use an absolute API path, such as `/api/v1/health`.
- Send JSON bodies with `Content-Type: application/json`.
- Send `Accept: application/json`.
- Use the authenticated user's access token only after the approved auth integration
  is in place. Never send a service-role key from the browser.

## Success response

All successful responses use:

```json
{
  "data": {}
}
```

The `data` value is endpoint-specific. Empty collections are represented as `[]`;
missing endpoint data must not be silently replaced with mock values.

## Error response

All error responses use:

```json
{
  "error": {
    "code": "INVALID_FIELD",
    "message": "A safe, user-facing description.",
    "details": {
      "field": "example"
    }
  }
}
```

`details` is optional and must not contain credentials or sensitive personal data.
The frontend client raises an `ApiError` for non-2xx responses or invalid envelopes.

## Health contract

`GET /api/v1/health` requires no authentication and returns
`{ "data": { "status": "ok" } }`. It does not query Supabase.

## Student learning-content read contract (provisional)

The frontend uses these read-only logical API paths and response DTOs. The mock
adapter serves a fixed, in-memory sample catalog; it has no persistence. The
`learning-content` Supabase Edge Function validates GET requests and returns
`API_CONTRACT_PENDING` until the database owner approves the integration and route
mapping. It performs no database reads or writes.

| Method and path | Query | Successful mock `data` |
| --- | --- | --- |
| `GET /api/v1/content/boards` | — | Available board identifiers and names |
| `GET /api/v1/content/classes` | `boardId` | Class entries for levels 5–10 |
| `GET /api/v1/content/subjects` | `boardId`, `classLevel` | Published subject entries |
| `GET /api/v1/content/chapters` | `boardId`, `classLevel`, `subjectId` | Published chapters for the selected curriculum |
| `GET /api/v1/content/concepts` | `chapterId` | Published concepts related to the chapter |
| `GET /api/v1/content/lessons/{conceptId}` | optional `languageId` | Concept lesson, video placeholder, key points, questions, and language status |
| `GET /api/v1/content/published` | `boardId`, `classLevel`, `subjectId` | Published curriculum with chapters, concepts, and lesson details |

These are frontend/backend DTO contracts, not a database schema. A lesson is a
concept. Chapters are board/class/subject-specific, while concepts are independent
content records connected through chapter-concept relationships and can be reused
across boards. The mock adapter excludes draft/unpublished concepts from every
student-facing response; requesting missing or unpublished lesson content returns
`CONTENT_NOT_FOUND`.

The mock catalog contains a CBSE Class 8 Mathematics demonstration with 10 concepts
and 80 sample questions. Every item is labeled **Sample content — pending academic
review**. English is available; Hindi translation entries are marked pending. Video
references are placeholders and are not playable. The rest of the listed boards and
classes have no published subject content yet. In this mock only, `published: true`
simulates content visibility through the student API; it is not evidence of academic
approval or publication in a CMS. The `learning-content` Edge Function does not serve
these unreviewed fixtures; Step 4's separate `learning` mock endpoints use the sample
question and video metadata only for in-memory quizzes and progress.

The provisional Supabase Edge Function mapping is
`GET /functions/v1/learning-content?resource={boards|classes|subjects|chapters|concepts|lesson|published}`
with the relevant query fields above. This mapping is not a deployed API promise and
must be approved before live integration.

## Student learning, quizzes, and progress (mock contract)

The learning API builds on the published concept content above. The mock repository
serves only published concepts that have a published chapter relationship and a
published video lesson. Quiz attempts, video progress, and activity records are held
in process memory only; they are discarded when the mock runtime restarts. No user
identity, database schema, or durable persistence is assumed.

| Method and path | Request | Successful mock `data` |
| --- | --- | --- |
| `GET /api/v1/learning/concepts/{conceptId}/quiz-options` | — | Available `difficulty` values with `questionCount` |
| `POST /api/v1/learning/quizzes` | `{ "conceptId": "...", "difficulty": "easy\|medium\|hard" }` | Attempt ID, difficulty, question count, and prompts without answer keys |
| `POST /api/v1/learning/quizzes/{attemptId}/answers` | `{ "questionId": "...", "answer": "..." }` | Whether the answer is correct; no answer key is returned |
| `POST /api/v1/learning/quizzes/{attemptId}/submit` | `{ "answers": [{ "questionId": "...", "answer": "..." }] }` | Score, per-question review, correct answers, and updated concept mastery |
| `POST /api/v1/learning/activities/video-progress` | `{ "conceptId": "...", "positionSeconds": 90, "event": "progress\|completed" }` | Current position, furthest progress percentage, and completion state |
| `GET /api/v1/learning/concepts/{conceptId}/progress` | — | Mastery summary and video progress |
| `GET /api/v1/learning/activities` | `conceptId` | Recent quiz-submission and video-progress events for the concept |

Quiz submissions may omit answers; an omitted or empty response is scored incorrect.
The answer-check contract lets the student retry an incorrect response without
revealing the answer key. Attempts can be submitted only once. The mock grader
normalizes case, whitespace, Unicode compatibility forms, simple variable
assignments, and selected punctuation; it is not a production assessment or
free-response grading system.

The provisional mastery calculation is total correct responses divided by total
questions across submitted attempts. No quiz attempts yields `not-assessed`; scores
below 50% are `starting`, 50–79% are `developing`, and 80% or higher are `mastered`.
Video completion is tracked separately and does not change mastery. These thresholds
and scoring rules are implementation assumptions that need product and academic
review.

The sample video references do not point to media files. The lesson page provides a
mock playback simulation with play/pause, position, completion, and progress tracking;
it does not stream or store video. Demo quiz difficulties are assigned by sample
question order (first three easy, next three medium, final two hard). All questions
and video references remain **sample content — pending academic review**.
The lesson quiz uses a one-question-at-a-time check/retry flow inspired by the supplied
prototype. It uses free-response input because the published sample questions have no
answer-choice distractors; XP, chests, and other out-of-scope reward features were not
added.

The `learning` Supabase Edge Function exposes the same mock-backed business logic
through operation-based requests:

- GET `/functions/v1/learning?operation=quiz-options&conceptId=...`
- GET `/functions/v1/learning?operation=concept-progress&conceptId=...`
- GET `/functions/v1/learning?operation=activities&conceptId=...`
- POST `/functions/v1/learning` with `{ "operation": "start-quiz", ... }`,
  `{ "operation": "check-answer", "questionId": "...", "answer": "..." }`,
  `{ "operation": "submit-quiz", "answers": [...] }` (both check and submit operations
  take the attempt ID as an `attemptId` query parameter), or
  `{ "operation": "video-progress", ... }`.

This Edge Function currently uses the in-memory mock repository and does not connect
to Supabase. Replace the repository with an approved database adapter before using it
for persistent student learning. This contract does not define tables, migrations,
authentication claims, or database ownership.

## Phase 1 authentication and onboarding (provisional mock contract)

The database owner has not confirmed authentication, child-link, consent, or onboarding
endpoints, payload DTOs, OTP delivery, identity claims, or persistence rules. These
contracts are provisional UI-development assumptions only. The mock adapter accepts
them without network access and does not create accounts, authenticate users, link
children, save onboarding responses, or record consent.

The provisional routes below are logical API paths, not a promise of Supabase function
names or a deployed API mapping. The Edge Function entry points accept a JSON
`operation` discriminator for validation; mapping API paths and operation bodies to
deployed functions remains unapproved:

| Method and path | Request fields | Mock response |
| --- | --- | --- |
| `POST /api/v1/auth/otp/request` | `role`, `purpose`, `identifier` | `challengeId`, `expiresInSeconds` |
| `POST /api/v1/auth/otp/verify` | `challengeId`, `code` | `verified`, `role` |
| `POST /api/v1/auth/signup` | `role`, `challengeId`, `name`, `phone`; parent also `email`, `password`, `relationship` | `status: "mock-only"` |
| `POST /api/v1/auth/password-login` | parent `identifier`, `password` | `status: "mock-only"` |
| `POST /api/v1/students/onboarding` | `name`, `classLevel`, `educationBoard`, `medium`, `preferredLanguage`, `interests` | `status: "mock-only"` |
| `POST /api/v1/students/link-codes` | empty object | mock `linkCode`, 24-hour expiry |
| `POST /api/v1/parents/child-links` | user-entered `linkCode`, `relationship` | `status: "mock-only"`, opaque `linkRequestId` |
| `POST /api/v1/parents/consents` | `linkRequestId`, `accepted: true` | `status: "mock-only"` |
| `POST /api/v1/parents/invitations` | consented `linkRequestId`, parent `identifier` (email or mobile) | mock `invitationId`; no message sent |

Mock OTP is always `1234`; mock password login accepts syntactically valid input and
does not check credentials. Student link codes must be issued by the mock and are
consumed by a parent link request. The code and expiry are kept in the current tab's
`sessionStorage` to bridge student onboarding to parent signup; other challenge/link
handles remain in memory. A second-parent invitation is available only after the link
and consent steps. The mock does not retain names, contact details, passwords,
onboarding answers, consent evidence, or invitee contact details. Closing the tab
clears the link code. No session token is issued and no message is sent.

Unconfirmed assumptions requiring database-owner/app-owner review:

- Email/password parent credentials and phone/OTP student credentials.
- OTP lifecycle, resend/expiry limits, and auth session/token handling.
- A child-issued link code, expiry, and relationship value for parent-child linking.
- The second-parent invitation recipient format, acceptance flow, and link lifecycle.
- The consent wording, legal basis, versioning, evidence, and revocation behavior.
- `classLevel` as an integer from 5 through 10, board/language catalogues, and
  user-entered `interests` as a string array.
- Endpoint names, field names, status codes, response payloads, and Edge Function
  deployment/JWT mapping.

The Edge Functions validate these provisional shapes and return
`API_CONTRACT_PENDING` (501). They do not connect to Supabase or store data. Replace
the provisional contract only after the database owner approves the mappings.
