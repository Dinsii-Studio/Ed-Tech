"""Check the published governance snapshot without retrieving restricted media."""

import argparse
import csv
import hashlib
import io
import subprocess
from pathlib import Path

docs = Path(__file__).resolve().parent
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument(
    "--git",
    action="store_true",
    help="also compare manifest and main runtime inventory",
)
args = parser.parse_args()
base = "62a515d6f7059994c9f233f45f390e61c6c9575d"
seed = "f56ec14f8fe67a40d28477ad3b7e00cbd723ed00"


def check(ok, message):
    if not ok:
        raise SystemExit("FAIL: " + message)


def digest(data):
    return hashlib.sha256(data).hexdigest()


def read(name):
    return (docs / name).read_text(encoding="utf-8-sig")


manifest = docs / "SHA256SUMS"
package = docs.parents[1]


def normalized(p):
    check(p.is_file(), f"missing {p.name}")
    return p.read_bytes().replace(b"\r\n", b"\n")


documents = sorted(
    ["THIRD_PARTY_NOTICES.md"]
    + [
        "docs/governance/" + n
        for n in [
            "Additional-routes.txt",
            "Assignments.csv",
            "Founder-Review.md",
            "GAME_ASSET_REGISTER.csv",
            "GAME_OWNERSHIP_REGISTER.md",
            "GAME_PUBLICATION_POLICY.md",
            "GAME_PUBLICATION_STATUS.md",
            "verify.py",
        ]
    ]
)
expected_manifest = "".join(
    f"{digest(normalized(package / name))}  {name}\n" for name in documents
)
check(
    normalized(manifest) == expected_manifest.encode(),
    "document or verifier hash mismatch",
)
print("PASS: eight documents and verifier match SHA256SUMS")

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
    len(assets) == 312
    and sum(r["commercial"] == r["redistribution"] == "Pending" for r in assets) == 311,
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
    check(
        git("show", "HEAD:docs/governance/SHA256SUMS") == normalized(manifest),
        "manifest differs from HEAD",
    )
    paths = [
        p
        for p in git("ls-tree", "-r", "--name-only", base, root).decode().splitlines()
        if Path(p).name not in {".gitattributes", ".gitkeep"}
    ]
    candidates = {
        (r["path"], r["evidence"])
        for r in assets
        if r["source"].startswith(("f56ec14 ", "62a515d "))
    }
    batch = subprocess.run(
        ["git", "cat-file", "--batch"],
        cwd=package,
        input="".join(base + ":" + p + "\n" for p in paths).encode(),
        stdout=subprocess.PIPE,
        check=True,
    )
    stream = io.BytesIO(batch.stdout)
    pointers = 0
    for path in paths:
        header = stream.readline().split()
        check(len(header) == 3 and header[1] == b"blob", path)
        blob = stream.read(int(header[2]))
        check(stream.read(1) == b"\n", path)
        evidence = "sha256:" + digest(blob)
        if blob.startswith(b"version https://git-lfs.github.com/spec/v1\n"):
            evidence = blob.splitlines()[1].decode().split(" ")[1]
            pointers += 1
        check((path, evidence) in candidates, "main version missing: " + path)
    print(
        f"PASS: main inventory and {len(paths)} runtime records including {pointers} LFS IDs"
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
        sorted(group, key=lambda n: hashlib.sha256((seed + n).encode()).digest())
    ):
        expected.append([label, name, titles[name], roles[i % 3], "PASS", "AMBER"])

check(
    list(csv.reader(read("Assignments.csv").splitlines())) == expected,
    "assignment register",
)
print(
    "PASS: 24 baseline + 5 recorded routes, 29 assignments, 311 pending. Rights remain AMBER."
)
