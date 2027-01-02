// Two tabs of the "How it works" window: how data travels from Cloudflare to the browser, and what the data looks like.
import type { DateRow } from './formats.ts';
import { isDates } from './formats.ts';
import { layers, credit } from './layers.ts';
import { world } from './world.ts';
import { gz } from './net.ts';
import { DATA, county } from './town.ts';
import { el } from './element.ts';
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
let count = 0;
type Box = [x: number, y: number, w: number, title: string, second: string, planned?: number];
type Line = [path: string, label: string, x: number, y: number, planned?: number];
export function figure(label: string, height: number, boxes: Box[], lines: Line[]) {
  const id = `f${count++}`,
    box = el('div', { className: 'sys' });
  box.append(
    S(
      'svg',
      { viewBox: `0 0 1000 ${height}`, role: 'img', 'aria-label': label },
      S(
        'defs',
        {},
        S(
          'marker',
          { id, viewBox: '0 0 8 8', refX: 7, refY: 4, markerWidth: 7, markerHeight: 7, orient: 'auto' },
          S('path', { d: 'M0 0L8 4L0 8z' }),
        ),
      ),
      ...lines.map(([d, , , , plan]) => S('path', { d, class: plan ? 'plan' : '', 'marker-end': `url(#${id})` })),
      ...lines.map(([, t, x, y]) => S('text', { class: 's', x, y, 'text-anchor': 'middle' }, t)),
      ...boxes.map(([x, y, w, t, s, plan]) =>
        S(
          'g',
          { class: plan ? 'plan' : '' },
          S('rect', { x, y, width: w, height: 62 }),
          S('text', { x: x + 14, y: y + 26 }, t),
          S('text', { class: 's', x: x + 14, y: y + 46 }, s),
        ),
      ),
    ),
  );
  return box;
}
export const part = (title: string, text: string, ...k: (Node | string)[]) =>
  el('section', {}, el('h3', { textContent: title }), el('p', { textContent: text }), ...k);
