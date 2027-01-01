// How many windows a wall has beside each other. The walls are drawn with these, and a flat that sold lights up whole ones (flat-walls.ts).
import type { Building } from '../formats.ts';
import type { Point } from '../types.ts';

const NARROW = 2; // metres: an office wall too short for windows
// On an office wall, which is also what a plain building gets. 0 when it is too short for windows.
export const officeBays = (l: number) => (l < NARROW ? 0 : Math.max(1, Math.round(l / 3.6)));
// On a wall with a window every `room` metres, such as of a hotel.
export const roomBays = (l: number, room: number) => Math.max(0, Math.floor((l - 0.8) / room));
export const HOTEL = 3.9; // metres per window
// The same for a block of flats H metres high.
export const flatRoom = (H: number) => (H > 24 ? 4.4 : 3.3);
// The windows along a wall l metres long of this building.
export function baysOf([ht, , , , type]: Building): (l: number) => number {
  if (type === 'flats') return (l) => roomBays(l, flatRoom(ht / 10));
  return type === 'hotel' ? (l) => roomBays(l, HOTEL) : officeBays;
}

// The walls of an outline as [from, to], one list for the outer wall and one for each courtyard, which the map joins to it by a cut that
// is walked in and back out. There is no wall on a cut. P runs counterclockwise, so a courtyard runs the other way round.
export type Wall = [from: Point, to: Point];
export function loops(P: Point[]): { walls: Wall[]; yard: boolean }[] {
  const spots = new Map<number, number>(), // each spot of the outline, and its number
    ids = P.map(([x, y]) => {
      const key = Math.round(x * 100) * 1e7 + Math.round(y * 100),
        id = spots.get(key) ?? spots.size;
      spots.set(key, id);
      return id;
    }),
    n = P.length,
    steps = P.map((q, i): Wall => [q, P[(i + 1) % n]]);
  if (spots.size === n) return [{ walls: steps, yard: false }]; // nothing is passed twice, so there is no cut
  const walked = new Set(ids.map((a, i) => a * n + ids[(i + 1) % n])),
    open: { back: number; before: Wall[] }[] = [],
    done: Wall[][] = [];
  let now: Wall[] = [];
  steps.forEach((wall, i) => {
    const last = open.at(-1),
      a = ids[i],
      b = ids[(i + 1) % n];
    if (last?.back === a * n + b) {
      done.push(now);
      now = last.before;
      open.pop();
    } else if (walked.has(b * n + a)) {
      open.push({ back: b * n + a, before: now });
      now = [];
    } else now.push(wall);
  });
  done.push(now);
  return done
    .filter((walls) => walls.length)
    .map((walls) => ({ walls, yard: walls.reduce((s, [a, b]) => s + a[0] * b[1] - b[0] * a[1], 0) < 0 }));
}
