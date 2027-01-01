// The system diagram in the "How it works" window. Boxes can be selected; the browser boxes show live numbers from this ride.
// The numbers of this ride that main.ts hands over.
export interface Stats {
  bytes: number;
  files: number;
  loaded: number;
  tris: number;
  fps: number;
  calls: number;
}
type Box = [
  id: string,
  x: number,
  y: number,
  w: number,
  h: number,
  title: string,
  sub: string,
  plan: number,
  file: string,
  about: string,
];
const B: Box[] = [
  // id, x, y, w, h, title, second line, planned?, code or source, what it does
  [
    'osm',
    20,
    50,
    200,
    58,
    'OpenStreetMap',
    'streets, outlines, shops',
    0,
    'query.overpass',
    'Every street, building outline and shop name in town. Free to reuse with credit.',
  ],
  [
    'county',
    20,
    122,
    200,
    58,
    'US Census',
    'water, zips, house numbers',
    0,
    'pipeline/water.py',
    'Sea, lakes and rivers, zip code borders, house number ranges and typical prices, for every county.',
  ],
  [
    'usgs',
    20,
    194,
    200,
    58,
    'USGS aerials',
    'roofs, lawns, trees',
    0,
    'pipeline/sources.py',
    'Photos taken from planes. Roof colour is sampled from them, and trees are found from green pixels.',
  ],
  [
    'hills',
    20,
    266,
    200,
    58,
    'Terrain and zip areas',
    'AWS tiles, US Census',
    0,
    'pipeline/sources.py',
    'A height every 16 m for the hills, and zip code boundaries.',
  ],
  [
    'photos',
    20,
    356,
    200,
    58,
    'Street photos',
    'planned',
    1,
    'not built yet',
    'AI would read each photo once and save a short description: brick, three floors, white garage. The photo itself would not be sent to riders.',
  ],
  [
    'feed',
    20,
    428,
    200,
    58,
    'Listings feed',
    'planned',
    1,
    'not built yet',
    'Homes for rent and sale from a licensed source. None are loaded yet; home tags link to a search instead.',
  ],
  [
    'build',
    310,
    122,
    190,
    130,
    'Build step',
    'runs once per town',
    0,
    'make build',
    'Python on one computer. Cuts the town into 512 m squares and writes each as a tiny file. Nothing here runs while you ride.',
  ],
  [
    'files',
    590,
    122,
    170,
    130,
    'Map files',
    'on Cloudflare',
    0,
    'public-data/',
    'One compressed shape file and one small aerial per square. There is no database. Cloudflare serves them from a data centre near you.',
  ],
  [
    'pins',
    590,
    428,
    170,
    58,
    'Listings file',
    'empty for now',
    0,
    'web/data/listings.json',
    'Kept apart from the town because prices change daily and buildings do not.',
  ],
  [
    'net',
    860,
    60,
    220,
    64,
    'Fetch',
    '',
    0,
    'web/src/net.ts',
    'Downloads files and counts every byte you see in the corner.',
  ],
  [
    'world',
    860,
    160,
    220,
    64,
    'World',
    '',
    0,
    'web/src/world.ts',
    'Decides which squares to load, looks ahead in the direction you are riding, and drops what is far behind.',
  ],
  [
    'mesh',
    860,
    260,
    220,
    64,
    'Mesh builder',
    '',
    0,
    'web/src/tile-mesh.ts',
    'Turns the short description of each building into triangles: walls, roofs, roads, trees.',
  ],
  [
    'gpu',
    860,
    360,
    220,
    64,
    'Graphics chip',
    '',
    0,
    'web/src/materials.ts',
    'Draws the frame. Windows, siding and grass are made here in code, so they cost no download.',
  ],
];
const P: [path: string, planned?: number][] = [
  ['M220 79H262V160H306'],
  ['M220 151H250V176H306'],
  ['M220 223H250V196H306'],
  ['M220 295H262V214H306'],
  ['M220 385H284V236H306', 1],
  ['M220 457H586', 1],
  ['M500 187H586'],
  ['M760 187H808V92H856'],
  ['M760 457H808V200H856'],
  ['M970 124V156'],
  ['M970 224V256'],
  ['M970 324V356'],
];
const COLUMNS: [x: number, title: string][] = [
  [20, 'Sources'],
  [310, 'Build, once'],
  [590, 'Storage'],
  [840, 'Your browser, live'],
];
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
  };
