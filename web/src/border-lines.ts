// Shows where counties, cities and zip codes end: a line on the ground, a low curtain over it when you are close, the names of both sides, and
// one short message when you cross. areas.ts works out where the lines are, border-map.ts draws them on the small map. Loaded some seconds
// after the start, and not at all while every switch of it is off. All lines of the city are one shape, so they cost two draw calls.
import type { Areas, Kind, Run } from './areas.ts';
import type { Crossed } from './both-sides.ts';
import type { Rider, Tile, Vec3 } from './types.ts';
import * as T from '../vendor/three.module.min.js';
import { smallMap } from './files.ts';
import { counties, countyAt, now } from './county.ts';
import { at, index } from './world.ts';
import { S, hgt } from './tile-shape.ts';
import { on } from './sources.ts';
import { ui } from './config.ts';
import { KINDS, dividing, gather, joined, sides, switchOf } from './areas.ts';
import { borderMap } from './border-map.ts';
import { districts } from './districts.ts';
import { zoneAreas, zones as schoolZones } from './school-zones.ts';
import { crossing } from './crossing.ts';
import { paints } from './border-paint.ts';
import { across, signs } from './border-signs.ts';
import { reach, struck } from './border-tap.ts';
const STEP = 8, // metres between two points of a line, so that it follows the ground
  MOST = 60, // squares looked at before the line is drawn again
  // A county whose land is this close is asked for its towns and zip codes too.
  BEYOND = 1500;
