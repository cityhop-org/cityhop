// The tab "Cityhop" of the developer tools, see debug-panel.ts: how Cityhop itself is doing. What each data job did last, how much is stored, how many counties have each kind of
// data, and which version is online, from files that are public anyway. And roughly how many people are here and how much of Cloudflare we use,
// from worker/people.ts: only totals, see docs/live-numbers.md. Loaded with the first look at that tab.
// Numbers come first, explanations are folded.
// Each part stands on its own: one file that is missing or broken takes nothing else away.
import { isCoverage } from './formats.ts';
import type { CoverageFile } from './formats.ts';
import {
  between,
  fields,
  isBoolean,
  isCount,
  isString,
  list,
  maybe,
  mendFields,
  mending,
  orNull,
  saved,
  sift,
  spare,
  tuple,
} from './read.ts';
import type { Check, Of } from './read.ts';
import { date, reached, totals } from './coverage.ts';
import { raw, unzip } from './net.ts';
import { versionTag, LINKS, VERSION } from './project.ts';
import { el } from './element.ts';
import type { Child } from './element.ts';
import { STATES } from './states.ts';
import { columns, count, CSS as GRAPHS, lanes, share } from './graphs.ts';
import type { Columns, Graph, Lane } from './graphs.ts';
import {
  dayColumns,
  FEW,
  FREE_REQUESTS,
  hourColumns,
  hourWords,
  isDays,
  isHours,
  isLong,
  requestWords,
  runWords,
  storageWords,
  timeline,
  visitWords,
} from './graph-words.ts';
import type { Days } from './graph-words.ts';

// A day, a month or a year that exists, or null. A moment: 2027-01-08T08:41:00Z.
const isDate = (x: unknown): x is string =>
    isString(x) && /^\d{4}(-\d{2}(-\d{2})?)?$/.test(x) && Number.isFinite(Date.parse(x)),
  isMoment = (x: unknown): x is string =>
    isString(x) && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(x) && Number.isFinite(Date.parse(x));
const isInstant = (x: unknown): x is string => isString(x) && Number.isFinite(Date.parse(x));
// From worker/people.ts. online: null while too many are here to ask. cloud: null when Cloudflare has not told us. days and hours are for the
// graphs, and when something is wrong with them the other numbers still show.
const isPeopleParts = fields({
  online: orNull(isCount),
  today: isCount,
  month: isCount,
  since: isDate,
  states: list(tuple(isString, isCount)),
  connected: isBoolean,
  cloud: orNull(
    fields({
      at: isInstant,
      requests: orNull(isCount),
      reads: orNull(isCount),
      writes: orNull(isCount),
      files: orNull(isCount),
      bytes: orNull(isCount),
    }),
  ),
  days: maybe(isDays),
  hours: maybe(isHours),
});
export const isPeople = mending(isPeopleParts, mendFields({ days: spare(isDays), hours: spare(isHours) }));
export type People = Of<typeof isPeopleParts>;
const isRun = fields({
  start: isMoment,
  seconds: isCount,
  ok: isBoolean,
  reason: orNull(isString),
  counties: orNull(isCount),
  files: orNull(isCount),
  bytes: orNull(isCount),
  newest: orNull(isDate),
  next: orNull(isDate),
});
const isJobParts = fields({
    id: isString,
    name: isString,
    where: isString,
    old_after: orNull(between(1, 1e5)),
    runs: list(isRun),
  }),
  isJob = mending(isJobParts, mendFields({ runs: sift(isRun) })),
  isKind = fields({ name: isString, files: isCount, bytes: isCount });
export type Run = Of<typeof isRun>;
export type Job = Of<typeof isJobParts>;
// See docs/tile-format.md for both, made by pipeline/records.py and pipeline/sync.py.
export const isJobs = mending(fields({ made: isMoment, jobs: list(isJob) }), mendFields({ jobs: sift(isJob) }));
export const isStored = mending(fields({ made: isMoment, kinds: list(isKind) }), mendFields({ kinds: sift(isKind) }));
// The versions whose code is online, newest first, see pipeline/keep.py.
const isVersions = fields({ versions: list(fields({ mark: isString })) });

