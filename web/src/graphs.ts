// The graphs in the developer tools, drawn as SVG without a library. Each has a title, the answer in a sentence, the graph, and the same numbers as
// a table. They are made for a panel about 300 px wide: few lines and few words, and the exact number of what is under the finger. What is under the mouse or the finger, or picked with the arrow keys,
// says its exact number.
// Nobody counted is never drawn as nothing: such days are gray. Only numbers.ts uses this, so it comes with that tab and not before.
import { el } from './element.ts';
import type { Child } from './element.ts';
const NS = 'http://www.w3.org/2000/svg',
  HIGH = 84, // px, from the line at zero to the top
  TOP = 20,
  FOOT = 24,
  LETTER = 7.4, // how wide one is at most, in the 12 px these words have
  GAP = 30, // px between two of them
  FULL = 24, // the widest bar
  THIN = 3; // px for one day, and below that bars become one shape
export const count = (n: number) => n.toLocaleString('en-US');

// Where the lines go: 0, and then one or two round numbers of which the last is not below `most`.
export function marks(most: number) {
  const rough = Math.max(1, most) / 2,
    ten = 10 ** Math.floor(Math.log10(rough)),
    step = Math.max(1, ten * ([1, 2, 5].find((n) => n * ten >= rough) ?? 10)),
    all = [0];
  while (all[all.length - 1] < most || all.length < 2) all.push(all.length * step);
  return all;
}
// Words along the foot, the important ones first: one that would run into another is left out.
export function fit(words: [x: number, text: string][], left: number, right: number) {
  const put: { x: number; text: string; half: number }[] = [];
  for (const [at, text] of words) {
    const half = (text.length * LETTER) / 2,
      x = Math.max(left + half, Math.min(right - half, at));
    if (put.every((p) => Math.abs(x - p.x) >= half + p.half + GAP)) put.push({ x, text, half });
  }
  return put;
}

function svg(name: string, set: Record<string, string | number>, ...inside: (Node | string)[]) {
  const e = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(set)) e.setAttribute(k, String(v));
  e.append(...inside);
  return e;
}
const word = (x: number, y: number, text: string, anchor = 'middle', name = '') =>
  svg('text', { x, y, 'text-anchor': anchor, class: name }, text);

// Something to point at: where it is, what it is called, its number in words, and the box that lights up.
interface Stop {
  x: number;
  y: number;
  name: string;
  value: string;
  box: [x: number, y: number, width: number, height: number];
}
interface Drawn {
  height: number;
  marks: Element[];
  stops: Stop[];
}
export interface Graph {
  box: HTMLElement;
  redraw: () => void;
}
const near = (s: Stop, x: number, y: number, flat: boolean) => Math.abs(s.x - x) + (flat ? 0 : 3 * Math.abs(s.y - y));
// flat: only how far to the right the pointer is counts, as it does for days.
function stage(title: string, answer: string, flat: boolean, draw: (width: number) => Drawn, ...more: Child[]) {
  const picture = svg('svg', { 'aria-hidden': 'true' }),
    light = svg('rect', { class: 'on' }),
    big = el('b'),
    small = el('span'),
    tip = el('div', { className: 'tag', hidden: true }, big, small),
    box = el('div', { className: 'graph', tabIndex: 0 }, tip);
  let stops: Stop[] = [],
    at = -1,
    width = 0;
  box.setAttribute('role', 'slider');
  box.setAttribute('aria-label', title);
  box.prepend(picture);
  function pick(i: number, show: boolean) {
    const s = stops.at(Math.max(0, Math.min(stops.length - 1, i)));
    if (!s) return;
    at = stops.indexOf(s);
    box.setAttribute('aria-valuemin', '1');
    box.setAttribute('aria-valuemax', String(stops.length));
    box.setAttribute('aria-valuenow', String(at + 1));
    box.setAttribute('aria-valuetext', `${s.name}: ${s.value}`);
    tip.hidden = !show;
    light.toggleAttribute('hidden', !show);
    if (!show) return;
    big.textContent = s.value;
    small.textContent = s.name;
    ['x', 'y', 'width', 'height'].forEach((k, j) => {
      light.setAttribute(k, String(s.box[j]));
    });
    const half = tip.offsetWidth / 2;
    tip.style.left = `${Math.max(half, Math.min(width - half, s.x))}px`;
    tip.style.top = `${s.y}px`;
  }
  const hide = () => {
      pick(at, false);
    },
    point = (e: PointerEvent) => {
      const r = box.getBoundingClientRect(),
        far = stops.map((s) => near(s, e.clientX - r.left, e.clientY - r.top, flat));
      pick(far.indexOf(Math.min(...far)), true);
    },
    redraw = () => {
      if (!width) return;
      const d = draw(width);
      stops = d.stops;
      picture.setAttribute('width', String(width));
      picture.setAttribute('height', String(d.height));
      picture.replaceChildren(light, ...d.marks);
      at = stops.length - 1;
      hide();
    };
  box.addEventListener('pointermove', point);
  box.addEventListener('pointerdown', point);
  // A click does not take the focus: the arrow keys go on riding, until someone comes here with the keyboard.
  box.addEventListener('mousedown', (e) => {
    e.preventDefault();
  });
  // A finger that is lifted leaves too, and its number should stay to be read.
  box.addEventListener('pointerleave', (e) => {
    if (e.pointerType === 'mouse' && document.activeElement !== box) hide();
  });
  box.addEventListener('focus', () => {
    pick(at, true);
  });
  box.addEventListener('blur', hide);
  box.addEventListener('keydown', (e) => {
    const to = new Map([
      ['ArrowLeft', at - 1],
      ['ArrowDown', at - 1],
      ['ArrowRight', at + 1],
      ['ArrowUp', at + 1],
      ['PageDown', at - 7],
      ['PageUp', at + 7],
      ['Home', 0],
      ['End', stops.length - 1],
    ]).get(e.key);
    if (to === undefined) return;
    e.preventDefault();
    e.stopPropagation();
    pick(to, true);
  });
  new ResizeObserver(() => {
    const now = Math.floor(box.clientWidth);
    if (now === width) return;
    width = now;
    redraw();
  }).observe(box);
  return {
    box: el(
      'div',
      { className: 'ask' },
      el('h4', { textContent: title }),
      el('p', { textContent: answer }),
      box,
      ...more,
    ),
    redraw,
  };
}

