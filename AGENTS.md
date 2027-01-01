# For AI assistants and people new here

Cityhop is a 3D map of US cities in the browser, built from open data. Where things are: [docs/code-map.md](docs/code-map.md). How to work on it: [CONTRIBUTING.md](CONTRIBUTING.md).

## Keys and private data

This repository is public, and so is its whole history.

- Never write a key, password or token into a file, a commit, an issue, a pull request or a log. Not for a test either: make up a value that looks nothing like a real one.
- Code reads keys from the environment. Keep them in a password manager or in GitHub's secrets, and say in docs only the name of the variable, as in `envrc.example`.
- Don't print the environment or a key to check it. Check that it is set.
- No names of people, home addresses of contributors or private notes. Map data follows [DATA.md](DATA.md).
- Run `make hooks` once. Then gitleaks checks each commit and each push. Never skip it with `--no-verify`.
- Text posted on GitHub is public too: issues, comments, pull requests. In Claude Code a hook checks it first (`.claude/hooks/check-github-text.py`). With another assistant, run `gitleaks stdin < text.md` before you post.
- Found a key that got in? Stop, tell the owner, and have the key replaced first. Taking it out of the code is not enough.
