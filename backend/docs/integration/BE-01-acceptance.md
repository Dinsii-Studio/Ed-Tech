# BE-01 acceptance matrix

D1 and D2 approved API-01 v2. The HTTP suite uses local signed tokens and
synthetic identities on disposable PostgreSQL. It does not establish live login.
See `tests/integration/test_learner_reads.py` and `learner_read_cases.py`.
The API contract and response fixtures are unchanged.

| Cases | Setup | Expected |
|---|---|---|
| Both x 10 reusable cases | anonymous, parent, editor, publisher, pending, draft, foreign, unknown, malformed, visible | 401, 403, 403, 403, 403, 404, 404, 404, 422, 200 |
| Invalid bearer | malformed, expired and wrong audience | 401, no reflected token |
| Identity | suspended, no own student, ambiguous membership | deny, no staff fallback |
| Scope | move chapter alone to a different published board or grade in a fresh world | 404 for list and for lesson without any eligible mapping |
| Tenant | map k_orgb to ch_orgb in fresh world, plus foreign-only mapping of a global concept | 404 from A, positive control with active B, no hidden IDs in list |
| Visibility | independently hide board, grade, subject, chapter or last available mapping | missing and hidden indistinguishable, no stale detail after archive |
| Mixed links | k_pub has published and draft links | resolve order from eligible mapping only |
| Empty | visible chapter without published children | 200, empty concepts |
| Ordering | ch_pub links include draft at 2 | k_pub then k_pub2 at 1 and 3, same order on repeat |
| Detail | seed visible lesson via world helper, shuffle child insertion order | order by order_no then stable ID, published children only |
| Disclosure | inject explanation, correct flags, internal fields at each level | projection assertion rejects them, no answer fields in errors |
| Nulls | null title, summary, video or duration | nullable fields retained, no fabricated metadata |
| Invalid paths | missing segment vs malformed UUID | router 404 vs 422 |
| Outage | unavailable dependency after valid authentication | 503, no connection details |

## Consent lifecycle on migration 008

| Check | Required result |
|---|---|
| Same bearer after withdrawal | 200 before and 403 after commit on both learner reads, subjects, chapters and reference. Unrelated eligible student retains access. |
| Earlier grant, overlapping transactions | Activation denied until a later qualifying grant for the withdrawn kind. |
| Queued writers | Evaluate eligibility in student-row serialization order. An explicit activation waiting behind a committed renewal can succeed. |
| Renewal only | Student stays pending until explicit activation. Another kind cannot substitute. |
| History | Preserve the grant position and evidence on withdrawal. Runtime roles cannot edit the assigned order. |
| Rollback | Consent history and student status revert together. |
| Stale snapshot | Retry the complete transaction after serialization failure. |
| Upgrade from 007 | Unknown relative order cannot prove renewal. Demote inconsistent active rows. Preserve suspended and deleted status. |
| Downgrade | No automatic reactivation. Ordering metadata and enforcement are removed. |

Use fresh databases for writes. Run `test_consent_ordering.py` and
`test_consent_revocation.py` alongside the HTTP suite. The tenant test adds a
real mapping to the foreign synthetic concept and verifies an authorized control.
