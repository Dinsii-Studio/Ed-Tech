"""Static guards for migration 007 (no database needed).

* T15 / A1: the transaction flag that opens the answer key to grading is named
  in exactly one function in app/ and scripts/ (the B07 submit function under
  app/domain/learning/, where it is set with SET LOCAL after the role switch),
  and in migrations/ only in 007's grading policy and grading trigger.
* G1 (R1 audit): every ``system_role(`` call site in app/ is on a reviewed
  allow-list of (file, function). A new role switch needs a visible change here.
* G2 (R1 audit): no ``text()`` SQL is built from anything but string literals
  and module-level UPPER_CASE constants. demo_seed._ensure_reference (CLI only,
  table and column names from constants in that file) is the one named exception.
"""

from __future__ import annotations

import ast
import re
from collections.abc import Iterator
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
FLAG = "app.grading"
LEARNING_DOMAIN = "app/domain/learning/"
CONSTANT_NAME = re.compile(r"^_?[A-Z][A-Z0-9_]*$")


def _python_files(*folders: str) -> Iterator[Path]:
    for folder in folders:
        yield from sorted((ROOT / folder).rglob("*.py"))


def _relative(path: Path) -> str:
    return path.relative_to(ROOT).as_posix()


def _parents(tree: ast.AST) -> dict[ast.AST, ast.AST]:
    return {child: node for node in ast.walk(tree) for child in ast.iter_child_nodes(node)}


def _qualname(node: ast.AST, parents: dict[ast.AST, ast.AST]) -> str:
    names: list[str] = []
    while node in parents:
        node = parents[node]
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
            names.append(node.name)
    return ".".join(reversed(names)) or "<module>"


def _functions(tree: ast.AST) -> list[ast.FunctionDef | ast.AsyncFunctionDef]:
    return [n for n in ast.walk(tree) if isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef))]


def _innermost_function(tree: ast.AST, line: int) -> ast.FunctionDef | ast.AsyncFunctionDef | None:
    found = None
    for function in _functions(tree):
        end = function.end_lineno or function.lineno
        if function.lineno <= line <= end and (found is None or function.lineno > found.lineno):
            found = function
    return found


def _flag_lines(path: Path) -> list[int]:
    lines = path.read_text(encoding="utf-8").splitlines()
    return [number for number, line in enumerate(lines, start=1) if FLAG in line]


# --- T15: the A1 grading flag -----------------------------------------------------


def test_t15_flag_appears_in_app_and_scripts_only_in_one_learning_function() -> None:
    sites: set[tuple[str, str]] = set()
    for path in _python_files("app", "scripts"):
        lines = _flag_lines(path)
        if not lines:
            continue
        relative = _relative(path)
        assert relative.startswith(LEARNING_DOMAIN), f"{relative} names {FLAG}"
        tree = ast.parse(path.read_text(encoding="utf-8"))
        for line in lines:
            function = _innermost_function(tree, line)
            assert function is not None, f"{relative}:{line} names {FLAG} outside a function"
            sites.add((relative, function.name))
    # Until B07 lands there is none; afterwards, exactly one function.
    assert len(sites) <= 1, sites


def test_t15_flag_is_set_once_with_set_local_after_the_role_switch() -> None:
    set_statements = re.compile(r"SET\s+LOCAL\s+app\.grading\b", re.IGNORECASE)
    total = 0
    for path in _python_files("app", "scripts"):
        source = path.read_text(encoding="utf-8")
        if FLAG not in source:
            continue
        # Never set any other way (SET without LOCAL, set_config, RESET).
        for line in source.splitlines():
            if FLAG in line:
                assert set_statements.search(line), f"{_relative(path)}: {line.strip()}"
        tree = ast.parse(source)
        for function in _functions(tree):
            body = ast.get_source_segment(source, function) or ""
            count = len(set_statements.findall(body))
            if not count:
                continue
            total += count
            switch = body.find("system_role(")
            flag = set_statements.search(body)
            assert flag is not None
            assert 0 <= switch < flag.start(), f"{function.name}: flag before the role switch"
    assert total <= 1


def test_t15_migrations_name_the_flag_only_in_the_grading_policy_and_trigger() -> None:
    allowed = {"GRADING_ENABLED", "GRADE_ANSWER_FUNCTION_SQL"}
    for path in _python_files("migrations"):
        source = path.read_text(encoding="utf-8")
        if FLAG not in source:
            continue
        assert path.name == "007_learning.py", path.name
        tree = ast.parse(source)
        spans = [
            (node.lineno, node.end_lineno or node.lineno)
            for node in tree.body
            if isinstance(node, ast.Assign)
            and any(isinstance(t, ast.Name) and t.id in allowed for t in node.targets)
        ]
        assert len(spans) == len(allowed)
        for line in _flag_lines(path):
            assert any(start <= line <= end for start, end in spans), f"007_learning.py:{line}"


def test_t15_the_grading_policy_and_trigger_both_require_the_flag() -> None:
    source = (ROOT / "migrations" / "versions" / "007_learning.py").read_text(encoding="utf-8")
    assert "GRADING_ENABLED = \"(SELECT current_setting('app.grading', true)) = 'on'\"" in source
    assert 'f"AND {SYSTEM_OPTION_GRADABLE} AND {GRADING_ENABLED})"' in source
    assert "IF current_setting('app.grading', true) IS DISTINCT FROM 'on' THEN" in source
    assert "RAISE EXCEPTION 'grading_not_enabled'" in source


# --- G1: every dinsii_system role switch is reviewed --------------------------------

