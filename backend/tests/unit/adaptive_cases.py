"""Synthetic engineering cases only. Run from backend with python -m tests.unit.adaptive_cases."""

import json
from dataclasses import asdict
from statistics import median
from timeit import repeat

from app.domain.adaptive import recommend
from app.domain.adaptive.models import Action, Activity, Evidence

V, N, T = "EN.SYN.S01", "EN.SYN.S02", "EN.SYN.S03"
GRAPH = {V: (), N: (), T: (V, N), "EN.WORD": ()}
BANK = tuple(
    Activity(
        f"{s}.{k.value}.{i}",
        s,
        k,
        i,
        "modifier" if k == Action.TARGET or (k == Action.PROBE and i <= 2 and s == N) else None,
    )
    for s in GRAPH
    for k in Action
    if k not in (Action.NONE, Action.WAIT)
    for i in (1, 2, 3)
)


def event(s, i, outcome, order):
    return Evidence(str(order), f"{s}.diagnostic.{i}", order, outcome)


def history(*parts):
    rows = []
    for s, letters in parts:
        for i, c in enumerate(letters, 1):
            rows.append(event(s, i, dict(C="correct", I="incorrect", U="unsure")[c], len(rows)))
    return tuple(rows)


# Expectations fixed independently of the selector. Each case starts a new baseline sequence.
one = history((T, "C"))
gap = history((T, "II"), (V, "II"))
strong = history((V, "CC"), (N, "CC"), (T, "CC"))
CASES = {
    "A": (strong, "advance", T, "CHALLENGE"),
    "B": (gap, "reinforce", V, "GAP"),
    "C": (history((N, "II")), "target_misconception", N, "PATTERN"),
    "D": ((), "diagnostic", T, "CHECK"),
    "E": (history((T, "IC")), "diagnostic", T, "CHECK"),
    "F": (history((T, "CCI")), "practice", T, "LIMIT"),
    "G": (one + one, "diagnostic", T, "CHECK"),
    "H": (one + (event(T, 1, "incorrect", 0),), "reject", T, "conflicting evidence ID"),
    "I": (gap + (event(N, 1, "incorrect", 4), event(N, 2, "incorrect", 5)), "reinforce", V, "GAP"),
    "J": (history((V, "U"), (T, "CC")), "advance", T, "CHALLENGE"),
    "K": ((), "unavailable", T, "NO_ACTIVITY"),
    "L": ((), "reject", T, "prerequisite cycle"),
    "M": (strong[::-1], "advance", T, "CHALLENGE"),
    "N": (history((T, "UU")), "practice", T, "UNSURE"),
    "O": (history((T, "CCC")), "transfer", T, "TRANSFER"),
    # Additional cases
    "P": (history((T, "II")), "diagnostic", V, "CHECK_BASE"),
    "Q": (history((T, "II"), (V, "CC"), (N, "I")), "diagnostic", N, "CHECK_TAG"),
    "R": (history((T, "U")), "diagnostic", T, "CHECK"),
    "S": (history((T, "II"), (V, "CC"), (N, "CC")), "practice", T, "MODEL"),
}


def inputs(case):
    graph = {**GRAPH, V: (T,)} if case == "L" else GRAPH
    return dict(
        graph=graph,
        target=T,
        catalog=BANK,
        events=CASES[case][0],
        available=() if case == "K" else None,
    )


def baseline(step):
    return ("diagnostic", "practice", "advance", "transfer")[min(step, 3)], T


def fixed(case, step=0):
    # Same input guards, but no evidence-driven routing.
    from app.domain.adaptive.evidence import normalize
    from app.domain.adaptive.skill_graph import prerequisites

    args = inputs(case)
    try:
        prerequisites(args["graph"], T)
        normalize(args["events"], {q.id: q for q in BANK})
    except ValueError:
        return "reject", T
    return baseline(step) if args["available"] is None else ("unavailable", T)


def prerequisite_first(case):
    """Fixed sequence indexed by distinct responses, ignoring success or failure."""
    from app.domain.adaptive.evidence import normalize
    from app.domain.adaptive.skill_graph import prerequisites

    args = inputs(case)
    try:
        prerequisites(args["graph"], T)
        rows = normalize(args["events"], {q.id: q for q in BANK})
    except ValueError:
        return "reject", T
    sequence = [
        ("diagnostic", V),
        ("diagnostic", N),
        ("diagnostic", T),
        ("practice", T),
        ("advance", T),
        ("transfer", T),
    ]
    kind, skill = sequence[min(len(rows), len(sequence) - 1)]
    used = {q.id for q, _ in rows}
    if any(
        q.kind == kind
        and q.skill == skill
        and q.id not in used
        and (args["available"] is None or q.id in args["available"])
        for q in BANK
    ):
        return kind, skill
    return "unavailable", skill


def evaluate():
    print("|Case|Expected|Adaptive|Fixed|Result|Explanation|")
    print("|---|---|---|---|---|---|")
    matched = fixed_matches = 0
    for case, (_, kind, skill, code) in CASES.items():
        try:
            d = recommend(**inputs(case))
            actual = (d.action.value, d.skill, d.reason)
            why = d.explanation
        except ValueError as exc:
            actual = ("reject", T, str(exc))
            why = str(exc)
        expected = (kind, skill, code)
        matched += actual[:2] == expected[:2]
        fixed_matches += fixed(case) == expected[:2]
        mark = "PASS" if actual == expected else "FAIL"
        print(f"|{case}|{kind} {skill}|{actual[0]} {actual[1]}|{fixed(case)[0]} {T}|{mark}|{why}|")

    matches = [k for k, (_, a, s, _) in CASES.items() if prerequisite_first(k) == (a, s)]
    print("Prerequisite-first", len(matches), matches)
    print(f"Adaptive {matched}/{len(CASES)}, fixed {fixed_matches}/{len(CASES)}")


def example():
    args = inputs("B")
    args["catalog"] = tuple(
        q
        for q in BANK
        if q.id in {e.question for e in gap}
        or (q.kind == Action.REINFORCE and q.skill == V and q.tier == 1)
    )
    return json.dumps(
        dict(
            label="Synthetic example only, no approved API",
            input={
                **args,
                "catalog": [asdict(q) for q in args["catalog"]],
                "events": [asdict(e) for e in args["events"]],
            },
            output=asdict(recommend(**args)),
        ),
        indent=2,
    )


if __name__ == "__main__":
    evaluate()
    large = {str(i): ((str(i - 1),) if i else ()) for i in range(500)}
    for size, args in [
        (4, inputs("B")),
        (504, {**inputs("B"), "graph": {**GRAPH, **large, T: (V, N, "499")}}),
    ]:
        samples = repeat(lambda: recommend(**args), number=200, repeat=5)
        print(size, median(samples) * 5000, "microseconds")
