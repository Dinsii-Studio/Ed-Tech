# Gameplay publication policy

D24-DEC-GAME-001 · 24 December 2026

Evaluate each module and the shared files it actually ships. Record version, creator, upstream origin, licence, commercial use, redistribution, attribution and an opaque evidence reference for code, content, branding, fonts, sounds, likenesses, designs and AI-assisted work. Keep grants, consent, identities and confidential records private. Git attribution and access to a public repository do not prove permission.

* GREEN requires documented rights across the complete dependency set. Run functional, accessibility, build and publication checks before proposing release.
* AMBER covers missing or inconclusive evidence. Isolate locally and replace or verify the material.
* RED covers established incompatibility or unauthorized use. Exclude the material and reassess a clean implementation separately.

Start each candidate from a reviewed baseline. Apply only cleared changes. Check every outgoing commit, file, notice and workflow for restricted material, personal data, secrets and deployment triggers. Preserve source checkpoints privately. Keep QA hashes and permission gates in force. Never merge a quarantine branch as a shortcut. Submit cleared changes independently for D1 review. Production release requires separate authority.
