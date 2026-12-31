---
name: ui-check
description: Look at Cityhop's interface in Chrome with mock or real map data, find what is wrong at desktop, laptop and phone sizes, and improve it. Use when asked to check, test, polish or redesign the on-screen interface, or after changing web/index.html, web/style.css or anything that draws on screen.
argument-hint: "[what to look at, or nothing for everything]"
---

# Interface check

**Look at:** the argument, or every screen when there is none.

1. **Take the pictures.** `make look` rides the real New York; `make look LOOK=--mock` rides a small made-up town that needs no map files. `LOOK="--town=dunwoody --theme=simple"` changes the city and theme. It takes under a minute.
2. **Read `look/report.md`.** It lists overlaps, cut-off text, small touch targets, missing names, failed requests and script errors. Not every line is a bug: decide.
3. **Look at `look/sheet.jpg`, then open the single pictures that matter.** The report can't judge taste. Ask of each screen:
   - Can someone new tell what this is and what to do first?
   - Is the city still the main thing, or do panels crowd it?
   - Is the most important number or button the easiest to see?
   - Do spacing, corners and type match the rest? Colours come only from the variables at the top of `web/style.css`.
   - Does it work on a phone, with a thumb?
4. **Fix the worst thing first.** Prefer removing or shrinking over adding. Check both themes when you touch colours.
5. **Run it again** and compare. Then `make test` and `make smoke`.
6. **Report** what changed and why, with a before and after picture, and anything you left alone.

To poke at something live, run `make serve` and open http://127.0.0.1:8932. `window.ride` has `me` (position), `stats()` and more in the console.

A new screen or state belongs in `SCREENS` in `tools/look.mjs`, so the next check sees it too.