const isOn = (k: Kind) => on(switchOf(k));
interface Made {
  t: Tile;
  runs: Run[];
  // x, height, z, then which way it is wide, which side, how far along, and the kind: eight numbers a corner.
  corners: number[];
  index: number[];
}
const SIZE = 8;
// The strip along one line: two corners at each point, which its shader sets apart.
function strip(out: Made, { kind, from, points }: Run, high: (x: number, y: number) => number) {
  const all: [x: number, y: number, along: number][] = [];
  let far = from;
  points.forEach(([x, y], i) => {
    if (i) {
      const [a, b] = points[i - 1],
        l = Math.hypot(x - a, y - b),
        n = Math.ceil(l / STEP);
      for (let s = 1; s < n; s++) all.push([a + ((x - a) * s) / n, b + ((y - b) * s) / n, far + (l * s) / n]);
      far += l;
    }
    all.push([x, y, far]);
  });
  const first = out.corners.length / SIZE;
  all.forEach(([x, y, along], i) => {
    const [a, b] = all[Math.max(0, i - 1)],
      [c, d] = all[Math.min(all.length - 1, i + 1)],
      l = Math.hypot(c - a, d - b) || 1,
      h = high(x, y);
    for (const side of [-1, 1])
      out.corners.push(x, h, -y, -(d - b) / l, -(c - a) / l, side, along, KINDS.indexOf(kind));
    if (i) {
      const n = first + 2 * i;
      out.index.push(n - 2, n - 1, n, n, n - 1, n + 1);
    }
  });
}
function make(t: Tile, areas: Areas): Made {
  const x = t.i * S,
    y = t.j * S,
    out: Made = { t, runs: dividing(areas, [x, y, x + S, y + S], isOn), corners: [], index: [] },
    { H } = t,
    high = (a: number, b: number) => at(a, b) ?? (H ? hgt({ H }, a - x, b - y) : 0);
  for (const r of out.runs) strip(out, r, high);
  return out;
}
export function borderLines(
  scene: T.Scene,
  cam: T.PerspectiveCamera,
  tiles: Map<string, Tile>,
  say: (text: string) => void,
  open: (c: Crossed) => void, // shows what is known about both sides
) {
  const made = new Map<string, Made>(),
    paint = paints(),
    meshes = paint.materials.map((m, i) => {
      const mesh = new T.Mesh(new T.BufferGeometry(), m);
      mesh.frustumCulled = false;
      mesh.renderOrder = 2 + i;
      mesh.visible = false;
      scene.add(mesh);
      return mesh;
    }),
    sign = signs(document.getElementById('marks') ?? document.body, cam, open),
    crossed = crossing(say),
    map = borderMap();
  let areas: Areas = {},
    known = '',
    dirty = false,
    fresh = 0,
    tick = 0;
  const any = () => KINDS.some(isOn);
  // Which counties' files are needed: that of the one the rider is in, and of those whose land is close.
  const wanted = ({ x, y }: Rider) => {
    const have = counties();
    if (have.length < 2) return [now.county ?? ''];
    const out = new Set([now.county ?? '']);
    for (let i = 0; i < 8; i++)
      out.add(countyAt(x + BEYOND * Math.sin((i * Math.PI) / 4), y + BEYOND * Math.cos((i * Math.PI) / 4)));
    return [...out].filter((c) => have.includes(c));
  };
  const learn = async (me: Rider) => {
    const codes = any() ? wanted(me) : [],
      { zips } = index(),
      key = [KINDS.filter(isOn), codes, isOn('zips') && Object.keys(zips).length].join(' ');
    if (key === known) return;
    known = key;
    const [maps, schools, zoned] = await Promise.all([
      Promise.all(codes.map((c) => smallMap(c))),
      Promise.all(isOn('districts') ? codes.map((c) => districts(c)) : []),
      Promise.all(isOn('firsts') ? codes.map((c) => schoolZones(c)) : []),
    ]);
    if (key !== known) return;
    areas = codes.length
      ? gather(
          maps.filter((m) => m !== null),
          zips,
          isOn,
        )
      : {};
    areas.districts = joined(schools.map((d) => d?.first ?? []));
    areas.highs = joined(schools.map((d) => d?.later ?? []));
    Object.assign(areas, zoneAreas(zoned));
    made.clear();
    dirty = true;
    map.know(areas);
    crossed.forget();
  };
  const upload = () => {
    dirty = false;
    fresh = 0;
    let n = 0,
      m = 0;
    for (const q of made.values()) {
      n += q.corners.length;
      m += q.index.length;
    }
    const all = new Float32Array(n),
      order = new Uint32Array(m);
    n = m = 0;
    for (const q of made.values()) {
      const first = n / SIZE;
      all.set(q.corners, n);
      for (const v of q.index) order[m++] = v + first;
      n += q.corners.length;
    }
    const mixed = new T.InterleavedBuffer(all, SIZE),
      geometry = new T.BufferGeometry();
    for (const [name, size, from] of [
      ['position', 3, 0],
      ['way', 2, 3],
      ['side', 1, 5],
      ['along', 1, 6],
      ['kind', 1, 7],
    ] as const)
      geometry.setAttribute(name, new T.InterleavedBufferAttribute(mixed, size, from));
    geometry.setIndex(new T.BufferAttribute(order, 1));
    for (const q of meshes) {
      q.geometry.dispose();
      q.geometry = geometry;
      q.visible = m > 0;
    }
  };
  // One square a frame, the closest first. That takes a fraction of a millisecond.
  const next = (me: Rider) => {
    if (!areas.counties) return false;
    let best: [d: number, k: string, t: Tile] | null = null;
    for (const [k, t] of tiles) {
      if (!t.g || made.get(k)?.t === t) continue;
      const d = Math.hypot((t.i + 0.5) * S - me.x, (t.j + 0.5) * S - me.y);
      if (!best || d < best[0]) best = [d, k, t];
    }
    if (!best) return false;
    const [, k, t] = best,
      old = made.get(k),
      q = make(t, areas);
    made.set(k, q);
    if (q.runs.length || old?.runs.length) dirty = true;
    fresh++;
    return true;
  };
  const sweep = () => {
    for (const [k, q] of made)
      if (!tiles.has(k)) {
        made.delete(k);
        if (q.runs.length) dirty = true;
      }
  };
  return {
    // Once a frame.
    frame(me: Rider) {
      const more = next(me);
      if (dirty && (!more || fresh > MOST)) upload();
      if (tick++ % 15 === 0) {
        sweep();
        void learn(me);
        crossed.look(me, areas, isOn);
        sign.pick(
          me,
          [...made.values()].flatMap((q) => q.runs),
          (there, here, kind) => sides(areas, there, here, isOn, kind),
          ui.scale,
        );
      }
      if (meshes[0].visible) paint.fit(cam, scene.fog);
      sign.move();
    },
    map,
    // Whether a click or a tap is on a line, which then opens the same as its sign.
    tap(ray: { from: Vec3; way: Vec3 }, me: Rider) {
      const all = [...made.values()].flatMap((q) => q.runs),
        hit = struck(all, ray, reach(paint.pixel()), tiles);
      if (!hit) return false;
      const c = across(me, hit);
      if (!sides(areas, c.there, c.here, isOn, c.kind)[0]) return false;
      open(c);
      return true;
    },
    // For the tests: how many lines of each kind stand in the city now.
    count() {
      const n: Record<string, number> = {};
      for (const q of made.values()) for (const r of q.runs) n[r.kind] = (n[r.kind] ?? 0) + 1;
      return n;
    },
  };
}
