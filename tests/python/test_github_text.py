"""The check that runs before an AI assistant posts on GitHub. The key is made here, so none is in the repository."""

import json
import random
import shutil
import string
import subprocess
from pathlib import Path

import pytest

HOOK = Path(__file__).parents[2] / ".claude/hooks/check-github-text.py"
needs_gitleaks = pytest.mark.skipif(not shutil.which("gitleaks"), reason="gitleaks is not installed")


def run(command, cwd):
    return subprocess.run(
        [HOOK],
        input=json.dumps({"tool_name": "Bash", "tool_input": {"command": command}, "cwd": str(cwd)}),
        capture_output=True,
        text=True,
    )


def key():
    return "gh" + "p_" + "".join(random.Random(4).choices(string.ascii_letters + string.digits, k=36))


def test_other_commands_are_left_alone(tmp_path):
    for command in ("ls", "git status", "gh pr view 3", "gh issue list", f"echo {key()}", "gh api repos/a/b/issues"):
        assert run(command, tmp_path).returncode == 0, command


@needs_gitleaks
def test_clean_posts_go_through(tmp_path):
    (tmp_path / "b.md").write_text("It works now.")
    for command in (
        'gh issue create --title "A bug" --body "It is broken"',
        "gh pr create --title x --body-file b.md",
        f"S={tmp_path}; gh pr edit 3 --body-file $S/b.md",
        "cat > new.md <<'E'\nfine\nE\ngh issue comment 3 --body-file new.md",
        "gh pr merge 3 --merge",
        "gh api repos/a/b/issues/1/comments -f body=hello -F n=3",
    ):
        r = run(command, tmp_path)
        assert r.returncode == 0, (command, r.stderr)


@needs_gitleaks
def test_a_key_is_stopped_wherever_it_is(tmp_path):
    (tmp_path / "b.md").write_text(f"token: {key()}")
    for command in (
        f'gh issue create --title "x" --body "token {key()}"',
        "gh pr create --title x --body-file b.md",
        "gh pr comment 3 -F b.md",
        f"S={tmp_path} && gh issue edit 3 --body-file $S/b.md",
        'gh issue comment 3 --body "$(cat b.md)"',
        "cat b.md | gh issue comment 3 --body-file -",
        f"gh -R a/b issue create --body '{key()}'",
        f"cat > n.md <<'E'\n{key()}\nE\ngh pr edit 3 --body-file n.md",
        f"gh api repos/a/b/issues/1/comments -f body={key()}",
        "gh api repos/a/b/issues/1/comments -F body=@b.md",
    ):
        r = run(command, tmp_path)
        assert r.returncode == 2, command
        assert key() not in r.stdout + r.stderr


def test_what_cannot_be_checked_is_not_posted(tmp_path):
    for command in (
        "gh issue create --title x --body-file missing.md",
        'gh issue comment 3 --body "$MY_TOKEN"',
        'gh issue comment 3 --body "$(op read op://a/b/c)"',
    ):
        assert run(command, tmp_path).returncode == 2, command


@needs_gitleaks
def test_text_that_is_only_written_down_is_not_a_post(tmp_path):
    about = "cat > notes.py <<'E'\ngh pr edit 3 --body-file nowhere.md\nE\necho done"
    assert run(about, tmp_path).returncode == 0
    assert run(f"bash <<'E'\ngh issue comment 3 --body '{key()}'\nE", tmp_path).returncode == 2
    written = (
        "git commit -m \"By <a@example.com>\" 2>/dev/null; cat > two.md <<'E'\nfine\nE\ngh pr edit 3 --body-file two.md"
    )
    assert run(written, tmp_path).returncode == 0
    assert run(written.replace("fine", key()), tmp_path).returncode == 2
