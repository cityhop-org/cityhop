// "Now in DeKalb County": said once when the rider goes over a border, and not when a search or a click on the map puts them somewhere else.
import type { Area, Areas, Kind } from './areas.ts';
import { KINDS, areaAt, called, toBorder } from './areas.ts';
const OVER = 12, // metres past a border. Else a street along it would say it again and again
  TOGETHER = 7000, // ms. Two borders that were meant to be one are crossed one after the other, and are one message
  JUMP = 250; // metres between two looks, which nobody rides
const outside = (w: string) => w.startsWith('outside');
// From the smallest to the largest, as in an address.
export function sentence(words: string[]) {
  const all = [...words.filter((w) => !outside(w)), ...words.filter(outside)];
  return `Now ${outside(all[0]) ? '' : 'in '}${all.join(', ')}`;
}
interface Spot {
  x: number;
  y: number;
}
export function crossing(say: (text: string) => void, clock = () => performance.now()) {
  const where = new Map<Kind, Area | null>(),
    words = new Map<Kind, string>();
  let last: Spot | null = null,
    said = -Infinity;
  // Whether the rider came into another area of this kind.
  const entered = (k: Kind, areas: Areas, { x, y }: Spot, jumped: boolean) => {
    const a = areaAt(areas[k], x, y),
      was = where.get(k) ?? null;
    if (jumped || !where.has(k)) {
      where.set(k, a);
      return false;
    }
    const edge = a ?? was;
    if (a?.name === was?.name || !edge || toBorder(edge, x, y) < OVER) return false;
    where.set(k, a);
    // No county at all is open water, or one that is not known yet.
    if (k === 'counties' && !a) return false;
    const name = called(k, a, was);
    words.set(k, name);
    return name !== '';
  };
  return {
    // What it knew is of other areas now.
    forget() {
      last = null;
    },
    look({ x, y }: Spot, areas: Areas, on: (k: Kind) => boolean) {
      const jumped = !last || Math.hypot(x - last.x, y - last.y) > JUMP,
        t = clock();
      last = { x, y };
      if (t - said > TOGETHER) words.clear();
      let news = false;
      for (const k of KINDS) {
        if (!on(k)) where.delete(k);
        else if (entered(k, areas, last, jumped)) news = true;
      }
      if (!news) return;
      said = t;
      say(sentence([...KINDS].reverse().flatMap((k) => words.get(k) || [])));
    },
  };
}
