# For AI assistants and people new here

Cityhop is a 3D map of US cities in the browser, built from open data. Where things are: [docs/code-map.md](docs/code-map.md). How to work on it: [CONTRIBUTING.md](CONTRIBUTING.md).

## What it is for, and how we choose

> **Get a feel for a place before you go.** Look up any US address, explore the neighborhood, and find out if you'd want to live there.
>
> **How we choose:** useful first, then fast, then realistic.
>
> **What we don't do:** try to look exactly like real life, slow things down for looks, or pass off a guess as a fact.

So: the first picture within a second. Send facts, not pictures. Mark a guess as one on screen. In doubt, pick what helps someone decide where to live.

## Keys and private data

This repository is public, and so is its whole history.

- Never write a key, password or token into a file, a commit, an issue, a pull request or a log. Not for a test either: make up a value that looks nothing like a real one.
- Code reads keys from the environment. Keep them in a password manager or in GitHub's secrets, and say in docs only the name of the variable, as in `envrc.example`.
- Don't print the environment or a key to check it. Check that it is set.
- No names of people, home addresses of contributors or private notes. Map data follows [DATA.md](DATA.md).
- Run `make hooks` once. Then gitleaks checks each commit and each push. Never skip it with `--no-verify`.
- Text posted on GitHub is public too: issues, comments, pull requests. In Claude Code a hook checks it first (`.claude/hooks/check-github-text.py`). With another assistant, run `gitleaks stdin < text.md` before you post.
- Found a key that got in? Stop, tell the owner, and have the key replaced first. Taking it out of the code is not enough.

## The folders

Each has an AGENTS.md of its own with its rules. Read it before changing something there.

| Folder | What it is | May depend on |
|---|---|---|
| [web/](web/AGENTS.md) | the game in the browser, TypeScript | `web/vendor/` and the map files. No packages |
| [worker/](worker/AGENTS.md) | hands out county files on Cloudflare | nothing |
| [pipeline/](pipeline/AGENTS.md) | builds the map files and the website, Python | `schemas/`. `web/` only to copy it, and for how the search box spells names |
| [schemas/](schemas/AGENTS.md) | what the long records of buildings hold, for every language | nothing |
| [tools/](tools/AGENTS.md) | dev server, packing, measuring | npm packages for development |
| [tests/](tests/AGENTS.md) | Python, JavaScript and browser tests | everything |

`pipeline/` and `web/` meet only in the files described in [docs/tile-format.md](docs/tile-format.md).

## Before you say it is done

    make format     # lays out the code
    make test       # lint, types, Python and JavaScript. No network, no browser
    make smoke      # rides through the game in Chrome
    make golden     # has the look changed?

- Branches are called `type/issue-short-name`, such as `fix/115-small-map`. Types: feat, fix, refactor, docs, test, chore. The pull request says `Closes #115`, or `Part of #115` when more is to come. GitHub refuses it without an issue, so make one first.
- A bug fix comes with a test that fails without it, in a browser when that is where the bug shows.
- One idea per pull request. Say what you ran, and what you could not run.
- Changed what something looks like? Add a picture.
- Moved, added or renamed a file? Update docs/code-map.md.
