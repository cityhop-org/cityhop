#!/usr/bin/env python3
"""Runs before each shell command of an AI assistant. Looks for keys in what is about to be posted on GitHub: the text of issues, pull
requests, comments, reviews and releases. A post with a key in it is stopped before it is public. See "Keys and private data" in AGENTS.md.

It reads the command and the text files it names. What it cannot read, it does not let through, and says what to do instead. A command that
hides what it posts on purpose gets past it, so this is a safety net and not a wall. GitHub's own scanning comes after it."""

import json
import os
import re
import shlex
import subprocess
import sys

GH = r"\bgh\s+(?:-\S+\s+(?:\S+/\S+\s+)?)*"
POSTS = re.compile(
    GH
    + r"(?:(?:issue|pr)\s+(?:create|new|comment|edit|review|close|reopen|merge)|release\s+(?:create|edit)|gist\s+(?:create|edit)|discussion\s+\w+)\b"
)
API = re.compile(
    GH
    + r"api\b(?=.*(?:issues|pulls|comments|releases|discussions|graphql|gists))(?=.*(?:\s-[fFX]|--(?:raw-)?field|--input|--method))",
    re.S,
)
BODY_FILE = re.compile(r"""(?:--body-file|--notes-file|--input|(?<=\s)-F)(?:\s+|=)("[^"]*"|'[^']*'|[^\s;|&)]+)""")
SECRET_VALUE = re.compile(
    r"\$\{?\w*(?:TOKEN|SECRET|PASSWORD|PASSWD|API_?KEY|PRIVATE_?KEY|KEY_ID)\w*|\bop\s+(?:read|run)\b|(?:^|[;|&(]\s*)(?:env|printenv)\b",
    re.I | re.M,
)
BIGGEST = 1_000_000
# Text that is only being written down, such as code about posting. Not when a shell reads it.
WRITTEN_DOWN = re.compile(
    r"^(?P<line>[^\n]*<<-?\s*['\"]?(?P<end>\w+)['\"]?[^\n]*)\n.*?^\s*(?P=end)[ \t]*$", re.S | re.M
)
SHELL = re.compile(r"\b(?:ba|z|da|k)?sh\b|\b(?:eval|source|ssh)\b")


def stop(why):
    print(why, file=sys.stderr)
    sys.exit(2)  # 2 stops the command and shows the assistant why


def texts(command, cwd):
    """The command itself and every text file it names, with simple variables such as S=/some/folder filled in."""
    known = dict(os.environ)
    for name, value in re.findall(r"""(?:^|[\s;&(])(\w+)=("[^"$`]*"|'[^']*'|[^\s;&|$`"']+)""", command):
        known[name] = value.strip("\"'")
    fill = lambda s: re.sub(r"\$\{?(\w+)\}?", lambda m: known.get(m[1], m[0]), s)
    path = lambda s: os.path.join(cwd, os.path.expanduser(fill(s.strip("\"'"))))
    written = {path(w) for w in re.findall(r"""(?=(?:>>?|\btee(?:\s+-a)?)\s*("[^"]*"|'[^']*'|[^\s;|&)<]+))""", command)}
    for name in BODY_FILE.findall(command):
        if "=" in name and not os.path.exists(path(name)):
            name = name.split("=", 1)[1]  # gh api -F field=value, or field=@file
            if not name.startswith("@"):
                continue
            name = name[1:]
        if name.strip("\"'") != "-" and not os.path.exists(path(name)) and path(name) not in written:
            stop(
                f"The text in {name} could not be read, so nobody checked it for keys. Write the file first, and name it with its full path."
            )
    yield command
    try:
        words = shlex.split(command, comments=False)
    except ValueError:
        words = command.split()
    words += re.split(r"""[\s"'`$(){};|&<>=]+""", command)  # also inside "$(cat file)"
    for word in {
        path(w.split("=@")[-1].lstrip("@").rstrip(");"))
        for w in words
        if len(w) < 1000 and "\n" not in w and "\0" not in w
    }:
        if os.path.isfile(word):
            if os.path.getsize(word) > BIGGEST:
                stop(f"{word} is too large to check for keys.")
            with open(word, errors="replace") as f:
                yield f.read()


def main():
    call = json.load(sys.stdin)
    command = call.get("tool_input", {}).get("command", "")
    runs = WRITTEN_DOWN.sub(lambda m: m[0] if SHELL.search(m["line"]) else m["line"], command)
    if not (POSTS.search(runs) or API.search(runs)):
        return
    if SECRET_VALUE.search(command):
        stop(
            "This command reads a key or the environment and posts to GitHub. Do these apart, and never post the value of a key."
        )
    try:
        found = subprocess.run(
            ["gitleaks", "stdin", "--redact", "--no-banner", "--log-level", "error", "--exit-code", "9"],
            input="\n\n".join(texts(command, call.get("cwd") or os.getcwd())),
            capture_output=True,
            text=True,
            timeout=20,
        )
    except FileNotFoundError:
        stop("gitleaks is not installed, so this text cannot be checked for keys: https://github.com/gitleaks/gitleaks")
    except subprocess.TimeoutExpired:
        stop("Checking this text for keys took too long. Try a shorter text.")
    if found.returncode == 9:
        stop(
            "Not posted: there is something in this text that looks like a key or password. Take it out, and tell the owner. If it is real, it must be replaced."
        )
    if found.returncode:
        stop("gitleaks could not check this text: " + found.stderr[-300:])


if __name__ == "__main__":
    try:
        main()
    except Exception as e:  # a mistake in here must not let a post through unchecked
        stop(f"The check for keys failed ({type(e).__name__}), so nothing was posted.")
