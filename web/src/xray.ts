// The X-ray view: every thing in the colour of where it comes from, see origins.ts. Loaded with the debug panel, and idle until it is on.
// Nothing in the city is changed. Just before a picture is drawn each thing gets a plain material, and right after it has its own one back.
// So squares that come, go or get a sharper photo meanwhile know nothing of it, and switched off the city is exactly what it was.
import type { Home, Rider, Tile, Vec3 } from './types.ts';
import type { Kind, Known, Fact, Tally } from './origins.ts';
import type { Measured } from './formats.ts';
import * as T from '../vendor/three.module.min.js';
import { now } from './county.ts';
import { county, town } from './town.ts';
import { roofs, scanYear } from './files.ts';
import { at, index, tiles } from './world.ts';
import { S, hgt } from './tile-mesh.ts';
import { mGlow, mLeaf, mLine, mPool, mRoad, mSold, shared, trustOf } from './materials.ts';
import { hit, meets, thingAt } from './homes.ts';
import { groves } from './xray-trees.ts';
import { origins } from './origins-file.ts';
import type { OriginsFile } from './origins-file.ts';
import { outline } from './home-outline.ts';
import { wordFor } from './street-objects.ts';
import { shown } from './gates.ts';
import { ui } from './config.ts';
import {
  GUESS,
  MEASURED,
  KINDS,
  SEEN,
  UNKNOWN,
  buildingFacts,
  fountainFacts,
  gateFacts,
  groundFacts,
  groundOf,
  groupOf,
  handFacts,
  guessFacts,
  heightOf,
  knownOf,
  named,
  none,
  scanTreeFacts,
  seenFacts,
  stripOf,
  treeFacts,
  treeOf,
  typeName,
} from './origins.ts';
export const NEAR = 200; // metres, for the shares
const COLOURS = KINDS.map((k) => new T.Color(k.colour));
// A little light of its own, so that the colours can still be read at night and in the shade.
const PAINT = (c: string) => `diffuseColor.rgb=${c};totalEmissiveRadiance=${c}*.16;`;
// picture: for trees of two kinds, see xray-trees.ts. Where it is light a tree is SEEN, elsewhere a GUESS.
function plain(kind: Kind, more: T.MeshLambertMaterialParameters = {}, leafy = false, picture?: T.Texture) {
  const m = new T.MeshLambertMaterial({ side: T.DoubleSide, ...more });
  m.onBeforeCompile = (s) => {
    s.uniforms.uKind = { value: COLOURS[kind] };
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uKind;')
      .replace('#include <color_fragment>', PAINT('uKind'));
    if (leafy)
      s.fragmentShader = s.fragmentShader.replace(
        '#include <normal_fragment_begin>',
        'float faceDirection=1.;vec3 normal=normalize(vNormal);vec3 nonPerturbedNormal=normal;',
      );
    if (!picture) return;
    Object.assign(s.uniforms, { uSeen: { value: COLOURS[SEEN] }, uReal: { value: picture } });
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D uReal;flat varying float vReal;')
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvReal=texture2D(uReal,vec2(instanceMatrix[3].x,-instanceMatrix[3].z)/512.).r;',
      );
    s.fragmentShader = s.fragmentShader
      .replace('uniform vec3 uKind;', 'uniform vec3 uKind,uSeen;flat varying float vReal;')
      .replace(PAINT('uKind'), `vec3 kt=vReal>.5?uSeen:uKind;${PAINT('kt')}`);
  };
  m.customProgramCacheKey = () => `xray ${leafy ? 'leaf' : 'plain'} ${picture ? 'two' : 'one'}`;
  return m;
}
// Many things in one mesh, each with its kind in the attribute aX. flat: streets, which are darker, so that they stand out from the ground.
function mixed(flat: boolean, more: T.MeshLambertMaterialParameters = {}) {
  const m = new T.MeshLambertMaterial({ side: T.DoubleSide, ...more });
  m.onBeforeCompile = (s) => {
    s.uniforms.uKinds = { value: COLOURS };
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aX;flat varying float vX;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvX=aX;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nflat varying float vX;uniform vec3 uKinds[4];')
      .replace('#include <color_fragment>', `vec3 kx=uKinds[int(vX+.5)]${flat ? '*.62' : ''};${PAINT('kx')}`);
  };
  m.customProgramCacheKey = () => `xray mixed ${flat}`;
  return m;
}
// The ground stays readable: its picture shows through as light and dark.
function soil(kind: Kind, map: T.Texture | null, wet: T.Texture) {
  const m = new T.MeshLambertMaterial({ map });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, {
      uKind: { value: COLOURS[kind] },
      uSea: { value: COLOURS[SEEN] },
      uWet: { value: wet },
    });
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uKind,uSea;uniform sampler2D uWet;')
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
{float l=sqrt(dot(diffuseColor.rgb,vec3(.3,.6,.1))),w=step(.5,texture2D(uWet,vMapUv).r);diffuseColor.rgb=mix(mix(uKind,vec3(.5),.3)*(.3+1.1*l),uSea*.35,w);}`,
      );
  };
  m.customProgramCacheKey = () => 'xray soil';
  return m;
}
const DRY = new T.DataTexture(new Uint8Array(4), 1, 1);
DRY.needsUpdate = true;
// t.wet says for 32 x 32 spots whether they are water.
function wetness(t: Tile) {
  if (!t.wet?.some((w) => w)) return DRY;
  const d = new Uint8Array(t.wet.length * 4);
  t.wet.forEach((w, i) => (d[i * 4] = w * 255));
  const x = new T.DataTexture(d, 32, 32);
  x.magFilter = T.LinearFilter;
  x.needsUpdate = true;
  return x;
}
const isWet = (t: Tile, x: number, y: number) => t.wet?.[Math.floor(y / 16) * 32 + Math.floor(x / 16)] === 1;
// What the files say about a square. laser: of the county this page was opened with. null while that is not here yet.
function known(
  t: Tile,
  laser: Record<string, Measured | undefined>,
  flown?: string,
  written?: OriginsFile | null,
): Known | null {
  const key = `${t.i}_${t.j}`,
    first = county ?? '',
    idx = index();
  return knownOf({
    parts: (now.beyond?.of(key) ?? first).split(','),
    first,
    nyc: town === 'nyc',
    listed: idx.squares ? Object.hasOwn(idx.squares, key) : idx.tiles.includes(key),
    used: t.used?.split(',') ?? [],
    buildings: t.entries ?? [],
    shot: idx.shots?.[key],
    laser: laser[key],
    flown,
    origins: written?.squares[key],
  });
}
const isMany = (o: T.Object3D): o is T.InstancedMesh => o instanceof T.InstancedMesh,
  isMesh = (o?: T.Object3D): o is T.Mesh => o instanceof T.Mesh;
interface Square {
  k: Known;
  kinds: Uint8Array; // of each building in the square's list, by its height
  parts: Tile['parts'];
}
interface Soil {
  m: T.MeshLambertMaterial;
  wet: T.Texture;
  t: Tile;
}
export interface Line {
  id: string;
  name: string;
  count: string;
  tally: Tally;
}
export interface Answer {
  title: string;
  facts: Fact[];
}
interface Ray {
  from: Vec3;
  way: Vec3;
}
// Buildings in parts are as the map has them, but for what we add by a rule.
function markParts(parts: Tile['parts']) {
  if (!parts) return;
  const g = parts.mesh.geometry,
    a = new Uint8Array(g.attributes.position.count).fill(SEEN);
  for (const [from, to] of parts.guess) a.fill(GUESS, from, to);
  for (const [from, to, measured] of parts.sized) a.fill(measured ? MEASURED : SEEN, from, to);
  g.setAttribute('aX', new T.BufferAttribute(a, 1));
}
// The same for a whole building of them. null for one that is a block.
function partKind(parts: Tile['parts'], n: number): Kind | null {
  const q = parts?.of.get(n);
  if (!q) return null;
  return q.made?.size.from === 'scan' ? MEASURED : SEEN;
}
// Writes the kind of every building and every strip of street into the meshes of a square.
function mark(t: Tile, q: Square) {
  const far = t.far?.geometry,
    ix = far?.index;
  if (far && ix) {
    const a = new Uint8Array(far.attributes.position.count).fill(UNKNOWN);
    for (const it of t.items ?? []) {
      // Close to the rider a building's triangles are blanked there, see detail.ts.
      const own = it.mesh && it.keep ? it.keep : ix.array.subarray(it.start, it.start + it.count),
        kind = q.kinds[it.n];
      for (const v of own) a[v] = kind;
    }
    far.setAttribute('aX', new T.BufferAttribute(a, 1));
  }
  markParts(t.parts);
  const road = t.g?.children.find((o) => isMesh(o) && o.material === mRoad),
    { H } = t;
  if (!isMesh(road) || !H) return;
  const g = road.geometry,
    p = g.attributes.position,
    a = new Uint8Array(p.count);
  for (let i = 0; i < a.length; i++) a[i] = stripOf(p.getY(i) - hgt({ H }, p.getX(i), -p.getZ(i)));
  g.setAttribute('aX', new T.BufferAttribute(a, 1));
}
// Where a line from the eye passes through an upright post, as metres along it. Infinity when it misses.
export function past({ from, way }: Ray, [x, y, z]: Vec3, wide: number, low: number, high: number) {
  const flat = way[0] ** 2 + way[1] ** 2;
  if (flat < 1e-6) return Infinity;
  const s = ((x - from[0]) * way[0] + (y - from[1]) * way[1]) / flat;
  if (s < 1) return Infinity;
  const off = Math.hypot(from[0] + way[0] * s - x, from[1] + way[1] * s - y),
    up = from[2] + way[2] * s - z;
  return off < wide && up > low && up < high ? s : Infinity;
}
const factsOf = (kind: Kind, type: string) => {
  if (type === 'fountain') return fountainFacts();
  if (type === 'gate' || type === 'bollard') return gateFacts(type);
  return kind === SEEN ? seenFacts(wordFor(type)) : guessFacts(type);
};
const nearTo = (t: Tile, x: number, y: number, far: number) =>
  Math.hypot(Math.max(t.i * S - x, 0, x - t.i * S - S), Math.max(t.j * S - y, 0, y - t.j * S - S)) < far;
export function xray(scene: T.Scene, me: Rider) {
  const solid = KINDS.map((k) => plain(k.kind)),
    leaf = KINDS.map((k) => plain(k.kind, { map: mLeaf.map, alphaTest: 0.4 }, true)),
    line = new T.LineBasicMaterial({ color: COLOURS[GUESS] }),
    walls = mixed(false),
    street = mixed(true, { depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -60 }),
    hidden = new T.MeshBasicMaterial({ visible: false }),
    squares = new WeakMap<Tile, Square>(),
    soils = new Map<T.Material, Soil>(),
    // What was given another material for this picture, and what it had.
    changed: (T.Mesh | T.LineSegments)[] = [],
    had: (T.Material | T.Material[])[] = [];
  const LAID: [is: T.Material, as: T.Material][] = [
    [mRoad, street],
    [mLine, hidden],
    [mPool, hidden],
    [mSold, hidden],
    [mGlow, hidden],
  ];
  const coats = new Map(LAID),
    woods = groves((picture, leafy) => plain(GUESS, leafy ? { map: mLeaf.map, alphaTest: 0.4 } : {}, leafy, picture));
  let n = 0,
    on = false,
    laser: Record<string, Measured | undefined> = {},
    flown: string | undefined,
    written: OriginsFile | null = null,
    drawnRound: ReturnType<typeof outline> | null = null;
  const wear = (o: T.Mesh | T.LineSegments, m: T.Material) => {
    changed[n] = o;
    had[n++] = o.material;
    o.material = m;
  };
  const soilOf = (t: Tile, m: T.MeshLambertMaterial, kind: Kind) => {
    let q = soils.get(m);
    if (!q) {
      const wet = wetness(t);
      soils.set(m, (q = { m: soil(kind, m.map, wet), wet, t }));
    }
    if (q.m.map !== m.map) q.m.map = m.map; // the sharp photo came
    return q.m;
  };
  const wash = (q: Soil) => {
    q.m.dispose();
    if (q.wet !== DRY) q.wet.dispose();
  };
  const study = (t: Tile) => {
    const k = known(t, laser, flown, written);
    if (!k) return null;
    const { parts } = t,
      kinds = Uint8Array.from(t.entries ?? [], (b, i) => partKind(parts, i) ?? heightOf(b, i, k)),
      q = { k, kinds, parts };
    mark(t, q);
    squares.set(t, q);
    return q;
  };
  const laid = (t: Tile, q: Square, o: T.Object3D) => {
    if (!(o instanceof T.Mesh)) return;
    const m: unknown = o.material;
    const what = named(o.name);
    if (what) wear(o, solid[what.kind]);
    else if (o === t.far || o === t.parts?.mesh) {
      wear(o, walls);
      for (const c of o.children) if (isMesh(c)) wear(c, hidden); // the lights of a landmark
    } else if (o === t.tint) wear(o, hidden);
    else if (m instanceof T.Material) {
      const coat = coats.get(m);
      if (coat) wear(o, coat);
      else if (m instanceof T.MeshLambertMaterial && trustOf(m)) wear(o, soilOf(t, m, groundOf(q.k)));
      else if (m instanceof T.MeshLambertMaterial && !shared.has(m)) wear(o, solid[SEEN]); // signs of shops
    }
  };
  // Where a measured tree stands beside guessed ones, as on a county line, each has its own colour.
  const tree = (t: Tile, q: Square, o: T.Mesh) => {
    const leafy = o.material === mLeaf,
      measured = named(o.name)?.kind,
      coat = measured === undefined ? woods.coat(t, q.k, leafy) : null;
    wear(o, coat ?? (leafy ? leaf : solid)[measured ?? treeOf(q.k, false)]);
  };
  const square = (t: Tile, q: Square) => {
    for (const o of t.g?.children ?? []) laid(t, q, o);
    if (t.close) for (const it of t.items ?? []) if (it.mesh) wear(it.mesh, solid[q.kinds[it.n]]);
    for (const o of t.trees?.group.children ?? []) if (isMesh(o)) tree(t, q, o);
  };
  const thing = (o: T.Object3D) => {
    const what = o.visible ? named(o.name) : null;
    if (!what) return;
    for (const c of o.children) thing(c);
    if (o instanceof T.LineSegments) wear(o, line);
    else if (isMesh(o)) {
      // The shadow and the light under a car are see-through pictures, not things.
      const see = !(o.material instanceof Array) && o.material.transparent;
      wear(o, see ? hidden : (o.material === mLeaf ? leaf : solid)[what.kind]);
    }
  };
  const before = () => {
    n = 0;
    const end = performance.now() + 5;
    for (const t of tiles.values()) {
      if (!t.g) continue;
      let q = squares.get(t) ?? null;
      if (q?.parts !== t.parts) q = null; // its parts came after it was looked at
      if (!q && performance.now() < end) q = study(t);
      if (q) square(t, q);
    }
    for (const o of scene.children) thing(o);
  };
  const after = () => {
    while (n) {
      const o = changed[--n],
        m = had[n];
      o.material = m;
    }
  };
  const idle = () => {
    // as a scene is by itself
  };
  const unmark = () => {
    drawnRound?.clear();
    drawnRound = null;
  };
  const M = new T.Matrix4();
  // Calls f for everything of one kind that is drawn many times: where it stands, and its model with how much that is stretched.
  const each = (
    o: T.InstancedMesh,
    t: Tile | null,
    f: (x: number, y: number, z: number, wide: number, high: number) => void,
  ) => {
    const e = M.elements,
      a = o.instanceMatrix.array;
    for (let i = 0; i < o.count; i++) {
      M.fromArray(a, i * 16);
      f(
        e[12] + (t ? t.i * S : 0),
        (t ? t.j * S : 0) - e[14],
        e[13],
        Math.hypot(e[0], e[1], e[2]),
        Math.hypot(e[4], e[5], e[6]),
      );
    }
  };
  const named_ = (f: (o: T.InstancedMesh, what: NonNullable<ReturnType<typeof named>>) => void) => {
    const look = (o: T.Object3D) => {
      const what = o.visible ? named(o.name) : null;
      if (!what) return;
      if (isMany(o)) f(o, what);
      o.children.forEach(look);
    };
    scene.children.forEach(look);
  };
  const treesIn = (t: Tile, f: (o: T.InstancedMesh) => void) => {
    for (const o of t.trees?.group.children ?? []) if (isMany(o)) f(o);
  };
  // What is drawn close to the rider, by kind.
  function count(): Line[] {
    const all = { buildings: none(), trees: none(), ground: none(), things: none() },
      close = (x: number, y: number) => Math.hypot(x - me.x, y - me.y) < NEAR;
    for (const t of tiles.values()) {
      const q = squares.get(t);
      if (!t.g || !q || !nearTo(t, me.x, me.y, NEAR)) continue;
      for (const it of t.items ?? []) if (close(t.i * S + it.x, t.j * S + it.y)) all.buildings[q.kinds[it.n]]++;
      treesIn(t, (o) => {
        each(o, t, (x, y) => {
          if (close(x, y)) all.trees[named(o.name)?.kind ?? woods.kind(t, q.k, x, y)]++;
        });
      });
      for (let x = 8; x < S; x += 16)
        for (let y = 8; y < S; y += 16)
          if (close(t.i * S + x, t.j * S + y)) all.ground[isWet(t, x, y) ? SEEN : groundOf(q.k)]++;
    }
    named_((o, { kind, type }) => {
      const to = groupOf(type);
      if (to)
        each(o, null, (x, y) => {
          if (close(x, y)) all[to][kind]++;
        });
    });
    for (const g of shown.all) if (close(g.x, g.y)) all.things[SEEN]++;
    const sum = (t: Tally) => t.reduce((a, b) => a + b, 0).toLocaleString('en-US');
    return [
      { id: 'buildings', name: 'Buildings, by height', count: sum(all.buildings), tally: all.buildings },
      { id: 'trees', name: 'Trees and plants', count: sum(all.trees), tally: all.trees },
      { id: 'things', name: 'Street objects, parked cars', count: sum(all.things), tally: all.things },
      { id: 'ground', name: 'Ground, by area', count: '', tally: all.ground },
    ];
  }
  // The small things and trees a line from the eye meets.
  function pointed(ray: Ray) {
    const best: { far: number; say: (() => Answer) | null } = { far: 120, say: null };
    const look = (o: T.InstancedMesh, t: Tile | null, say: (x: number, y: number) => Answer, tree: boolean) => {
      if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
      const box = o.geometry.boundingBox;
      if (!box) return;
      const r = Math.min(Math.max(box.max.x, box.max.z), Math.max(box.max.x - box.min.x, box.max.z - box.min.z) / 2);
      each(o, t, (x, y, z, wide, high) => {
        const top = box.max.y * high,
          slim = 0.35 + Math.hypot(x - ray.from[0], y - ray.from[1]) * 0.008,
          // A crown is wide, and its trunk below is not. Of a lamp with an arm only the post counts.
          s = tree
            ? Math.min(past(ray, [x, y, z], r * wide * 0.8, top * 0.35, top), past(ray, [x, y, z], slim, 0, top))
            : past(ray, [x, y, z], Math.max(slim, Math.min(r * wide, top * 0.8)), -0.2, top + slim);
        if (s < best.far) Object.assign(best, { far: s, say: () => say(x, y) });
      });
    };
    for (const t of tiles.values()) {
      const q = squares.get(t);
      if (q && nearTo(t, ray.from[0], ray.from[1], best.far))
        treesIn(t, (o) => {
          const say = (x: number, y: number) => ({
            title: 'Tree',
            facts: named(o.name) ? scanTreeFacts(t.flown) : treeFacts(q.k, woods.real(t, q.k, x, y)),
          });
          look(o, t, say, true);
        });
    }
    named_((o, { kind, type }) => {
      const say = (): Answer => {
        const facts = factsOf(kind, type);
        return { title: facts[0].what, facts };
      };
      look(o, null, say, /^(bloom|pine|palm)/.test(type));
    });
    return best;
  }
  function building(h: Home, q: Square): Answer {
    const b = (h.t.entries ?? [])[h.n],
      facts = buildingFacts(b, h.n, q.k, {
        year: h.year,
        wall: Number(h.t.walls?.[h.n] ?? 0),
        feet: ui.units === 'mph',
        parts: h.t.parts?.of.get(h.n),
        looks: h.t.looks?.find(([n]) => n === h.n),
      });
    return { title: h.t.parts?.of.get(h.n)?.made?.name ?? typeName(b), facts };
  }
  // The street a spot lies on. null when it lies on none.
  function streetAt(t: Tile, x: number, y: number) {
    const off = (P: [number, number][]) => {
      let d = Infinity;
      for (let i = 0; i + 1 < P.length; i++) {
        const [a, b] = P[i],
          dx = P[i + 1][0] - a,
          dy = P[i + 1][1] - b,
          u = Math.max(0, Math.min(1, ((x - a) * dx + (y - b) * dy) / (dx * dx + dy * dy || 1)));
        d = Math.min(d, Math.hypot(a + dx * u - x, b + dy * u - y));
      }
      return d;
    };
    if (!t.lines?.some(([P, wide]) => off(P) < (wide ? 5 : 3))) return null;
    return t.roads?.find(([, P]) => off(P) < 5)?.[0] ?? '';
  }
  // Where a line from the eye meets the ground, as metres along it.
  function landing({ from, way }: Ray, most: number) {
    for (let s = 1; s < most; s += 1 + s / 100) {
      const h = at(from[0] + way[0] * s, from[1] + way[1] * s);
      if (h !== null && h > from[2] + way[2] * s) return s;
    }
    return Infinity;
  }
  function ground(ray: Ray, s: number): Answer | null {
    const x = ray.from[0] + ray.way[0] * s,
      y = ray.from[1] + ray.way[1] * s,
      t = tiles.get(`${Math.floor(x / S)}_${Math.floor(y / S)}`),
      q = t && squares.get(t);
    if (!t || !q) return null;
    const u = x - t.i * S,
      v = y - t.j * S,
      wet = isWet(t, u, v),
      road = wet ? null : streetAt(t, u, v),
      facts = groundFacts(q.k, wet, road);
    return { title: facts[0].what, facts };
  }
  return {
    isOn: () => on,
    // Ready once the heights that were measured are here, since without them nothing could be said about a building.
    async learn() {
      [laser, flown, written] = await Promise.all([roofs(), scanYear(), origins()]);
    },
    show(yes: boolean) {
      on = yes;
      scene.onBeforeRender = yes ? before : idle;
      scene.onAfterRender = yes ? after : idle;
      if (yes) return;
      unmark();
      for (const q of soils.values()) wash(q);
      soils.clear();
      woods.clear();
      for (const m of [...solid, ...leaf, line, walls, street, hidden]) m.dispose();
    },
    count,
    // Squares that are gone leave nothing behind.
    tidy() {
      woods.tidy((t) => tiles.get(`${t.i}_${t.j}`) !== t);
      for (const [m, q] of soils)
        if (tiles.get(`${q.t.i}_${q.t.j}`) !== q.t) {
          wash(q);
          soils.delete(m);
        }
    },
    ask(ray: Ray): Answer | null {
      unmark();
      const small = pointed(ray),
        h = hit(ray.from, ray.way, at),
        a: Vec3 | null = h && [ray.from[0] - h.t.i * S, ray.from[1] - h.t.j * S, ray.from[2]],
        wall = h && a ? meets(h, a, ray.way) : Infinity,
        alone = thingAt(ray.from, ray.way),
        land = landing(ray, Math.min(1500, wall, small.far, alone.far));
      if (small.say && small.far < Math.min(wall, land)) return small.say();
      if (alone.made && alone.far < Math.min(wall, land))
        return { title: alone.made.name, facts: handFacts(alone.made) };
      if (h && wall < land) {
        const q = squares.get(h.t);
        if (!q) return null;
        drawnRound = outline({ ...h, flat: undefined });
        scene.add(drawnRound.all);
        return building(h, q);
      }
      return land < Infinity ? ground(ray, land) : null;
    },
  };
}
