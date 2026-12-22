"""Only synthetic adaptive data."""

import json
import subprocess
import sys
from copy import deepcopy
from dataclasses import asdict

import pytest

from app.domain.adaptive import recommend
from app.domain.adaptive.models import Action, Activity, Evidence, Policy
from app.domain.adaptive.skill_graph import prerequisites
from tests.unit.adaptive_cases import (
    BANK,
    CASES,
    GRAPH,
    N,
    T,
    V,
    event,
    example,
    fixed,
    history,
    inputs,
)


@pytest.mark.parametrize("case", CASES)
def test_scenario(case):
    _, action, skill, reason = CASES[case]
    args = inputs(case)
    original = deepcopy(args)
    if action == "reject":
        with pytest.raises(ValueError, match=reason):
            recommend(**args)
        return
    d = recommend(**args)
    assert (d.action, d.skill, d.reason) == (action, skill, reason)
    assert d.target == T and d.version and d.explanation
    assert d == recommend(**args) and args == original
    assert d == recommend(**{**args, "catalog": BANK[::-1], "events": args["events"][::-1]})
    assert (d.activity is None) == (action == "unavailable")


def test_static():
    assert [k for k, (_, a, s, _) in CASES.items() if fixed(k) == (a, s)] == list("DEGHKLR")
    assert fixed("B", 1) == ("practice", T)


@pytest.mark.parametrize(
    "graph", [{}, {T: (V,)}, {V: (), T: (V, V)}, {T: (T,)}, {T: (), V: (N,), N: (V,)}, {T: "bad"}]
)
def test_invalid_graph(graph):
    with pytest.raises(ValueError):
        prerequisites(graph, T)


def test_transitive():
    graph = {**GRAPH, V: ("root",), N: ("root",), "root": ()}
    assert prerequisites(graph, T) == ("root", V, N)
    assert prerequisites(graph, "EN.WORD") == ()
    with pytest.raises(ValueError):
        prerequisites(graph, "missing")
    bank = BANK + (
        Activity("r", "root", Action.REINFORCE),
        Activity("a", "root", Action.PROBE),
        Activity("b", "root", Action.PROBE),
    )
    rows = (Evidence("a", "a", 0, "incorrect"), Evidence("b", "b", 1, "incorrect"))
    assert recommend(graph, T, bank, rows).activity == "r"


@pytest.mark.parametrize(
    "factory",
    [
        lambda: Policy(limit=1),
        lambda: Policy(ready_tier=4),
        lambda: Activity("", T, Action.PROBE),
        lambda: Activity("a", T, Action.PROBE, True),
        lambda: Evidence("x", "y", -1, "correct"),
        lambda: Evidence("x", "y", 0, "bad"),
        lambda: Activity("a", T, Action.TARGET),
    ],
)
def test_invalid_model(factory):
    with pytest.raises(ValueError):
        factory()


def test_bad_inventory():
    for bank in (BANK + BANK, BANK + (Activity("z", "?", Action.PROBE),)):
        with pytest.raises(ValueError):
            recommend(GRAPH, T, bank, ())
    with pytest.raises(ValueError):
        recommend(GRAPH, T, (), history((T, "C")))
    with pytest.raises(ValueError):
        recommend(GRAPH, T, BANK, (event(T, 1, "correct", 0), event(V, 1, "correct", 0)))


def test_thresholds():
    assert recommend(**inputs("D")).summary.confidence == "none"
    assert recommend(**inputs("N")).summary.scored == 0
    assert recommend(**inputs("N")).summary.unsure == 2
    assert recommend(**inputs("G")).summary.correct == 1
    assert not recommend(**inputs("G")).summary.sufficient
    assert recommend(**inputs("E")).summary.state == "developing"
    assert recommend(**inputs("C")).summary.repeated == ("modifier",)
    assert recommend(**inputs("Q")).summary.possible == ("modifier",)
    assert recommend(**inputs("B")).summary.repeated == ()
    assert recommend(**inputs("F")).summary.confidence == "low"
    assert recommend(**inputs("A"), policy=Policy(ready_tier=3)).action == "diagnostic"
    assert recommend(**inputs("E"), policy=Policy(limit=2)).reason == "LIMIT"


def test_first_attempt_and_ties():
    rows = (event(T, 1, "correct", 0), event(T, 1, "correct", 1))
    d = recommend(GRAPH, T, BANK, rows)
    assert d.summary.scored == 1 and d.activity == f"{T}.diagnostic.2"
    for case in "ABCDFGIJMNOPQRS":
        args = inputs(case)
        a = recommend(**args)
        assert recommend(**args, recent=(a.activity,)).activity != a.activity
    extra = Activity("AAA", T, Action.PROBE)
    assert recommend(GRAPH, T, BANK + (extra,), ()).activity == "AAA"


