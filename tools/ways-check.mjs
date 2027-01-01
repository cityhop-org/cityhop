// Are the street files good? Looks at each as the game does, and tries two trips in it: between two far corners and between two close places.
// node tools/ways-check.mjs <folder with *.ways.json.gz> [county code ...]. Prints one line for each county where something looks wrong.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { graphOf, ways } from '../web/src/route-graph.ts';
import { isWays } from '../web/src/ways-file.ts';

const [folder, ...only] = process.argv.slice(2);
if (!folder) throw Error('Which folder? node tools/ways-check.mjs <folder> [county code ...]');
const SPEED = { walk: [0.8, 1.4], drive: [2, 36] }; // metres a second that a whole trip can have
const LONGEST = { walk: 4, drive: 4 }; // times the straight line
// The same made-up places each time.
let seed = 1;
const random = (n) => (seed = (seed * 48271) % 2147483647) % n;

// The crossings that a car can leave and reach, by following streets in both directions from a busy one.
function town(g) {
  const reach = (start, back) => {
    const seen = new Uint8Array(g.x.length),
      todo = [start];
    seen[start] = 1;
    for (let n = todo.pop(); n !== undefined; n = todo.pop())
      for (let k = g.first[n]; k < g.first[n + 1]; k++) {
        const end = g.next[k] & 1,
          p = g.next[k] >> 1,
          m = end ? g.a[p] : g.b[p],
          bit = end ^ back ? 2 : 1;
        if (!seen[m] && g.use[p] & bit && !(g.use[p] & 32)) {
          seen[m] = 1;
          todo.push(m);
        }
      }
    return seen;
  };
  let best = [];
  for (let i = 0; i < 12; i++) {
    const p = random(g.a.length),
      there = reach(g.a[p], 0),
      back = reach(g.a[p], 1),
      both = [];
    for (let n = 0; n < there.length; n++) if (there[n] && back[n]) both.push(n);
    if (both.length > best.length) best = both;
    if (best.length > g.x.length / 2) break;
  }
  return best;
}
function trip(g, by, a, b) {
  const at = (n) => [g.x[n], g.y[n]],
    t0 = performance.now(),
    [w] = ways(g, by, at(a), [at(b)]),
    ms = performance.now() - t0,
    straight = Math.hypot(g.x[a] - g.x[b], g.y[a] - g.y[b]),
    wrong = [];
  if (!w) return { ms, wrong: [`${by}: no way over ${Math.round(straight)} m`] };
  const speed = w.metres / w.seconds,
    [low, high] = SPEED[by];
  if (w.metres < straight * 0.97 - 30)
    wrong.push(`${by}: shorter than the straight line, ${w.metres | 0} for ${straight | 0} m`);
  if (straight > 300 && w.metres > straight * LONGEST[by]) wrong.push(`${by}: ${w.metres | 0} m for ${straight | 0} m`);
  if (w.metres > 300 && (speed < low || speed > high)) wrong.push(`${by}: ${speed.toFixed(1)} m/s`);
  return { ms, wrong };
}
function check(code) {
  const file = JSON.parse(gunzipSync(readFileSync(join(folder, `${code}.ways.json.gz`))));
  if (!isWays(file)) return { wrong: ['the game refuses it'] };
  const g = graphOf([file]),
    good = town(g),
    wrong = [];
  if (good.length < 0.3 * g.x.length)
    wrong.push(`only ${good.length} of ${g.x.length} crossings hang together for cars`);
  if (good.length < 2) return { wrong };
  const far = (sign) => good.reduce((b, n) => (g.x[n] + sign * g.y[n] > g.x[b] + sign * g.y[b] ? n : b)),
    near = (sign) => good.reduce((b, n) => (g.x[n] + sign * g.y[n] < g.x[b] + sign * g.y[b] ? n : b)),
    long = trip(g, 'drive', near(1), far(1)),
    a = good[random(good.length)],
    close = good.filter((n) => Math.abs(Math.hypot(g.x[n] - g.x[a], g.y[n] - g.y[a]) - 700) < 300),
    short = close.length ? trip(g, 'walk', a, close[random(close.length)]) : { ms: 0, wrong: [] };
  return {
    wrong: [...wrong, ...long.wrong, ...short.wrong],
    ms: long.ms,
    edge: file.edge.length,
    streets: file.to.length,
  };
}
const codes = only.length
  ? only
  : readdirSync(folder)
      .filter((n) => n.endsWith('.ways.json.gz'))
      .map((n) => n.slice(0, -'.ways.json.gz'.length));
const slow = [];
let bytes = 0,
  bad = 0;
for (const code of codes) {
  bytes += statSync(join(folder, `${code}.ways.json.gz`)).size;
  let r;
  try {
    r = check(code);
  } catch (e) {
    r = { wrong: [String(e)] };
  }
  if (r.ms) slow.push([r.ms, code]);
  if (r.edge === 0) r.wrong.push('no street goes on in another county');
  if (r.wrong.length) {
    bad++;
    console.log(`${code}: ${r.wrong.join('; ')}`);
  }
}
slow.sort((a, b) => b[0] - a[0]);
console.log(`${codes.length} files, ${(bytes / 1e6).toFixed(1)} MB. ${bad} to look at.`);
console.log(
  `Trips from corner to corner: middle ${slow[slow.length >> 1]?.[0].toFixed(0)} ms, slowest ${slow
    .slice(0, 3)
    .map(([ms, c]) => `${c} ${ms.toFixed(0)} ms`)
    .join(', ')}`,
);
if (bad) process.exitCode = 1;
