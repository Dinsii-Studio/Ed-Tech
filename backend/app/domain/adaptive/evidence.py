from collections.abc import Iterable

from .models import Action, Activity, Estimate, Evidence, Policy

Row = tuple[Activity, Evidence]


def normalize(events: Iterable[Evidence], catalog: dict[str, Activity]) -> list[Row]:
    unique: dict[str, Evidence] = {}
    for event in events:
        if unique.setdefault(event.id, event) != event:
            raise ValueError("conflicting evidence ID")
        if event.question not in catalog or catalog[event.question].kind != Action.PROBE:
            raise ValueError("unknown diagnostic question")
    if len({e.order for e in unique.values()}) != len(unique):
        raise ValueError("ambiguous evidence order")
    seen: set[tuple[str, str]] = set()
    rows = []
    for event in sorted(unique.values(), key=lambda e: e.order):
        key = catalog[event.question].independent_id
        if key not in seen:
            seen.add(key)
            rows.append((catalog[event.question], event))
    return rows


def patterns(rows: list[Row]) -> tuple[tuple[str, ...], tuple[str, ...]]:
    # Tags belong to the trusted synthetic catalogue, never to learner input.
    counts: dict[str, int] = {}
    for q, e in rows:
        if q.tag and e.outcome == "correct":
            counts.pop(q.tag, None)
        elif q.tag and e.outcome == "incorrect":
            counts[q.tag] = counts.get(q.tag, 0) + 1
    return (
        tuple(sorted(k for k, v in counts.items() if v == 1)),
        tuple(sorted(k for k, v in counts.items() if v >= 2)),
    )


def estimate(rows: list[Row], policy: Policy) -> Estimate:
    scored = [(q, e) for q, e in rows if e.outcome != "unsure"][-3:]
    wins = [q.tier for q, e in scored if e.outcome == "correct"]
    misses = [q.tier for q, e in scored if e.outcome == "incorrect"]
    state = "insufficient" if len(scored) < 2 else "developing"
    if len(wins) >= 2 and max(wins) >= policy.ready_tier and scored[-1][1].outcome == "correct":
        state = "ready"
    elif len(misses) >= 2 and min(misses) == 1:
        state = "reinforce"
    possible, repeated = patterns(scored)
    good = {q.tag for q, e in scored if q.tag and e.outcome == "correct"}
    bad = {q.tag for q, e in scored if q.tag and e.outcome == "incorrect"}
    mixed = tuple(sorted(good & bad))
    # Keep the counts but avoid assigning a gap solely from contradicted tags.
    if (
        state == "reinforce"
        and mixed
        and all(q.tag in mixed for q, e in scored if e.outcome == "incorrect")
    ):
        state = "developing"
    consistent = state in ("ready", "reinforce") and not (wins and misses)
    return Estimate(
        state,
        len(scored),
        len(wins),
        sum(e.outcome == "unsure" for _, e in rows),
        len(scored) >= 2,
        "moderate" if consistent else ("low" if rows else "none"),
        possible,
        repeated,
        mixed,
    )
