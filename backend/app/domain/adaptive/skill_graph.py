from collections.abc import Mapping
from graphlib import CycleError, TopologicalSorter

from .models import identifier


def prerequisites(graph: Mapping[str, tuple[str, ...]], target: str) -> tuple[str, ...]:
    """Validate all components, return ancestors in stable foundation-first order."""
    identifier(target)
    for skill, parents in graph.items():
        identifier(skill)
        if not isinstance(parents, tuple):
            raise ValueError("expected tuple of prerequisites")
        for parent in parents:
            identifier(parent)
            if parent not in graph:
                raise ValueError("unknown prerequisite")
        if len(set(parents)) != len(parents):
            raise ValueError("duplicate prerequisite")
    if target not in graph:
        raise ValueError("unknown target")
    sorter: TopologicalSorter[str] = TopologicalSorter(graph)
    try:
        sorter.prepare()
    except CycleError as exc:
        raise ValueError("prerequisite cycle") from exc
    order = []
    while sorter.is_active():
        batch = sorted(sorter.get_ready())
        order.extend(batch)
        sorter.done(*batch)
    ancestors = {target}
    for skill in reversed(order):
        if skill in ancestors:
            ancestors.update(graph[skill])
    return tuple(s for s in order if s in ancestors and s != target)
