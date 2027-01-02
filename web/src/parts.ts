// Buildings in parts: domes, towers, steps and spires where the map has them, in place of the plain block. The list of a county comes right
// after the first picture. Squares that are there already change then, the close ones with the block sinking away. Every later one is right
// from its first moment: world.ts calls built() before it shows a square. Most counties have a few such buildings, and the rest have no file.
import type { Building } from './formats.ts';
import type { PartRecord, PartsFile, PartsOf } from './parts-file.ts';
import type { Shift } from './shift.ts';
import type { ByHand, Ground, InParts, Item, Point, Tile, Wall } from './types.ts';
import * as T from '../vendor/three.module.min.js';
import { counties, onJoin } from './county.ts';
import { originOf, placeOf } from './files.ts';
import { gz } from './net.ts';
import { on, onSource } from './sources.ts';
import { county, DATA, town } from './town.ts';
import { built, index, tiles } from './world.ts';
import { S, hgt, un } from './tile-shape.ts';
import { mBuild } from './materials.ts';
import { isSame, put, shiftOf } from './shift.ts';
import { hide } from './buildings/detail.ts';
import { counterclockwise, footing } from './buildings/footprint.ts';
import { finishOf } from './buildings/finish.ts';
import type { Facts } from './buildings/finish.ts';
import { bury, deckOf, decks, paintDeck } from './deck.ts';
import { Kit, rgb } from './buildings/kit.ts';
import { shapeIn } from './buildings/region.ts';
import { drawPart, solidOf } from './buildings/part-shapes.ts';
import type { Part } from './buildings/part-shapes.ts';
import type { Deck } from './deck.ts';
import { GLASS, GUESSED, isPartsFile } from './parts-file.ts';
import { me } from './rider.ts';
// A building of the file, on this page. to: from metres in its own square to metres in the square of this page with that corner.
interface Group {
  of: PartsOf;
  x: number; // its first corner, in metres of this page
  y: number;
  to: (x: number, y: number) => Point;
  code: string; // its county, '' for a town of its own
}
// A landmark made by hand, see landmarks.ts. n: the building it stands for, -1 when the map has none. shows: what moves and shines.
export interface Made {
  n: number;
  by: ByHand;
  draw: (k: Kit) => { walls: Wall[]; shows: T.Mesh[] };
}
type Making = (t: Tile, ground: Ground) => Made[];
const SAME = 0.35, // metres between a corner in this file and in the map, which another county rounds in its own way
  AROUND = 200, // metres a building can reach from its first corner
  CLOSE = 900, // within this the old block sinks away, beyond it is just gone
  SINK = 0.9, // seconds
  TAR = rgb('#4c4a48'),
  TOWER = 240, // dm
  STONE = rgb('#d2ccc0'); // where the map has no colour
const key = (i: number, j: number) => `${i}_${j}`;
// The groups of a county by the square of this page they may be in.
export function sorted(d: PartsFile, m: Shift, all = new Map<string, Group[]>(), code = '') {
  const add = (k: string, g: Group) => {
    const l = all.get(k);
    if (l) l.push(g);
    else all.set(k, [g]);
  };
  for (const [k, list] of Object.entries(d.squares)) {
    const [i, j] = k.split('_').map(Number),
      to = (x: number, y: number) => put(m, i * S + x, j * S + y);
    for (const of of list) {
      const [x, y] = of[2] ? of : (of[4].at(0)?.[8] ?? [0, 0]),
        [X, Y] = to(x / 10, y / 10),
        g = { of, x: X, y: Y, to, code };
      if (isSame(m)) add(k, g);
      else {
        // In another county's squares it can be in any square close by, and only one of them has the building.
        const near = of[2] ? AROUND : 0,
          keys = [-near, near].flatMap((a) =>
            [-near, near].map((b) => key(Math.floor((X + a) / S), Math.floor((Y + b) / S))),
          );
        for (const q of new Set(keys)) add(q, g);
      }
    }
  }
  return all;
}
// The decks of bridges in a county's file, in metres of this page.
const decksOf = (d: PartsFile, m: Shift): Deck[] =>
  Object.entries(d.squares).flatMap(([k, list]) => {
    const [i, j] = k.split('_').map(Number);
    return list
      .filter(([, , corners, more]) => !corners && more.length)
      .flatMap(([, , , , records]) =>
        records.map((r) =>
          deckOf(
            r,
            un(r[8]).map(([x, y]) => put(m, i * S + x, j * S + y)),
          ),
        ),
      );
  });
