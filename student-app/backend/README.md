# Dinsii Backend Foundation

Supabase Edge Function entry points and shared backend utilities belong under
`supabase/functions/`. Backend tests are kept in `backend/tests/`.

The current health function and utilities do not connect to Supabase or assume a
database schema. Authorization helpers accept only trusted actors resolved by a
verified authentication/authorization layer; never pass client-supplied roles.
Authentication, student-onboarding, and parent-access Edge Function entry points
validate provisional request shapes, then return `API_CONTRACT_PENDING` (501). They
do not authenticate users or persist account, consent, onboarding, or link data.
Product handlers must remain unconnected until the database owner approves the API
contracts and identity/authorization model.
