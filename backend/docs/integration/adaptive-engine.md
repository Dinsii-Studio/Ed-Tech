# Synthetic adaptive engine · local review only

Learners pursuing the same sentence skill may need different practice. This pure function routes one session by observed responses. It has no grade, identity, network, database, clock or random input. Nothing here establishes academic validity.

## Replay from backend

```sh
python -B -m pytest -q -p no:cacheprovider tests/unit/test_adaptive.py
python -B -m tests.unit.adaptive_cases
python -B -c "from tests.unit.adaptive_cases import inputs; from app.domain.adaptive import recommend; print(recommend(**inputs('B')))"
```

The adjacent adaptive-synthetic.json contains B with a reduced catalogue. Convert parent arrays to tuples, activity kinds to Action and records to Activity and Evidence. The test_example round trip illustrates reconstruction. Two target misses and two verb misses select EN.SYN.S01.reinforce.1 with GAP. All examples are synthetic and unapproved.

## Rules for synthetic-1.1

- models.py defines immutable inputs and output. Evidence refers to a diagnostic Activity for skill, difficulty and optional curated tag. Assign equivalent questions the same family per skill. Without family metadata the ID is the independence key. Pin the catalogue and graph with the policy configuration for replay.
- skill_graph.py checks even disconnected components, rejects unknown references, duplicate edges and cycles, then sorts each topological layer by ID. Only target ancestors matter. V (EN.SYN.S01, verb groups) and N (S02, noun modifiers) precede T (S03, complete subject and predicate). EN.WORD is disconnected. Tests add a shared transitive root.
- evidence.py collapses exact ID retries, rejects conflicting IDs and ambiguous order, sorts by order and uses the first response per skill and family. Missing data scores nothing. Unsure counts separately across the session. The score is a count of correct responses among the latest three distinct scored questions per skill. Fewer than two means insufficient. Two correct including tier 2+ (configurable to 3) and latest scored correct means ready. Two misses including tier 1 mean reinforce. Otherwise developing. Confidence is none for absent evidence, moderate for unmixed decisive scores and low otherwise. Sufficiency counts observations independently of agreement. These are heuristics, never probabilities.
- A mapped miss indicates a possible pattern. Two distinct mapped misses with the same tag in the scored window support targeted practice. Untagged misses carry no attribution. Only the first two noun probes in this fixture map to modifier. Educator review would be required before real use.
- policy.py prioritizes guided practice after two consecutive unsure responses. A ready target bypasses unknown prerequisites. Two or more scored observations including an error on any prerequisite trigger VERIFY_BASE transfer instead of ordinary advancement. Otherwise choose the first evidenced prerequisite gap, then probe an unresolved prerequisite if the target needs reinforcement without a repeated pattern. Repeated patterns select matching practice. Ready learners advance or transfer after tier 3 success. Inconclusive decisions use guided practice at eight distinct in-scope prompts or three scored observations for the selected skill. Otherwise probe one tier up after success or down after other outcomes, clamped to 1–3, starting at 1.
- engine.py restricts choices to supplied available IDs, excludes answered probes, then prefers unseen or least recently recommended activities, matching diagnostic tags, nearest tier, lower tier and lexical ID. Recent IDs are supplied oldest first. No match returns NO_ACTIVITY. The Decision separates original target from selected skill and includes that skill's summary, reason, explanation, version and policy.

## Evaluation

C/I/U mean correct, incorrect and unsure. Within each skill the fixture assigns tiers 1, 2, 3 in order. A–O are development cases and P–S additional edge cases, all authored against this policy. The runner prints expected and actual results. The fixed comparator starts each case at target diagnostic, followed by practice, advance and transfer, with shared invalid-input and empty-inventory guards. Agreement counts action and skill, including safe stops. Adaptive tests also require reason equality.