// The place in a square's list of the building with this first corner, in metres of the square. -1 when it is not there, or is another by now.
export function find(b: Building[], x: number, y: number, corners: number) {
  return b.findIndex(
    ([, kind, , line]) =>
      kind !== 2 && line.length === corners * 2 && Math.hypot(line[0] / 10 - x, line[1] / 10 - y) < SAME,
  );
}
const around = (P: Point[]) =>
  P.reduce((l, [x, y], i) => l + Math.hypot(P[(i + 1) % P.length][0] - x, P[(i + 1) % P.length][1] - y), 0);
type Whole = Omit<Facts, 'height'>;
// What its parts have in common, so that they match: what the map says of the building, or else the colour most of its walls have.
function wholeOf(t: Tile, n: number, records: PartRecord[]): Whole {
  const size = new Map<number, number>(),
    [, colour = -1, glass = 0, hotel = 0] = t.looks?.find(([b]) => b === n) ?? [];
  for (const [low, high, , , , wall, , , line] of records)
    if (wall >= 0) size.set(wall, (size.get(wall) ?? 0) + (high - low) * around(un(line)));
  const [most] = [...size].sort((a, b) => b[1] - a[1]).at(0) ?? [];
  return {
    seed: ((n + 1) * 0.618) % 1,
    colour: colour < 0 ? most : colour,
    glass: glass > 0 || undefined,
    hotel: hotel > 0,
  };
}
// What the map says of a part itself comes first. A low one of which it says nothing is no tower of glass.
function partOf(r: PartRecord, P: Point[], foot: number, facts: Whole, over: T.Color): Part {
  const [low, high, top, shape, turn, wall, roof, look] = r,
    own = wall < 0 ? facts.colour : wall,
    windows = (look & 3) > 0,
    glass = facts.glass ?? (look & 3) === GLASS,
    f =
      windows && (own !== undefined || glass || high > TOWER)
        ? finishOf({ ...facts, height: high / 10, colour: own, glass })
        : null;
  return {
    P: counterclockwise(P),
    low: low / 10,
    high: high / 10,
    top: top / 10,
    shape,
    turn,
    wall: f?.wall ?? (own === undefined ? STONE : rgb(own)),
    roof: roof < 0 ? over : rgb(roof),
    windows,
    style: f?.style ?? 0,
    foot: low > 5 ? low / 10 : foot,
    seed: Math.floor(facts.seed * 255),
  };
}
// What of a part stops a rider, in metres of this page and above the sea. z: where its building stands.
function wallsOf(q: Part, t: Tile, z: number): Wall[] {
  return solidOf(q).map((s) => {
    const P = s.P.map(([x, y]): Point => [x + t.i * S, y + t.j * S]),
      xs = P.map((p) => p[0]),
      ys = P.map((p) => p[1]);
    return {
      P,
      low: s.low && s.low + z,
      top: s.top + z,
      box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)],
    };
  });
}
// Draws a building, or what is none when n is -1. Returns its walls, and which corners of the mesh are a guess.
function raise(k: Kit, t: Tile, g: Group, n: number, ground: Ground) {
  const [, , , more, records] = g.of,
    own = n < 0 ? null : t.entries?.[n],
    lines = records.map((r) =>
      un(r[8]).map(([x, y]): Point => {
        const [u, v] = g.to(x, y);
        return [u - t.i * S, v - t.j * S];
      }),
    ),
    { lo, hi } = footing(own ? un(own[3]) : lines[0], ground),
    // A bridge counts from the sea: below it the land goes up and down.
    bridge = !own && more.length > 0,
    z = bridge ? more[0][0] / 10 : (lo + hi) / 2,
    over = own ? rgb(own[2]).lerp(TAR, 0.1) : null,
    guess: Point[] = [];
  shapeIn(g.code); // what is usual there, for finish.ts
  const whole = wholeOf(t, n, records);
  k.frame(0, 0, z, 1, 0);
  const walls = records.flatMap((r, i) => {
    const q = partOf(r, lines[i], lo - z - 0.5, whole, over ?? rgb(Math.max(0, r[5]))),
      from = k.n;
    drawPart(k, q);
    if (bridge) paintDeck(k, deckOf(r, lines[i]), z);
    if (r[7] & GUESSED) guess.push([from, k.n]);
    return wallsOf(q, t, z);
  });
  return { walls, guess };
}
// Draws the landmarks of a square that are made by hand, and returns what of them moves and shines.
function byHand(
  k: Kit,
  made: Made[],
  { of, sized, alone, things }: Pick<InParts, 'of' | 'sized' | 'alone' | 'things'>,
) {
  const all: T.Mesh[] = [];
  for (const { n, by, draw } of made) {
    if (of.has(n)) continue;
    const from = k.n,
      { walls, shows } = draw(k);
    sized.push([from, k.n, by.size.from === 'scan']);
    all.push(...shows);
    if (n >= 0) of.set(n, { walls, count: 1, guessed: false, made: by });
    else {
      alone.push(...walls);
      things.push({ walls, made: by });
    }
  }
  return all;
}
// What shines comes and goes with the mesh.
function joined(mesh: T.Mesh | null, shows: T.Mesh[]) {
  for (const o of shows) mesh?.add(o);
  return mesh;
}
// Everything drawn for one square. made: its landmarks made by hand, which come before what the map has of them.
export function design(t: Tile, groups: Group[], ground: Ground, made: Made[] = []) {
  const k = new Kit(4096),
    of: InParts['of'] = new Map(),
    sized: InParts['sized'] = [],
    things: InParts['things'] = [],
    also = new Set<number>(),
    guess: Point[] = [],
    alone: Wall[] = [],
    b = t.entries ?? [],
    X = t.i * S,
    Y = t.j * S;
  const shows = byHand(k, made, { of, sized, alone, things });
  for (const g of groups) {
    const [, , corners, more, records] = g.of,
      n = corners ? find(b, g.x - X, g.y - Y, corners) : -1;
    if (corners ? n < 0 || of.has(n) : Math.floor(g.x / S) !== t.i || Math.floor(g.y / S) !== t.j) continue;
    const drawn = raise(k, t, g, n, ground);
    guess.push(...drawn.guess);
    if (!corners) {
      alone.push(...drawn.walls);
      continue;
    }
    of.set(n, { walls: drawn.walls, count: records.length, guessed: drawn.guess.length > 0 });
    for (const [x, y, c] of more) {
      const [u, v] = g.to(x / 10, y / 10),
        m = find(b, u - X, v - Y, c);
      if (m >= 0 && m !== n) also.add(m);
    }
  }
  for (const n of of.keys()) also.delete(n);
  return { mesh: joined(k.mesh(), shows), of, also, guess, sized, alone, things };
}
// The old block of a building as a mesh of its own, a hair larger so that it hides the new walls until it is gone.
function ghost(t: Tile, it: Item) {
  const g = t.far?.geometry,
    ix = Uint32Array.from(it.keep ?? []);
  if (!g || !ix.length) return null;
  const from = ix.reduce((a, b) => Math.min(a, b)),
    to = ix.reduce((a, b) => Math.max(a, b)) + 1,
    o = new T.BufferGeometry();
  for (const [name, a] of Object.entries(g.attributes))
    if (name !== 'aX')
      o.setAttribute(
        name,
        new T.BufferAttribute(a.array.slice(from * a.itemSize, to * a.itemSize), a.itemSize, a.normalized),
      );
  o.setIndex(
    new T.BufferAttribute(
      ix.map((v) => v - from),
      1,
    ),
  );
  o.computeBoundingBox();
  return new T.Mesh(o, mBuild);
}
interface Sinking {
  mesh: T.Mesh;
  age: number;
}
const isIn = (d: Pick<InParts, 'of' | 'also'> | undefined, n: number) => !!d && (d.of.has(n) || d.also.has(n));
export function buildingParts() {
  const asked = new Set<string>(),
    sinking: Sinking[] = [];
  let groups = new Map<string, Group[]>(),
    making: Making = () => [];
  const bridges: Deck[] = [];
  const sink = (t: Tile, it: Item) => {
    const mesh = ghost(t, it);
    if (!mesh) return;
    t.g?.add(mesh);
    sinking.push({ mesh, age: 0 });
  };
  // Takes away the blocks of what is drawn in parts now.
  const clear = (t: Tile, d: Pick<InParts, 'of' | 'also'>, soft: boolean, had?: InParts) => {
    for (const it of t.items ?? [])
      if (isIn(d, it.n)) {
        hide(t, it, true);
        if (soft && !isIn(had, it.n) && Math.hypot(t.i * S + it.x - me.x, t.j * S + it.y - me.y) < CLOSE) sink(t, it);
      }
  };
  // had: the same square before, when it only gets more of them.
  const put_ = (t: Tile, soft: boolean, had?: InParts) => {
    const { H } = t;
    if (!H || !t.g || t.parts) return;
    const ground: Ground = (x, y) => hgt({ H }, x, y),
      list = (on('parts') && groups.get(key(t.i, t.j))) || [],
      made = on('landmarks') ? making(t, ground) : [];
    if (!list.length && !made.length) return;
    const d = design(t, list, ground, made);
    if (!d.mesh) return;
    t.parts = { ...d, mesh: d.mesh };
    t.g.add(d.mesh);
    t.solids = undefined;
    t.picks = null;
    clear(t, d, soft, had);
  };
  const take = (t: Tile) => {
    t.unbury?.();
    if (!t.parts) return;
    t.parts.mesh.removeFromParent();
    t.parts.mesh.traverse((o) => {
      if (o instanceof T.Mesh && o.geometry instanceof T.BufferGeometry) o.geometry.dispose();
    });
    t.parts = undefined;
    t.solids = undefined;
    t.picks = null;
    for (const it of t.items ?? []) if (it.gone) hide(t, it, false);
  };
  // Draws a square's again, because there is more to know about it or a switch was turned.
  const redo = (t: Tile, soft: boolean) => {
    const had = t.parts;
    take(t);
    put_(t, soft, had);
  };
  // For a switch of landmarks or their arrival: most squares have none and stay as they are.
  const again = (t: Tile, soft = false) => {
    const { H } = t,
      had = [...(t.parts?.of.values() ?? [])].some((q) => q.made) || !!t.parts?.things.length;
    if (!had && !(H && on('landmarks') && making(t, (x, y) => hgt({ H }, x, y)).length)) return;
    redo(t, soft);
    if (on('parts')) bury(t);
  };
  const fetch = async (code: string) => {
    const u = code ? (await placeOf(code))('parts', 'parts.json.gz') : DATA + 'parts.json.gz';
    if (!u || (!code && town === 'local')) return;
    const d = await gz(u, isPartsFile),
      here = index().origin,
      from = code === (county ?? '') ? here : await originOf(code);
    if (!from) return;
    const by = shiftOf(from, here);
    groups = sorted(d, by, groups, code);
    bridges.push(...decksOf(d, by));
    if (on('parts')) decks.splice(0, decks.length, ...bridges);
    for (const t of tiles.values()) {
      // A square on the line can get more of them from the county next door, and one with a landmark has some already.
      redo(t, true);
      bury(t);
    }
  };
  const bring = () => {
    if (!on('parts')) return;
    for (const code of counties())
      if (!asked.has(code)) {
        asked.add(code);
        fetch(code).catch(() => {}); // nearly every county has none, and then the blocks stay
      }
  };
  built.push((t) => {
    put_(t, false);
    if (on('parts')) bury(t);
  });
  onJoin(bring);
  onSource('parts', (yes) => {
    bring();
    decks.splice(0, decks.length, ...(yes ? bridges : []));
    for (const t of tiles.values()) {
      redo(t, false);
      if (yes) bury(t);
    }
  });
  onSource('landmarks', () => {
    for (const t of tiles.values()) again(t);
  });
  bring();
  return {
    // Who makes landmarks by hand, once that is here.
    made(f: Making) {
      making = f;
      for (const t of tiles.values()) again(t, true);
    },
    step(dt: number) {
      for (let i = sinking.length - 1; i >= 0; i--) {
        const s = sinking[i],
          b = s.mesh.geometry.boundingBox,
          left = 1 - (s.age += dt) / SINK;
        if (left <= 0 || !b) {
          s.mesh.removeFromParent();
          s.mesh.geometry.dispose();
          sinking.splice(i, 1);
          continue;
        }
        const up = left * left * (3 - 2 * left),
          wide = 1.006;
        s.mesh.scale.set(wide, up, wide);
        s.mesh.position.set(
          ((b.min.x + b.max.x) / 2) * (1 - wide),
          b.min.y * (1 - up),
          ((b.min.z + b.max.z) / 2) * (1 - wide),
        );
      }
    },
    count: () => [...tiles.values()].reduce((n, t) => n + (t.parts?.of.size ?? 0), 0), // for the tests
    sinking: () => sinking.length,
  };
}
