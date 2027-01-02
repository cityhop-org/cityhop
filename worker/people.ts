// How many people are here, and how much of Cloudflare we use, for the window "Live numbers". One object at Cloudflare (a Durable Object)
// holds a few totals and nothing else. Nobody is followed: a page that is open says "still here" about once a minute, without a cookie, a name
// or a number of its own. All that is kept is how many said so. Anyone can send made-up ones, so the totals are called approximate.
// Each check-in takes one of the 100,000 requests a day that the map files need too. So on a busy day they come less often, and then not at
// all until midnight UTC, when Cloudflare starts to count again. Sums and sources: docs/live-numbers.md
const MINUTE = 60e3,
  DAY = 864e5,
  SLOT = 1e3, // ms: how finely we know until when someone is here
  LATE = 2, // slots a check-in may take to arrive
  PACES: [upTo: number, seconds: number][] = [
    [8000, 60],
    [13000, 120],
    [20000, 300],
  ], // check-ins today, and how long until a page does it again. After the last of them: tomorrow
  BUSY = 60_000, // requests today, when Cloudflare told us, after which check-ins come at the slowest pace
  FULL = 80_000, // and after which they stop
  SPELL = 10 * MINUTE, // for so long, and only in memory, we know how often one address asked
  MOST = 200, // check-ins of one address in that time. Many people can share one, such as a school
  MOST_NEW = 30, // and visits
  ADDRESSES = 10_000,
  FEWEST = 10, // visits before a state is named
  FRESH = 15 * MINUTE, // how long Cloudflare's answer is good, however many people look
  STALE = DAY, // and when it says nothing any more
  PATIENCE = 5000;

// What the object keeps. open: how many are here until which slot. states: visits that came to a state, by its Census code.
interface Kept {
  since: string;
  day: string;
  checks: number;
  today: number;
  month: string;
  visits: number;
  states: Record<string, number>;
  open: Record<string, number>;
}
// What Cloudflare counted. requests: to the Worker, on that day (UTC). reads and writes: of the storage, this month.
export interface Cloud {
  at: string;
  requests: number | null;
  reads: number | null;
  writes: number | null;
  files: number | null;
  bytes: number | null;
}
interface Storage {
  get: (key: string) => Promise<unknown>;
  put: (key: string, value: unknown) => Promise<void>;
}
export interface Keys {
  CLOUDFLARE_ANALYTICS_TOKEN?: string;
  CLOUDFLARE_ACCOUNT_ID?: string;
}

const isObject = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null,
  isCount = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x) && x >= 0,
  count = (x: unknown) => (isCount(x) ? x : 0),
  string = (x: unknown) => (typeof x === 'string' ? x : ''),
  counts = (x: unknown) =>
    Object.fromEntries(
      Object.entries(isObject(x) ? x : {}).flatMap(([k, n]): [string, number][] => (isCount(n) ? [[k, n]] : [])),
    );
const stamp = (now: number) => new Date(now).toISOString(),
  json = (body: unknown, keep: string, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json', 'cache-control': keep, 'x-content-type-options': 'nosniff' },
    });

// Seconds until a page checks in again. 0: not today any more. requests: to the Worker today, or null when we do not know.
export function pace(checks: number, requests: number | null) {
  if (requests !== null && requests >= FULL) return 0;
  const seconds = PACES.find(([upTo]) => checks < upTo)?.[1] ?? 0;
  return seconds && requests !== null && requests >= BUSY ? PACES[PACES.length - 1][1] : seconds;
}
// {first, state} from a check-in, or null. state: two digits, or '' when the page has said it before.
export function saidIn(body: string) {
  if (body.length > 100) return null;
  let x: unknown;
  try {
    x = JSON.parse(body);
  } catch {
    return null;
  }
  if (!isObject(x) || typeof x.first !== 'boolean') return null;
  const state = x.state ?? '';
  return typeof state === 'string' && /^([0-6]\d|7[0-8])?$/.test(state) ? { first: x.first, state } : null;
}
// Who asks, as coarsely as is of use: an address, or the first half of a long one, since a home has all of the second half.
export const asker = (address: string | null) =>
  address?.includes(':') ? address.split(':').slice(0, 4).join(':') : (address ?? '');

const SERVICE = 'https://api.cloudflare.com/client/v4/graphql',
  SCRIPT = 'cityhop', // both as in wrangler.jsonc
  BUCKET = 'cityhop-public',
  // What Cloudflare bills as a read. Deleting is free, and the rest are writes: developers.cloudflare.com/r2/pricing
  READS = /^(HeadBucket|HeadObject|GetObject|UsageSummary|GetBucket(Encryption|Location|Cors|LifecycleConfiguration))$/,
  FREE = /^(DeleteObjects?|DeleteBucket|AbortMultipartUpload)$/;
