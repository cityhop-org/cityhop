// Landmarks made by hand, see landmark-list.ts and docs/landmarks.md: in place of the block that the map has of them. Loaded once one of them is
// near, see second.ts. parts.ts puts them in, together with the buildings that the map has in parts, so walls, clicks and the home card know them.
import type { buildingParts, Made } from './parts.ts';
import type { Landmark } from './landmark-list.ts';
import type { Ground, Point, Tile, Wall } from './types.ts';
import * as T from '../vendor/three.module.min.js';
import { Kit, rgb } from './buildings/kit.ts';
import { footing, inside } from './buildings/footprint.ts';
import { drawLandmark } from './buildings/landmark-shapes.ts';
import type { Block } from './buildings/landmark-shapes.ts';
import { LANDMARKS } from './landmark-list.ts';
import { toLocal } from './geo.ts';
import { mPool, shared } from './materials.ts';
import { S } from './tile-shape.ts';
const night = { value: 0 },
  clock = { value: 0 };
const calm = 'matchMedia' in globalThis ? matchMedia('(prefers-reduced-motion: reduce)') : null; // Node has none
// What shines: colours that drift over a ball, run along a line, climb an edge, or flash. By day it is there and dull. The colours are ours, and
// nothing in it is a picture of a real show. vS.x: which of these, as in landmark-shapes.ts.
function shining(light: string[]) {
  const m = new T.MeshBasicMaterial({ vertexColors: true, side: T.DoubleSide }),
    four = [0, 1, 2, 3].map((i) => rgb(light[i % light.length]));
  m.onBeforeCompile = (s) => {
    s.uniforms.uNight = night;
    s.uniforms.uTime = clock;
    s.uniforms.uC = { value: four };
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aS;flat varying vec4 vS;varying vec2 vU;')
      .replace('#include <color_vertex>', '#include <color_vertex>\nvColor*=vColor;vS=aS;vU=uv;');
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
flat varying vec4 vS;varying vec2 vU;uniform float uNight,uTime;uniform vec3 uC[4];
vec3 wheel(float v){v=fract(v)*4.;vec3 c=mix(uC[0],uC[1],smoothstep(0.,1.,v));c=mix(c,uC[2],smoothstep(1.,2.,v));c=mix(c,uC[3],smoothstep(2.,3.,v));return mix(c,uC[0],smoothstep(3.,4.,v));}`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
{vec3 c=diffuseColor.rgb;float t=uTime;int k=int(vS.x+.5);
if(k==0){float a=vU.x*6.28318,w=sqrt(max(0.,1.-vU.y*vU.y));vec3 p=vec3(cos(a)*w,sin(a)*w,vU.y);
 float u=sin(p.x*2.6+t*.23+1.9*sin(p.y*2.1-t*.17)),v=sin(p.z*3.4-t*.29+1.6*sin(p.x*2.4+t*.13)),q=sin((p.x+p.y)*2.2+p.z*1.7+t*.19+u*1.3);
 c=wheel(.5+.22*u+.2*v+.02*t);c=mix(c,c*c*.55,.5+.5*q);c+=.3*pow(max(0.,1.-abs(u+.55*v)*2.),3.)*c;
 vec2 g=vec2(vU.x*400.*max(w,.15),vU.y*64.),f=fwidth(g);float near=1.-smoothstep(.25,.7,max(f.x,f.y));vec2 d=fract(g)-.5;c*=mix(1.,.25+1.5*(1.-smoothstep(.26,.44,length(d))),near);
 c=c*mix(.42,1.5,uNight)+.04*(1.-uNight);}
else if(k==1){c=wheel(vU.x*.0045-t*.05+vS.y/255.);c=mix(c*.35+.3,c*1.5,uNight);}
else if(k==2){float e=pow(fract(vU.x*.011-t*.35+vS.y/255.),7.);c*=mix(.3,.35+1.5*e,uNight);}
else {float e=fract(t*.45+vS.y/255.);if(uNight<.1||e>.16)discard;c*=1.8;}
diffuseColor.rgb=c;}`,
      );
  };
  shared.add(m); // squares come and go, this stays
  return m;
}
const mats = new Map<string, T.Material>();
const shiningIn = (light: string[]) => {
  const k = light.join(),
    m = mats.get(k) ?? shining(light);
  mats.set(k, m);
  return m;
};
// A ray of light straight up. It is brightest where one looks through its middle, thins out with its height, and haze takes it like all else.
const mBeam = new T.MeshBasicMaterial({
  transparent: true,
  depthWrite: false,
  blending: T.AdditiveBlending,
});
mBeam.onBeforeCompile = (s) => {
  s.uniforms.uNight = night;
  s.vertexShader = s.vertexShader
    .replace('#include <common>', '#include <common>\nvarying vec3 vN,vP;varying float vH;')
    .replace(
      '#include <begin_vertex>',
      '#include <begin_vertex>\nvN=normalMatrix*normal;vP=(modelViewMatrix*vec4(position,1.)).xyz;vH=uv.y;',
    );
  s.fragmentShader = s.fragmentShader
    .replace('#include <common>', '#include <common>\nvarying vec3 vN,vP;varying float vH;uniform float uNight;')
    .replace(
      '#include <fog_fragment>',
      'float e=abs(dot(normalize(vN.xz),normalize(vP.xz)));gl_FragColor.rgb*=uNight*pow(e,2.5)*(.95*pow(1.-vH,1.6)+.25*exp(-vH*40.))*(1.-smoothstep(fogNear,fogFar*1.15,vFogDepth));',
    );
};
shared.add(mBeam);
function beamOf({ from, to, r }: { from: number; to: number; r: number }, [x, y, z]: [number, number, number]) {
  const N = 20,
    UP = 12,
    pos: number[] = [],
    nor: number[] = [],
    uv: number[] = [],
    idx: number[] = [];
  for (let j = 0; j <= UP; j++)
    for (let i = 0; i <= N; i++) {
      const v = (j / UP) ** 2,
        a = (i / N) * Math.PI * 2,
        wide = r * (1 + 2.2 * v);
      pos.push(x + Math.cos(a) * wide, z + from + (to - from) * v, -y - Math.sin(a) * wide);
      nor.push(Math.cos(a), 0, -Math.sin(a));
      uv.push(i / N, v);
      const n = j * (N + 1) + i;
      if (i < N && j < UP) idx.push(n, n + 1, n + N + 2, n, n + N + 2, n + N + 1);
    }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('normal', new T.BufferAttribute(new Float32Array(nor), 3));
  g.setAttribute('uv', new T.BufferAttribute(new Float32Array(uv), 2));
  g.setIndex(new T.BufferAttribute(new Uint32Array(idx), 1));
  const o = new T.Mesh(g, mBeam);
  o.renderOrder = 5;
  return o;
}
// What is solid of it, in metres of this page and above the sea.
function wallsOf(solid: Block[], turn: number, [x, y, z]: [number, number, number]): Wall[] {
  const a = (turn * Math.PI) / 180,
    [c, s] = [Math.cos(a), Math.sin(a)];
  return solid.map((q) => {
    const P = q.P.map(([u, v]): Point => [x + u * c - v * s, y + u * s + v * c]),
      xs = P.map((p) => p[0]),
      ys = P.map((p) => p[1]);
    return {
      P,
      low: q.low === undefined ? undefined : q.low + z,
      top: q.top + z,
      box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)],
    };
  });
}
const REACH = 300; // metres: a building can hang over the edge of its square
// The place in a square's list of the building that a spot is in. The highest, where two lie over each other. -1 when none is.
export function under(t: Pick<Tile, 'entries' | 'outlines'>, x: number, y: number) {
  let best = -1;
  const all = t.entries ?? [];
  t.outlines?.forEach((P, n) => {
    if (P && inside(P, x, y) && (best < 0 || all[n][0] > all[best][0])) best = n;
  });
  return best;
}
// The landmarks of a square.
export function madeFor(t: Tile, ground: Ground, list: Landmark[] = LANDMARKS): Made[] {
  return list.flatMap((l): Made[] => {
    const [X, Y] = toLocal(...l.at),
      x = X - t.i * S,
      y = Y - t.j * S;
    if (Math.min(x, y) < -REACH || Math.max(x, y) > S + REACH) return [];
    if (l.open && (Math.min(x, y) < 0 || Math.max(x, y) >= S)) return [];
    const n = l.open ? -1 : under(t, x, y),
      P = n < 0 ? null : t.outlines?.[n];
    if (!l.open && !P) return []; // not in this square, or not on this map
    return [
      {
        n,
        by: { name: l.name, size: l.size, guess: l.guess },
        draw(k) {
          const { lo, hi } = P ? footing(P, ground) : { lo: ground(x, y), hi: ground(x, y) },
            at: [number, number, number] = [x, y, (lo + hi) / 2],
            show = new Kit(1024),
            made = drawLandmark(l, k, show, at, (hi - lo) / 2 + 1.5),
            g = show.geometry(),
            shows = g ? [new T.Mesh(g, shiningIn(l.light))] : [];
          if (made.beam) shows.push(beamOf(made.beam, at));
          return { walls: wallsOf(made.solid, l.turn, [X, Y, at[2]]), shows };
        },
      },
    ];
  });
}
export function landmarks(parts: ReturnType<typeof buildingParts>) {
  parts.made(madeFor);
  return {
    step(dt: number) {
      night.value = mPool.opacity;
      if (!calm?.matches) clock.value += dt;
    },
  };
}
