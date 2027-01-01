// Does the search box find what people look for? Runs its own code on the finished lists, without a browser: node tools/find-check.mjs
// [--misses]. Needs us/ with the lists of pipeline/names.py and pipeline/streets.py. Asked from New York and from Kansas. A find is the
// right thing among the first three rows; "first" is the very first. "before" is the search box without the lists of the whole US.
import './need-node.mjs';
import '../tests/js/fake-canvas.mjs';
import { existsSync, readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { join } from 'node:path';
const ROOT = join(import.meta.dirname, '..'),
  read = (p) => JSON.parse(gunzipSync(readFileSync(join(ROOT, p))));
const { searchIndex } = await import('../web/src/search.ts'),
  { nationwide } = await import('../web/src/cities.ts'),
  { everywhere, blend } = await import('../web/src/names.ts');
const us = read('web/us-places.json.gz');
// What is typed, what the row must say, and the county or state it must be in.
const ASK = [
  ['La Jolla', 'La Jolla', 'San Diego'],
  ['Brooklyn', 'Brooklyn', 'Kings'],
  ['Peachtree Street', 'Peachtree Street', 'Fulton'],
  ['Coors Field', 'Coors Field', 'Denver'],
  ['Disneyland', 'Disneyland', 'Orange'],
  ['Texas', 'Texas', 'Harris'],
  ['Denver', 'Denver, CO', ''],
  ['Chicago', 'Chicago, IL', ''],
  ['San Diego', 'San Diego, CA', ''],
  ['Boulder, CO', 'Boulder, CO', ''],
  ['California', 'California', 'Los Angeles'],
  ['Solana Beach', 'Solana Beach, CA', ''],
  ['Wrigley Field', 'Wrigley Field', 'Cook'],
  ['Fenway Park', 'Fenway Park', 'Suffolk'],
  ['Dodger Stadium', 'Dodger Stadium', 'Los Angeles'],
  ['Petco Park', 'Petco Park', 'San Diego'],
  ['Oracle Park', 'Oracle Park', 'San Francisco'],
  ['Lambeau Field', 'Lambeau Field', 'Brown'],
  ['Madison Square Garden', 'Madison Square Garden', 'New York'],
  ['Golden Gate Bridge', 'Golden Gate Bridge', 'San Francisco|Marin'],
  ['Brooklyn Bridge', 'Brooklyn Bridge', 'Kings|New York'],
  ['Space Needle', 'Space Needle', 'King'],
  ['Willis Tower', 'Willis Tower', 'Cook'],
  ['Empire State Building', 'Empire State Building', 'New York'],
  ['Chrysler Building', 'Chrysler Building', 'New York'],
  ['Gateway Arch', 'Gateway Arch', 'St. Louis'],
  ['Statue of Liberty', 'Statue of Liberty', 'New York|Hudson'],
  ['Times Square', 'Times Square', 'New York'],
  ['Central Park', 'Central Park', 'New York'],
  ['Golden Gate Park', 'Golden Gate Park', 'San Francisco'],
  ['Balboa Park', 'Balboa Park', 'San Diego'],
  ['Griffith Observatory', 'Griffith Observatory', 'Los Angeles'],
  ['Hollywood Sign', 'Hollywood Sign', 'Los Angeles'],
  ['Alcatraz', 'Alcatraz', 'San Francisco'],
  ['Navy Pier', 'Navy Pier', 'Cook'],
  ['Pike Place Market', 'Pike Place', 'King'],
  ['The Alamo', '^(The )?Alamo( Mission)?$', 'Bexar'],
  ['Epcot', 'Epcot', 'Orange'],
  ['Magic Kingdom', 'Magic Kingdom', 'Orange'],
  ['San Diego Zoo', 'San Diego Zoo', 'San Diego'],
  ['Mount Rushmore', 'Mount Rushmore', 'Pennington'],
  ['Grand Canyon', '^Grand Canyon( National Park| Village)?$', 'Coconino|Mohave'],
  ['Yellowstone', '^Yellowstone( National Park)?$', 'Park|Teton'],
  ['Yosemite', '^Yosemite( National Park| Valley)?$', 'Mariposa|Tuolumne|Madera'],
  ['Niagara Falls', 'Niagara Falls', 'Niagara'],
  ['White House', 'White House', 'District'],
  ['Lincoln Memorial', 'Lincoln Memorial', 'District'],
  ['Smithsonian', 'Smithsonian', 'District'],
  ['Graceland', 'Graceland', 'Shelby'],
  ['Bellagio', 'Bellagio', 'Clark'],
  ['French Quarter', 'French Quarter', 'Orleans'],
  ['Capitol Hill', 'Capitol Hill', 'King|District|Denver'],
  ['Buckhead', '^Buckhead$', 'Fulton'],
  ['Hollywood', '^Hollywood$', 'Los Angeles'],
  ['Williamsburg', 'Williamsburg', 'Kings|Williamsburg'],
  ['Wicker Park', 'Wicker Park', 'Cook'],
  ['South Beach', '^South Beach$', 'Miami-Dade'],
  ['Stanford University', 'Stanford', 'Santa Clara'],
  ['Harvard University', 'Harvard', 'Middlesex|Suffolk'],
  ['LAX', 'Los Angeles International|LAX', 'Los Angeles'],
  ['Denver International Airport', 'Denver International', 'Denver|Adams'],
  ['Lombard Street', 'Lombard Street', 'San Francisco'],
  ['Bourbon Street', 'Bourbon Street', 'Orleans'],
  ['Rodeo Drive', 'Rodeo Drive', 'Los Angeles'],
  ['coors', 'Coors Field', 'Denver'],
  ['disney', 'Disneyland|Disney World|Magic Kingdom|Epcot', ''],
  ['coors field denver', 'Coors Field', 'Denver'],
  ['Starbucks', 'Starbucks', ''],
  // Large cities must not lose to a neighbourhood or a park with the same name.
  ...[
    'New York',
    'Los Angeles, CA',
    'Houston, TX',
    'Phoenix, AZ',
    'Philadelphia, PA',
    'Dallas, TX',
    'Austin, TX',
    'Columbus, OH',
    'Charlotte, NC',
    'Seattle, WA',
    'Boston, MA',
    'Nashville',
    'Portland, OR',
    'Las Vegas, NV',
    'Atlanta, GA',
    'Miami, FL',
    'Tampa, FL',
    'Cleveland, OH',
    'Oakland, CA',
  ].map((c) => [c.replace(/, ..$/, ''), c, '']),
];
const label = (r) =>
  (r.county && us.counties[r.county]) ||
  ((/town=(\d{5})/.exec(r.href || '') || [])[1] && us.counties[/town=(\d{5})/.exec(r.href)[1]]) ||
  r.sub ||
  '';
const fits = ([, title, where], r) =>
  new RegExp(title, 'i').test(r.title) && (!where || new RegExp(`^(${where})\\b`, 'i').test(label(r)));
const FROM = {
  'New York': [
    '36061',
    () => ({
      places: read('public-data/nyc/destinations.json.gz'),
      streets: read('public-data/nyc/index.json.gz').streets,
    }),
  ],
  Kansas: ['20135', () => read('us/20135.find.json.gz')],
};
let sent = 0,
  asked = 0;
const sizes = [];
const pieces = (folder) => (mark) => async (s) => {
  const p = join(ROOT, 'us', folder, mark, s + '.json.gz');
  asked++;
  if (!existsSync(p)) return {};
  const b = readFileSync(p);
  sent += b.length;
  return JSON.parse(gunzipSync(b));
};
const book = { names: pieces('names'), streets: pieces('streets') };
const out = [];
for (const [from, [here, load]] of Object.entries(FROM)) {
  // Outside New York the box already looked through New York's places too.
  const d = load(),
    ny = from === 'New York' ? null : FROM['New York'][1](),
    also = ny ? searchIndex(ny.places, ny.streets) : () => [],
    find = searchIndex(d.places, d.streets),
    sum = { now: [0, 0], before: [0, 0], ms: 0 };
  for (const a of ASK) {
    const own = find(a[0]).map((r) => ({ name: r.name, title: r.name, sub: 'here', point: r.point, county: here })),
      towns = nationwide(us, a[0]);
    const before = [
      ...own.slice(0, Math.max(1, 8 - Math.min(4, towns.length))),
      ...towns.slice(0, 4),
      ...also(a[0])
        .slice(0, 4)
        .map((r) => ({ title: r.name, county: '36061' })),
      ...towns.slice(4),
    ];
    sent = asked = 0;
    const t = performance.now();
    const found = await everywhere(a[0], us, book, here);
    sum.ms += performance.now() - t;
    for (const p of found.places) if (p.county === here) p.here = true;
    sizes.push([sent, asked]);
    const now = blend(a[0], own, towns, found),
      at = (l) => l.findIndex((r) => fits(a, r)),
      n = at(now),
      b = at(before);
    sum.now[0] += n === 0;
    sum.now[1] += n >= 0 && n < 3;
    sum.before[0] += b === 0;
    sum.before[1] += b >= 0 && b < 3;
    out.push({
      from,
      ask: a[0],
      n,
      b,
      rows: now
        .slice(0, 3)
        .map((r) => `${r.title} (${label(r)}${r.fame ? ', ' + r.fame : ''})`)
        .join(' | '),
    });
  }
  console.log(
    `From ${from}: ${sum.now[1]} of ${ASK.length} in the first three, ${sum.now[0]} first. Before: ${sum.before[1]} and ${sum.before[0]}. ${(sum.ms / ASK.length).toFixed(0)} ms each`,
  );
}
const s = sizes.map((x) => x[0]).sort((a, b) => a - b);
console.log(
  `Downloaded for one search: middle ${(s[s.length >> 1] / 1e3).toFixed(1)} KB, most ${(s.at(-1) / 1e3).toFixed(0)} KB, ${(sizes.reduce((t, x) => t + x[1], 0) / sizes.length).toFixed(1)} requests`,
);
for (const o of out)
  if (!process.argv.includes('--misses') || o.n !== 0)
    console.log(
      `${o.from === 'Kansas' ? 'KS' : 'NY'} ${o.n < 0 ? 'MISS' : '#' + (o.n + 1)} (${o.b < 0 ? 'miss' : '#' + (o.b + 1)})  ${o.ask}  ->  ${o.rows}`,
    );
if (out.filter((o) => o.n < 0 || o.n > 2).length > out.length * 0.1) process.exitCode = 1; // more than one in ten lost
