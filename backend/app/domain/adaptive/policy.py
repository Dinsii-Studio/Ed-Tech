from .evidence import Row
from .models import Action, Estimate, Policy


def choose(
    target: str,
    parents: tuple[str, ...],
    states: dict[str, Estimate],
    rows: list[Row],
    policy: Policy,
) -> tuple[str, Action, str, str, int, str | None]:
    """Choose the teaching goal before considering inventory."""
    current = states[target]
    skill = target
    if current.state != "ready":
        gaps = [s for s in parents if states[s].state == "reinforce" or states[s].repeated]
        if gaps:
            skill = gaps[0]
        elif current.state == "reinforce" and not current.repeated:
            skill = next((s for s in parents if states[s].state != "ready"), target)
    state = states[skill]
    relevant = [(q, e) for q, e in rows if q.skill == skill]
    if len(rows) >= 2 and all(e.outcome == "unsure" for _, e in rows[-2:]):
        last = rows[-1][0].skill
        return (
            last,
            Action.PRACTICE,
            "UNSURE",
            "Try a guided example after two unsure responses.",
            1,
            None,
        )
    if current.state == "ready" and any(
        states[s].scored > states[s].correct and states[s].sufficient for s in parents
    ):
        return (
            target,
            Action.TRANSFER,
            "VERIFY_BASE",
            "Try a new example that uses the supporting skills together.",
            3,
            None,
        )
    if state.repeated:
        tag = state.repeated[0]
        return (
            skill,
            Action.TARGET,
            "PATTERN",
            f"Let’s practise {tag} with a new example.",
            1,
            tag,
        )
    if state.state == "reinforce":
        if skill != target:
            return (
                skill,
                Action.REINFORCE,
                "GAP",
                "Let’s review this supporting skill together.",
                1,
                None,
            )
        return skill, Action.PRACTICE, "MODEL", "Let’s work through an example together.", 1, None
    if state.state == "ready":
        if any(
            q.tier == 3 and e.outcome == "correct"
            for q, e in [(a, b) for a, b in relevant if b.outcome != "unsure"][-3:]
        ):
            return skill, Action.TRANSFER, "TRANSFER", "Apply the skill in a new context.", 3, None
        return skill, Action.ADVANCE, "CHALLENGE", "Two successes justify harder practice.", 3, None
    if len(rows) >= policy.limit or state.scored >= 3:
        return (
            skill,
            Action.PRACTICE,
            "LIMIT",
            "Use guided practice instead of further testing.",
            1,
            None,
        )
    tier = 1
    if relevant:
        q, e = relevant[-1]
        tier = min(3, max(1, q.tier + (1 if e.outcome == "correct" else -1)))
    if state.possible:
        return (
            skill,
            Action.PROBE,
            "CHECK_TAG",
            "Try another example to check this idea.",
            tier,
            state.possible[0],
        )
    if skill != target:
        return (
            skill,
            Action.PROBE,
            "CHECK_BASE",
            "Check this prerequisite before returning.",
            tier,
            None,
        )
    return skill, Action.PROBE, "CHECK", "Try a question on your own.", tier, None
