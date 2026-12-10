# Dinsii Documentation

- `api/contracts.md` defines the transport envelope, provisional authentication/
  onboarding contracts, and the read-only learning-content API contract.
- `architecture/` and `development/` are reserved for later implementation decisions.
- `database/` is intentionally schema-free; the Supabase database is owned separately.
- The student app's sample content and read-only mock responses do not define or
  imply database tables. The content Edge Function validates requests and reports
  `API_CONTRACT_PENDING` until the database owner approves integration.

The CMS is a separate application and is not documented or implemented in this repo.
