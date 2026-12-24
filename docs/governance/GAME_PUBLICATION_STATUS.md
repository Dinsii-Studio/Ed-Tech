# Game publication status and D1 handover

[Founder review assignments and verification](Founder-Review.md) cover all 29 games. Publication remains on hold.

## Register scope

The register contains 305 historical entries, four PR #44 entries and three additional main versions of shared catalogue and routing files. Of 312 records, 311 have both permissions pending and one remains conditional. Count each path with its source snapshot. No game has gained clearance.

For 49 historical text files, the register now uses SHA-256 of the stored Git blob bytes instead of a Windows checkout with CRLF expansion. The original values remain in fc6c75e. LFS records identify object IDs only. No binary payload, QA approval hash or licensing decision changed.

The [review guide](Founder-Review.md) explains offline verification. The five additional routes are metadata only. Keep the original portraits excluded. History cleanup requires separate coordination and has not been performed.

## Decision snapshot

29 gameplay modules are AMBER. None is GREEN or confirmed RED. The 25 standalone directories comprise 18 introduced at 418788f, two at e8b9d36 and five at a0fef27. Addition, Memory Sequence, Adaptive Training and Schulte Table have dedicated wrappers. Count a repeated catalogue card once. Exclude the Mindfulness player, six Pranayama routes, Habits, Neurobic and unlinked placeholders from the game total. The ownership table includes Mindfulness for adjacent media review.

Main baseline 62a515d6f7059994c9f233f45f390e61c6c9575d lacks the latest five. Inventory baseline f56ec14f8fe67a40d28477ad3b7e00cbd723ed00 already contains restricted material. D1 should review existing public exposure promptly, including portrait consent and any takedown obligations. No remote cleanup or history rewrite was performed.

The asset register covers game files, embedded base64 objects, atlas panels and URL references. Inline artwork, procedural effects, emoji, animation and branding inherit the containing file's hold. References include documentation links. The register does not establish provenance for upstream code, shell dependencies or transitive packages. Recheck release bytes against notices. Never ship the baseline wholesale.

## Local remediation

Local checkpoint 21cb2a2 with line endings normalized at 3ff6996 stays outside the outgoing history. Replacements were authored with Codex during D24 using geometric primitives and text. No external files were supplied for them. Review generated code, names, design and accessibility before accepting them.

* Picture Memory had 51 keyed WebP objects with valid RIFF lengths and 49 distinct hashes. Slots 32 and 33 match, as do 35 and 36. No source grant or subject-consent record was established for any slot. All now use numbered SVG robots. Revalidate difficulty and screen reader behaviour.
* Jigsaw uses three generated landscape panels. Find the New Emoji uses visual status feedback in place of five audio clips. Review the loss of audible feedback.
* The branded falling-block title, logo, rotation and line-clearing presentation were excluded together. Lantern Orbit uses seven circular switches and neighbour toggling. It is an AMBER replacement for one slot. Cube Challenge remains held for code and coloured-cube design review.
* QA file identity and the publishing gate both fail on the local preview. Do not update approval hashes until independent QA accepts the changed builds. Four original restricted directories remain. Preserve historical records for the removed one.

## Integration contract

Use the ownership table's module column under #/student/cognitive/ and its card column for display. In the local preview substitute lantern-orbit for tetris. Keep the guarded student route, sandboxed frame and host exit controls. Require D1 authentication, authorization and consent before creating sessions. Never pass credentials into a standalone frame.

Addition already calls /api/cognitive-games/addition. POST /students/{id}/attempts, GET /attempts/{id}/question, POST /attempts/{id}/answer with question_number and answer, GET /attempts/{id}/results and POST /attempts/{id}/finalize. Score is the server sum of question results. Recover an expired attempt by starting again. Confirm compatibility with the canonical backend before rollout.

Memory Sequence scores the longest fully reproduced pattern. The separate local memory-preview adapter checks session ID and increasing revision. Trivia preview uses a synthetic bank. Neither preview establishes production readiness.

For the remaining standalone games propose ready → active → paused or completed, with abandoned and expired terminal states. The authenticated host should submit versioned actions containing session_id, expected_revision, action_id and validated input. Persist owner, consent decision reference, game ID and version, initial seed or challenge, revision, ordered actions, timestamps and one immutable server result. Deduplicate action IDs transactionally. Reload authoritative state on timeout or conflict. Resume only active or paused sessions. Return the stored result on repeated completion. Never ingest local best scores or sample history.

Proposed result fields are session_id, game_code, game_version, revision, status, metric, value and duration_ms. Picture Memory counts correctly positioned robots over target count. Lantern Orbit ends at seven lit switches and reports moves, lower is better. D1 should approve replay rules and per-game metrics before enabling other writes. Until then use practice only with no backend credit. No new API or database changes are included.

## Regression evidence

Clean main student suite passed 376 frontend and 10 backend tests. Local preview passed 371 of 373 existing frontend tests, all 10 backend tests and two added checks covering 51 distinct robot URLs, media removal and all 127 solvable starts. Four modified game scripts passed Node syntax checks. No separate lint or build scripts are defined in student-app/package.json. Visual, assistive technology, end-to-end persistence and release acceptance remain open.
