# DINSII Family

Run `npm --prefix parent-app run serve` from the repository root with Python 3 and Node 20+. Open http://127.0.0.1:8194/?preview for fictional data on loopback. Sign-in is disabled by default.

Run `npm --prefix parent-app test` and `npm --prefix parent-app run build`. With Chrome and playwright-core available to Node, run `node parent-app/tests/browser.cjs` from the root. Screenshots go to the ignored evidence directory or FAMILY_EVIDENCE.

Configured sessions use a Supabase publishable key and HTTPS origins. Keep privileged keys out of static files. The app reads /api/v1/me and /api/v1/parents/children. Refresh rechecks server access. Sign out before switching accounts. The local display limit is 15 minutes or earlier token expiry. Hidden names are a display preference only.

Learning and game summaries are confined to preview. A link does not establish reporting consent. Keep live mode disabled pending approved origin, consent and identity validation.
