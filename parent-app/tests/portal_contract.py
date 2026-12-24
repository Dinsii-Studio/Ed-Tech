"""Optional pytest plugin for the baseline's synthetic family isolation test."""
import json
from pathlib import Path
import subprocess


def pytest_runtest_call(item):
    if item.name != "test_children_are_isolated_per_family":
        return
    client, tokens = item.funcargs["api"]
    world = item.funcargs["world"]
    for parent, allowed, denied in (
        (world.parent_a, world.student_a, world.student_b),
        (world.parent_b, world.student_b, world.student_a),
    ):
        responses = {}
        for path in ("/api/v1/me", "/api/v1/parents/children"):
            response = client.get(path, headers=tokens.headers(parent))
            assert response.status_code == 200
            responses[path] = response.json()
        subprocess.run(
            ["node", "contract.js"],
            cwd=Path(__file__).parent,
            input=json.dumps([responses, str(allowed), str(denied)]),
            text=True,
            check=True,
        )
        print("Parent adapter accepted linked child and rejected unrelated or revoked child.")
