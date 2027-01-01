// The "Live numbers" window: how Cityhop itself is doing. What each data job did last, how much is stored, how many counties have each kind of
// data, and which version is online. Everything comes from files that are public anyway, so nobody is counted. Loaded when first opened.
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
  mendFields,
  mending,
  orNull,
  saved,
  sift,
} from './read.ts';
import type { Check, Of } from './read.ts';
import { date, reached, totals } from './coverage.ts';
import { raw, unzip } from './net.ts';
import { versionTag, LINKS, VERSION } from './project.ts';

// A day, a month or a year that exists, or null. A moment: 2027-01-08T08:41:00Z.
const isDate = (x: unknown): x is string =>
    isString(x) && /^\d{4}(-\d{2}(-\d{2})?)?$/.test(x) && Number.isFinite(Date.parse(x)),
  isMoment = (x: unknown): x is string =>
    isString(x) && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(x) && Number.isFinite(Date.parse(x));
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
  count = (n: number) => n.toLocaleString('en-US'),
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

const el = <K extends keyof HTMLElementTagNameMap>(
    t: K,
    p: Partial<HTMLElementTagNameMap[K]> = {},
    ...k: (Node | string)[]
  ): HTMLElementTagNameMap[K] => {
    const e = Object.assign(document.createElement(t), p);
    e.append(...k);
    return e;
  },
  text = (textContent: string) => el('p', { textContent }),
  cell = (label: string, ...k: (Node | string)[]) => {
    const e = el('td', {}, ...k);
    e.dataset.label = label;
    return e;
  },
  table = (heads: string[], rows: HTMLElement[]) =>
    el(
      'table',
      { className: 'cover us' },
      el('thead', {}, el('tr', {}, ...heads.map((textContent) => el('th', { scope: 'col', textContent })))),
      el('tbody', {}, ...rows),
    ),
  part = (title: string, ...k: (Node | string)[]) => el('section', {}, el('h3', { textContent: title }), ...k);
const day = (moment: string) => date(moment.slice(0, 10)),
  ran = (r: Run) => `${day(r.start)}, ${long(r.seconds)}`;
