from dataclasses import dataclass
from enum import StrEnum


class Action(StrEnum):
    PROBE = "diagnostic"
    REINFORCE = "reinforce"
    TARGET = "target_misconception"
    PRACTICE = "practice"
    ADVANCE = "advance"
    TRANSFER = "transfer"
    WAIT = "waiting"
    NONE = "unavailable"


def identifier(value: str) -> None:
    if not isinstance(value, str) or not value or value.strip() != value:
        raise ValueError("expected a nonempty, trimmed identifier")


@dataclass(frozen=True)
class Activity:
    id: str
    skill: str
    kind: Action
    tier: int = 1
    tag: str | None = None
    family: str | None = None

    @property
    def independent_id(self) -> tuple[str, str]:
        return self.skill, self.family or self.id

    def __post_init__(self) -> None:
        identifier(self.id)
        identifier(self.skill)
        if not isinstance(self.kind, Action) or self.kind in (Action.NONE, Action.WAIT):
            raise ValueError("invalid activity kind")
        if type(self.tier) is not int or not 1 <= self.tier <= 3:
            raise ValueError("expected tier 1 to 3")
        if self.family is not None:
            identifier(self.family)
            if self.kind != Action.PROBE:
                raise ValueError("only questions have families")
        if self.tag is not None:
            identifier(self.tag)
            if self.kind not in (Action.PROBE, Action.TARGET):
                raise ValueError("unexpected tag")
        elif self.kind == Action.TARGET:
            raise ValueError("missing target tag")


@dataclass(frozen=True)
class Evidence:
    id: str
    question: str
    order: int
    outcome: str

    def __post_init__(self) -> None:
        identifier(self.id)
        identifier(self.question)
        if type(self.order) is not int or self.order < 0:
            raise ValueError("invalid order")
        if self.outcome not in ("correct", "incorrect", "unsure"):
            raise ValueError("unknown outcome")


@dataclass(frozen=True)
class Policy:
    limit: int = 8
    ready_tier: int = 2

    def __post_init__(self) -> None:
        if type(self.limit) is not int or self.limit < 2:
            raise ValueError("invalid diagnostic limit")
        if type(self.ready_tier) is not int or self.ready_tier not in (2, 3):
            raise ValueError("invalid readiness tier")


@dataclass(frozen=True)
class Estimate:
    state: str
    scored: int
    correct: int
    unsure: int
    sufficient: bool
    confidence: str
    possible: tuple[str, ...]
    repeated: tuple[str, ...]
    mixed_tags: tuple[str, ...]


@dataclass(frozen=True)
class Decision:
    target: str
    skill: str
    action: Action
    activity: str | None
    reason: str
    explanation: str
    summary: Estimate
    policy: Policy
    related: tuple[tuple[str, Estimate], ...] = ()
    version: str = "synthetic-1.1"