const DAY = 864e5,
  PATIENCE = 3, // days a job on GitHub may be late, as in records.py
  many = (n: number, one: string, more: string) => `${count(n)} ${n === 1 ? one : more}`;
export function size(bytes: number) {
  const units = ['bytes', 'KB', 'MB', 'GB'],
    i = bytes < 1000 ? 0 : Math.min(3, Math.floor(Math.log10(bytes) / 3)),
    n = bytes / 1000 ** i;
  return `${i && n < 10 ? n.toFixed(1) : count(Math.round(n))} ${units[i]}`;
}
export function long(seconds: number) {
  if (seconds < 120) return many(seconds, 'second', 'seconds');
  const min = Math.round(seconds / 60);
  return min < 120 ? `${min} minutes` : `${Math.floor(min / 60)} h ${min % 60} min`;
}
export const ago = (ms: number) => {
  const min = Math.max(0, Math.round(ms / 60e3));
  if (min < 1) return 'just now';
  return min < 90 ? `${many(min, 'minute', 'minutes')} ago` : `${Math.round(min / 60)} hours ago`;
};
// The moment after the last day that '2024', '2025-09' or '2025-09-30' can mean.
function after(d: string) {
  const [y, m, day] = d.split('-').map(Number);
  if (day) return Date.UTC(y, m - 1, day + 1);
  return m ? Date.UTC(y, m, 1) : Date.UTC(y + 1, 0, 1);
}
const sentence = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
export interface State {
  word: string;
  bad: boolean;
  why: string[];
}
// The same rules as troubles() in records.py, but a failure by hand shows here too.
export function stateOf(job: Job, now = Date.now()): State {
  const last = job.runs.at(0);
  if (!last) return { word: 'No record yet', bad: false, why: [] };
  const newest = job.runs.find((r) => r.newest)?.newest,
    found: [word: string, why: string][] = [];
  if (!last.ok) found.push(['Did not work', sentence(last.reason ?? 'we do not know why')]);
  if (last.next && now > after(last.next) + PATIENCE * DAY)
    found.push(['Late', `It should have run on ${date(last.next)}`]);
  if (newest && job.old_after && now > after(newest) + job.old_after * DAY)
    found.push(['Old data', `The newest is from ${date(newest)}`]);
  return { word: found.at(0)?.[0] ?? 'Worked', bad: found.length > 0, why: found.map(([, why]) => why) };
}
export function changed(r: Run) {
  const parts = [
    r.counties ? many(r.counties, 'county', 'counties') : '',
    r.files ? many(r.files, 'file', 'files') : '',
    r.bytes ? size(r.bytes) : '',
  ].filter((t) => t);
  if (parts.length) return parts.join(', ');
  return r.files === 0 ? 'Nothing new' : 'Not known';
}
// 'You are playing the newest version', or that there is a newer one. mark: the first ten letters of a commit.
export function versionWords(mine: string, online: string | undefined) {
  if (!online) return 'We could not ask which version is online.';
  if (!mine) return `Online is ${online.slice(0, 7)}. You are playing a copy on your own computer.`;
  return mine.startsWith(online)
    ? 'This is the version that is online.'
    : `A newer one is online, ${online.slice(0, 7)}. Load the page again to get it.`;
}

// What came of asking for a file: its content, or 'none' when it is not there and 'broken' when it cannot be read.
type Got<T> = T | 'none' | 'broken';
async function get<T>(u: string, is: Check<T>): Promise<Got<T>> {
  let body: ArrayBuffer;
  try {
    body = await raw(u);
  } catch (e) {
    return e instanceof Error && e.message.endsWith(' 404') ? 'none' : 'broken';
  }
  try {
    if (u.endsWith('.gz')) return await unzip(body, is, u);
    const x: unknown = JSON.parse(new TextDecoder().decode(body));
    return saved(is, x) ?? 'broken';
  } catch (e) {
    console.warn(u, e);
    return 'broken';
  }
}

