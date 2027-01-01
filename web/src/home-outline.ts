// The thin outline around the home whose card is open, or around the one flat of a building: a warm line on a dark edge, so it shows on a light house and on a dark one.
// WebGL draws lines one pixel wide, so each is a flat strip that a small shader turns to the eye. It is as wide near by as far away.
import type { Home } from './types.ts';
import * as T from '../vendor/three.module.min.js';
import { S } from './tile-mesh.ts';
import { edges, flatEdges } from './hover.ts';
const LINE = '#ffd166',
  EDGE = '#14110a',
  WIDE = 2.25,
  CASE = 5; // in pixels of the page
const screen = { value: new T.Vector2(1, 1) };
const fit = () => screen.value.set(innerWidth, innerHeight);
const vertexShader = `
attribute vec3 other; attribute float side; uniform vec2 screen; uniform float wide;
void main() {
  vec4 a = projectionMatrix * modelViewMatrix * vec4(position, 1.), b = projectionMatrix * modelViewMatrix * vec4(other, 1.);
  // An end behind the eye has no place on the screen, so it moves along the line until it is in front.
  const float near = .3;
  if (a.w < near && b.w > near) a = mix(a, b, (near - a.w) / (b.w - a.w));
  else if (b.w < near && a.w > near) b = mix(b, a, (near - b.w) / (a.w - b.w));
  vec2 way = (b.xy / b.w - a.xy / a.w) * screen;
  way = length(way) > 0. ? normalize(way) : vec2(1., 0.);
  a.xy += (vec2(-way.y, way.x) * side - way) * wide / screen * a.w;
  a.z -= .0006 * a.w; // a touch closer than the wall it lies on
  gl_Position = a;
}`;
const fragmentShader = `
uniform vec3 color; uniform float solid;
void main() {
  gl_FragColor = vec4(color, solid);
  #include <colorspace_fragment>
}`;
// Each line becomes two triangles. At its far end left and right change places, because the way is the other way round.
function strips(lines: number[]) {
  const at: number[] = [],
    other: number[] = [],
    side: number[] = [],
    index: number[] = [];
  for (let i = 0; i < lines.length; i += 6) {
    const a = lines.slice(i, i + 3),
      b = lines.slice(i + 3, i + 6),
      n = at.length / 3;
    at.push(...a, ...a, ...b, ...b);
    other.push(...b, ...b, ...a, ...a);
    side.push(1, -1, -1, 1);
    index.push(n, n + 1, n + 2, n + 2, n + 1, n + 3);
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(at, 3));
  g.setAttribute('other', new T.Float32BufferAttribute(other, 3));
  g.setAttribute('side', new T.Float32BufferAttribute(side, 1));
  g.setIndex(index);
  return g;
}
const paint = (color: string, wide: number, solid: number, depthTest: boolean) =>
  new T.ShaderMaterial({
    uniforms: { screen, wide: { value: wide }, color: { value: new T.Color(color) }, solid: { value: solid } },
    vertexShader,
    fragmentShader,
    transparent: true,
    depthTest,
    depthWrite: false,
    side: T.DoubleSide,
  });
// Faint where something stands in front, and clear where nothing does.
const coats = [paint(LINE, WIDE, 0.22, false), paint(EDGE, CASE, 0.7, true), paint(LINE, WIDE, 1, true)];
addEventListener('resize', fit);
export function outline(home: Home) {
  fit();
  const g = strips(home.flat ? flatEdges(home.flat) : edges(home)),
    all = new T.Group();
  coats.forEach((m, i) => {
    const mesh = new T.Mesh(g, m);
    mesh.renderOrder = 3 + i;
    all.add(mesh);
  });
  all.position.set(home.t.i * S, 0, -home.t.j * S);
  return {
    all,
    clear: () => {
      all.removeFromParent();
      g.dispose();
    },
  };
}
