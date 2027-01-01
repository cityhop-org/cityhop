// "What's next": one made-up building that gets closer to the real one, step by step, beside the few numbers that describe it.
// The plan in full is docs/detail.md. An illustration, not the real map. `now` marks what the game already does.
export const STEPS: { name: string; from: string; now?: boolean; add: string; text: string }[] = [
  {
    name: 'Today',
    from: 'OpenStreetMap',
    now: true,
    add: '56, 1, 6051926, [331, 348, -160, 0, 0, 120, 160, 0]',
    text: 'We know the outline. Where nobody mapped the height it is a guess, and so are the walls and windows.',
  },
  {
    name: 'Real height and roof',
    from: 'USGS laser scans',
    add: 'height 92, roof "pitched"',
    text: 'Planes measured the country with lasers. The points on top of a building say how tall it is and what shape its roof has.',
  },
  {
    name: 'Real roof colour',
    from: 'USGS aerial photos',
    now: true,
    add: 'roof 0x8a4b3a',
    text: 'Read from a photo taken from a plane. The largest places come first, the rest still have a painted guess.',
  },
  {
    name: 'Real walls',
    from: 'Street photos, read by AI',
    add: 'wall "brick 3", windows "tall", ground "shop"',
    text: 'AI looks at a street photo once and picks from a list of materials. We keep its answer and not the photo. Where there is no photo, or it is not sure, the guess stays.',
  },
  {
    name: 'Things on the street',
    from: 'Mapillary',
    add: '[light, 30, 515], [bin, 44, 514], [sign, 12, 515]',
    text: 'Street lights, bins and signs, found in street photos. Each is a type and a spot: one model, drawn many times.',
  },
  {
    name: 'One of a kind',
    from: 'Made by people',
    add: 'model "corner-tower"',
    text: 'Some buildings fit no recipe. Those get a part or a model of their own, loaded only when you come near.',
  },
];
export const LAST = STEPS.length - 1,
  VIEWS = ['Far', 'Medium', 'Close'];
// What is drawn at step k from each distance. Height, roof and colour make the skyline; small things only count up close.
export function shown(k: number, view: number) {
  return {
    height: k > 0,
    colour: k > 1,
    walls: k > 2 && view > 0,
    pattern: k > 2 && view > 1,
    windows: view > 0,
    objects: k > 3 && view > 1,
    own: k > 4,
  };
}
// The building in numbers, up to step k.
export const recipe = (k: number) => STEPS.slice(0, k + 1).map((s) => s.add);
// A corner of the drawing: metres along, back and up.
type Corner = [x: number, y: number, z?: number];
type Face = (a: number, b: number, lo: number, hi: number, col: string, line?: string) => void;
// The drawing so far and what it is drawn with. P turns metres into a spot on the canvas; poly, f and e fill a shape.
interface Sketch {
  g: CanvasRenderingContext2D;
  on: ReturnType<typeof shown>;
  view: number;
  s: number; // pixels for a metre
  H: number; // height of the walls, and of the ridge
  top: number;
  wall: string;
  side: string;
  P: (x: number, y: number, z?: number) => [number, number];
  poly: (col: string, pts: Corner[], line?: string) => void;
  f: Face;
  e: Face;
}
const W = 16,
  D = 12,
  edge = '#14202a';
