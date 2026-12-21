"""Frozen synthetic review cases. E engineering, P provisional, A academic review."""

from dataclasses import replace

import pytest

from app.domain.adaptive import recommend
from app.domain.adaptive.models import Action, Activity, Evidence
from tests.unit.adaptive_cases import BANK, GRAPH, N, T, V

# Each token is skill, tier and outcome. X is a modifier-tagged noun probe.
CASES = [
    ("P01", "T2C T3C", "transfer T"),
    ("A02", "V1I V2I T1C T2C", "transfer T"),
    ("A03", "V1C V2I T1C T2C", "transfer T"),
    ("P04", "V2C V3C N2C N3C T1I T3I", "practice T"),
    ("P05", "N1I N2I V1I V3I T1I", "reinforce V"),
    ("E06", "R1I R2I T1I", "reinforce R"),
    ("E07", "V1I V3I", "unavailable V"),
    ("P08", "T1C T2C T3I", "practice T"),
    ("P09", "T1I T2I T1C T2C", "advance T"),
    ("A10", "T3C T2I T1C", "transfer T"),
    ("P11", "T2I T3C T2I", "practice T"),
    ("E12", "T1U T2U T3U", "practice T"),
    ("E13", "T2C T2C", "diagnostic T"),
    ("E14", "T2C T2C", "diagnostic T"),
    ("E15", "T2I T2C", "diagnostic T"),
    ("E16", "T1U T2C", "reject"),
    ("E17", "T1C T2U", "reject"),
    ("E18", "T1U T2C", "diagnostic T"),
    ("A19", "X1I X2I X2C", "diagnostic T"),
    ("E20", "X1I X2C X2I", "diagnostic T"),
    ("P21", "X1I X2I N3C", "target_misconception N"),
    ("E22", "T1U V1C N1C T2U V2U N2C V3C T3C", "practice T"),
    ("E23", "T1C", "unavailable T"),
    ("E24", "T1C", "waiting T"),
    ("E25", "T2I", "waiting T"),
    ("E26", "T1C", "diagnostic T"),
    ("E27", "T1C", "unavailable T"),
    ("E28", "T2C T3C", "unavailable T"),
    ("E29", "T1C", "reject"),
    ("E30", "T1C T2C", "advance T"),
    ("E31", "T2I T2I", "diagnostic T"),
    ("E32", "T1I T1I T1I", "diagnostic T"),
]


def challenge(key, text):
    skills = {"T": T, "N": N, "X": N, "V": V, "R": "root"}
    graph = GRAPH
    bank = list(BANK)
    rows = []
    options = {}
    if key == "E06":
        graph = {**GRAPH, V: ("root",), N: ("root",), "root": ()}
        bank.append(Activity("base", "root", Action.REINFORCE))
    for i, (s, t, o) in enumerate(text.split()):
        q = Activity(f"q{i}", skills[s], Action.PROBE, int(t), "modifier" if s == "X" else None)
        if key in ("E13", "E31", "E32"):
            q = replace(q, family="equivalent")
        bank.append(q)
        rows.append(Evidence(str(i), q.id, i, dict(C="correct", I="incorrect", U="unsure")[o]))
    if key == "E14":
        rows[1] = rows[0]
    if key == "E15":
        rows[1] = replace(rows[1], question="q0")
    if key == "E16":
        rows[1] = replace(rows[1], id="0")
    if key == "E17":
        rows[1] = replace(rows[1], order=0)
    if key == "E18":
        rows.reverse()
    if key == "E07":
        options["available"] = [q.id for q in bank if q.skill != V]
    if key == "E23":
        options["available"] = ["q0"]
    probe = f"{T}.diagnostic.2"
    if key in ("E24", "E25", "E27", "E29"):
        options["pending"] = "q0" if key == "E29" else probe
    if key == "E24":
        options["available"] = [probe]
    if key == "E26":
        options["recent"] = (probe,)
    if key in ("E27", "E28"):
        options["available"] = []
    d = recommend(graph, T, bank, rows, **options)
    return f"{d.action.value} " + {V: "V", N: "N", T: "T", "root": "R"}[d.skill]


@pytest.mark.parametrize("key,text,expected", CASES)
def test_challenge(key, text, expected):
    if expected == "reject":
        with pytest.raises(ValueError):
            challenge(key, text)
    else:
        assert challenge(key, text) == expected


if __name__ == "__main__":
    for key, text, expected in CASES:
        try:
            result = challenge(key, text)
        except ValueError:
            result = "reject"
        except TypeError as exc:
            result = f"unsupported {exc}"
        print(key, expected, result, "PASS" if expected == result else "FAIL")
