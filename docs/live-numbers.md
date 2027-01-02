# Counting people and storage without following anyone

What the developer tools show, in the tab "Cityhop", about people and about Cloudflare, how it works, and where it ends. [Issue 54](https://github.com/cityhop-org/cityhop/issues/54). Cloudflare's pages were read on 2 January 2027. *Worked out* means our own sum. *Not checked* means we could not confirm it.

## What is counted

| On the page | How | Exact? |
|---|---|---|
| Online now | pages that said "still here" and are not due again yet | no |
| Visits today and this month | pages that said it for the first time. Days and months are in UTC | no |
| Visits that came to a state | once for each page and state, shown from ten up | no |
| Requests, reads, writes, files, size | Cloudflare counts them itself. We ask it at most once in 15 minutes | estimates by Cloudflare |

**Graphs.** For these the object keeps a little history, also only totals:

| What | How | How long |
|---|---|---|
| Visits of each day | the day's total, written down when the day is over (UTC) | 400 days |
| Most people at once in each hour | the highest number of open pages in that hour | 48 hours |
| Requests and bytes stored of each day | Cloudflare's own numbers | 400 days. Cloudflare itself keeps a month |

A day without a number shows as "Not counted", gray, and not as zero. So do hours before counting began, and hours in which it was paused. An hour in which no page said anything is zero.

**What a page sends:** ten seconds after the first picture, and then about once a minute, `{"first": true, "state": "36"}`. `first` is true once, and `state` is there once for each state. Nothing else: no cookie, no name, no position, and no number that would say that two of these came from the same page.

**What is stored:** the totals of today and this month, and those of the days and hours above, in one place. No list of pages or visits exists, so nobody can be found in it. With very few visitors, an hour with "1" does say that somebody was here then, but not who or from where.

**Addresses.** Every web server sees the address of who asks. Ours keeps it in memory for ten minutes at most, only to refuse someone who sends far too many, and never writes it down. Of a long address (IPv6) it takes the first half.

**When it is quiet:** a page in the background, or one that nobody touched for 15 minutes, says nothing. Neither does a copy on someone's own computer, nor a browser driven by a program.

Anyone can send made-up check-ins. One address gets 30 visits and 200 check-ins in ten minutes, so one person can move the numbers a little, and someone with many addresses can move them more. That is why the page says "about". Someone who uses up the day's check-ins pauses the count, not the maps.

## How it works

    page (web/src/here.ts) -- POST us/here --> Worker --> one Durable Object "People" (worker/people.ts)
    The tab "Cityhop"      -- us/status/live.json -->     the same object -- at most every 15 minutes --> Cloudflare's analytics

The object holds the totals in three rows: `people`, written at each check-in, `days` and `cloud`, written after each answer from Cloudflare and when a day begins. 400 days take about 16 KB there, of [8 MB a row may have](https://developers.cloudflare.com/durable-objects/platform/limits/), and about 11 KB in `live.json` before it is packed. It answers with how many seconds to wait until the next one. When it is away, blocked or broken, a page tries three times and then leaves it. Nothing else in the game waits for it.

**Why a Durable Object.** All check-ins have to meet in one place to be added up. KV allows too few writes on the free plan, and Analytics Engine needs the key to read back even the number of people. On the free plan an object has to be one with SQLite, and ours is.

## Where the free plan ends

| Free each day, until midnight UTC | Limit | We use |
|---|---|---|
| [Requests to Workers](https://developers.cloudflare.com/workers/platform/limits/), shared with the map files | 100,000 | one for each check-in, one for each look at the page |
| [Requests to Durable Objects](https://developers.cloudflare.com/durable-objects/platform/pricing/) | 100,000 | the same |
| Rows written | 100,000 | one for each check-in, and at most 200 for the graphs and Cloudflare's numbers |
| Rows read | 5 million | three when the object wakes |
| Time an object is awake | 13,000 GB-s | at most 11,060, if it never slept (*worked out*: 24 hours of 128 MB) |

So the first limit to end is the one that the maps need too. That is why check-ins slow down by themselves (`PACES` in `worker/people.ts`):

| Check-ins so far today | A page checks in | Visits of half an hour until here (*worked out*) |
|---|---|---|
| up to 8,000 | every minute | about 270 |
| up to 13,000 | every 2 minutes | about 600 |
| up to 20,000 | every 5 minutes | about 1,770 |
| more | once, and then not before midnight UTC. "Online now" says "Paused", visits still count | |

Counting takes a fifth of the free requests at most, and one more for each visit after that. With the key below, we also know how many requests the maps took. From 60,000 a day pages check in every 5 minutes, and from 80,000 not at all.

**How many visits a day fit, maps and counting together.** Measured on the live site on 2 January 2027: New York takes no request at all. Opening Las Vegas took 23, and 35 after 170 metres, where the ride ran into a wall. How many a long ride takes is not measured, so the second row is a guess. *Worked out* for visits of half an hour that all go to a county:

| Requests for maps in one visit | Visits a day without counting | With it |
|---|---|---|
| 35, a short look | about 2,850 | about 2,200 |
| 150, a long ride (a guess) | about 670 | about 580 |

When the 100,000 are used up, Cloudflare refuses everything under `/us/` until midnight UTC: no county maps, and no counting. New York is made of plain files, which are free, and goes on. The paid plan is $5 a month with [10 million requests](https://developers.cloudflare.com/workers/platform/pricing/).

## Connecting Cloudflare's numbers

Until this is done, the page says "Not connected yet". People are counted without it.

**The key.** An API token named `cityhop-analytics-read` with one permission: **Account, Account Analytics, Read**, for the one account the site is in. It can read statistics and change nothing. It cannot open files or the site's code. Cloudflare has no smaller one: it reads the statistics of the whole account.

**Where it lives.** As a secret of the Worker `cityhop`, with the name `CLOUDFLARE_ANALYTICS_TOKEN`. Beside it, as a second secret, `CLOUDFLARE_ACCOUNT_ID`, so that the number of the account is not in this repository. Only the Worker can read them. It sends the key to `api.cloudflare.com` and nowhere else, and never writes it or an error text into an answer or a log. A test looks for that.

**How far back we ask.** Once a day the question also has each of the 30 days before. It is still one question in 15 minutes, of the [300 in 5 minutes](https://developers.cloudflare.com/analytics/graphql-api/limits/) an account may ask. Cloudflare shows Workers' numbers for [32 days](https://developers.cloudflare.com/workers/observability/metrics-and-analytics/#metrics-retention), R2 answers for [31 days at most](https://developers.cloudflare.com/r2/platform/metrics-analytics/), and its datasets of this kind keep [at least 31 days on every plan](https://developers.cloudflare.com/analytics/graphql-api/limits/). So the first answer can fill a month, and from then on our own days go on. The exact limits of an account are in its [settings](https://developers.cloudflare.com/analytics/graphql-api/features/discovery/settings/), which only the key can ask for.

Not in GitHub: a job there would have to run every hour, would need the key of the storage as well to write its answer, and its logs are public.

**Steps, once:**

1. In Cloudflare: Manage account, Account API tokens, Create Token, then Custom token, Get started.
2. Name: `cityhop-analytics-read`. Permissions: Account, Account Analytics, Read. If it asks for account resources: only this account. Continue, Create Token, and copy it. It is shown once. Keep it in a password manager.
3. Workers & Pages, `cityhop`, Settings, Variables and Secrets, Add. Type **Secret**, name `CLOUDFLARE_ANALYTICS_TOKEN`, paste. Add another **Secret**, `CLOUDFLARE_ACCOUNT_ID`, with the account ID, 32 letters and digits, from the overview of Workers & Pages. Then Deploy.
4. Open "Live numbers" in the menu. The numbers are there at once, or within 15 minutes.

Choose Secret and not Text: the next release removes a text that is not in `wrangler.jsonc`.

To stop: delete the token in Cloudflare. The page then says that Cloudflare has not told us.

**The first release with counting** makes the object by itself, from `exports` in `wrangler.jsonc`. The key that publishes the site needs nothing new: a Durable Object [is part of its Worker](https://developers.cloudflare.com/workers/authorization/), and the permission to edit Workers covers it. *Not checked* against our own key. After that release one cannot [roll back](https://developers.cloudflare.com/durable-objects/reference/durable-objects-migrations/) to a version from before it with the button in Cloudflare. Undo the change in git and publish again.

## What we could not check

- Whether Cloudflare takes `dimensions { date }` in the two questions for the days. Its pages show `datetime` there, and name `date` only for other datasets. We have not tried it, since only the Worker has the key. If it is refused, the next question, 15 minutes later, is the short one that works today, and the days fill up from then on without the month before.

- The question to Cloudflare follows its examples for [storage](https://developers.cloudflare.com/r2/platform/metrics-analytics/) and [Workers](https://developers.cloudflare.com/analytics/graphql-api/tutorials/querying-workers-metrics/), and was only tried against a stand-in, because there is no key yet.
- Whether the law of some country asks for a notice, also for counts without cookies. That is a question for a lawyer.