function drawGround({ poly }: Sketch) {
  poly('#7f9a5c', [
    [-14, -12],
    [30, -12],
    [30, 20],
    [-14, 20],
  ]);
  poly('#b9b6ad', [
    [-14, 12.5],
    [30, 12.5],
    [30, 16],
    [-14, 16],
  ]);
  poly('#5b5e61', [
    [-14, 16],
    [30, 16],
    [30, 23],
    [-14, 23],
  ]);
  for (let x = -12; x < 29; x += 5)
    poly('#e0b53a', [
      [x, 19.3],
      [x + 2.5, 19.3],
      [x + 2.5, 19.7],
      [x, 19.7],
    ]);
}
function drawWalls({ poly, f, e, on, H, top, wall, side }: Sketch) {
  f(0, W, 0, H, wall, edge);
  if (on.height)
    poly(
      side,
      [
        [W, 0, 0],
        [W, D, 0],
        [W, D, H],
        [W, D / 2, top],
        [W, 0, H],
      ],
      edge,
    );
  else e(0, D, 0, H, side, edge);
}
function drawPattern({ f, e, H }: Sketch) {
  for (let z = 0.4, n = 0; z < H; z += 0.4, n++) {
    f(0, W, z, z + 0.05, '#c98a75');
    e(0, D, z, z + 0.05, '#a8664f');
    for (let x = n % 2 ? 0.5 : 1; x < W; x += 1) f(x, x + 0.05, z - 0.4, z, '#c98a75');
  }
}
function drawWindows({ f, e, on, H }: Sketch) {
  const tall = on.walls,
    shop = on.walls;
  for (let z = shop ? 3.6 : 1, n = 0; z + 1.4 < H; z += 2.8, n++) {
    for (let i = 0; i < 5; i++)
      f(1.2 + i * 3, tall ? 2.4 + i * 3 : 2.8 + i * 3, z, z + (tall ? 2 : 1.3), '#46545f', '#f7f6f2');
    for (let i = 0; i < 3; i++)
      e(1.5 + i * 3.6, tall ? 2.7 + i * 3.6 : 3.2 + i * 3.6, z, z + (tall ? 2 : 1.3), '#3b4750', '#e3e0d8');
  }
  if (shop) {
    f(1, 7, 0.4, 2.6, '#2d4a52', '#1f2a2e');
    f(9, 15, 0.4, 2.6, '#2d4a52', '#1f2a2e');
    f(7.4, 8.6, 0, 2.5, '#4a2f28', '#1f2a2e');
    f(0.6, 15.4, 2.7, 3.3, '#1d5c4b', '#14202a');
  } else f(7.2, 8.6, 0, 2.2, '#4a2f28', '#f7f6f2');
}
function drawRoof({ poly, on, H, top }: Sketch) {
  const roof = on.colour ? '#8a4b3a' : '#6b7076';
  if (on.height) {
    poly(
      roof,
      [
        [0, 0, H],
        [W, 0, H],
        [W, D / 2, top],
        [0, D / 2, top],
      ],
      edge,
    );
    poly(
      roof,
      [
        [-0.3, D + 0.4, H - 0.2],
        [W + 0.3, D + 0.4, H - 0.2],
        [W + 0.3, D / 2, top],
        [-0.3, D / 2, top],
      ],
      edge,
    );
  } else
    poly(
      roof,
      [
        [0, 0, H],
        [W, 0, H],
        [W, D, H],
        [0, D, H],
      ],
      edge,
    );
}
// A corner tower, the part that is this building's own.
function drawOwn({ poly, on, view, H, wall, side }: Sketch) {
  const a = 11.5,
    b = W + 0.6,
    u = 7.5,
    v = D + 0.6,
    h = H + 5,
    q = (pts: Corner[], col: string) => {
      poly(col, pts, edge);
    };
  q(
    [
      [a, v, 0],
      [b, v, 0],
      [b, v, h],
      [a, v, h],
    ],
    on.walls ? '#c9b79a' : wall,
  );
  q(
    [
      [b, u, 0],
      [b, v, 0],
      [b, v, h],
      [b, u, h],
    ],
    on.walls ? '#a99878' : side,
  );
  const m: Corner = [(a + b) / 2, (u + v) / 2, h + 4.5];
  q([[a, v, h], [b, v, h], m], '#3f7f74');
  q([[b, u, h], [b, v, h], m], '#2f635a');
  if (view)
    for (let z = 2; z < h - 2; z += 3.2)
      poly(
        '#46545f',
        [
          [a + 1.6, v, z],
          [b - 1.6, v, z],
          [b - 1.6, v, z + 2],
          [a + 1.6, v, z + 2],
        ],
        '#f7f6f2',
      );
}
function drawObjects({ g, s, P }: Sketch) {
  const post = (x: number, y: number, h: number, w: number, col: string) => {
    const [u, v] = P(x, y),
      t = s * w;
    g.fillStyle = col;
    g.fillRect(u - t / 2, v - h * s * 0.95, t, h * s * 0.95);
    return [u, v - h * s * 0.95];
  };
  for (const x of [-8, 4, 22]) {
    const [u, v] = post(x, 15.4, 6, 0.22, '#2b3036');
    g.fillStyle = '#2b3036';
    g.fillRect(u, v, s * 1.5, s * 0.2);
    g.fillStyle = '#ffe9a8';
    g.beginPath();
    g.ellipse(u + s * 1.4, v + s * 0.35, s * 0.5, s * 0.25, 0, 0, 7);
    g.fill();
  }
  post(8.5, 15, 1, 0.8, '#2f5d46');
  const [u, v] = post(-3, 15.4, 2.6, 0.14, '#8b9096');
  g.fillStyle = '#c8372d';
  g.beginPath();
  g.arc(u, v, s * 0.55, 0, 7);
  g.fill();
  g.fillStyle = '#fff';
  g.fillRect(u - s * 0.35, v - s * 0.1, s * 0.7, s * 0.2);
}
export function draw(c: HTMLCanvasElement, k: number, view: number, ink: (name: string) => string) {
  const g = c.getContext('2d');
  if (!g) return;
  const on = shown(k, view),
    s = c.width / [130, 84, 54][view],
    ox = c.width * 0.5,
    oy = c.height * [0.52, 0.5, 0.46][view],
    H = on.height ? 9.2 : 5.6,
    top = on.height ? H + 3.4 : H;
  const P = (x: number, y: number, z = 0): [number, number] => [
      (x - y) * s * 0.8 + ox,
      (x + y) * s * 0.42 - z * s * 0.95 + oy,
    ],
    poly = (col: string, pts: Corner[], line?: string) => {
      g.beginPath();
      pts.forEach((p, i) => {
        g[i ? 'lineTo' : 'moveTo'](...P(...p));
      });
      g.closePath();
      if (col) {
        g.fillStyle = col;
        g.fill();
      }
      if (line) {
        g.strokeStyle = line;
        g.lineWidth = Math.max(1, s * 0.07);
        g.stroke();
      }
    };
  const wall = on.walls ? '#a4553f' : '#b9b4a8',
    side = on.walls ? '#864432' : '#9a958b';
  g.fillStyle = ink('--bg');
  g.fillRect(0, 0, c.width, c.height);
  // f: the front at y = D. e: the end at x = W. Both take metres along and up.
  const f = (a: number, b: number, lo: number, hi: number, col: string, line?: string) => {
      poly(
        col,
        [
          [a, D, lo],
          [b, D, lo],
          [b, D, hi],
          [a, D, hi],
        ],
        line,
      );
    },
    e = (a: number, b: number, lo: number, hi: number, col: string, line?: string) => {
      poly(
        col,
        [
          [W, a, lo],
          [W, b, lo],
          [W, b, hi],
          [W, a, hi],
        ],
        line,
      );
    };
  const sketch: Sketch = { g, on, view, s, H, top, wall, side, P, poly, f, e };
  drawGround(sketch);
  drawWalls(sketch);
  if (on.pattern) drawPattern(sketch);
  if (on.windows) drawWindows(sketch);
  drawRoof(sketch);
  if (on.own) drawOwn(sketch);
  if (on.objects) drawObjects(sketch);
}
// Where the facts come from and how they reach the screen: id, x, y, title, second line, already running.
const BOX: [id: string, x: number, y: number, title: string, sub: string, now?: number][] = [
  ['laser', 10, 40, 'Laser scans', 'USGS'],
  ['plane', 10, 120, 'Aerial photos', 'USGS', 1],
  ['street', 10, 200, 'Street photos', 'Mapillary'],
  ['things', 10, 280, 'Objects in photos', 'Mapillary'],
  ['people', 10, 360, 'People', 'models, one by one'],
  ['measure', 300, 40, 'Measure', 'height, roof shape'],
  ['colour', 300, 120, 'Pick colours', 'roof, ground', 1],
  ['ai', 300, 200, 'AI picks materials', 'from a fixed list'],
  ['place', 300, 280, 'Place on the map', 'type, spot, direction'],
  ['homes', 590, 120, 'Facts per building', 'comes with its square'],
  ['near', 590, 280, 'Street objects', 'only squares near you'],
  ['own', 590, 360, 'Special models', 'only when you are close'],
  ['draw', 880, 200, 'Your browser', 'draws it all'],
];
const ARROW: [from: string, to: string, now?: number][] = [
  ['laser', 'measure'],
  ['plane', 'colour', 1],
  ['street', 'ai'],
  ['things', 'place'],
  ['measure', 'homes'],
  ['colour', 'homes', 1],
  ['ai', 'homes'],
  ['place', 'near'],
  ['people', 'own'],
  ['homes', 'draw'],
  ['near', 'draw'],
  ['own', 'draw'],
];
const el = <K extends keyof HTMLElementTagNameMap>(
  t: K,
  p: Partial<HTMLElementTagNameMap[K]> = {},
  ...k: (Node | string)[]
): HTMLElementTagNameMap[K] => {
  const e = Object.assign(document.createElement(t), p);
  e.append(...k);
  return e;
};
const COLUMNS: [x: number, title: string][] = [
  [10, 'Sources'],
  [300, 'We keep only facts'],
  [590, 'Small files'],
  [880, 'On your screen'],
];
function flow() {
  const NS = 'http://www.w3.org/2000/svg',
    S = <K extends keyof SVGElementTagNameMap>(
      t: K,
      a: Record<string, string | number> = {},
      ...k: (Node | string)[]
    ): SVGElementTagNameMap[K] => {
      const e = document.createElementNS(NS, t);
      for (const n in a) e.setAttribute(n, String(a[n]));
      e.append(...k);
      return e;
    },
    at = Object.fromEntries(BOX.map((b) => [b[0], b])),
    w = 200,
    h = 58;
  const head = (id: string, col: string) =>
    S(
      'marker',
      { id, viewBox: '0 0 8 8', refX: 7, refY: 4, markerWidth: 7, markerHeight: 7, orient: 'auto' },
      S('path', { d: 'M0 0L8 4L0 8z', style: `fill:var(${col})` }),
    );
  const svg = S(
    'svg',
    {
      viewBox: '0 0 1090 430',
      role: 'img',
      'aria-label':
        'Laser scans, aerial photos, street photos and people each give a few facts. Facts about buildings come with each square, street objects and special models only when you are near, and your browser draws them.',
    },
    S('defs', {}, head('gn', '--brand'), head('gp', '--warn')),
    ...COLUMNS.map(([x, t]) => S('text', { class: 's', x, y: 24 }, t)),
    ...ARROW.map(([a, b, now]) => {
      const p = at[a],
        q = at[b],
        x = p[1] + w,
        y = p[2] + h / 2,
        X = q[1] - 4,
        Y = q[2] + h / 2,
        m = X - 38;
      return S('path', {
        d: `M${x} ${y}H${m}V${Y}H${X}`,
        class: now ? '' : 'plan',
        'marker-end': `url(#${now ? 'gn' : 'gp'})`,
      });
    }),
    ...BOX.map(([, x, y, t, sub, now]) =>
      S(
        'g',
        { class: now ? '' : 'plan' },
        S('rect', { x, y, width: w, height: h }),
        S('text', { x: x + 14, y: y + 25 }, t),
        S('text', { class: 's', x: x + 14, y: y + 45 }, sub),
      ),
    ),
  );
  const box = el('div', { className: 'sys' });
  box.append(svg);
  return box;
}
export function goal() {
  const c = el('canvas', { width: 1400, height: 880 }),
    name = el('h3'),
    text = el('p'),
    src = el('p', { className: 'src' }),
    code = el('pre'),
    size = el('figcaption');
  c.setAttribute('role', 'img');
  name.setAttribute('aria-live', 'polite');
  let k = 0,
    view = 2;
  const rows = STEPS.map((s, n) =>
      el(
        'button',
        {
          type: 'button',
          onclick: () => {
            k = n;
            paint();
          },
        },
        el('b', { textContent: s.name }),
        el('small', { textContent: s.from + (s.now ? '' : ', planned') }),
      ),
    ),
    far = VIEWS.map((t, n) =>
      el('button', {
        type: 'button',
        textContent: t,
        onclick: () => {
          view = n;
          paint();
        },
      }),
    );
  function paint() {
    const css = getComputedStyle(document.documentElement),
      s = STEPS[k],
      r = recipe(k);
    draw(c, k, view, (n) => css.getPropertyValue(n).trim());
    name.textContent = `${s.name}${s.now ? '' : ' (planned)'}`;
    text.textContent = s.text;
    src.textContent = 'From: ' + s.from;
    c.setAttribute('aria-label', `A building seen from ${VIEWS[view].toLowerCase()}: ${s.name}. ${s.text}`);
    rows.forEach((b, n) => {
      b.classList.toggle('done', n < k);
      if (n === k) b.setAttribute('aria-current', 'step');
      else b.removeAttribute('aria-current');
    });
    far.forEach((b, n) => {
      b.setAttribute('aria-pressed', String(n === view));
    });
    code.replaceChildren(...r.map((t, n) => el(n === k ? 'b' : 'span', { textContent: t + '\n' })));
    size.textContent = `What is sent for this building, in words. The real file uses short numbers${k === LAST ? ', plus the special model when you are near' : ''}.`;
  }
  const root = el(
    'div',
    {},
    el('p', {
      textContent:
        'The goal: every building close to the real one, without sending pictures of it. We send a few facts and your device draws the rest. This building is made up, and the steps marked planned are not built yet.',
    }),
    el(
      'div',
      { className: 'street goal' },
      el('div', {}, c),
      el('ol', {}, ...rows.map((r) => el('li', {}, r))),
      el('div', { className: 'say' }, name, text, src),
      el('nav', {}, ...far),
    ),
    el('figure', { className: 'code' }, size, code),
    el('h3', { textContent: 'How the facts get here' }),
    el('p', {
      textContent:
        'Green runs today. Yellow is planned. Nothing here changes the map files we already have: new facts sit in small files beside them.',
    }),
    flow(),
  );
  return { root, update: paint };
}