const text = (textContent: string) => el('p', { textContent }),
  small = (textContent: string) => el('small', { textContent }),
  part = (title: string, ...k: Child[]) => el('section', {}, el('h3', { textContent: title }), ...k),
  fold = (title: string, ...k: Child[]) =>
    el('details', {}, el('summary', { textContent: title }), el('div', { className: 'fold' }, ...k)),
  // A name and its number in one line, and below what else there is to say.
  line = (name: string, value: string, ...more: Child[]) =>
    el('li', {}, el('span', { textContent: name }), el('b', { textContent: value }), ...more),
  lines = (...all: HTMLElement[]) => el('ul', { className: 'lines' }, ...all);
const day = (moment: string) => date(moment.slice(0, 10)),
  ran = (r: Run) => `${day(r.start)}, ${long(r.seconds)}`;
function jobRow(job: Job, last: Run) {
  const s = stateOf(job),
    newest = job.runs.find((r) => r.newest)?.newest,
    row = fold(
      job.name,
      lines(
        line('Last run', day(last.start)),
        line('Took', long(last.seconds)),
        line('Changed', last.ok || last.files ? changed(last) : '\u2013'),
        line('Newest data', newest ? date(newest) : '\u2013'),
        line('Next run', last.next ? date(last.next) : 'When someone starts it'),
        line('Runs', job.where),
      ),
      job.runs.length > 1 && el('p', { textContent: `Last ${job.runs.length} runs` }),
      job.runs.length > 1 &&
        el(
          'ul',
          { className: 'older' },
          ...job.runs.map((r) =>
            el('li', {
              textContent: `${ran(r)}. ${r.ok ? changed(r) : `Did not work: ${r.reason ?? 'we do not know why'}`}`,
            }),
          ),
        ),
    );
  row.className = s.bad ? 'job bad' : 'job';
  row.querySelector('summary')?.append(el('b', { className: 'state', textContent: s.word }), ...s.why.map(small));
  return row;
}
// A number with its name over it, and what there is to say about it under it.
const fact = (name: string, value: string, more = '') =>
    el('div', {}, el('dt', { textContent: name }), el('dd', {}, el('b', { textContent: value }), more && small(more))),
  facts = (...all: HTMLElement[]) => el('dl', { className: 'facts' }, ...all),
  known = (n: number | null, words = count) => (n === null ? 'Not known' : words(n)),
  // 100,000 as 100K, for beside a graph.
  brief = (n: number) => n.toLocaleString('en-US', { notation: 'compact' }),
  month = (moment: string) => new Date(moment).toLocaleDateString('en-US', { month: 'long', timeZone: 'UTC' });
// How many days the graphs show, for all of them together, and the graphs to draw again when that changes.
interface Shown {
  most: number;
  graphs: Graph[];
}
function dayGraph(shown: Shown, days: Days, values: (number | null)[], o: Omit<Columns, 'heads' | 'all' | 'shown'>) {
  const g = columns({
    ...o,
    heads: ['Day', o.title],
    all: () => dayColumns(days.first, values),
    shown: () => dayColumns(days.first, values, shown.most),
  });
  shown.graphs.push(g);
  return g.box;
}
function spanPart(shown: Shown, days: Days) {
  const choices: [string, number][] = [
      [`Last ${FEW} days`, FEW],
      [`All ${count(days.visits.length)}`, Infinity],
    ],
    buttons = choices.map(([textContent, most]) => {
      const b = el('button', { type: 'button', textContent, ariaPressed: String(most === shown.most) });
      b.addEventListener('click', () => {
        shown.most = most;
        for (const other of buttons) other.ariaPressed = String(other === b);
        for (const g of shown.graphs) g.redraw();
      });
      return b;
    }),
    row = el('div', { className: 'span' }, ...buttons);
  row.setAttribute('role', 'group');
  row.setAttribute('aria-label', 'How many days the graphs show');
  return row;
}
function peopleGraphs({ days, hours }: People, shown: Shown) {
  const visits = (n: number) => many(n, 'visit', 'visits');
  return [
    days &&
      dayGraph(shown, days, days.visits, {
        title: 'Visits each day',
        answer: visitWords(days),
        say: visits,
        short: brief,
      }),
    hours &&
      columns({
        title: 'People at the same time',
        answer: hourWords(hours),
        heads: ['Hour, in your time', 'Most people at the same time'],
        say: (n) => (n ? `${many(n, 'person', 'people')} at the same time` : 'Nobody'),
        short: brief,
        all: () => hourColumns(hours),
        shown: () => hourColumns(hours),
      }).box,
  ].filter((e) => e !== undefined);
}
function cloudGraphs({ days }: People, shown: Shown) {
  if (!days) return [];
  const has = (n: (number | null)[]) => n.some((x) => x !== null);
  return [
    has(days.requests) &&
      dayGraph(shown, days, days.requests, {
        title: 'Requests each day',
        answer: requestWords(days),
        say: (n) => many(n, 'request', 'requests'),
        short: brief,
        limit: { at: FREE_REQUESTS, text: `${count(FREE_REQUESTS)} are free` },
      }),
    has(days.bytes) &&
      dayGraph(shown, days, days.bytes, {
        title: 'Stored',
        answer: storageWords(days, size),
        say: size,
        short: (n) => (n ? size(n).replace('.0', '') : '0'),
        hill: true,
      }),
  ].filter((e) => e !== false);
}
const COUNTED = LINKS.source + '/blob/main/docs/live-numbers.md',
  // What Cloudflare gives away: developers.cloudflare.com/workers/platform/pricing and /r2/pricing
  FREE = {
    requests: '100,000 a day are free',
    reads: '10 million a month are free',
    writes: '1 million a month are free',
  };