// From the sources' own files to the squares a browser loads. The example building is made up, its format is not.
const STEPS = [
  [
    'Streets and buildings',
    'One OpenStreetMap file of the whole US, about 12 GB',
    'Cut by state, by county and then into 512 m squares. Each corner goes from latitude and longitude to decimeters inside its square',
  ],
  [
    'Hills',
    'Height pictures from a free public collection on Amazon\u2019s servers, mostly USGS surveys. The color of a pixel is a height',
    'Read at 33 by 33 points a square, one every 16 m',
  ],
  [
    'Plane photos',
    'USGS map pictures, about 2 m per pixel',
    'Glued together, cut to the square, shrunk to 256 pixels. The color in the middle of each building becomes its roof',
  ],
  [
    'Heights',
    'A number from the map or the county, where there is one',
    'Kept if it makes sense, else estimated from the floors, the kind and the size',
  ],
  [
    'Water and beaches',
    'Shapes from the Census and OpenStreetMap',
    'Cut to the square and drawn as moving water or sand',
  ],
  [
    'House numbers',
    'The first and last number of each piece of street, from the Census',
    'A house is placed the same share of the way along',
  ],
  [
    'Look of homes',
    'Nothing for most homes',
    'Guessed from the part of the country: plaster and tile in California, brick in Texas, boards in Seattle',
  ],
  [
    'Prices',
    'Tables from Zillow Research, the Census and city sales',
    'Matched by zip code, area or address, then stored beside the map',
  ],
];
export function conversion() {
  const RAW = `{"type": "way", "id": 1234567,
 "tags": {"building": "house"},
 "geometry": [
  {"lat": 33.9431507, "lon": -84.3060127},
  {"lat": 33.9431507, "lon": -84.3058612},
  {"lat": 33.9432409, "lon": -84.3058612},
  {"lat": 33.9432409, "lon": -84.3060127}]}`,
    SMALL = '[64,1,7037527,[1840,2210,140,0,0,100,-140,0]]',
    code = (title: string, t: string) =>
      el(
        'figure',
        { className: 'code' },
        el('figcaption', { textContent: `${title}, ${t.length} bytes` }),
        el('pre', { textContent: t }),
      );
  return el(
    'div',
    {},
    part(
      'From raw data to a square',
      'We download each source once, on one computer. A program lines them all up on the same ground, keeps what the ride needs and throws the rest away. Riders only ever load the result.',
      figure(
        'Sources are downloaded, lined up, cut into squares, shrunk and packed, and then stored for riders.',
        122,
        [
          [14, 30, 170, 'Download', 'each source once'],
          [224, 30, 170, 'Line up', 'same ground for all'],
          [434, 30, 150, 'Cut', '512 m squares'],
          [624, 30, 150, 'Shrink', 'whole numbers, zip'],
          [814, 30, 170, 'Pack and store', 'one file a county'],
        ],
        [
          ['M184 61H220', '', 0, 0],
          ['M394 61H430', '', 0, 0],
          ['M584 61H620', '', 0, 0],
          ['M774 61H810', '', 0, 0],
        ],
      ),
    ),
    part(
      'What happens to each source',
      '',
      el(
        'table',
        { className: 'old steps' },
        el(
          'thead',
          {},
          el(
            'tr',
            {},
            ...['Source', 'What we get', 'What we do with it'].map((t) => el('th', { scope: 'col', textContent: t })),
          ),
        ),
        el('tbody', {}, ...STEPS.map((r) => el('tr', {}, ...r.map((t) => el('td', { textContent: t }))))),
      ),
    ),
    part(
      'One house, before and after',
      'The same house as it arrives and as it is stored: height, kind, roof color, then the first corner and the step to each next one, in decimeters. Zipped with its neighbors it gets smaller still.',
      el('div', { className: 'half' }, code('As it arrives', RAW), code('As we store it', SMALL)),
    ),
    part(
      'Updating without starting over',
      'Each county is stored in separate parts, so new prices never touch the map, and new photos never touch the prices. Every part has a fingerprint made from its content. If the fingerprint is the same, nothing is sent.',
      figure(
        'New data arrives, only its own part of each county is rebuilt, fingerprints are compared, changed parts are uploaded under new names, and the live list switches to them last.',
        122,
        [
          [14, 30, 170, 'New data', 'say, monthly prices'],
          [224, 30, 170, 'Rebuild', 'only that part'],
          [434, 30, 150, 'Compare', 'fingerprints'],
          [624, 30, 150, 'Upload', 'only what differs'],
          [814, 30, 170, 'Switch over', 'live list, last'],
        ],
        [
          ['M184 61H220', '', 0, 0],
          ['M394 61H430', '', 0, 0],
          ['M584 61H620', '', 0, 0],
          ['M774 61H810', '', 0, 0],
        ],
      ),
      el(
        'table',
        { className: 'old steps' },
        el(
          'thead',
          {},
          el(
            'tr',
            {},
            ...['What changed', 'What we redo', 'How often'].map((t) => el('th', { scope: 'col', textContent: t })),
          ),
        ),
        el(
          'tbody',
          {},
          ...[
            ['Prices, zip codes', 'A small file for each county that changed', 'Monthly, planned'],
            [
              'Streets and buildings',
              'The map file of each county that changed, about 8 MB on average',
              'A few times a year, planned',
            ],
            ['Plane photos', 'The photo file of that county', 'When USGS has new flights'],
            ['A mistake', 'Point the live list back at the version before. Nothing is sent again', 'Any time'],
          ].map((r) => el('tr', {}, ...r.map((t) => el('td', { textContent: t })))),
        ),
      ),
    ),
    part(
      'Kept honest',
      'Every step has a test. The same input always gives exactly the same file, so an update only uploads the counties that really changed.',
    ),
  );
}
export function delivery() {
  return el(
    'div',
    {},
    part(
      'When you ride',
      'Your browser asks the Cloudflare data center nearest to you for small files. There is no database: Cloudflare hands over the file as it is, and your device does the drawing.',
      figure(
        'The browser asks a nearby Cloudflare data center for the page, the list of squares and then each nearby square, and draws them.',
        250,
        [
          [20, 30, 210, 'Your browser', 'decides what is near'],
          [395, 30, 210, 'Cloudflare', 'data center near you'],
          [770, 30, 210, 'Site files', 'page, code, map files'],
          [20, 166, 210, 'Graphics chip', 'draws the city'],
        ],
        [
          ['M230 48H391', '1. page, squares', 311, 40],
          ['M605 48H766', '2. finds the file', 686, 40],
          ['M766 76H609', '3. the file', 686, 95],
          ['M391 76H234', '4. up to 40 KB each', 311, 95],
          ['M125 92V162', '5. unpack and draw', 206, 132],
        ],
      ),
    ),
    el(
      'ol',
      {},
      ...[
        'The page and the code arrive first, then index.json.gz: the list of squares and streets.',
        'For each square nearby: one shapes file and one small aerial photo. Sharper photos come only when you are close.',
        'As you move, the next squares are fetched ahead of you and far ones are dropped.',
        'Search, prices and extra layers load after the first picture, so they never slow the start.',
      ].map((t) => el('li', { textContent: t })),
    ),
    part(
      'When something changes',
      'Code and map files both go through GitHub. A failed test stops the update and the old version stays online.',
      figure(
        'A change goes to GitHub, is tested there, and is published to Cloudflare as the live site.',
        122,
        [
          [20, 30, 200, 'Someone\u2019s computer', 'code, or a rebuilt city'],
          [280, 30, 200, 'GitHub', 'reviewed, kept forever'],
          [540, 30, 200, 'GitHub checks', 'tests, privacy check'],
          [800, 30, 180, 'Live site', 'updates by itself'],
        ],
        [
          ['M220 61H276', 'push', 248, 50],
          ['M480 61H536', 'starts', 508, 50],
          ['M740 61H796', 'passes', 768, 50],
        ],
      ),
    ),
    part(
      'The rest of the US: R2 storage',
      'Midtown Manhattan is part of the site. Every other county is one big file in R2, Cloudflare\u2019s file storage. A list says where each square starts inside it, so your browser takes a few kilobytes out of the middle and never the whole file. Reading from R2 has no traffic fee.',
      figure(
        'For a county, the browser asks the Worker for a piece of a file. The Worker looks up the live version and reads that piece from R2. The build uploads changed counties.',
        236,
        [
          [20, 30, 210, 'Your browser', 'which squares are near?'],
          [395, 30, 210, 'Worker', 'read-only, map files only'],
          [770, 30, 210, 'R2 storage', 'one pack per county'],
          [770, 152, 210, 'Map build', 'sends only what changed'],
        ],
        [
          ['M230 48H391', 'bytes 81,200 to 95,900', 311, 40],
          ['M605 48H766', 'that piece', 686, 40],
          ['M766 76H609', 'a few KB', 686, 95],
          ['M391 76H234', 'the squares', 311, 95],
          ['M875 152V96', 'new version', 930, 128],
        ],
      ),
    ),
  );
}
// The files of one US county, 06073 being San Diego County, California.
type Sheet = [name: string, file: string, rows: [field: string, meaning: string][]];
const US: Sheet[] = [
  [
    'Live list',
    'versions/06.json',
    [
      ['06073', 'the county'],
      ['map, find, around', 'name of the live file of each'],
      ['', 'an update changes this file last'],
    ],
  ],
  [
    'Pack',
    'map/06073/4be1\u2026.pack',
    [
      ['square, ground', 'shapes and a painted ground picture, pair after pair'],
      ['', 'no names inside, only the list knows'],
    ],
  ],
  [
    'Pack list',
    'map/06073/4be1\u2026.json.gz',
    [
      ['name, state', 'San Diego County, CA'],
      ['origin', 'latitude, longitude'],
      ['start', 'where you begin'],
      ['squares', 'i_j: start, size, picture size'],
      ['buildings, bytes', 'totals'],
    ],
  ],
  [
    'Search',
    'find/06073/91c2\u2026.gz',
    [
      ['streets', 'name, start point'],
      ['places', 'name, position'],
    ],
  ],
  [
    'Surroundings',
    'around/06073/77d0\u2026.gz',
    [
      ['zips', 'code, outline'],
      ['prices', 'typical value and rent, by zip and area'],
      ['map', 'county, neighbors, towns'],
    ],
  ],
  ['Going back', 'history/06/2027-01-06.json', [['', 'what the live list said before that day']]],
];
const cards = (t: Sheet[]) =>
  el(
    'div',
    { className: 'tables' },
    ...t.map(([n, f, rows]) =>
      el(
        'table',
        {},
        el('caption', {}, n, el('small', { textContent: f })),
        el(
          'tbody',
          {},
          ...rows.map(([a, b]) =>
            el(
              'tr',
              {},
              a ? el('th', { scope: 'row', textContent: a }) : '',
              el('td', { textContent: b, colSpan: a ? 1 : 2 }),
            ),
          ),
        ),
      ),
    ),
  );
