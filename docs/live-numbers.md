# Counting people and reads without following anyone

A plan for the rest of [issue 54](https://github.com/cityhop-org/cityhop/issues/54), not what runs today. Cloudflare's pages were read on 1 January 2027. *Not checked* means we could not confirm it at the source. *Worked out* means our own sum from the numbers in the sources.

**In short:** let the Worker write one anonymous line for each check-in and each read from storage into Workers Analytics Engine. Show the totals on the page "Live numbers" from a small file that is made once an hour. It fits in the free level at our size, needs no cookies, and the owner creates one key that can only read statistics. An exact "online now" is left out at first.

What the page shows today needs none of this: jobs, storage, counties and version come from files that are public anyway.

## What we want to know

| Number | Exact or roughly | Needed for |
|---|---|---|
| People online now | roughly is fine | curiosity |
| Visits today and this month | roughly is fine | is anyone using it |
| Reads from storage by kind | roughly is fine | cost, and what people use |
| How near we are to the daily limit | close | the county maps stop when it is used up |

## The limit that matters most

The free level of Workers allows [100,000 requests a day](https://developers.cloudflare.com/workers/platform/pricing/). Plain files of the site are free and do not count. Each `/us/...` file does, and so would each check-in. So counting people takes requests away from the maps.

*Worked out:* one check-in a minute, as the issue proposes, is 60 requests an hour for each person. 100 people who each play half an hour a day use 3,000, and 1,000 people use 30,000, a third of everything. One every five minutes, and only while the page is in front, makes that 600 and 6,000.

## The options

| | What it gives | Free level | After that | Good to know |
|---|---|---|---|---|
| **[Workers Analytics Engine](https://developers.cloudflare.com/analytics/analytics-engine/pricing/)** | a line for each event, with our own columns, asked with SQL | 100,000 lines written and 10,000 questions a day | on the $5 plan 10 million lines and 1 million questions a month, then $0.25 and $1.00 a million. Cloudflare says it does not bill for it yet | [kept for three months](https://developers.cloudflare.com/analytics/analytics-engine/limits/). Large numbers are [sampled](https://developers.cloudflare.com/analytics/analytics-engine/sql-api/), so totals are estimates. Asking needs a key |
| **[Web Analytics](https://developers.cloudflare.com/web-analytics/about/)** | page views, visits, load times, in Cloudflare's dashboard | free, [up to 10 sites](https://developers.cloudflare.com/web-analytics/limits/) that do not run through Cloudflare's proxy | free | a script from Cloudflare on our page, which [ad blockers can stop](https://developers.cloudflare.com/web-analytics/faq/). Dashboard goes back six months. Nobody "online now", no reads by kind |
| **[R2 metrics](https://developers.cloudflare.com/r2/platform/metrics-analytics/)** | reads and writes of the bucket, size, number of files | no extra price on the page (*not checked* whether there is a limit) | the same | nothing to build: they are there already. One question covers 31 days at most. It names each file, not our kinds. Asking needs a key |
| **[Durable Objects](https://developers.cloudflare.com/durable-objects/platform/pricing/)** | an exact "online now", over an open connection | 100,000 requests and 13,000 GB-s a day | on the $5 plan 1 million requests a month, then $0.15 a million | 20 incoming messages count as one request, and a sleeping object costs no time. More code, and one more thing that can break |

Writing lines in the Worker costs no extra request when the file is asked for anyway. Files that the browser or Cloudflare still has in its cache do not reach the Worker and are not counted.

## Privacy

- **No cookies and nothing kept in the browser.** Each open page would make up a random number that is gone when it closes. It is only there to count one page once. With it, a visit that loads the page again counts twice. That is fine.
- **No addresses.** The Worker sees the address of whoever asks, as every web server does. It must not write it, or a scrambled form of it: a scrambled address can often be worked back.
- **Only coarse facts.** For a check-in: the random number and the state someone is riding in, never the county, the position, the search text or the browser. Show a state only from ten people up.
- **Web Analytics** says it [uses no cookies or localStorage and does not fingerprint people](https://www.cloudflare.com/web-analytics/), and that it [does not collect or use personal data](https://developers.cloudflare.com/web-analytics/about/). The script still comes from Cloudflare, and it is one more thing to trust.
- **Say it in the game.** The page says "We do not count or follow the people who play". That sentence has to change on the day counting starts, with a link to what is counted.
- Anyone can send a made-up check-in, so these numbers are called approximate.
- Whether a country asks for more, such as a notice, is a question for a lawyer. *Not checked.*

## What it costs as it grows

*Worked out*, for people who each play 30 minutes a day, check in every five minutes and load 150 county files. The 150 is a guess: measure it first.

| People a day | Requests a day | Lines a day | A month |
|---|---|---|---|
| 100 | 15,600 | 15,600 | $0 |
| 600 | 93,600 | 93,600 | $0, and just under both limits |
| 1,000 | 156,000 | 156,000 | $5: the maps themselves need the paid plan |
| 10,000 | 1,560,000 (47 million a month) | the same | $5 and about $11 for requests. Lines: $0 now, about $9 once Cloudflare bills them |

The reads from R2 come on top, with or without counting: [10 million a month are free, then $0.36 a million](https://developers.cloudflare.com/r2/pricing/), so at most $13 in the last row. CPU time is left out.

The maps reach the limit before the counting does. To halve the lines, write one for every tenth read and multiply.

## What we recommend

**Workers Analytics Engine, with a small file made once an hour.**

1. The Worker writes one line for each `/us/...` file it hands out: the kind, and whether it was found.
2. A new address `/us/here` takes the check-in: one every five minutes while the page is in front. It answers with nothing. If it fails, the game does not notice.
3. A scheduled job asks for the totals with SQL and writes them to `status/people.json` in storage. The page reads that file like the two others. Visitors never ask the database, so a busy day cannot use up the questions, and the key never gets near the public Worker.
4. "Online now" becomes "people in the last hour". If we want it live later, a Durable Object can be added for that alone.

Why not the others: Web Analytics is quicker, but cannot show numbers in the game without a key either, and says nothing about storage. R2 metrics are good to check our own count against. Durable Objects are the most work for the number we need least.

## What the owner would have to do

Nothing is needed for the page as it is now. For the plan above:

1. Say yes to counting, and to the sentence that tells people.
2. In Cloudflare, create an API token with one permission, **Account, Account Analytics, Read**. That is what the [SQL page](https://developers.cloudflare.com/analytics/analytics-engine/sql-api/) asks for. It can read the statistics of the whole account, and change nothing.
3. Keep it in GitHub as the secret `CLOUDFLARE_ANALYTICS_TOKEN`, in the environment `map-storage` that [uploading by itself](housing.md#uploading-by-itself) needs as well.

The dataset needs no click: it is [made by the first line written](https://developers.cloudflare.com/analytics/analytics-engine/get-started/). The binding is two lines in `wrangler.jsonc`. *Not checked:* whether the key that publishes the site today may add such a binding.

To look before anything is built: in Cloudflare, open R2, the bucket, then Metrics.

## What we could not check

- How many county files one visit loads. All sums above hang on it.
- Whether Analytics Engine has to be switched on once for an account before the first line.
- How long Cloudflare keeps R2 metrics. The page only says that one question covers 31 days.
- What happens to lines over 100,000 a day: refused, or dropped without a word.
- How much GitHub's scheduler slips for an hourly job. Our page would say when the file was made.
