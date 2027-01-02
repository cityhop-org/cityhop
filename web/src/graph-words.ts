// What the graphs in the developer tools are about: from the numbers of worker/people.ts to days and hours with a name, and the sentence over each graph.
// Only numbers and words, no page. Days are in UTC, as Cloudflare counts them. Hours are in the time of whoever looks.
import { fields, isCount, isString, list, orNull } from './read.ts';
import type { Check, Of } from './read.ts';
import type { Column, Lane } from './graphs.ts';
const DAY = 864e5,
  HOUR = 36e5,
  WEEK = 7,
  MONTH = 30, // days that are shown at first
  YEARS = 1000; // more days than the Worker ever keeps: then it is no answer of ours
export const FREE_REQUESTS = 100_000; // a day: developers.cloudflare.com/workers/platform/limits
type Numbers = (number | null)[];
const isNumbers: Check<Numbers> = list(orNull(isCount)),
  isStart = (x: unknown): x is string => isString(x) && Number.isFinite(Date.parse(x)),
  areDays = fields({ first: isStart, visits: isNumbers, requests: isNumbers, bytes: isNumbers }),
  areHours = fields({ first: isStart, online: isNumbers });
export type Days = Of<typeof areDays>;
export type Hours = Of<typeof areHours>;
// Oldest first, one for each day without a hole, the last is today. null: nobody counted it.
export const isDays = (x: unknown): x is Days =>
  areDays(x) &&
  x.visits.length > 0 &&
  x.visits.length <= YEARS &&
  [x.requests, x.bytes].every((n) => n.length === x.visits.length);
export const isHours = (x: unknown): x is Hours => areHours(x) && x.online.length > 0 && x.online.length <= YEARS;

const utc = (at: number, o: Intl.DateTimeFormatOptions) =>
  new Date(at).toLocaleDateString('en-US', { timeZone: 'UTC', ...o });
const whole = (at: number) => utc(at, { month: 'short', day: 'numeric', year: 'numeric' }),
  short = (at: number) => utc(at, { month: 'short', day: 'numeric' });
