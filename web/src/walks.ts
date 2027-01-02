// Real walks to what is nearby: along the streets, and not as the crow flies. nearby.ts shows its guess at once and puts these in its place.
// The street file of a county can be some megabytes, so it is asked for only when a card is open and something is close enough to walk to.
import { route } from './route.ts';
import type { Trip, Way } from './route.ts';
import type { Point } from './types.ts';
import { toLatLon } from './geo.ts';

// Streets do not go in a straight line: on average the way is about this much longer. And a person walks some 80 metres a minute.
export const LONGER = 1.3,
  PACE = 80,
  STROLL = 20, // minutes beyond which most people take the car
  HERE = 25; // metres
const REACH = STROLL * PACE, // further than this in a straight line is more than a stroll, whatever the streets do
  MOST = 3600, // seconds. A walk longer than an hour counts as no way
  NEXT = 2; // counties next door whose streets are fetched too, those with the most places among the closest
// Metres a car gets on in a minute: about 20 mph in town with its lights, and 50 mph on the part of the way beyond that.
const TOWN = 550,
  TOWN_WAY = 5000,
  ROAD = 1300;

export type Walk = Pick<Way, 'seconds' | 'metres'>;
// guess: nobody looked at the streets.
export interface Time {
  min: number;
  by: 'walk' | 'drive';
  guess: boolean;
}
const rounded = (min: number) => (min < 10 ? Math.max(1, Math.round(min)) : Math.round(min / 5) * 5);
const drive = (way: number): Time => ({
  min: rounded(Math.min(way, TOWN_WAY) / TOWN + Math.max(0, way - TOWN_WAY) / ROAD),
  by: 'drive',
  guess: true,
});
// How long it takes, never more exact than it is. On foot when that is a short walk. null: right here. far: metres in a straight line.
// walk: along the streets, null when there is no way, left out when nobody looked.
export function timeOf(far: number, walk?: Walk | null): Time | null {
  if (far < HERE) return null;
  const way = far * LONGER;
  if (walk === null) return drive(way);
  const min = walk ? Math.max(1, Math.round(walk.seconds / 60)) : rounded(way / PACE);
  return min <= STROLL ? { min, by: 'walk', guess: !walk } : drive(walk ? walk.metres : way);
}

export interface Goal {
  x: number;
  y: number;
  far: number;
  county: string; // '' for the one we are in
}
export const walkable = (g: Goal) => g.far >= HERE && g.far <= REACH;
// A browser may say that its owner wants to save data.
const saving = () => {
  const c: unknown = 'connection' in navigator ? navigator.connection : null;
  return typeof c === 'object' && c !== null && 'saveData' in c && c.saveData === true;
};
// The walk to each of these that is close enough, null where there is none. Those further away are not in it. null for all when there is no
// street file, it does not load, or the visitor asked to save data.
export async function walksTo(
  code: string,
  from: Point,
  goals: Goal[],
  ask: (t: Trip) => Promise<(Walk | null)[] | null> = route,
  place: (x: number, y: number) => Point = toLatLon,
): Promise<Map<Goal, Walk | null> | null> {
  const close = goals.filter(walkable);
  if (!close.length || saving()) return null;
  const places = new Map<string, number>();
  for (const { county } of close) if (county && county !== code) places.set(county, (places.get(county) ?? 0) + 1);
  const next = [...places]
    .sort((a, b) => b[1] - a[1])
    .slice(0, NEXT)
    .map(([c]) => c);
  const found = await ask({
    by: 'walk',
    from: place(...from),
    to: close.map((g) => place(g.x, g.y)),
    counties: [code, ...next],
    most: MOST,
    // Someone who walks out and back to the furthest of them in that time never gets further away than this.
    reach: ((MOST / 60) * PACE + Math.max(...close.map((g) => g.far))) / 2,
  }).catch(() => null);
  if (!found) return null;
  // Without the streets of its county nobody can say that there is no way to a place.
  return new Map(
    close.flatMap((g, i): [Goal, Walk | null][] => {
      const w = found[i];
      return w || !g.county || g.county === code ? [[g, w]] : [];
    }),
  );
}
// The one to show: the quickest walk, else the closest in a straight line. What is right here needs no walk.
export function quickestOf<G extends Goal>(goals: G[], walks: Map<Goal, Walk | null> | null): G {
  const time = (g: G) => (g.far < HERE ? 0 : (walks?.get(g)?.seconds ?? Infinity));
  return goals.reduce((best, g) => {
    const sooner = time(g) - time(best);
    return sooner < 0 || (!(sooner > 0) && g.far < best.far) ? g : best;
  });
}
// How far that is, to compare two homes by.
export const wayOf = (far: number, walk?: Walk | null) => walk?.metres ?? far * LONGER;
