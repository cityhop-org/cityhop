# Golden pictures

Eight approved pictures in `tests/golden/`, so the look never changes by accident. The job `rides` takes them again on every pull request, on a Mac, and the check `golden` fails when one is different.

| Picture | What it guards |
|---|---|
| `street` | Madison Square: shop signs, towers, signals, pavement |
| `skyline` | Lower Manhattan from the water |
| `suburb` | Houses in Solana Beach |
| `city` | Downtown Denver |
| `bunny` | The rider |
| `map` | The small map on Near, with prices and names |
| `next` | What's next, in How it works |
| `phone` | The panel for what shows over homes, on a phone |

## Why two runs give the same picture

The clock of the scene stands still, chance is switched off, and there is no traffic and nobody on foot. The time is one in the afternoon. The tool waits until every square and sign is in and nothing has changed for a second. It uses only files from the repository, never the network.

## When does it fail?

- **Dots:** pixels that are clearly another colour, over 40 of 255. Limit: 0.05% of the picture.
- **Patches:** squares of 16 pixels whose average colour moved by more than 4 of 255. This finds a wall in a slightly different shade. Limit: 0.1%.

Runs with nothing changed differ by 0.000% in both, so this leaves room without hiding much.

Tried on purpose: walls 5% darker changed 12.9% of the patches in `suburb`, red bins 0.2% in `street`, map buttons 2 pixels further apart 2.3% in `map`. All three failed the check.

## Only GitHub's Mac counts

Graphics chips and fonts differ, so the approved pictures always come from the job itself. On your own computer `make golden` allows more. An M5 Mac and GitHub's gave the same pictures to within 0.01%, but another chip may not.

## Accepting a change

1. Push your commit and wait for the check `golden`. It fails and keeps the old picture, the new one and one with the difference marked.
2. Look at them.
3. Run `make golden-accept` and commit. It fetches the pictures of exactly this commit.

Whoever reviews the pull request sees each picture before and after. Merging approves them.
