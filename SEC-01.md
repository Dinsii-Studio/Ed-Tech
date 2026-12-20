# SEC-01 - Browser profile prevention

Local checks are optional. This repository does not install a pre-push hook.
Run the following command from the repository root before pushing.

```sh
python -B .github/scripts/check_profiles.py --history
```

CI checks branch pushes and pull requests after upload. Without --history the
script checks the Git index only. With it, the script also checks filenames
in commits reachable from HEAD. Use a full checkout for complete coverage.
Keep browser automation state outside the repository.

## Private response checklist

Use only dates, ticket IDs, roles and redacted outcomes in the incident record.
Do not open or distribute profile data. A clean branch tip cannot prove containment.

- [ ] D2 stops browser automation inside the repository. Use a disposable profile outside Git.
- [ ] Account owner inventories potentially signed-in services from account dashboards,
      invalidates sessions and revokes affected grants, rotates exposed credentials,
      checks recovery methods, MFA and account activity, then confirms completion to D1.
- [ ] D1 reviews repository, hosting and identity-provider access events and checks for
      additional copies in forks, clones, PR refs, CI artifacts and caches by metadata only.
      Escalate suspicious activity and preserve redacted timestamps.
- [ ] D1 obtains permission to contact GitHub and records its determination and remediation.
      Obtain separate approval for any history or reference changes.
- [ ] D1 confirms both owner containment and residual exposure disposition before closure.
