# English learner reads for D2 · C.6.11A

Use [API-01 v2](API-01-READS.md) and [the synthetic English snapshots](english-read-fixtures.json).
The API schema is unchanged. Each named snapshot is a standalone body.
Use these only in explicit client tests. Do not ship staff material or load fixtures on live errors.

| GET under /api/v1 | Success snapshot | Client action |
| --- | --- | --- |
| `/curriculum/subjects` | `subjects` | Select the returned entry with code `english`. |
| `/curriculum/subjects/{subject_id}/chapters` | `chapters` | Use the chapter UUID. Display Chapter 1 from order_no. |
| `/learn/chapters/{chapter_id}/concepts` | `chapter` | Render title_en and est_minutes in mapping order. |
| `/learn/concepts/{concept_id}` | `lesson` | Render summary_en, key_points, questions and options. |

Use the signed-in student's bearer session. Never send scope overrides. Discover UUIDs again after account changes. Clear lesson state on logout, access loss or account switch. No shared cache or persistent learner payloads.
A pending student cannot complete these calls. Do not change consent or activation on GET.

## Test matrix

- `noSubjects`, `noChapters`, `empty` and `emptyChildren` are separate empty states.
- `nullableChapter` and `nullableLesson` require numbered title fallbacks and nullable duration handling.
- `otherChapter` and `otherLesson` exercise a second placement. Keep the selected chapter context.
- `missingVideo` is the current draft's expected media state **if projected**. No draft is discoverable. The video in `lesson` is a fake metadata stub. Never contact the provider with it or count it as playback evidence.
- Use the `errors` map with the status table in API-01. Refresh once on expired authentication, then sign in if necessary. Show restricted access on 403, unavailable on 404 and retry on transient failures.
- Questions are read-only. No local answer inference, scoring, progress writes or Recall calls.

Acceptance on a real client remains pending publication and separate authorization. No credentials, private review files or student records are needed for fixture tests.
