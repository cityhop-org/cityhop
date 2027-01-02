// What the one line on a home card says about floods and wildfire: both, and always the worse news. There is room for some 35 letters, so
// each has shorter ways to say it, and risk-part.ts takes the first line that fits. Only words, no page.
import type { FireAt, FloodAt } from './risk-files.ts';
import { FIRE, isHigh } from './risk-kinds.ts';
// none: we have no file of this county. lost: it did not come.
export type Told<T> = T | 'none' | 'lost';
// The long way first.
function flood(q: Told<FloodAt> | 'no map'): string[] {
  if (q === 'none') return [];
  if (q === 'lost') return ['Flood map did not load', 'No flood map'];
  if (q === 'no map') return ['No digital flood map', 'No flood map'];
  const { kind, name, near } = q,
    ways = (says: string, short: string) => [`Flood zone ${name} ${says}`, `Flood ${name} ${says}`, short];
  if (isHigh(kind)) return ways('high risk', `Flood ${name}`);
  if (near && isHigh(near.kind) && name) return ways(`near ${near.name}`, `Flood near ${near.name}`);
  if (kind === 'moderate') return ways('moderate', 'Flood moderate');
  if (kind === 'levee') return ways('by a levee', 'Behind levee');
  if (kind === 'minimal') return ways('minimal', 'Flood minimal');
  if (kind === 'unknown') return ways('not known', 'Flood unknown');
  return kind === 'water' ? ['Open water'] : ['Flood zone not mapped', 'Flood not mapped', 'No flood map'];
}
function fire(q: Told<FireAt> | null): string[] {
  if (q === 'none') return [];
  if (q === 'lost') return ['wildfire did not load', 'no fire map'];
  if (!q) return ['wildfire not known', 'fire unknown'];
  const word = FIRE[q.level],
    worst = FIRE[q.worst];
  if (word === worst) return [`wildfire ${word}`, `fire ${word}`];
  return [`wildfire ${word} to ${worst}`, `wildfire up to ${worst}`, `fire up to ${worst}`];
}
const capital = (s: string) => s[0].toUpperCase() + s.slice(1);
// The ways to say it, the long one first. "fire" alone is the last thing to shorten to. None when nothing is known.
export function riskLines(water: Told<FloodAt> | 'no map', flames: Told<FireAt> | null): string[] {
  const a = flood(water),
    b = fire(flames);
  if (!a.length || !b.length) return [...a, ...b].map((s) => capital(s));
  const both = a.flatMap((x, i) => b.map((y, j) => ({ cost: i + (y.startsWith('fire') ? 3 : j), text: `${x}, ${y}` })));
  both.sort((x, y) => x.cost - y.cost);
  // When even the shortest is too long, the worse one is wildfire, for only its worst words are that long.
  return [...both.map((w) => w.text), `${capital(b[b.length - 1].replace(/^fire/, 'wildfire'))}, and flood`];
}
