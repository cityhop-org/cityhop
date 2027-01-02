// Lights up the flats that sold: a piece of wall for each, or a line around the floor, and a pin on it. Which piece it is, lit-flats.ts
// decides. It comes right after the first picture, with second.ts.
import type { FlatRecord } from './formats.ts';
import type { Looker, Pin, Point, Segment, SoldBuilding, Tile } from './types.ts';
import type { Piece } from './lit-flats.ts';
import type { Path } from './flat-walls.ts';
import type { Shown } from './sold.ts';
import * as T from '../vendor/three.module.min.js';
import { mSold } from './materials.ts';
import { nearest } from './buildings/footprint.ts';
import { segments } from './tile-shape.ts';
import { piecesOf } from './lit-flats.ts';
import { seenFrom } from './flat-walls.ts';
import { REACH, facing, middle, tint, when } from './sold.ts';
import { colourOf, inkOf, money, newestInCity, passes, version } from './filter.ts';
const S = 512,
  LEVEL = 60; // metres up or down from the eye: further off a piece has no pin
// A piece of wall as triangles, between two heights.
export function sheet({ out, closed }: Path, low: number, high: number) {
  const p: number[] = [];
  out.forEach(([x, y], i) => {
    if (!closed && i === out.length - 1) return;
    const [u, v] = out[(i + 1) % out.length];
    p.push(x, low, -y, u, low, -v, u, high, -v, x, low, -y, u, high, -v, x, high, -y);
  });
  return p;
}
// The way to the closest street from a spot in a square. Its roads are only cut up when someone asks.
function streetsOf({ roads = [] }: Tile) {
  let all: Segment[] | null = null;
  return ([x, y]: Point): Point | undefined => {
    const s = nearest((all ??= roads.flatMap(([, P]) => segments(P, 0))), x, y, 120);
    return s ? [s.x - x, s.y - y] : undefined;
  };
}
// Finds the pieces of every building with sales in a square. Returns the mesh of them, or nothing.
export function lightFlats(t: Tile) {
  const street = streetsOf(t),
    drawn = t.items && new Set(t.items.map((i) => i.n)),
    around = (t.hulls ?? []).filter((_, n) => !drawn || drawn.has(n)),
    p: number[] = [],
    parts: { records: FlatRecord['record'][]; from: number; count: number }[] = [];
  for (const b of t.sold ?? []) {
    const entry = t.entries?.[b.n];
    if (!entry || (drawn && !drawn.has(b.n))) continue; // inside another building
    const walls = t.moved?.get(b.n) ?? b.q.P;
    b.pieces = piecesOf(
      { q: b.q, entry, drawn: walls, floors: b.levels, around, street },
      [...b.floors.values()].flat(),
    );
    b.seen = undefined; // what was worked out without them
    for (const piece of b.pieces) {
      const from = p.length / 3;
      piece.skin = piece.paths.flatMap((path) => sheet(path, piece.low, piece.high));
      p.push(...piece.skin);
      parts.push({ records: piece.flats.map((f) => f.record), from, count: p.length / 3 - from });
    }
  }
  if (!p.length) return null;
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(p, 3));
  g.setAttribute('color', new T.Float32BufferAttribute(new Float32Array((p.length / 3) * 4), 4));
  const m = (t.soldMesh = new T.Mesh(g, mSold));
  m.renderOrder = 2;
  return tint(m, { parts });
}
// What the filters leave of a building: its lit pieces, how many and the middle price. Kept until the next choice.
type Seen = ReturnType<typeof seen>;
function seen(b: SoldBuilding) {
  if (b.seen?.version === version()) return b.seen;
  const left = (list: FlatRecord[]) => list.filter((s) => passes(s.record)),
    all = left([...b.floors.values()].flat()),
    own = all.filter((s) => s.record.price !== null);
  return (b.seen = {
    version: version(),
    pieces: b.pieces.map((piece) => ({ piece, flats: left(piece.flats) })).filter((p) => p.flats.length),
    count: all.length,
    middle: own.length ? middle(own.map((s) => s.price)) : 0,
    month: all.reduce((m, s) => (s.month > m ? s.month : m), ''),
    pins: new Map<string, Pin>(),
  });
}
interface Said {
  key: string;
  at: Point; // in the square
  z: number;
  price: string;
  more: string;
  title: string;
  month: string;
  flat?: Piece;
}
type Add = (pin: Said) => void;
// One pin for a whole building, for someone on the street.
function addBuilding(add: Add, b: SoldBuilding, { count, middle, month }: Seen, at: Point) {
  add({
    key: 'all',
    at,
    z: b.q.z + 7,
    price: middle ? money(middle) : 'Sold',
    more: `${count} sold`,
    title: `${count} sold in the last year, ${middle ? `middle price ${money(middle)}` : 'many at one price, perhaps for all of them'}`,
    month,
  });
}
// The spot of a lit piece that faces the rider, in the square. Nothing when it is on the other side.
function spotOf({ kind, paths }: Piece, P: Point[], x: number, y: number): Point | null {
  if (kind === 'floor') return facing(P, x, y);
  for (const path of paths) {
    const at = seenFrom(path, x, y);
    if (at) return at;
  }
  return null;
}
// A pin for each lit piece near eye level.
function addPieces(add: Add, b: SoldBuilding, pieces: Seen['pieces'], me: Point, eye: number) {
  for (const { piece, flats } of pieces) {
    const z = (piece.low + piece.high) / 2;
    if (Math.abs(z - eye) >= LEVEL) continue;
    const at = spotOf(piece, b.q.P, ...me);
    if (!at) continue;
    const s = flats[0];
    add({
      key: piece.key,
      at,
      z,
      price: b.worth(s) || 'Sold',
      more: `${s.unit}, ${when(s.month)}${flats.length > 1 ? ` +${flats.length - 1}` : ''}`,
      title: 'Sold: ' + flats.map((s) => `${s.unit} ${b.worth(s) || 'price not clear'} ${when(s.month)}`).join(' · '),
      month: s.month,
      flat: piece,
    });
  }
}
export function addPins(found: Shown[], t: Tile, b: SoldBuilding, me: Looker, eye: number) {
  const now = seen(b);
  if (!now.count) return;
  const here: Point = [me.x - t.i * S, me.y - t.j * S],
    side = facing(b.q.P, ...here);
  if (Math.hypot(side[0] - here[0], side[1] - here[1]) > REACH) return;
  const add: Add = ({ key, at, z, price, more, title, month, flat }) => {
    let o = now.pins.get(key);
    if (!o)
      now.pins.set(
        key,
        (o = {
          d: { kind: 'unit', text: title },
          price,
          more,
          colour: colourOf(month, newestInCity()),
          ink: inkOf(month, newestInCity()),
          flat,
        }),
      );
    o.d.x = t.i * S + at[0];
    o.d.y = t.j * S + at[1];
    o.z = z;
    found.push({ o, far: Math.hypot(at[0] - here[0], at[1] - here[1], z - eye), q: b.q });
  };
  if ((me.z || 0) < 12) addBuilding(add, b, now, side);
  else addPieces(add, b, now.pieces, here, eye);
}
// What sold.ts asks for.
export const lamps = { lightFlats, addPins };
