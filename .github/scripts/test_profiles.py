"""Run with python -B .github/scripts/test_profiles.py from the repository root."""
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

guard = Path(__file__).with_name("check_profiles.py").resolve()
with tempfile.TemporaryDirectory() as tmp:
    def git(*args):
        subprocess.run(["git", *args], cwd=tmp, check=True, capture_output=True)

    def expect(code):
        result = subprocess.run([sys.executable, str(guard)], cwd=tmp, capture_output=True)
        assert result.returncode == code, result.returncode
        assert b"marker" not in result.stderr + result.stdout

    git("init", "-q")
    shutil.copy(".gitignore", tmp)
    git("add", ".gitignore")
    expect(0)
    for folder in ["sample/prof", "nested/User Data", "playwright/.auth",
                   "chrome-profile", "firefox-profile", "browser-profile"]:
        name = folder + "/marker"
        file = Path(tmp, name)
        file.parent.mkdir(parents=True)
        file.touch()
        git("check-ignore", "-q", name)
        git("add", "-f", name)
        expect(1)
        git("rm", "--cached", "-q", name)
    Path(tmp, "profile.py").touch()
    git("add", "profile.py")
    expect(0)
print("6 ignored and forced-add cases, 2 clean checks passed")