SYSTEM_ROLE_CALL_SITES = sorted(
    [
        ("app/domain/cms/content_import.py", "_audit"),
        ("app/domain/cms/people.py", "list_staff"),
        ("app/domain/cms/people.py", "list_students"),
        ("app/domain/cms/service.py", "load_lesson"),
        ("app/domain/cms/service.py", "CmsService.transition_concept"),
        ("app/domain/identity/login_lockout.py", "LoginLockout.retry_after_seconds"),
        ("app/domain/identity/login_lockout.py", "LoginLockout.record_failure"),
        ("app/domain/identity/login_lockout.py", "LoginLockout.reset"),
        ("app/domain/identity/service.py", "IdentityService.bootstrap_parent"),
        ("app/domain/identity/staff_provisioning.py", "provision_staff"),
        ("app/domain/platform/demo_seed.py", "run_seed"),
        ("app/domain/platform/idempotency.py", "IdempotencyStore.claim"),
        ("app/domain/platform/idempotency.py", "IdempotencyStore.complete_in"),
        ("app/domain/platform/idempotency.py", "IdempotencyStore.fail"),
    ]
)


def _called_name(call: ast.Call) -> str | None:
    if isinstance(call.func, ast.Name):
        return call.func.id
    if isinstance(call.func, ast.Attribute):
        return call.func.attr
    return None


def test_g1_system_role_call_sites_match_the_reviewed_allow_list() -> None:
    found: list[tuple[str, str]] = []
    for path in _python_files("app"):
        tree = ast.parse(path.read_text(encoding="utf-8"))
        parents = _parents(tree)
        for node in ast.walk(tree):
            if isinstance(node, ast.Call) and _called_name(node) == "system_role":
                found.append((_relative(path), _qualname(node, parents)))
    assert sorted(found) == SYSTEM_ROLE_CALL_SITES


def test_g1_scripts_never_switch_role_themselves() -> None:
    """Scripts reach dinsii_system only through the allow-listed domain functions."""
    for path in _python_files("scripts"):
        assert "system_role(" not in path.read_text(encoding="utf-8"), _relative(path)


# --- G2: no dynamic SQL text --------------------------------------------------------

# CLI-only seeding: table and column names come from constants in that file, and
# it runs before the system_role() block (R1 audit, "Observation outside the role").
DYNAMIC_SQL_EXCEPTIONS = {("app/domain/platform/demo_seed.py", "_ensure_reference")}


def _module_constants(tree: ast.Module) -> set[str]:
    names: set[str] = set()
    for node in tree.body:
        targets = node.targets if isinstance(node, ast.Assign) else []
        if isinstance(node, ast.AnnAssign):
            targets = [node.target]
        names.update(t.id for t in targets if isinstance(t, ast.Name))
    return {name for name in names if CONSTANT_NAME.match(name)}


def _static_sql(node: ast.expr, constants: set[str]) -> bool:
    """True when the SQL text is fixed when the module loads."""
    if isinstance(node, ast.Constant):
        return isinstance(node.value, str)
    if isinstance(node, ast.Name):
        return node.id in constants
    if isinstance(node, ast.JoinedStr):
        return all(
            isinstance(part, ast.Constant)
            or (
                isinstance(part, ast.FormattedValue)
                and part.conversion == -1
                and part.format_spec is None
                and isinstance(part.value, ast.Name)
                and part.value.id in constants
            )
            for part in node.values
        )
    if isinstance(node, ast.BinOp) and isinstance(node.op, ast.Add):
        return _static_sql(node.left, constants) and _static_sql(node.right, constants)
    return False  # "%" formatting, .format(), calls, attributes, subscripts, ...


def _sql_text_calls(tree: ast.AST) -> Iterator[ast.Call]:
    for node in ast.walk(tree):
        if isinstance(node, ast.Call) and _called_name(node) == "text" and node.args:
            yield node


def test_g2_sql_text_is_built_only_from_literals_and_module_constants() -> None:
    dynamic: list[str] = []
    for path in _python_files("app", "scripts"):
        source = path.read_text(encoding="utf-8")
        tree = ast.parse(source)
        constants = _module_constants(tree)
        parents = _parents(tree)
        for call in _sql_text_calls(tree):
            site = (_relative(path), _qualname(call, parents))
            if site in DYNAMIC_SQL_EXCEPTIONS:
                continue
            if not _static_sql(call.args[0], constants):
                dynamic.append(f"{site[0]}:{call.lineno} {site[1]}")
    assert dynamic == []


def test_g2_the_rule_rejects_each_dynamic_form() -> None:
    constants = {"TABLE", "_LIMIT"}
    for sql in (
        'f"SELECT * FROM {table}"',
        'f"SELECT * FROM {TABLE!r}"',
        'f"SELECT * FROM {TABLE:>10}"',
        'f"SELECT * FROM {self.TABLE}"',
        '"SELECT * FROM %s" % TABLE',
        '"SELECT * FROM {}".format(TABLE)',
        '"SELECT * FROM " + name',
        "query",
        '" ".join(parts)',
    ):
        assert not _static_sql(ast.parse(sql, mode="eval").body, constants), sql
    for sql in (
        '"SELECT 1"',
        'f"SELECT * FROM {TABLE} LIMIT {_LIMIT}"',
        '"SELECT * FROM " + TABLE + " LIMIT 1"',
        "TABLE",
    ):
        assert _static_sql(ast.parse(sql, mode="eval").body, constants), sql


def test_g2_the_exception_is_still_needed() -> None:
    """If demo_seed stops building SQL dynamically, the exception must go too."""
    for relative, function in DYNAMIC_SQL_EXCEPTIONS:
        path = ROOT / relative
        tree = ast.parse(path.read_text(encoding="utf-8"))
        constants = _module_constants(tree)
        parents = _parents(tree)
        calls = [c for c in _sql_text_calls(tree) if _qualname(c, parents) == function]
        assert any(not _static_sql(c.args[0], constants) for c in calls), (relative, function)