def test_example():
    data = json.loads(example())
    args = data["input"]
    args["catalog"] = [Activity(**{**x, "kind": Action(x["kind"])}) for x in args["catalog"]]
    args["graph"] = {s: tuple(p) for s, p in args["graph"].items()}
    args["events"] = [Evidence(**e) for e in args["events"]]
    assert json.loads(json.dumps(asdict(recommend(**args)))) == data["output"]


def test_no_infrastructure():
    subprocess.run(
        [
            sys.executable,
            "-B",
            "-S",
            "-c",
            "from app.domain.adaptive import recommend; assert callable(recommend)",
        ],
        check=True,
    )


def test_only_one_option_and_alternative():
    args = inputs("E")
    last = f"{T}.diagnostic.3"
    assert recommend(**args, recent=(last,)).activity == last
    args["catalog"] = BANK + (Activity("extra", T, Action.PROBE, 3),)
    assert recommend(**args, recent=(last,)).activity == "extra"


def test_repeat_comparison():
    eligible = [k for k in CASES if k not in "HKL"]
    assert len(eligible) == 16
    for key in eligible:
        assert fixed(key) == ("diagnostic", T)
        assert fixed(key, 1) == ("practice", T)
        d = recommend(**inputs(key))
        assert d == recommend(**inputs(key))
        again = recommend(**inputs(key), recent=(d.activity,))
        assert (again.activity == d.activity) == (key == "E")


def test_skipped_skills_and_session_limit():
    other = history(("EN.WORD", "UU"))
    assert recommend(GRAPH, T, BANK, other) == recommend(GRAPH, T, BANK, ())
    rows = history((T, "IIU"), (V, "CCU"), (N, "CU"))
    assert recommend(GRAPH, T, BANK, rows).reason == "LIMIT"


def test_mixed_success_and_recovery():
    d = recommend(GRAPH, T, BANK, history((T, "CIC")))
    assert d.summary.confidence == "low" and d.action == "transfer"
    d = recommend(GRAPH, T, BANK, history((T, "CI")))
    assert d.reason == "CHECK" and d.summary.state == "developing"


def test_distinct_easy_successes():
    bank = BANK + (Activity("easy", T, Action.PROBE),)
    rows = (event(T, 1, "correct", 0), Evidence("new", "easy", 1, "correct"))
    d = recommend(GRAPH, T, bank, rows)
    assert d.summary.state == "developing" and d.activity == f"{T}.diagnostic.2"


def test_equivalent_questions_are_consumed_once():
    twins = tuple(Activity(i, T, Action.PROBE, 2, family="pair") for i in ("a", "b"))
    rows = (Evidence("1", "a", 1, "correct"), Evidence("2", "b", 2, "correct"))
    d = recommend(GRAPH, T, twins, rows)
    assert d.summary.correct == 1 and d.activity is None
    with pytest.raises(ValueError):
        recommend(GRAPH, T, twins, rows[:1], pending="b")


def test_wait_is_idempotent():
    args = inputs("E")
    question = recommend(**args).activity
    waiting = recommend(**args, pending=question)
    assert waiting.action == Action.WAIT and waiting.activity == question
    assert waiting == recommend(**args, pending=question, recent=(question,))
    assert waiting.summary == recommend(**args).summary
    with pytest.raises(ValueError):
        recommend(**inputs("A"), pending=question)


def test_mapped_counterevidence():
    from app.domain.adaptive.evidence import estimate, normalize

    bank = {str(i): Activity(str(i), N, Action.PROBE, 1, "modifier") for i in range(3)}
    rows = [
        Evidence(str(i), str(i), i, r) for i, r in enumerate(("incorrect", "incorrect", "correct"))
    ]
    state = estimate(normalize(rows, bank), Policy())
    assert not state.repeated and not state.possible
    assert state.scored == 3 and state.correct == 1 and state.confidence == "low"


def test_scalar_activity_list_rejected():
    with pytest.raises(ValueError):
        recommend(GRAPH, T, BANK, (), available="")


def test_conflict_visible_and_unknown_optional():
    ready = history((T, "CC"))
    assert recommend(GRAPH, T, BANK, ready).reason == "CHALLENGE"
    for pattern in ("II", "IC", "CI"):
        d = recommend(GRAPH, T, BANK, history((V, pattern), (T, "CC")))
        assert d.reason == "VERIFY_BASE" and d.action == Action.TRANSFER
        assert d.related[0][0] == V and d.related[0][1].scored == 2
        assert (
            recommend(GRAPH, T, BANK, history((V, pattern), (T, "CC")), available=()).action
            == Action.NONE
        )


def test_mixed_tag_visible_on_target_check():
    bank = BANK + (Activity("correction", N, Action.PROBE, 2, "modifier"),)
    rows = history((N, "II")) + (Evidence("success", "correction", 2, "correct"),)
    d = recommend(GRAPH, T, bank, rows)
    assert d.skill == T and d.reason == "CHECK"
    assert d.related[0][1].mixed_tags == ("modifier",)
    assert not d.related[0][1].repeated
