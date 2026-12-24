import csv
import hashlib
import io
import subprocess
from pathlib import Path

if not __debug__:
    raise SystemExit("Run without Python optimization to enable checks.")


def git(*args):
    return subprocess.check_output(["git", *args], cwd=docs.parents[1]).decode("utf8")


root = "student-app/frontend/src/features/games/"
docs = Path(__file__).resolve().parent
base = "62a515d6f7059994c9f233f45f390e61c6c9575d"
full = "f56ec14f8fe67a40d28477ad3b7e00cbd723ed00"


def inventory(commit):
    games = set(
        git(
            "ls-tree", "-d", "--name-only", commit + ":" + root + "cognitive"
        ).splitlines()
    )
    files = git("ls-tree", "--name-only", commit + ":" + root[:-1]).splitlines()
    for name in ["addition", "adaptive-training", "memory-sequence", "schulte-table"]:
        assert name + "-page.js" in files
        games.add(name)
    return games


old = inventory(base)
allgames = inventory(full)
assert len(old) == 24 and len(allgames) == 29 and old < allgames
assert "'Jigsaw Puzzle': '#/student/cognitive/zigsa-puzzle'" in git(
    "show", full + ":" + root + "cognitive-data.js"
)
titles = {}
for line in (
    (docs / "GAME_OWNERSHIP_REGISTER.md").read_text(encoding="utf-8").splitlines()
):
    if line.endswith(" | AMBER"):
        name, title, *_ = line.split(" | ")
        if name != "mindfulness":
            titles[name] = title
assert set(titles) == allgames
assets = list(
    csv.DictReader(
        io.StringIO((docs / "GAME_ASSET_REGISTER.csv").read_text(encoding="utf-8-sig"))
    )
)
assert (
    len(assets) == 305
    and sum(r["commercial"] == r["redistribution"] == "Pending" for r in assets) == 304
)
roles = [
    "Raihan - CTO and Co-founder",
    "Inzamam - Founding Engineer and Co-founder",
    "Founder and Head of Marketing",
]
expected = [
    ["Scope", "Module", "Catalogue", "Review lead", "Assignment check", "Rights status"]
]
for label, group in [("Baseline", old), ("Additional", allgames - old)]:
    for i, name in enumerate(
        sorted(group, key=lambda n: hashlib.sha256((full + n).encode()).digest())
    ):
        expected.append([label, name, titles[name], roles[i % 3], "PASS", "AMBER"])
with (
    Path(__file__)
    .with_name("Assignments.csv")
    .open(encoding="utf-8-sig", newline="") as f
):
    assert list(csv.reader(f)) == expected
print(
    "PASS: 24 baseline + 5 additional, Jigsaw route, 304 pending, assignments match. Rights remain AMBER."
)
