"""Reject browser state by Git metadata only. Never print filenames."""
import subprocess
import sys


def blocked(name):
    parts = name.lower().split(b"/")
    return any(
        part in {b"prof", b".browser-profile", b"browser-profile", b"chrome-profile",
                 b"chromium-profile", b"firefox-profile", b"playwright-profile",
                 b"user-data-dir", b"user data"}
        for part in parts
    ) or any(a in (b"playwright", b".playwright") and b == b".auth"
             for a, b in zip(parts, parts[1:]))


def check():
    entries = subprocess.check_output(["git", "ls-files", "-z"])
    if any(map(blocked, entries.split(b"\0"))):
        return False
    if "--history" in sys.argv:
        # Include intermediate pushes even if a later commit removed the directory.
        with subprocess.Popen(
            ["git", "log", "HEAD", "--format=", "--diff-merges=first-parent", "--name-only", "--no-renames",
             "--no-ext-diff", "--no-textconv", "-z"], stdout=subprocess.PIPE
        ) as proc:
            data = proc.communicate()[0]
            if proc.returncode or any(blocked(n.lstrip(b"\n")) for n in data.split(b"\0")):
                return False
    return True


if __name__ == "__main__":
    if not check():
        sys.exit("Browser state detected or history unavailable. Stop and follow SEC-01.")
