"""Check the published governance snapshot without retrieving restricted media."""

import argparse
import csv
import hashlib
import subprocess
from pathlib import Path

docs = Path(__file__).resolve().parent
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument(
    "--git", action="store_true", help="also compare main baseline and PR 44 blobs"
)
args = parser.parse_args()
base = "62a515d6f7059994c9f233f45f390e61c6c9575d"
seed = "f56ec14f8fe67a40d28477ad3b7e00cbd723ed00"
pins = {
    "GAME_OWNERSHIP_REGISTER.md": "897c5b740d161fc0526acb35d29d7e2915afc99477277d275944461a656bba28",
    "GAME_ASSET_REGISTER.csv": "02536bef5ae6de1b8c4bc5146c52c25ff8bdcdd305cb8646e1f92fc2a3ced922",
    "Additional-routes.txt": "02fc21d8d8107f79f5c9831d0f23492e3a8101d779e57ee5ecdf75935c5ccd84",
}


def check(ok, message):
    if not ok:
        raise SystemExit("FAIL: " + message)


def digest(data):
    return hashlib.sha256(data).hexdigest()


def read(name):
    return (docs / name).read_text(encoding="utf-8-sig")


for name, expected_hash in pins.items():
    check(
        digest(read(name).encode()) == expected_hash,
        name + " differs from reviewed snapshot",
    )

titles = {}
for line in read("GAME_OWNERSHIP_REGISTER.md").splitlines():
    if line.endswith(" | AMBER"):
        name, title, *_ = line.split(" | ")
        if name != "mindfulness":
            titles[name] = title
allgames = set(titles)
extra = set()
for line in read("Additional-routes.txt").splitlines():
    label, route = line.rstrip(",").split(": ")
    module = route.strip("'").split("/")[-1]
    check(titles.get(module) == label.strip("'"), "route title " + module)
    extra.add(module)
old = allgames - extra
check(
    len(old) == 24
    and len(extra) == 5
    and titles.get("zigsa-puzzle") == "Jigsaw Puzzle",
    "inventory or puzzle mapping",
)
assets = list(csv.DictReader(read("GAME_ASSET_REGISTER.csv").splitlines()))
check(
    len(assets) == 309
    and sum(r["commercial"] == r["redistribution"] == "Pending" for r in assets) == 308,
    "asset totals",
)
changes = [r for r in assets if r["source"].startswith("62a515d PR #44")]
check(len(changes) == 4, "PR 44 records")


def git(*args):
    return subprocess.check_output(["git", *args], cwd=docs.parents[1])


if args.git:
    root = "student-app/frontend/src/features/games/"
    games = set(
        git("ls-tree", "-d", "--name-only", base + ":" + root + "cognitive")
        .decode()
        .splitlines()
    )
    files = git("ls-tree", "--name-only", base + ":" + root[:-1]).decode().splitlines()
    for module in ["addition", "adaptive-training", "memory-sequence", "schulte-table"]:
        check(module + "-page.js" in files, "missing baseline page " + module)
        games.add(module)
    check(games == old, "main inventory")
    for r in changes:
        check(
            "sha256:" + digest(git("show", base + ":" + r["path"])) == r["evidence"],
            r["path"],
        )
    print("PASS: main inventory and four PR 44 hashes")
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
        sorted(group, key=lambda n: hashlib.sha256((seed + n).encode()).digest())
    ):
        expected.append([label, name, titles[name], roles[i % 3], "PASS", "AMBER"])

check(
    list(csv.reader(read("Assignments.csv").splitlines())) == expected,
    "assignment register",
)
print(
    "PASS: 24 baseline + 5 recorded routes, 29 assignments, 308 pending. Rights remain AMBER."
)