const TABLES: Sheet[] = [
  [
    'City',
    'index.json.gz',
    [
      ['tiles', 'list of squares'],
      ['streets', 'name, start point'],
      ['zips', 'code, outline'],
      ['origin', 'latitude, longitude'],
    ],
  ],
  [
    'Square',
    'i_j.json.gz',
    [
      ['h', 'ground heights, every 16 m'],
      ['b', 'buildings'],
      ['r', 'roads'],
      ['p', 'places'],
      ['t', 'trees'],
    ],
  ],
  [
    'Building',
    'inside a square',
    [
      ['height', '10 cm steps'],
      ['kind', 'house, shop, tower'],
      ['color', 'of the roof'],
      ['shape', 'outline'],
    ],
  ],
  [
    'Home',
    'inside a square',
    [
      ['x, y', 'position'],
      ['value', 'in $1000'],
      ['units', 'homes in the building'],
      ['address', 'street and zip'],
    ],
  ],
  [
    'Sale',
    'inside a square, New York',
    [
      ['unit', 'such as 15A'],
      ['floor', 'read from the unit'],
      ['price', 'in $1000'],
      ['month', '2026-07'],
    ],
  ],
  [
    'Layer',
    'layers.json.gz',
    [
      ['name, about', 'what it is'],
      ['source, license', 'where from, may we share'],
      ['updated', 'date of the data'],
      ['updated_by', 'who added it'],
      ['records', 'place, name, value'],
    ],
  ],
];
// '2026-11' or '2026-11-30' to 'Nov 2026' and 'about 1 month ago'.
function ago(days: number) {
  if (days < 2) return 'just now';
  if (days < 14) return `${days} days ago`;
  if (days < 60) return `${Math.round(days / 7)} weeks ago`;
  return days < 700 ? `${Math.round(days / 30.4)} months ago` : `${Math.round(days / 365)} years ago`;
}
export function age(date: string, now = new Date()) {
  const [y, m, d] = date.split('-').map(Number),
    name = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][m - 1],
    then = Date.UTC(y, d ? m - 1 : m, d || 0),
    days = Math.max(0, Math.floor((now.getTime() - then) / 864e5));
  return {
    label: d ? `${name} ${d}, ${y}` : `${name} ${y}`,
    ago: ago(days),
  };
}
function oldness() {
  const body = el('tbody'),
    note = el('p', { className: 'per' }),
    table = el(
      'table',
      { className: 'old' },
      el(
        'thead',
        {},
        el('tr', {}, ...['Data', 'From', 'Last updated'].map((t) => el('th', { scope: 'col', textContent: t }))),
      ),
      body,
    );
  let asked = false;
  return {
    root: part('How old is this?', 'The date of the data itself, as its source reports it.', table, note),
    load() {
      if (asked || !world.idx) return;
      asked = true;
      const row = (what: string, from: string, date: string) => {
        const a = age(date);
        body.append(
          el(
            'tr',
            {},
            el('td', { textContent: what }),
            el('td', { textContent: from }),
            el('td', { textContent: `${a.label}, ${a.ago}` }),
          ),
        );
      };
      const known: Promise<{ rows: DateRow[]; built?: string }> = county
        ? Promise.resolve({ rows: world.idx.dates || [] })
        : gz(DATA + 'dates.json.gz', isDates);
      known
        .then((d) => {
          for (const r of d.rows) row(r.what, r.source, r.date);
          for (const l of layers) row(l.name, l.source, l.updated);
          table.hidden = !body.firstChild;
          if (table.hidden) {
            note.textContent =
              'Not recorded for this place. \u201cWhat covers this place\u201d in the menu says how old each source is.';
            return;
          }
          note.textContent = d.built
            ? `Checked on ${age(d.built).label}. Ground photos come from USGS flights of different years.`
            : '';
        })
        .catch(() => {
          note.textContent = 'No dates are recorded for this place yet.';
        });
    },
  };
}
export function schema() {
  const old = oldness();
  const list = el('div', { className: 'lay' }),
    built = el('p', { className: 'per' });
  return {
    root: el(
      'div',
      {},
      old.root,
      part(
        'What the data looks like',
        'A city is cut into 512 m squares. Each square is one small file that holds everything standing on it. Extra data sits in layers beside it.',
        cards(TABLES),
      ),
      built,
      part(
        'How a US county is stored',
        'The squares are the same as above. A county adds the files that let a browser find them. Names come from the content, so a changed file gets a new name and nothing is overwritten.',
        cards(US),
      ),
      part(
        'Layers in this city',
        'Switch them on and off in the menu. Each one says where it is from and who last updated it.',
        list,
      ),
      part(
        'Adding one',
        'Write one file that describes itself and lists its places, then open a pull request. No code is needed. The build refuses a layer without a source, a date, a name, or permission to share.',
        figure(
          'A layer file is checked, packed with the others and drawn with its own switch.',
          122,
          [
            [20, 30, 210, 'layers/nyc/name.json', 'one file you write'],
            [290, 30, 200, 'Check', 'source, date, permission'],
            [550, 30, 190, 'layers.json.gz', 'all layers of a city'],
            [800, 30, 180, 'In the ride', 'icons and a switch'],
          ],
          [
            ['M230 61H286', '', 0, 0],
            ['M490 61H546', '', 0, 0],
            ['M740 61H796', '', 0, 0],
          ],
        ),
      ),
    ),
    update() {
      old.load();
      built.textContent = world.idx
        ? `This city: ${world.idx.tiles.length} squares, ${Object.keys(world.idx.streets).length} named streets.`
        : '';
      list.replaceChildren(
        ...(layers.length
          ? layers.map((l) =>
              el('p', {}, el('b', { textContent: `${l.name}, ${l.records.length} places. ` }), ...credit(l)),
            )
          : [el('p', { textContent: 'None yet.' })]),
      );
    },
  };
}
