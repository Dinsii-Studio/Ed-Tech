# BE-05 | Local synthetic binding

Use `app.domain.identity.student_provisioning.bind_demo_student` only from a trusted
local operator process. There is no registration endpoint. The operator must
authenticate the platform administrator and approve the exact synthetic Auth UUID,
student UUID and demo organization UUID together. Pass those UUIDs as
`actor_id`, `approved_auth_id`, `student_id` and `organization_id` with a local
`Database`. Never pass a password, bearer token or API key to the binding service.
The service checks a loopback database host. Use only an isolated local cluster,
never a tunnel or a hosted database.

## Authority and transaction

The existing request context supplies the administrator profile and grants.
The service requires an active super-admin, enters the transaction-local system
role, checks platform membership and the active demo institute, and locks the
target student. The existing anchor helper temporarily sets the identity context
for the approved user and restores the operator before binding. The anchor's
foreign key proves that an Auth identity exists. It cannot establish account
ownership, synthetic provenance or login suitability. Those are operator checks.
As with staff provisioning, the database connection and its ability to set the
request context are trusted. Never expose them to an untrusted caller.

Migration 009 runs as dinsii_migrator. Its invoker trigger has a pinned search
path and schema-qualified table references. The system role receives column
UPDATE on students.user_id only behind the mandatory trigger. No table-wide UPDATE,
new API grant, elevated function or RLS exemption is added. The trigger rechecks
the actor, selected tenant and synthetic seed markers. It only accepts an
unlinked pending row and a fresh profile. Existing user-role assignments cannot
be adopted. Profile, tenant student role, identity binding and a student.bind
audit record commit together. The record contains actor, organization, student,
identity, pending status and request ID. The operation never grants consent or
activates a learner. Migration 008 still requires a separate eligible activation.

## Why an invoker trigger

The binding rules must apply to every UPDATE that names students.user_id,
including writes outside the service. A BEFORE trigger can reject the change
and commit profile, membership and audit writes in the same transaction.
The system role already has the permissions needed for those writes. Invoker
rights keep its grants and forced RLS in effect without lending the caller
the migration owner's privileges. Upgrade installs the guard before granting
column UPDATE. Direct execution of the trigger function is revoked from
PUBLIC and both runtime roles. The trigger does not govern separate writers
to user_roles. Each provisioning service must enforce compatible roles even
when another transaction creates the profile concurrently.

## Staff and student role integrity

Staff provisioning checks active platform authority, locks existing profiles
and refuses either a student membership or a linked student, across tenants.
For a new identity the unique profile insert must return the requested UUID.
If another writer created it, the transaction aborts before assigning staff
membership. Retry only after reviewing the identity. A normal retry starts
with a new eligibility check. Migration 009 requires a fresh profile for a
student link and rolls back on any profile conflict. The two services share
the existing profile key without extending database privileges.

The integration suite coordinates both commit orders using separate local
transactions. It verifies one role, the correct tenant, unchanged pending
consent and a single successful provisioning audit. Other direct database
writers remain trusted and outside this two-service guarantee.

## Recovery and rollback

Create the approved account separately before calling the service. True means
a new link committed. False means the same link, active profile and sole matching
student membership already exist. Replays do not append another binding audit.
For a failed transaction or lost response, verify the approved tuple and retry
unchanged. An existing anchor alone is reusable. A different binding, an orphan
profile, incompatible membership or suspended identity needs manual review.
Never delete the Auth identity automatically. The local fixture creates only
test Auth rows and local signed tokens.

Downgrading to 008 first revokes the column grant, then removes the trigger and
function. Existing identities, links, consent and audit history remain. Downgrade
does not disable existing sessions or reverse an activation. This operation
covers linking existing synthetic seed rows only. It does not authorize hosted
use or change pre-existing student creation permissions.