// One question for all of it. Everything in it is ours, so nothing needs to be escaped.
export function question(account: string, now: number) {
  const until = `datetime_leq: "${stamp(now)}"`,
    day = stamp(now).slice(0, 10),
    bucket = `bucketName: "${BUCKET}", ${until}`;
  return `{ viewer { accounts(filter: {accountTag: "${account}"}) {
    worker: workersInvocationsAdaptive(limit: 1000, filter: {scriptName: "${SCRIPT}", ${until}, datetime_geq: "${day}T00:00:00.000Z"}) { sum { requests } }
    use: r2OperationsAdaptiveGroups(limit: 1000, filter: {${bucket}, datetime_geq: "${day.slice(0, 7)}-01T00:00:00.000Z"}) { sum { requests } dimensions { actionType } }
    stored: r2StorageAdaptiveGroups(limit: 1, filter: {${bucket}, datetime_geq: "${stamp(now - 2 * DAY)}"}, orderBy: [datetime_DESC]) { max { objectCount payloadSize metadataSize } dimensions { datetime } }
  } } }`;
}
// null when this is no answer. A part that is missing is null by itself.
export function answerIn(x: unknown, now: number): Cloud | null {
  const data = isObject(x) ? x.data : null,
    viewer = isObject(data) ? data.viewer : null,
    accounts: unknown = isObject(viewer) ? viewer.accounts : null,
    found: unknown = Array.isArray(accounts) ? accounts[0] : null;
  if (!isObject(found)) return null;
  const rows = (k: string) => {
      const list = found[k];
      return Array.isArray(list) ? list.filter(isObject) : null;
    },
    sum = (list: Record<string, unknown>[] | null) =>
      list && list.reduce((n, r) => n + count(isObject(r.sum) ? r.sum.requests : 0), 0),
    kind = (r: Record<string, unknown>) => string(isObject(r.dimensions) ? r.dimensions.actionType : ''),
    use = rows('use'),
    most = rows('stored')?.at(0)?.max;
  return {
    at: stamp(now),
    requests: sum(rows('worker')),
    reads: sum(use && use.filter((r) => READS.test(kind(r)))),
    writes: sum(use && use.filter((r) => !READS.test(kind(r)) && !FREE.test(kind(r)))),
    files: isObject(most) && isCount(most.objectCount) ? most.objectCount : null,
    bytes: isObject(most) && isCount(most.payloadSize) ? most.payloadSize + count(most.metadataSize) : null,
  };
}