|Case|Input|Expected and observed adaptive reason|
|---|---|---|
|A|V CC, N CC, T CC|CHALLENGE|
|B|T II, V II|GAP|
|C|N II|PATTERN|
|D|Empty|CHECK|
|E|T IC|CHECK|
|F|T CCI|LIMIT|
|G|T C replayed verbatim|CHECK|
|H|Same ID, conflicting outcome|Reject conflict|
|I|B plus N II|GAP on V first|
|J|V U, T CC|CHALLENGE|
|K|No activities available|NO_ACTIVITY|
|L|V requires T|Reject cycle|
|M|A in reverse input order|CHALLENGE|
|N|T UU|UNSURE|
|O|T CCC|TRANSFER|
|P|T II|CHECK_BASE|
|Q|T II, V CC, N I|CHECK_TAG|
|R|T U|CHECK|
|S|T II, V CC, N CC|MODEL|

Adaptive 19/19, fixed 7/19 (D E G H K L R). B/I reinforcement 2/2 vs 0/2. N/R uncertainty 2/2 vs 1/2. H/K/L safety 3/3 each. Replaying unchanged inputs is deterministic. With the previous recommendation supplied, 15/16 actionable cases changed adaptive activity ID. E had only one unused question. Adding an alternative resolved the repeat. The fixed sequence changes action at step two in all 16, regardless of need. This comparison favors the authored rules and cannot predict educational benefit.

Windows 11 build 26300, Intel64 family 6 model 154, 12 logical CPUs, Python 3.13.2. Median of five batches of 200 complete calls, prebuilt B inputs with four events and 72 catalogue activities. Four nodes took 57.9 microseconds per call and 504 nodes including a 500-node chain took 2.79 milliseconds. No service latency guarantee. For V nodes, E edges, H events, A activities and R recent IDs, time is O(V log V + E + H log H + A + R), space O(V + E + H + A + R).

A future service must authorize learner and content scope, supply independently scored evidence and a safe inventory, and recheck access at delivery. This JSON is not a wire contract. API-01 v2 is unchanged. API-02 RC1 awaits transfer and reconciliation. No long-term retention model, real scoring, class placement or automatic access grant.


## C.7.2C-R independent synthetic review

Readiness is reversible practice eligibility, never lasting mastery. A later scored miss can revoke it. The latest three scored families determine the estimate. Same-question retries and older scores are intentionally outside that window. A tagged success resets that tag's error count. When all misses supporting a gap have contradictory same-tag successes, retain developing status and mixed_tags instead of immediately assigning reinforcement. An untagged success alone does not clear the pattern. The related field keeps prerequisite estimates with errors visible internally. These routing choices were approved for synthetic review only.

Recent IDs describe earlier suggestions. Pass pending separately for a presented unanswered question. AWAIT_RESPONSE preserves its ID without incrementing the budget. A withdrawn pending item gives PENDING_UNAVAILABLE. Answered or incompatible pending questions are rejected. Clear pending on submission. No suitable inventory yields no activity. Do not expose internal tags to learners.

The frozen tests/unit/test_adaptive_review.py lists each input and expectation. E denotes engineering, P provisional routing and A academic judgment. T, V and N are target, verb and noun. R is a shared root. X marks mapped noun questions. Numbers are tiers. Run python -B -m tests.unit.test_adaptive_review for observed actions.

First run 21/32. A02 and A03 advanced instead of verifying transfer. A19 and E20 persisted with targeted practice instead of returning to the target diagnostic. E13, E31 and E32 lacked family support. E24, E25, E27 and E29 lacked pending support. After engineering fixes 28/32 passed. After the approved routing refinements 32/32 passed with unchanged definitions.

The additional fixed comparator follows verb, noun and target probes, target practice, advance and transfer indexed by distinct response count. It uses the same catalogue and validation but ignores correctness. Agreement was 4/19 (E F H L). The original comparator restarts each case at step zero. Neither simulates an actual longitudinal lesson sequence. Reject and unavailable outcomes also count, and the rubric reflects adaptive policy choices. No inference about learning gains follows.

## Future diagnostic boundary

An authenticated backend should initialize a scoped session with pinned catalogue and policy versions, present one eligible question without keys, and accept only its reference, an answer or explicit unsure, and an idempotency key. The server owns ordering, correctness, difficulty, tags, evidence, budget and completion. Recheck entitlement and pending state before each transition. Return waiting, next question, guided completion or unavailable with approved learner-facing explanations. No endpoints are included here.