// The same numbers as a table. A year of rows is only made when someone opens it.
function sheet(heads: [string, string], rows: () => [string, string][]) {
  const inside = el('div', { className: 'rows', tabIndex: 0 }),
    d = el('details', {}, el('summary', { textContent: 'As a table' }), inside);
  inside.setAttribute('role', 'region');
  inside.setAttribute('aria-label', heads.join(' and '));
  d.addEventListener('toggle', () => {
    if (!d.open || inside.firstChild) return;
    inside.append(
      el(
        'table',
        {},
        el('thead', {}, el('tr', {}, ...heads.map((textContent) => el('th', { scope: 'col', textContent })))),
        el(
          'tbody',
          {},
          ...rows().map(([name, textContent]) =>
            el('tr', {}, el('th', { scope: 'row', textContent: name }), el('td', { textContent })),
          ),
        ),
      ),
    );
  });
  return d;
}
const key = (shape: Element, text: string) => {
    const s = svg('svg', { width: 14, height: 14, 'aria-hidden': 'true' }, shape);
    return el('span', {}, s, text);
  },
  keys = (...all: HTMLElement[]) => el('p', { className: 'key' }, ...all);

// One after the other in time: a day or an hour each.
export interface Column {
  name: string; // the whole name of the day or hour
  value: number | null; // null: not counted
  foot?: string; // what stands under it, if there is room
  first?: boolean; // and before the other words
  line?: boolean; // where a new day begins
}
export interface Columns {
  title: string;
  answer: string;
  heads: [string, string]; // of the table
  say: (n: number) => string; // 12 to '12 visits'
  short: (n: number) => string; // the same beside the graph, without the unit when the title has it
  all: () => Column[];
  shown: () => Column[]; // the part that is drawn now
  limit?: { at: number; text: string };
  hill?: boolean; // an amount that goes on from day to day, and not a count of each day
}
const NOT = 'Not counted';
// One bar, or from `left` to `right` without a gap when there is no room for bars.
function shapes(c: Column[], x: (i: number) => number, y: (n: number) => number, slot: number) {
  const foot = y(0),
    top = (n: number) => (n ? Math.min(y(n), foot - 2) : foot);
  if (slot >= THIN) {
    const w = Math.min(FULL, slot - Math.min(2, slot / 3));
    return c.flatMap(({ value }, i) =>
      value ? [svg('rect', { x: x(i) - w / 2, y: top(value), width: w, height: foot - top(value), class: 'bar' })] : [],
    );
  }
  const d = c.map(({ value }, i) => (value ? `M${x(i) - slot / 2} ${foot}V${top(value)}h${slot}V${foot}z` : ''));
  return [svg('path', { d: d.join(''), class: 'bar' })];
}
// A line with the room under it filled, in pieces where days are missing. A day on its own is a dot.
function hill(c: Column[], x: (i: number) => number, y: (n: number) => number) {
  const pieces: [number, number][][] = [];
  c.forEach(({ value }, i) => {
    if (value === null) return;
    if (!i || c[i - 1].value === null) pieces.push([]);
    pieces[pieces.length - 1].push([x(i), y(value)]);
  });
  const last = pieces.at(-1)?.at(-1);
  return [
    ...pieces.flatMap((p) => {
      if (p.length < 2) return [svg('circle', { cx: p[0][0], cy: p[0][1], r: 4, class: 'bar' })];
      const line = 'M' + p.map(([a, b]) => `${a} ${b}`).join('L');
      return [
        svg('path', { d: `${line}V${y(0)}H${p[0][0]}z`, class: 'under' }),
        svg('path', { d: line, class: 'line' }),
      ];
    }),
    ...(last ? [svg('circle', { cx: last[0], cy: last[1], r: 4, class: 'bar' })] : []),
  ];
}
export function columns(o: Columns): Graph {
  const { limit } = o;
  function draw(width: number): Drawn {
    const c = o.shown(),
      lines = marks(Math.max(limit?.at ?? 0, ...c.map((d) => d.value ?? 0))),
      most = lines[lines.length - 1],
      left = Math.ceil(Math.max(...lines.map((n) => o.short(n).length)) * LETTER) + 8,
      slot = (width - left) / c.length,
      x = (i: number) => left + slot * (i + 0.5),
      y = (n: number) => TOP + HIGH * (1 - n / most),
      foot = TOP + HIGH,
      said = c.flatMap((d, i): [number, string, boolean][] => (d.foot ? [[x(i), d.foot, !!d.first]] : [])),
      words = fit(
        [...said.filter((w) => w[2]), ...said.filter((w) => !w[2])].map(([at, text]) => [at, text]),
        left,
        width,
      );
    return {
      height: foot + FOOT,
      marks: [
        ...c.flatMap((d, i) =>
          d.value === null
            ? [svg('rect', { x: x(i) - slot / 2, y: TOP, width: slot, height: HIGH, class: 'not' })]
            : [],
        ),
        ...lines.flatMap((n) => [
          svg('path', { d: `M${left} ${y(n)}H${width}`, class: n ? 'grid' : 'grid foot' }),
          word(left - 8, y(n) + 4, o.short(n), 'end'),
        ]),
        ...c.flatMap((d, i) =>
          d.line && i ? [svg('path', { d: `M${x(i) - slot / 2} ${TOP}V${foot + 6}`, class: 'grid foot' })] : [],
        ),
        ...(o.hill ? hill(c, x, y) : shapes(c, x, y, slot)),
        ...(limit
          ? [
              svg('path', { d: `M${left} ${y(limit.at)}H${width}`, class: 'limit' }),
              word(width, y(limit.at) - 6, limit.text, 'end', 'strong'),
            ]
          : []),
        ...words.map((w) => word(w.x, foot + 18, w.text)),
      ],
      stops: c.map((d, i) => ({
        x: x(i),
        y: y(d.value ?? 0),
        name: d.name,
        value: d.value === null ? NOT : o.say(d.value),
        box: [x(i) - Math.max(slot, 3) / 2, TOP, Math.max(slot, 3), HIGH],
      })),
    };
  }
  const gray = keys(key(svg('rect', { width: 14, height: 14, class: 'not' }), NOT)),
    table = sheet(o.heads, () =>
      o
        .all()
        .map((c): [string, string] => [c.name, c.value === null ? NOT : o.say(c.value)])
        .reverse(),
    ),
    g = stage(
      o.title,
      o.answer,
      true,
      (width) => {
        gray.hidden = o.shown().every((c) => c.value !== null);
        return draw(width);
      },
      gray,
      table,
    );
  return g;
}

