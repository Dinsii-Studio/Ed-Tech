# Isolated synthetic consent and activation

This internal workflow is for the fictional BE-05 learner only. It does not implement guardian onboarding or establish a production consent policy. Never use it with real people, a tunnel or a hosted project. Do not run unreviewed code against the persistent local Auth environment.

## Authority

The trusted local caller must authenticate the operator and take actor_id from the verified subject. Use a local Database configured for dinsii_api. Never pass client-provided roles or call from an untrusted request. As with BE-05, the caller owns synthetic provenance checks. Confirm the exact bound Auth identity, demo-school organization and synthetic student tuple before each action. The service checks the platform super_admin grant and synthetic tenant provenance. Recording and activation additionally require an active demo tenant, BE-05 binding, synthetic seed marker, active profile and sole matching student grant. No public route or new database privilege is involved.

## Explicit target approval

Run in a clean trusted process with DINSII_ENVIRONMENT, DINSII_DATABASE_URL_API and DINSII_SYNTHETIC_DEMO_ORG_ID explicitly set. Pin the organization UUID from the independently approved synthetic seed record. Never discover and approve it automatically from the candidate target. The API engine must match the validated process URL. Every transaction checks the current database, API role and synthetic organization creation audit. The trusted operator still verifies infrastructure ownership and excludes tunnels and restored copies of untrusted origin. An exact clone can contain the same audit history.

- Test requires a disposable dinsii_test_ database with a 12-digit lowercase hex suffix on 127.0.0.1, an explicit port and no Supabase URL, issuer or JWKS overrides.
- Development is restricted to the isolated postgres database on 127.0.0.1 port 58322 and DINSII_SUPABASE_URL=http://127.0.0.1:58321 with the matching Auth issuer and JWKS endpoint. No default environment, staging or production access is accepted.

## Operations

Use app.domain.consent.synthetic. Each call opens a separate request transaction and writes its own audit event. Do not chain recording and activation automatically.

1. Prepare the reviewed English artifact in synthetic-demonstration-consent-v1.md. Call publish_demo_document(database, actor_id=operator) once. Retain its returned document_id. The operator publishes only the pinned v1 body. Verify it through the existing current-documents read. Repeated publication is refused.
2. For a pending student, explicitly confirm the simulated guardian authorization. Call record_simulated_consent with database and keyword arguments actor_id, organization_id, student_id, document_id and evidence set to the exact literal simulated-guardian-authorization-v1. The operator is given_by and staff_verified records the simulation. No guardian identity, upload or free text is accepted. Retain the returned consent_id. Confirm access remains denied.
3. After a separate decision, call activate_demo_student with the same IDs and consent_id, omitting evidence. It requires the exact unwithdrawn simulation, the matching current v1 artifact and Migration 008 eligibility. Verify the scoped learner reads.
4. To withdraw, call withdraw_simulated_consent with the same IDs as activation. Withdrawal checks the exact BE-05 identity, tenant, recorded grant audit and original simulated evidence. It does not require a still-published document, unchanged document metadata, active profile or retained learner privileges. Migration 008 revokes access atomically and leaves suspended and deleted states intact. The original grant and withdrawal order remain in history. Do not reuse v1 for renewal, clear withdrawn_at or delete historical rows. Another version requires separate review.

On a refusal, inspect the committed state and audit history before retrying. The service does not mutate published content. The tracked document uses normalized UTF-8 text and a pinned SHA-256. A changed artifact blocks publication, recording and activation. Withdrawal does not depend on reading the file. Existing database grants remain unchanged, so this is application-level immutability for the internal workflow. Separate privileged SQL writers remain outside that boundary.

The disposable integration tests use synthetic content and local test tokens. Genuine Auth and browser acceptance require separate verification after review. Production requires decisions on required documents, legal text, guardian authority, verification methods, retention and renewal.