function jobRow(job: Job, last: Run) {
  const s = stateOf(job),
    newest = job.runs.find((r) => r.newest)?.newest,
    older = el(
      'details',
      {},
      el('summary', { textContent: `Last ${job.runs.length} runs` }),
      el(
        'ul',
        {},
        ...job.runs.map((r) =>
          el('li', {
            textContent: `${ran(r)}. ${r.ok ? changed(r) : `Did not work: ${r.reason ?? 'we do not know why'}`}`,
          }),
        ),
      ),
    );
  return el(
    'tr',
    { className: s.bad ? 'yes bad' : 'yes' },
    el('th', { scope: 'row' }, el('b', { textContent: job.name }), ...(job.runs.length > 1 ? [older] : [])),
    cell(
      'State',
      el('b', { className: 'state', textContent: s.word }),
      ...s.why.map((w) => el('small', { textContent: w })),
    ),
    cell('Last run', day(last.start), el('small', { textContent: `${long(last.seconds)}. ${job.where}` })),
    cell('Changed', last.ok || last.files ? changed(last) : '\u2013'),
    cell('Newest data', newest ? date(newest) : '\u2013'),
    cell('Next run', last.next ? date(last.next) : 'When someone starts it'),
  );
}
function jobsPart(got: Got<Of<typeof isJobs>>) {
  const title = 'Data jobs';
  if (got === 'none')
    return part(title, text('No job has written down yet how it went. They start to with the next upload.'));
  if (got === 'broken') return part(title, text('The list of jobs did not load. Close this and try again.'));
  const rows = got.jobs
      .map((job) => ({ job, last: job.runs.at(0), bad: stateOf(job).bad }))
      .sort((a, b) => Number(b.bad) - Number(a.bad)),
    shown = rows.flatMap(({ job, last }) => (last ? [jobRow(job, last)] : [])),
    silent = rows.filter((r) => !r.last).map((r) => r.job.name),
    bad = rows.filter((r) => r.bad).length;
  return part(
    title,
    text(
      `Programs that fetch public data and bring it here. ${bad ? `${many(bad, 'needs', 'need')} a look.` : 'None needs a look.'} A job by hand shows up after the next upload.`,
    ),
    table(['Job', 'State', 'Last run', 'Changed', 'Newest data', 'Next run'], shown),
    ...(silent.length ? [el('p', { className: 'per', textContent: `No record yet: ${silent.join(', ')}.` })] : []),
  );
}
function storedPart(got: Got<Of<typeof isStored>>) {
  const title = 'Storage';
  if (got === 'none') return part(title, text('Nobody has counted it yet. The next upload does.'));
  if (got === 'broken') return part(title, text('The list of what is stored did not load. Close this and try again.'));
  const all = got.kinds.reduce((n, k) => ({ files: n.files + k.files, bytes: n.bytes + k.bytes }), {
    files: 0,
    bytes: 0,
  });
  return part(
    title,
    text(
      `${count(all.files)} files, ${size(all.bytes)} in all, counted on ${day(got.made)}. Earlier versions are in it too.`,
    ),
    table(
      ['Kind', 'Files', 'Size'],
      [...got.kinds]
        .sort((a, b) => b.bytes - a.bytes)
        .map((k) =>
          el(
            'tr',
            { className: 'yes' },
            el('th', { scope: 'row' }, el('b', { textContent: k.name })),
            cell('Files', count(k.files)),
            cell('Size', size(k.bytes)),
          ),
        ),
    ),
  );
}
function countiesPart(got: Got<CoverageFile>) {
  const title = 'Counties';
  if (got === 'none' || got === 'broken')
    return part(title, text('The list of counties did not load. Close this and try again.'));
  return part(
    title,
    text(`How many of the US counties have each kind of data. Counted on ${date(got.made)}.`),
    table(
      ['Kind', 'Counties', 'Newest data'],
      totals(got)
        .filter((t) => t.counties)
        .sort((a, b) => b.counties - a.counties)
        .map((t) =>
          el(
            'tr',
            { className: 'yes' },
            el('th', { scope: 'row' }, el('b', { textContent: t.name })),
            cell('Counties', reached(t)),
            cell('Newest data', t.newest),
          ),
        ),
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
// What only this window needs, so that it does not come with every start. The rest is that of "What covers this place", in style.css.
const CSS = `
#numbers .bad .state{color:var(--warn)}
#numbers .cover.us tbody th{width:30%}
#numbers summary{min-height:28px;padding:4px 0;cursor:pointer;font-size:13px;color:var(--muted)}
#numbers ul{margin:0;padding-left:18px;font-size:13px;color:var(--muted)}
`;
// Opens the window with numbers fetched at this moment.
export async function numbers() {
  document.getElementById('numbers')?.remove();
  const d = el('dialog', { id: 'numbers' }),
    title = el('h2', { textContent: 'Live numbers', tabIndex: -1, id: 'nut' }),
    body = el('div', { className: 'in' }, text('Loading'));
  d.setAttribute('aria-labelledby', 'nut');
  d.append(
    el('style', { textContent: CSS }),
    el(
      'header',
      {},
      title,
      el('button', {
        type: 'button',
        textContent: 'Back to the ride',
        onclick: () => {
          d.close();
        },
      }),
    ),
    body,
  );
  d.onclick = (e) => {
    if (e.target === d) d.close();
  };
  document.body.append(d);
  d.showModal();
  title.focus();
  const [jobs, stored, counties, versions] = await Promise.all([
    get('us/status/jobs.json', isJobs),
    get('us/status/storage.json', isStored),
    get('coverage.json.gz', isCoverage),
    get('versions.json', isVersions),
  ]);
  body.replaceChildren(
    el('p', { textContent: 'How Cityhop itself is doing. We do not count or follow the people who play.' }),
    jobsPart(jobs),
    storedPart(stored),
    countiesPart(counties),
    versionPart(versions),
  );
  d.dataset.ready = 'yes';
}