// What ran when, a line for each job.
export interface Lane {
  name: string;
  runs: { at: number; ok: boolean; name: string; value: string }[]; // oldest first
}
const DAY = 864e5,
  LANE = 44, // px for each job: its name, and its line below
  cross = (x: number, y: number) =>
    svg('path', { d: `M${x - 5} ${y - 5}l10 10M${x + 5} ${y - 5}l-10 10`, class: 'cross' }),
  dot = (x: number, y: number) => svg('circle', { cx: x, cy: y, r: 5, class: 'bar' });
// Runs so close together that their marks would touch become one. It is a cross when one of them did not work.
export function together(runs: Lane['runs'], x: (at: number) => number) {
  const all: { x: number; runs: Lane['runs'] }[] = [];
  for (const r of runs) {
    const last = all.at(-1);
    if (last && x(r.at) - last.x < 14) last.runs.push(r);
    else all.push({ x: x(r.at), runs: [r] });
  }
  return all;
}
function runWords(runs: Lane['runs']) {
  const bad = runs.filter((r) => !r.ok).length,
    [a, b] = [runs[0], runs[runs.length - 1]];
  if (runs.length === 1) return { name: a.name, value: a.value };
  return {
    name: a.name === b.name ? a.name : `${a.name} to ${b.name}`,
    value: `${runs.length} runs, ${bad ? `${bad} did not work` : 'all worked'}`,
  };
}
// from: where the line begins. feet: the words under it.
export function lanes(title: string, answer: string, all: Lane[], from: number, feet: [number, string][]): Graph {
  const until = Date.now();
  return stage(
    title,
    answer,
    false,
    (width) => {
      const left = 8,
        x = (at: number) => left + ((width - left - 8) * (at - from)) / Math.max(DAY, until - from),
        y = (i: number) => LANE * (i + 1) - 14,
        foot = LANE * all.length;
      return {
        height: foot + FOOT,
        marks: [
          ...all.flatMap((lane, i) => [
            svg('path', { d: `M${left} ${y(i)}H${width}`, class: 'grid' }),
            word(0, y(i) - 14, lane.name, 'start', 'strong'),
            ...together(lane.runs, x).map((m) => (m.runs.every((r) => r.ok) ? dot : cross)(m.x, y(i))),
          ]),
          ...fit(
            feet.map(([at, text]) => [x(at), text]),
            left,
            width,
          ).map((w) => word(w.x, foot + 16, w.text)),
        ],
        stops: all.flatMap((lane, i) =>
          together(lane.runs, x).map((m): Stop => {
            const w = runWords(m.runs);
            return {
              x: m.x,
              y: y(i) - 8,
              name: `${lane.name}, ${w.name}`,
              value: w.value,
              box: [m.x - 11, y(i) - 11, 22, 22],
            };
          }),
        ),
      };
    },
    keys(key(dot(7, 7), 'Worked'), key(cross(7, 7), 'Did not work')),
  );
}
// How much of the whole, for a row of a table that has the number beside it.
export const share = (part: number, whole: number) =>
  svg(
    'svg',
    { class: 'share', 'aria-hidden': 'true' },
    svg('rect', { width: '100%', height: '100%', class: 'not' }),
    svg('rect', { width: `${whole ? (100 * part) / whole : 0}%`, height: '100%', class: 'bar' }),
  );