function peoplePart(got: Got<People>, shown: Shown) {
  const title = 'People',
    how = el('a', { textContent: 'What is counted', href: COUNTED, target: '_blank', rel: 'noopener noreferrer' });
  if (typeof got === 'string')
    return part(title, text('The counter does not answer at the moment. The game works the same without it.'));
  // Older than this month, and the first day says nothing.
  const from = got.since.slice(0, 7) === new Date().toISOString().slice(0, 7) && !got.since.endsWith('-01'),
    named = got.states.flatMap(([code, n]) => (STATES[code] ? [line(STATES[code], count(n))] : []));
  return part(
    title,
    facts(
      fact('Online now', got.online === null ? 'Paused' : `~${count(got.online)}`),
      fact('Visits today', `~${count(got.today)}`),
      fact('This month', `~${count(got.month)}`),
    ),
    got.online === null &&
      text('So many visits today that we stopped asking who is online. It goes on at midnight UTC.'),
    got.days && isLong(got.days) && spanPart(shown, got.days),
    ...peopleGraphs(got, shown),
    named.length > 0 && fold('Visits by state, this month', lines(...named), text('From ten visits up.')),
    fold(
      'How we count',
      el(
        'p',
        {},
        `~ means about. ${from ? `Counted since ${date(got.since)}. ` : ''}An open page says that it is here, and we add it up. No cookies, no names, and no addresses are saved. Opening the page again counts again. Days begin at midnight UTC. `,
        how,
        '.',
      ),
    ),
  );
}
function cloudPart(got: Got<People>, shown: Shown) {
  const title = 'Storage and requests';
  if (typeof got === 'string') return part(title, text('These numbers do not load at the moment.'));
  const c = got.cloud,
    graphs = cloudGraphs(got, shown);
  if (!got.connected)
    return part(
      title,
      text('Not connected yet. Reads, writes and requests will show here once they are. Nothing is wrong.'),
      ...graphs,
    );
  if (!c)
    return part(
      title,
      text('Cloudflare, where the map is stored, has not told us yet. Look again in a while.'),
      ...graphs,
    );
  const m = month(c.at);
  return part(
    title,
    facts(
      fact('Requests today', known(c.requests), FREE.requests),
      fact(
        'Stored',
        known(c.bytes, size),
        c.files === null ? 'Number of files not known' : many(c.files, 'file', 'files'),
      ),
      fact(`Reads in ${m}`, known(c.reads), FREE.reads),
      fact(`Writes in ${m}`, known(c.writes), FREE.writes),
    ),
    ...graphs,
    fold(
      'Where this is from',
      text(
        `Requests are for map files and check-ins. Counted by Cloudflare, asked ${ago(Date.now() - Date.parse(c.at))}. Days and months are in UTC.`,
      ),
    ),
  );
}
// One line for each job that has run. A list keeps the last ten runs, so a line can begin later than the job did.
function jobsGraph(jobs: Job[]) {
  const all = jobs
    .filter((j) => j.runs.length)
    .map((j): Lane => ({
      name: j.name,
      runs: j.runs
        .map((r) => ({
          at: Date.parse(r.start),
          ok: r.ok,
          name: day(r.start),
          value: r.ok ? `Worked. ${changed(r)}` : `Did not work: ${r.reason ?? 'we do not know why'}`,
        }))
        .sort((a, b) => a.at - b.at),
    }));
  if (!all.length) return [];
  const { from, feet } = timeline(all, Date.now());
  return [lanes('When they ran', runWords(all), all, from, feet).box];
}
function jobsPart(got: Got<Of<typeof isJobs>>) {
  const title = 'Data jobs';
  if (got === 'none')
    return part(title, text('No job has written down yet how it went. They start to with the next upload.'));
  if (got === 'broken') return part(title, text('The list of jobs did not load. Ask again.'));
  const rows = got.jobs
      .map((job) => ({ job, last: job.runs.at(0), bad: stateOf(job).bad }))
      .sort((a, b) => Number(b.bad) - Number(a.bad)),
    shown = rows.flatMap(({ job, last }) => (last ? [jobRow(job, last)] : [])),
    silent = rows.filter((r) => !r.last).map((r) => r.job.name),
    bad = rows.filter((r) => r.bad).length;
  return part(
    title,
    text(bad ? `${many(bad, 'needs', 'need')} a look.` : 'None needs a look.'),
    ...shown,
    ...jobsGraph(got.jobs),
    fold(
      'What these are',
      text('Programs that fetch public data and bring it here. A job by hand shows up after the next upload.'),
      silent.length > 0 && text(`No record yet: ${silent.join(', ')}.`),
    ),
  );
}
function storedPart(got: Got<Of<typeof isStored>>) {
  const title = 'What is stored';
  if (got === 'none') return part(title, text('Nobody has counted it yet. The next upload does.'));
  if (got === 'broken') return part(title, text('The list of what is stored did not load. Ask again.'));
  const all = got.kinds.reduce((n, k) => ({ files: n.files + k.files, bytes: n.bytes + k.bytes }), {
    files: 0,
    bytes: 0,
  });
  return part(
    title,
    text(`${count(all.files)} files, ${size(all.bytes)}, counted on ${day(got.made)}.`),
    fold(
      'Each kind',
      lines(
        ...[...got.kinds]
          .sort((a, b) => b.bytes - a.bytes)
          .map((k) => line(k.name, size(k.bytes), small(many(k.files, 'file', 'files')))),
      ),
      text('Earlier versions are in it too.'),
    ),
  );
}
function countiesPart(got: Got<CoverageFile>) {
  const title = 'Counties';
  if (got === 'none' || got === 'broken') return part(title, text('The list of counties did not load. Ask again.'));
  const kinds = totals(got)
      .filter((t) => t.counties)
      .sort((a, b) => b.counties - a.counties),
    full = kinds.filter((t) => t.counties === t.of).length;
  return part(
    title,
    text(`${full} of ${many(kinds.length, 'kind', 'kinds')} of data ${full === 1 ? 'is' : 'are'} in every county.`),
    fold(
      'Each kind',
      lines(
        ...kinds.map((t) =>
          line(
            t.name,
            reached(t),
            share(t.counties, t.of),
            t.newest !== 'Not known' && small(`Newest data: ${t.newest}`),
          ),
        ),
      ),
      text(`A full bar is every county. Counted on ${date(got.made)}.`),
    ),
  );
}
function versionPart(got: Got<Of<typeof isVersions>>) {
  const v = versionTag(),
    online = typeof got === 'string' ? undefined : got.versions.at(0)?.mark;
  return part(
    'Version',
    el(
      'p',
      {},
      'You are playing ',
      el('a', { textContent: v.text, href: v.href, target: '_blank', rel: 'noopener noreferrer' }),
      '. ' + versionWords(VERSION.commit, online),
    ),
    el(
      'p',
      {},
      el('a', {
        textContent: 'Did the last checks pass?',
        href: LINKS.source + '/actions',
        target: '_blank',
        rel: 'noopener noreferrer',
      }),
      ' GitHub shows them.',
    ),
  );
}
const CSS = `
#numbers{font-size:13px;line-height:1.5}
#numbers :is(p,ul,dl,dd){margin:0;padding:0;list-style:none}
#numbers :is(p,small){color:var(--muted)}#numbers p{font-size:12px}#numbers small{display:block;font-size:12px;line-height:1.4}
#numbers a{color:var(--text)}
#numbers .facts{display:flex;flex-wrap:wrap;gap:12px 16px;margin:2px 0 4px}
#numbers .facts>div{flex:1 0 auto}#numbers .facts:has(small)>div{flex:1 0 128px;min-width:0}
#numbers .facts dt{font-size:12px;color:var(--muted)}
#numbers .facts b{display:block;font:600 20px/1.3 var(--data);font-variant-numeric:tabular-nums}
#numbers details{margin-top:6px}
#numbers summary{min-height:36px;padding:8px 0;cursor:pointer;font-size:12px;line-height:20px;color:var(--muted)}#numbers summary:hover{color:var(--text)}
#numbers .fold{display:grid;gap:8px;padding-bottom:8px}
#numbers .lines li{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:0 12px;padding:6px 0;border-top:1px solid var(--line)}
#numbers .lines b{font-weight:600;text-align:right;font-variant-numeric:tabular-nums}#numbers .lines :is(small,.share){grid-column:1/-1}
#numbers .job{margin:0;border-top:1px solid var(--line)}#numbers p+.job{margin-top:8px}
#numbers .job summary{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:0 12px;font-size:13px;color:var(--text)}#numbers .job small{grid-column:1/-1}
#numbers .state{font-weight:500;color:var(--muted)}#numbers .state::after{content:"";display:inline-block;width:6px;height:6px;margin:0 2px 3px 10px;border:solid var(--muted);border-width:0 1.5px 1.5px 0;transform:rotate(45deg)}#numbers [open] .state::after{margin-bottom:0;transform:rotate(225deg)}#numbers .bad .state{color:var(--warn)}
#numbers .older{display:grid;gap:4px;font-size:12px;color:var(--muted)}
#numbers .asked{display:flex;align-items:center;justify-content:space-between;gap:12px}
#numbers .asked button{min-height:36px;padding:0 12px;font-size:12px;letter-spacing:0;text-transform:none}
@media(max-width:700px){#numbers :is(summary,.span button,.asked button){min-height:40px}#numbers summary{padding:10px 0}}
`;
let dressed = false;
// Fills the tab with numbers fetched at this moment. They are asked for again when someone says so, or comes back to the tab: see debug-panel.ts.
export async function numbers(root: HTMLElement) {
  if (!dressed) document.head.append(el('style', { textContent: CSS + GRAPHS }));
  dressed = true;
  delete root.dataset.ready;
  if (!root.firstChild) root.append(el('section', {}, text('Loading')));
  const [people, jobs, stored, counties, versions] = await Promise.all([
    get('us/status/live.json', isPeople),
    get('us/status/jobs.json', isJobs),
    get('us/status/storage.json', isStored),
    get('coverage.json.gz', isCoverage),
    get('versions.json', isVersions),
  ]);
  const shown: Shown = { most: FEW, graphs: [] },
    again = el('button', {
      type: 'button',
      textContent: 'Ask again',
      onclick: () => {
        again.disabled = true;
        void numbers(root);
      },
    }),
    time = new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  root.replaceChildren(
    peoplePart(people, shown),
    cloudPart(people, shown),
    jobsPart(jobs),
    storedPart(stored),
    countiesPart(counties),
    versionPart(versions),
    el('section', { className: 'asked' }, text(`Asked at ${time}. We follow nobody.`), again),
  );
  root.dataset.ready = 'yes';
}
