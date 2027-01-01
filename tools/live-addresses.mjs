// Does the search box find real addresses? Asks about 81 public buildings in tools/addresses.json, as a player's browser would: the same
// code, the same files, from the live site. Run it after a release: make live. It notices a file that is missing on Cloudflare.
//   --local us[,newer]   the files on this computer instead, those in the last folder first
//   --code <checkout>    the search code of another checkout, one with .ts files, to compare before and after
//   --record             also write tests/fixtures/addresses.json.gz, the small part of the files that tests/js/real-addresses.test.mjs needs
//   --all                print every address, not only the misses
//   --accept             write what each address gets now into the list. Look at the change before you commit it
// "right" is a house number placed within 150 m of the building. Where the building is comes from OpenStreetMap, the house numbers from
// the Census or the county, so neither can hide a mistake in the other. A large building or a coarse range can be further off: the list says how far.
import './need-node.mjs';
import '../tests/js/fake-canvas.mjs';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync, gzipSync } from 'node:zlib';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = join(import.meta.dirname, '..'),
  SITE = process.env.SITE || 'https://cityhop.cityhop.workers.dev/';
export const LIST = JSON.parse(readFileSync(join(ROOT, 'tools/addresses.json'), 'utf8')).addresses;
export const typed = (a) => `${a.number} ${a.street}, ${a.city}, ${a.state} ${a.zip}`;

const R = 6378137,
  rad = Math.PI / 180;
export const local = ([lat, lon], [la, lo]) => {
  const k = Math.cos(la * rad),
    y = (d) => Math.asinh(Math.tan(d * rad));
  return [R * (lon - lo) * rad * k, R * (y(lat) - y(la)) * k];
};

// One address: {got: 'house', 'street' or 'nothing', metres from the building, title}. from: {us, numbers, pieces, origin, streets}.
export async function check(a, from, code) {
  const r = await code.lookFor(typed(a), from.us, from.numbers, from.pieces, from.exact),
    published = !!(await from.points?.(from.us.zips[a.zip]?.[0])),
    row = r?.found || r?.missing?.find((m) => m.kind === 'street');
  if (!row) return { got: 'nothing', published };
  const q = new URLSearchParams(row.href.slice(1)),
    county = q.get('town') || '36061',
    origin = await from.origin(county),
    here = local(a.at, origin);
  let at = q.get('at')?.split(',').map(Number);
  if (!at)
    at = code.closest(
      await from.streets(county),
      local(q.get('near').split(',').map(Number), origin),
      () => true,
      q.get('on'),
    );
  return {
    got: r.found ? 'house' : 'street',
    metres: Math.round(Math.hypot(at[0] - here[0], at[1] - here[1])),
    title: row.title,
    county,
    exact: row.how === 'exact',
    published, // whether its county has exact numbers here
  };
}
export const right = (r) => r.got === 'house' && r.metres <= 150;
// Whether an address gets at least what the list says. exact in the list: where the county's exact numbers are online it has to be one of
// them, and this many metres or less from the middle of the building.
export const asExpected = (a, r) => {
  if (a.exact && r.published) return r.exact === true && r.metres <= a.exact;
  return atLeast(a, r);
};
const atLeast = (a, r) =>
  a.gets === 'house'
    ? r.got === 'house' && r.metres <= (a.within || 150)
    : a.gets === 'street'
      ? ['house', 'street'].includes(r.got)
      : r.got !== 'error';

