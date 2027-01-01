// The flats of a building that sold, as pieces of its walls to light up: each flat its own piece, and a thin line around the floor for
// those of which only the floor is known. flat-rules.ts reads the names, flat-walls.ts knows the walls, sold.ts draws the pieces.
import type { Building, FlatRecord } from './formats.ts';
import type { Hull, Point } from './types.ts';
import { named, sideOf } from './flat-rules.ts';
import type { Named, Side } from './flat-rules.ts';
import { around, linesOf, overlap, pathOf, planOf } from './flat-walls.ts';
import type { Lines, Path, Span } from './flat-walls.ts';

const FOOT = 0.13, // shares of a floor: where a lit flat starts and ends, and the line under it, which lies over no window
  HEAD = 0.93,
  LINE = 0.09;
export interface Piece {
  key: string; // the same on every visit
  kind: 'flat' | 'floor';
  at: Named;
  low: number; // metres above the sea
  high: number;
  paths: Path[];
  skin: number[]; // the same as triangles, filled in by flat-mesh.ts
  side?: Side; // of the building, when its name may say so
  flats: FlatRecord[]; // newest first
  lines: Lines;
}
// A flat and what its name says. Two sales of the same one are together.
interface Group {
  key: string;
  at: Named;
  flats: FlatRecord[];
}
function grouped(flats: FlatRecord[], floors: number) {
  const groups = new Map<string, Group>();
  for (const f of flats) {
    const at = named(f.unit, f.floor, floors);
    if (!at) continue;
    const key = [at.top ? 'PH' : at.floor, at.storeys, ...at.lines].join(' '),
      g = groups.get(key);
    if (g) g.flats.push(f);
    else groups.set(key, { key, at, flats: [f] });
  }
  return [...groups.values()];
}
// Plain flats first. When another name leads to the same place on the same floor, we know too little about that one.
function rank({ top, storeys, lines }: Named) {
  if (top) return 3;
  if (storeys > 1 || lines.length > 1) return 2;
  return /^\d/.test(lines[0]) ? 1 : 0;
}
export interface House {
  q: Hull;
  entry: Building;
  drawn: Point[]; // its walls
  floors: number;
  around: (Hull | null)[];
  street: (from: Point) => Point | undefined; // the way to the street
}
export function piecesOf({ q, entry, drawn, floors, around: near, street }: House, flats: FlatRecord[]): Piece[] {
  const groups = grouped(flats, floors);
  if (!groups.length) return [];
  const plan = planOf(q, entry, drawn, near, street([(q.x0 + q.x1) / 2, (q.y0 + q.y1) / 2])),
    lines = linesOf(
      plan,
      groups.flatMap((g) => g.at.lines),
    ),
    each = (q.top - q.z) / floors,
    taken = new Map<number, Span[]>(),
    pieces: Piece[] = [],
    rest = new Map<number, Group[]>();
  const light = ({ key, at, flats: own }: Group) => {
    const spans = at.lines.length ? lines.spans(at.lines) : null,
      storeys = Array.from({ length: at.storeys }, (_, i) => at.floor + i);
    if (!spans || storeys.some((f) => taken.get(f)?.some((t) => spans.some((s) => overlap(s, t))))) return false;
    const middle = q.z + (at.floor - 1 + at.storeys / 2) * each,
      paths = spans.map((s) => pathOf(plan, s, middle)).filter((p) => p !== null);
    if (!paths.length) return false;
    for (const f of storeys) taken.set(f, [...(taken.get(f) ?? []), ...spans]);
    const low = q.z + (at.floor - 1 + FOOT) * each,
      high = q.z + (at.floor + at.storeys - 2 + HEAD) * each;
    const side = at.lines.length === 1 ? sideOf(at.lines[0], plan.perFloor) : undefined;
    pieces.push({ key, kind: 'flat', at, low, high, paths, skin: [], flats: own, lines, side });
    return true;
  };
  for (const g of groups.sort((a, b) => rank(a.at) - rank(b.at) || (a.key < b.key ? -1 : 1)))
    if (!light(g)) rest.set(g.at.floor, [...(rest.get(g.at.floor) ?? []), g]);
  const ring = rest.size ? around(plan) : [];
  for (const [floor, list] of rest) {
    const foot = q.z + (floor - 1) * each;
    pieces.push({
      key: `floor ${floor}`,
      kind: 'floor',
      at: list[0].at,
      low: foot - LINE * 0.5 * each,
      high: foot + LINE * each,
      paths: ring,
      skin: [],
      flats: list.flatMap((g) => g.flats).sort((a, b) => b.month.localeCompare(a.month)),
      lines,
    });
  }
  return pieces;
}