// Which days get a word: today, the first, and some between. Over months it is the first day of each.
function foot(at: number, i: number, n: number) {
  const back = n - 1 - i;
  if (!back) return 'Today';
  if (n > 2 * MONTH) {
    const d = new Date(at);
    if (d.getUTCDate() !== 1) return undefined;
    return utc(at, d.getUTCMonth() ? { month: 'short' } : { month: 'short', year: 'numeric' });
  }
  return !i || back % (n > WEEK ? WEEK : 1) === 0 ? short(at) : undefined;
}
// The last days, `most` at most. A graph of one or two days would look broken, so there are seven at least: those before are not counted.
export function dayColumns(first: string, values: Numbers, most = Infinity): Column[] {
  const n = Math.min(most, Math.max(WEEK, values.length)),
    skip = values.length - n,
    start = Date.parse(first);
  return Array.from({ length: n }, (_, i) => {
    const at = start + (skip + i) * DAY;
    return {
      name: i === n - 1 ? `Today, ${short(at)}, so far` : whole(at),
      value: values[skip + i] ?? null,
      foot: foot(at, i, n),
      first: i === n - 1 || !i,
    };
  });
}
export const isLong = (d: Days) => d.visits.length > MONTH;
export const FEW = MONTH;
const clock = (at: number) => new Date(at).toLocaleTimeString('en-US', { hour: 'numeric' }),
  localDay = (at: number) => new Date(at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
export function hourColumns({ first, online }: Hours): Column[] {
  return online.map((value, i) => {
    const at = Date.parse(first) + i * HOUR,
      hour = new Date(at).getHours();
    return {
      name: `${localDay(at)}, ${clock(at)} to ${clock(at + HOUR)}`,
      value,
      foot: hour % 6 ? undefined : (hour ? clock : localDay)(at),
      first: !hour,
      line: !hour,
    };
  });
}

// The highest, and the last one of those. i: -1 when nobody counted.
function top(values: Numbers) {
  return values.reduce((best, n, i) => (n !== null && n >= best.n ? { i, n } : best), { i: -1, n: 0 });
}
const on = (first: string, i: number) => whole(Date.parse(first) + i * DAY),
  many = (n: number, one: string) => `${n.toLocaleString('en-US')} ${n === 1 ? one : one + 's'}`;
// Where the highest of the days before today is, or that there is none yet.
function before(first: string, values: Numbers) {
  const t = top(values.slice(0, -1));
  return t.i < 0
    ? 'This is the first day we know.'
    : `The most was ${t.n.toLocaleString('en-US')}, on ${on(first, t.i)}.`;
}
export const visitWords = ({ first, visits }: Days) =>
  `About ${many(visits.at(-1) ?? 0, 'visit')} today so far. ${before(first, visits)}`;
export function requestWords({ first, requests }: Days) {
  const n = requests.at(-1) ?? null;
  if (n === null) return `Today is not known yet. ${before(first, requests)}`;
  const part = (100 * n) / FREE_REQUESTS,
    percent = part > 0 && part < 1 ? 'less than 1' : String(Math.round(part));
  return `${many(n, 'request')} today so far, ${percent}% of what is free. ${before(first, requests)}`;
}
export function storageWords({ first, bytes }: Days, size: (n: number) => string) {
  const known = bytes.flatMap((n, i) => (n === null ? [] : [{ n, i }])),
    a = known.at(0),
    b = known.at(-1);
  if (!a || !b) return '';
  const now = `${size(b.n)} ${b.i === bytes.length - 1 ? 'now' : `on ${on(first, b.i)}`}`;
  if (a === b) return `${now}. This is the first day we know.`;
  const more = b.n - a.n;
  return more
    ? `${now}, ${size(Math.abs(more))} ${more > 0 ? 'more' : 'less'} than on ${on(first, a.i)}.`
    : `${now}, as much as on ${on(first, a.i)}.`;
}
export function hourWords({ first, online }: Hours) {
  const start = Date.parse(first),
    dayOf = (i: number) => localDay(start + i * HOUR),
    today = dayOf(online.length - 1),
    yesterday = localDay(start + (online.length - 1) * HOUR - DAY),
    of = (day: string) => top(online.map((n, i) => (dayOf(i) === day ? n : null))),
    a = of(today),
    b = of(yesterday),
    at = (i: number) => clock(start + i * HOUR);
  return [
    a.n ? `At most ${a.n.toLocaleString('en-US')} at the same time today, around ${at(a.i)}.` : 'Nobody yet today.',
    b.n ? `Yesterday it was ${b.n.toLocaleString('en-US')}, around ${at(b.i)}.` : '',
  ]
    .filter((t) => t)
    .join(' ');
}
export function runWords(lanes: Lane[]) {
  const all = lanes.flatMap((l) => l.runs),
    bad = all.filter((r) => !r.ok).sort((a, b) => b.at - a.at),
    since = Math.min(...all.map((r) => r.at)),
    n = `${many(all.length, 'run')} since ${whole(since)}`;
  if (!bad.length) return `${n}, and ${all.length === 1 ? 'it' : 'all of them'} worked.`;
  return `${bad.length} of ${n} did not work, the last one on ${whole(bad[0].at)}.`;
}
// Where the line of time begins, a week ago at least, and the words under it.
export function timeline(lanes: Lane[], now: number) {
  const first = Math.min(now - WEEK * DAY, ...lanes.flatMap((l) => l.runs.map((r) => r.at))),
    from = Math.floor(first / DAY) * DAY,
    days = Math.floor((now - from) / DAY),
    step = Math.max(1, Math.ceil(days / 6)),
    feet: [number, string][] = [
      [now, 'Today'],
      [from, short(from)],
    ];
  for (let d = step; d < days; d += step) feet.push([from + d * DAY, short(from + d * DAY)]);
  return { from, feet };
}