export function system(stats: () => Stats, squares: () => number) {
  const detail = document.createElement('div');
  detail.id = 'sd';
  detail.setAttribute('aria-live', 'polite');
  const live: Record<string, SVGTextElement> = {},
    nodes: [SVGGElement, Box][] = [];
  const svg = S(
    'svg',
    {
      viewBox: '0 0 1110 510',
      'aria-label':
        'System diagram: open data goes through a build step into small tile files, which your browser fetches and draws.',
    },
    S(
      'defs',
      {},
      ...[
        ['a', '#00FF88'],
        ['b', '#FACC15'],
      ].map(([id]) =>
        S(
          'marker',
          { id: 'm' + id, viewBox: '0 0 8 8', refX: 7, refY: 4, markerWidth: 7, markerHeight: 7, orient: 'auto' },
          S('path', { d: 'M0 0L8 4L0 8z' }),
        ),
      ),
    ),
    S('rect', { class: 'zone', x: 840, y: 40, width: 260, height: 404, rx: 8 }),
    ...COLUMNS.map(([x, t]) => S('text', { class: 's', x, y: 26 }, t)),
    ...P.map(([d, p]) => S('path', { d, class: p ? 'plan' : '', 'marker-end': `url(#m${p ? 'b' : 'a'})` })),
  );
  const pick = (b: Box) => {
    for (const [g, o] of nodes) g.setAttribute('aria-pressed', String(o === b));
    const t = document.createElement('b'),
      c = document.createElement('code'),
      s = document.createElement('p');
    t.textContent = b[5];
    c.textContent = b[8];
    s.textContent = b[9];
    detail.replaceChildren(t, c, s);
  };
  for (const b of B) {
    const [id, x, y, w, h, t, sub, plan] = b,
      v = S('text', { class: sub ? 's' : 'v', x: x + 14, y: y + 45 }, sub),
      g = S(
        'g',
        { role: 'button', tabindex: 0, class: plan ? 'plan' : '', 'aria-label': t },
        S('rect', { x, y, width: w, height: h }),
        S('text', { x: x + 14, y: y + 25 }, t),
        v,
      );
    live[id] = v;
    if (id === 'files') g.append((live.count = S('text', { class: 'v', x: x + 14, y: y + 76 })));
    if (id === 'build') g.append(S('text', { class: 'v', x: x + 14, y: y + 76 }, '512 m squares'));
    g.onclick = () => {
      pick(b);
    };
    g.onkeydown = (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        pick(b);
      }
    };
    nodes.push([g, b]);
    svg.append(g);
  }
  const box = document.createElement('div');
  box.className = 'sys';
  box.append(svg);
  const intro = document.createElement('p');
  intro.textContent =
    'Heavy work happens once, before anyone rides. Your browser then fetches small files and draws the rest itself. Solid boxes are running now, dashed ones are planned. Select a box for details.';
  const root = document.createElement('div');
  root.append(intro, box, detail);
  pick(B[6]);
  return {
    root,
    update() {
      const s = stats();
      live.net.textContent = `${(s.bytes / 1e6).toFixed(2)} MB, ${s.files} files`;
      live.world.textContent = `${s.loaded} squares loaded`;
      live.mesh.textContent = `${(s.tris / 1e6).toFixed(2)}M triangles`;
      live.gpu.textContent = `${s.fps} fps, ${s.calls} draw calls`;
      live.count.textContent = `${squares()} squares`;
    },
  };
}