export class People {
  declare store: Storage;
  declare keys: Keys;
  declare kept: Promise<Kept> | null;
  declare cloud: Cloud | null;
  declare tried: number; // when Cloudflare was last asked
  declare asking: Promise<void> | null;
  declare asked: Map<string, { all: number; first: number }>;
  declare spell: number;
  constructor(ctx: { storage: Storage }, env: Keys) {
    this.store = ctx.storage;
    this.keys = env;
    this.kept = this.asking = this.cloud = null;
    this.tried = this.spell = 0;
    this.asked = new Map();
  }
  // Once in the life of this object. When it fails, the next one to ask tries again.
  all() {
    return (this.kept ??= this.load().catch((e: unknown) => {
      this.kept = null;
      throw e;
    }));
  }
  async load(): Promise<Kept> {
    const [x, c] = await Promise.all([this.store.get('people'), this.store.get('cloud')]),
      k = isObject(x) ? x : {};
    // The object sleeps after some seconds without anyone. What Cloudflare said is kept over that, or each waking would ask again.
    if (isObject(c)) {
      this.tried = count(c.tried);
      const a = c.cloud,
        or = (n: unknown) => (isCount(n) ? n : null);
      if (isObject(a))
        this.cloud = {
          at: string(a.at),
          requests: or(a.requests),
          reads: or(a.reads),
          writes: or(a.writes),
          files: or(a.files),
          bytes: or(a.bytes),
        };
    }
    return {
      since: string(k.since),
      day: string(k.day),
      checks: count(k.checks),
      today: count(k.today),
      month: string(k.month),
      visits: count(k.visits),
      states: counts(k.states),
      open: counts(k.open),
    };
  }
  // The totals as they are at this moment: a new day or month starts at nothing, and who has left is gone.
  async at(now: number) {
    const k = await this.all(),
      day = stamp(now).slice(0, 10);
    if (!k.since) k.since = day;
    if (k.day !== day) Object.assign(k, { day, checks: 0, today: 0 });
    if (k.month !== day.slice(0, 7)) Object.assign(k, { month: day.slice(0, 7), visits: 0, states: {} });
    k.open = Object.fromEntries(Object.entries(k.open).filter(([slot]) => +slot * SLOT > now));
    return k;
  }
  // Whether one address asks more often than people do. Kept in memory for some minutes and never written down.
  tooMany(who: string, first: boolean, now: number) {
    if (now - this.spell > SPELL || this.asked.size > ADDRESSES) {
      this.asked.clear();
      this.spell = now;
    }
    const n = this.asked.get(who) ?? { all: 0, first: 0 };
    n.all++;
    if (first) n.first++;
    this.asked.set(who, n);
    return n.all > MOST || n.first > MOST_NEW;
  }
  // Asks Cloudflare once in a while, whoever comes by. One question at a time, and one that failed waits as long as one that did not.
  refresh(now: number): Promise<void> {
    const { CLOUDFLARE_ANALYTICS_TOKEN: token, CLOUDFLARE_ACCOUNT_ID: account } = this.keys;
    if (this.asking) return this.asking;
    if (!token || !account || now - this.tried < FRESH) return Promise.resolve();
    this.tried = now;
    this.asking = this.question(token, account.trim(), now)
      // The reason is not written down: what the other side says could hold more than we want in a log.
      .catch(() => {
        console.warn('Cloudflare did not say how much we use');
      })
      .then(() => this.store.put('cloud', { tried: this.tried, cloud: this.cloud }))
      .finally(() => (this.asking = null));
    return this.asking;
  }
  async question(token: string, account: string, now: number) {
    if (!/^[0-9a-f]{32}$/.test(account)) throw Error('no account');
    const r = await fetch(SERVICE, {
        method: 'POST',
        signal: AbortSignal.timeout(PATIENCE),
        headers: { authorization: `Bearer ${token.trim()}`, 'content-type': 'application/json' },
        body: JSON.stringify({ query: question(account, now) }),
      }),
      found = r.ok ? answerIn(await r.json(), now) : null;
    if (!found) throw Error('no answer');
    this.cloud = found;
  }
  requests(now: number) {
    return this.cloud?.at.slice(0, 10) === stamp(now).slice(0, 10) ? this.cloud.requests : null;
  }
  async here(request: Request, now: number) {
    const said = saidIn(await request.text());
    if (!said) return json({}, 'no-store', 400);
    const k = await this.at(now);
    if (this.tooMany(request.headers.get('x-asker') ?? '', said.first, now)) return json({}, 'no-store', 429);
    this.refresh(now).catch(() => {});
    k.checks++;
    if (said.first) {
      k.today++;
      k.visits++;
    }
    if (said.state) k.states[said.state] = (Object.hasOwn(k.states, said.state) ? k.states[said.state] : 0) + 1;
    const again = pace(k.checks, this.requests(now));
    if (again) {
      const slot = Math.ceil((now + again * 1000) / SLOT) + LATE;
      k.open[slot] = (Object.hasOwn(k.open, slot) ? k.open[slot] : 0) + 1;
    }
    await this.store.put('people', k);
    // Tomorrow: not everyone in the same second.
    const midnight = (Math.floor(now / DAY) + 1) * DAY - now;
    return json({ again: again || Math.ceil(midnight / 1000 + Math.random() * 600) }, 'no-store');
  }
  async numbers(now: number) {
    const k = await this.at(now);
    // Someone who looks waits for the first answer. After that they get the one before, and the next person the new one.
    const asking = this.refresh(now).catch(() => {});
    if (!this.cloud) await asking;
    const c = this.cloud;
    return json(
      {
        made: stamp(now),
        // null: too many today to ask how many are still here
        online: pace(k.checks, this.requests(now)) ? Object.values(k.open).reduce((n, m) => n + m, 0) : null,
        today: k.today,
        month: k.visits,
        since: k.since,
        states: Object.entries(k.states)
          .filter(([, n]) => n >= FEWEST)
          .sort((a, b) => b[1] - a[1]),
        connected: !!(this.keys.CLOUDFLARE_ANALYTICS_TOKEN && this.keys.CLOUDFLARE_ACCOUNT_ID),
        cloud: c && now - Date.parse(c.at) < STALE ? c : null,
      },
      'public, max-age=30',
    );
  }
  fetch(request: Request): Promise<Response> {
    return request.method === 'POST' ? this.here(request, Date.now()) : this.numbers(Date.now());
  }
}

// In front of it, in the Worker. Whatever goes wrong there, the map files are not touched by it.
export interface Counter {
  getByName: (name: string) => { fetch: (r: Request) => Promise<Response> };
}
export const aboutPeople = (method: string, key: string) => key === (method === 'POST' ? 'here' : 'status/live.json');
export async function people(request: Request, counter: Counter | undefined): Promise<Response> {
  const none = () => json({}, 'no-store', 503),
    post = request.method === 'POST',
    from = request.headers.get('sec-fetch-site');
  // Another website may not have its visitors counted here.
  if (post && from && from !== 'same-origin') return json({}, 'no-store', 403);
  if (!counter) return none();
  try {
    const body = post ? (await request.text()).slice(0, 101) : undefined,
      headers = { 'x-asker': asker(request.headers.get('cf-connecting-ip')) };
    return await counter
      .getByName('all')
      .fetch(new Request(new URL('/', request.url), { method: post ? 'POST' : 'GET', headers, body }));
  } catch {
    return none();
  }
}