async function main(args) {
  const option = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : null),
    folders = option('--local')?.split(',').reverse();
  const places = new Map(),
    file = (path) => folders.map((f) => join(f, path)).find(existsSync);
  // The page's own fetching code, pointed at the site or at a folder.
  globalThis.fetch = ((real) => async (address, how) => {
    if (!folders) return real(new URL(address, SITE), { ...how, signal: AbortSignal.timeout(30000) });
    const u = address.split('?')[0],
      path = u.startsWith('data/us/') ? u.slice(8) : u.startsWith('us/streets/') ? u.slice(3) : u,
      found = file(path);
    return found ? new Response(readFileSync(found)) : new Response('', { status: 404 });
  })(globalThis.fetch);
  if (!folders) globalThis.location = { hostname: new URL(SITE).hostname, search: '' };
  const code = async (name) => import(pathToFileURL(join(resolve(option('--code') || ROOT), 'web/src', name)));
  const net = { ...(await code('net.ts')), ...(await code('files.ts')) },
    { lookFor } = await code('anywhere.ts'),
    { closest } = await code('cities.ts'),
    { streetKey, fit } = await import('../web/src/addresses.ts'),
    { isFind, isUsPlaces } = await import('../web/src/formats.ts');
  const us =
    folders && !file('us-places.json.gz')
      ? JSON.parse(gunzipSync(readFileSync(join(ROOT, 'web/us-places.json.gz'))))
      : await net.gz('us-places.json.gz', isUsPlaces);
  const kept = { numbers: {}, pieces: {}, origin: {}, streets: {}, exact: {}, points: {} },
    keep = (kind, key, value) => (kept[kind][key] = value),
    missing = new Set();
  const from = {
    us,
    numbers: async (c) => {
      const list = await net.numbersOf(c);
      if (!list.length) missing.add(`house numbers of ${c}`);
      return keep('numbers', c, list);
    },
    exact: async (c, street) => {
      // The test also asks without exact numbers, so what that needs is kept too.
      if (args.includes('--record')) await from.numbers(c);
      return keep('exact', `${c} ${street}`, await net.exactOf?.(c, street));
    },
    points: async (c) => keep('points', c, !!(c && (await net.pointsOf?.(c)))),
    pieces: async (s) => keep('pieces', s, await net.streetPiece(us.streets, s)),
    origin: async (c) => keep('origin', c, await net.originOf(c)),
    streets: async (c) => {
      if (!places.has(c))
        places.set(
          c,
          net.placeOf(c).then((f) => net.gz(f('find', 'find.json.gz'), isFind)),
        );
      return keep('streets', c, (await places.get(c)).streets);
    },
  };
  const count = {},
    results = [];
  for (const a of LIST) {
    const r = await check(a, from, { lookFor, closest }).catch((e) => ({ got: 'error', title: e.message })),
      ok = right(r);
    results.push(r);
    const c = (count[a.lane ? 'on service roads' : 'ordinary'] ??= {
      asked: 0,
      house: 0,
      right: 0,
      exact: 0,
      street: 0,
      nothing: 0,
    });
    c.asked++;
    c.right += ok;
    c.exact += !!r.exact;
    if (r.got in c) c[r.got]++;
    else c.nothing++;
    if (!ok || args.includes('--all'))
      console.log(
        `${ok ? 'right  ' : r.got.padEnd(7)} ${r.metres == null ? '' : r.metres + ' m'}\t${a.name}: ${typed(a)}${r.title ? ' => ' + r.title : ''}`,
      );
  }
  console.table(count);
  for (const m of missing) console.log('Missing:', m);
  if (args.includes('--record')) record(kept, us, streetKey, fit);
  if (args.includes('--accept')) accept(results);
  const wrong = LIST.filter((a, n) => !asExpected(a, results[n]));
  if (wrong.length) {
    console.log(`${wrong.length} that should be found are not: ${wrong.map((a) => a.name).join(', ')}`);
    process.exitCode = 1;
  }
}

function accept(results) {
  const path = join(ROOT, 'tools/addresses.json'),
    { about } = JSON.parse(readFileSync(path, 'utf8'));
  const list = LIST.map((old, n) => {
    const r = results[n],
      { gets, within, exact, ...a } = old;
    // What it gets without exact numbers stays as it was: run it once without them for that.
    if (r.exact) return { ...old, exact: Math.ceil(r.metres / 10) * 10 + 10 };
    const far = r.got === 'house' && r.metres > 150;
    return { ...a, gets: r.got, ...(far && { within: Math.ceil(r.metres / 50) * 50 + 50 }), ...(exact && { exact }) };
  });
  writeFileSync(
    path,
    `{"about": ${JSON.stringify(about)},\n "addresses": [\n  ${list.map((a) => JSON.stringify(a)).join(',\n  ')}\n]}\n`,
  );
}

// Only streets that start with the same word as one in the list, so a wrong choice among similar names still shows.
function record(kept, us, key, fit) {
  const word = (name) =>
      key(name)
        .split(' ')
        .find((w) => w.length > 2 && !/^(north|south|east|west)/.test(w)),
    words = new Set(LIST.map((a) => word(a.street)));
  const few = (o) => Object.fromEntries(Object.entries(o).filter(([name]) => !name || words.has(word(name)))),
    each = (o, f) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, f(v)]));
  const own = LIST.map((a) => key(a.street)),
    zips = new Set(LIST.map((a) => a.zip.slice(0, 3))),
    same = (list) =>
      list.filter(([name, zip]) => {
        if (!zips.has(zip.slice(0, 3))) return false;
        const k = key(name);
        return own.some((o) => fit(o, k) || k.startsWith(o));
      });
  const asked = new Set(LIST.map((a) => `${a.number} ${key(a.street)}`)),
    onlyAsked = (all) =>
      Object.fromEntries(
        Object.entries(all).flatMap(([k, piece]) => {
          const street = k.slice(6),
            streets = (piece?.streets ?? []).flatMap((s) => {
              const spots = s.spots.filter(([n]) => asked.has(`${n} ${street}`));
              return fit(street, s.key) && spots.length ? [{ ...s, spots }] : [];
            });
          return streets.length ? [[k, { ...piece, streets }]] : [];
        }),
      );
  const counties = new Set([...Object.keys(kept.numbers), ...Object.keys(kept.origin)]);
  const small = {
    us: {
      zips: Object.fromEntries(Object.entries(us.zips).filter(([, z]) => counties.has(z[0]))),
      towns: [],
      counties: Object.fromEntries([...counties].map((c) => [c, us.counties[c]])),
    },
    numbers: each(kept.numbers, same),
    // Of the exact numbers only those in the list: all others may be somebody's home.
    exact: onlyAsked(kept.exact),
    points: kept.points,
    pieces: each(kept.pieces, (p) =>
      each(few(p), (rows) => (Array.isArray(rows) ? rows.filter(([c]) => counties.has(c)) : rows)),
    ),
    origin: kept.origin,
    streets: each(kept.streets, few),
  };
  writeFileSync(join(ROOT, 'tests/fixtures/addresses.json.gz'), gzipSync(JSON.stringify(small), { level: 9 }));
}

if (process.argv[1] && import.meta.filename === resolve(process.argv[1])) await main(process.argv.slice(2));
