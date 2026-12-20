# API-01 v2 changes

Baseline `cd0900ab3d30180f840d3cda14eca042506f94a2`. D1/D2 approved API-01 v2.

- Added the existing subject-to-chapter discovery flow, empty responses and ID linkage.
- Matched the FastAPI JSON envelope and explicit nullable details. Split credential,
  consent, role, profile, resource, validation and dependency failures. The numeric
  fixture keys remain example names. Use error.code to distinguish variants.
- Restricted reads to the active linked student and scoped published mappings.
  Documented the activation boundary and guardian-only consent visibility.
- Defined chapter-relative list positions and a deterministic eligible mapping
  for detail. Added a second chapter and both detail outcomes.
- Added nullable fields, missing or hidden video and empty child collections.
  Existing CMS publication rules remain mandatory. No live video is supplied.
- Preserved the synthetic examples in `read-fixtures.json`.

## C.4.1 local review changes

Migration 008 serializes consent changes on the student row and assigns a
per-student event number under that lock. A valid renewal must follow every
withdrawal of the same kind. Dates check document effectiveness, not relative
event order. New grants retain their original position after withdrawal.
The API role gains no consent privileges. Existing activation checks, tenant
filters and publication rules remain in effect.

The amendment is for fresh disposable databases or upgrades from 007.
An earlier installation stamped 008 will not rerun the revision automatically.
Existing records share order zero and have unknown grant positions. Legacy
withdrawals need fresh qualifying evidence before activation. Reverting to 007
drops both ordering columns and enforcement, retains the consent records and
timestamps, and never undoes status repairs. Reapplying treats retained records
as legacy. Do not use downgrade as a production upgrade strategy.

Scope remains synthetic. Required document kinds, guardian verification and
production renewal policy require separate approval. No hosted rollout.
