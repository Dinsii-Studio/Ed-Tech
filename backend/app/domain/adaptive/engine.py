from collections.abc import Iterable, Mapping

from .evidence import Row, estimate, normalize
from .models import Action, Activity, Decision, Evidence, Policy
from .policy import choose
from .skill_graph import prerequisites


def recommend(
    graph: Mapping[str, tuple[str, ...]],
    target: str,
    catalog: Iterable[Activity],
    events: Iterable[Evidence],
    *,
    policy: Policy = Policy(),
    available: Iterable[str] | None = None,
    recent: tuple[str, ...] = (),
    pending: str | None = None,
) -> Decision:
    """One synthetic diagnostic session. Recent activity IDs are oldest first."""
    if isinstance(available, str) or not isinstance(recent, tuple):
        raise ValueError("expected collections of activity identifiers")
    parents = prerequisites(graph, target)
    items: dict[str, Activity] = {}
    for item in catalog:
        if item.skill not in graph or item.id in items:
            raise ValueError("unknown skill or duplicate activity")
        items[item.id] = item
    allowed = set(items if available is None else available)
    if not allowed.issubset(items) or not set(recent).issubset(items):
        raise ValueError("unknown activity")
    scope = {target, *parents}
    rows = [r for r in normalize(events, items) if r[0].skill in scope]
    groups: dict[str, list[Row]] = {s: [] for s in (*parents, target)}
    for row in rows:
        groups[row[0].skill].append(row)
    states = {s: estimate(group, policy) for s, group in groups.items()}
    related = tuple((s, states[s]) for s in parents if states[s].scored > states[s].correct)
    skill, action, code, message, tier, tag = choose(target, parents, states, rows, policy)
    answered = {q.independent_id for q, _ in rows}
    used = {q.id for q in items.values() if q.kind == Action.PROBE and q.independent_id in answered}
    if pending is not None:
        question = items.get(pending)
        if (
            question is None
            or question.kind != Action.PROBE
            or pending in used
            or question.skill not in scope
        ):
            raise ValueError("invalid pending question")
        if pending not in allowed:
            return Decision(
                target,
                question.skill,
                Action.NONE,
                None,
                "PENDING_UNAVAILABLE",
                "This question is no longer available.",
                states[question.skill],
                policy,
                related,
            )
        if action != Action.PROBE or question.skill != skill:
            raise ValueError("pending question conflicts with current decision")
        return Decision(
            target,
            skill,
            Action.WAIT,
            pending,
            "AWAIT_RESPONSE",
            "Finish this question or choose unsure.",
            states[skill],
            policy,
            related,
        )
    rank = {key: i for i, key in enumerate(recent)}
    pool = [
        items[k]
        for k in allowed - used
        if items[k].kind == action
        and items[k].skill == skill
        and (action != Action.TARGET or items[k].tag == tag)
    ]
    if not pool:
        return Decision(
            target,
            skill,
            Action.NONE,
            None,
            "NO_ACTIVITY",
            "No suitable activity is available for this step.",
            states[skill],
            policy,
            related,
        )
    selected = min(
        pool,
        key=lambda q: (
            rank.get(q.id, -1),
            tag is not None and q.tag != tag,
            abs(q.tier - tier),
            q.tier,
            q.id,
        ),
    )
    return Decision(
        target, skill, action, selected.id, code, message, states[skill], policy, related
    )
