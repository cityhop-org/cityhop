// Whether the street of a home has a sidewalk, for its card: that of the street its front door faces, on either side.
import type { Home, Point, Tile } from './types.ts';
import type { Answer } from './sidewalks.ts';
import { answerOf } from './sidewalks.ts';
import { S, un } from './tile-shape.ts';
const FAR = 80, // metres from the door to the middle of its street. Farther away it is somebody else's
  STREET = 70; // decimetres: what is narrower is a driveway or a lane, unless it has a name
function away(P: Point[], x: number, y: number) {
  let best = Infinity;
  for (let i = 0; i + 1 < P.length; i++) {
    const [a, b] = P[i],
      dx = P[i + 1][0] - a,
      dy = P[i + 1][1] - b,
      f = Math.max(0, Math.min(1, ((x - a) * dx + (y - b) * dy) / (dx * dx + dy * dy || 1)));
    best = Math.min(best, Math.hypot(a + dx * f - x, b + dy * f - y));
  }
  return best;
}
// The streets of a square, each as its line and its letter. A way for feet is no street.
const streetsIn = ({ walkways: w }: Tile) =>
  (w?.r ?? []).flatMap(([wide, name, path, line], n): [Point[], string | undefined][] =>
    path === 1 || (wide < STREET && !w?.names[name]) ? [] : [[un(line), w?.sw[n]]],
  );
// null where the map files are from before they were asked: then the card leaves it out.
export function sidewalkOf({ t, n, at }: Pick<Home, 't' | 'n' | 'at'>, all: Iterable<Tile>): Answer | null {
  if (!t.walkways) return null;
  const door = t.doors?.[n],
    x = door ? t.i * S + door[0] : at[0],
    y = door ? t.j * S + door[1] : at[1];
  let best = FAR,
    code: string | undefined;
  for (const q of all) {
    const u = x - q.i * S,
      v = y - q.j * S;
    if (Math.max(-u, u - S, -v, v - S) > FAR) continue;
    for (const [P, c] of streetsIn(q)) {
      const far = away(P, u, v);
      if (far < best) [best, code] = [far, c];
    }
  }
  return answerOf(code);
}