export const CSS = `
#numbers .ask{margin:16px 0 0}
#numbers h4{margin:0;font:600 13px/1.4 var(--ui)}
#numbers .ask>p{margin:2px 0 6px;font-size:12px}
#numbers .graph{position:relative;cursor:crosshair;touch-action:pan-y;user-select:none;-webkit-user-select:none}
#numbers .graph>svg{display:block;overflow:visible}
#numbers .graph text{font:12px var(--ui);fill:var(--muted);font-variant-numeric:tabular-nums}
#numbers .graph .strong{fill:var(--text)}
#numbers .bar{fill:var(--sale)}
#numbers .line{fill:none;stroke:var(--sale);stroke-width:2;stroke-linejoin:round}
#numbers .under{fill:var(--sale);opacity:.14}
#numbers .not{fill:var(--muted);opacity:.16}
#numbers .grid{fill:none;stroke:var(--line)}
#numbers .foot{stroke:var(--line-strong)}
#numbers .limit{stroke:var(--text);stroke-width:1.5;stroke-dasharray:6 4}
#numbers .cross{fill:none;stroke:var(--warn);stroke-width:3}
#numbers .on{fill:var(--text);opacity:.18}
#numbers .tag{position:absolute;z-index:1;transform:translate(-50%,calc(-100% - 8px));width:max-content;max-width:min(260px,100%);padding:6px 10px;border:1px solid var(--line-strong);border-radius:var(--r-in);background:var(--bg);font-size:12.5px;line-height:1.4;pointer-events:none}
#numbers .tag b{display:block;font-weight:600}
#numbers .tag span{color:var(--muted)}
#numbers .key{display:flex;flex-wrap:wrap;gap:4px 16px;margin:4px 0 0;font-size:12px}
#numbers .key span{display:flex;gap:6px;align-items:center}
#numbers .rows{max-height:240px;overflow:auto}
#numbers .rows table{border-collapse:collapse;font-size:12px;width:100%;font-variant-numeric:tabular-nums}
#numbers .rows :is(th,td){padding:5px 12px 5px 0;text-align:left;font-weight:400;border-top:1px solid var(--line)}
#numbers .rows thead th{border:0;color:var(--muted)}
#numbers .share{display:block;width:100%;height:6px;margin-top:5px}
#numbers .span{display:flex;gap:6px;margin:12px 0 0}
#numbers .span button{flex:1;min-height:36px;padding:0 6px;font-size:12px;letter-spacing:0;text-transform:none}
#numbers .span [aria-pressed=true]{background:var(--on);border-color:var(--on);color:var(--on-ink)}
`;
