// Changes to the shader of a material that come and go: weather.ts puts rain and snow on it, fine/ better light. Each is a layer of its own, and
// always goes on in the same order, so either can be taken off while the other stays. The shader it had is kept, so going back takes no time.
import * as T from '../vendor/three.module.min.js';
export type Shader = Parameters<T.Material['onBeforeCompile']>[0];
const ORDER = ['light', 'weather'] as const;
type Layer = (typeof ORDER)[number];
interface Worn {
  before: (s: Shader, r: T.WebGLRenderer) => void;
  key: string;
  on: Partial<Record<Layer, { name: string; change: (s: Shader) => void }>>;
  gone: () => void;
}
const all = new Map<T.Material, Worn>();
// The library keeps every shader a material has had, but only the values of the last one it made. So going back to an earlier one, the values of
// that have to be there still: each material keeps those of all its layers. Each has to be the same object every time.
const values = new WeakMap<T.Material, Shader['uniforms']>();
function keep(m: T.Material, s: Shader, had: Set<string>) {
  const own = values.get(m) ?? {};
  for (const k in s.uniforms) if (!had.has(k)) own[k] = s.uniforms[k];
  for (const k in own) s.uniforms[k] ??= own[k];
  values.set(m, own);
}
// The same, but without what TypeScript says about calling a method by itself.
export const shaderOf = (m: { onBeforeCompile: (s: Shader, r: T.WebGLRenderer) => void }) => m.onBeforeCompile;
function dress(m: T.Material, w: Worn) {
  const on = ORDER.flatMap((l) => w.on[l] ?? []);
  m.onBeforeCompile = (s, r) => {
    w.before(s, r);
    const had = new Set(Object.keys(s.uniforms));
    for (const { change } of on) change(s);
    keep(m, s, had);
  };
  const key = w.key + on.map(({ name }) => ` in ${name}`).join('');
  m.customProgramCacheKey = () => key;
  m.needsUpdate = true;
}
export function wear(m: T.Material, layer: Layer, name: string, change: (s: Shader) => void) {
  let w = all.get(m);
  if (w?.on[layer]?.name === name) return;
  if (!w) {
    const gone = () => all.delete(m);
    w = { before: shaderOf(m), key: m.customProgramCacheKey(), on: {}, gone };
    all.set(m, w);
    m.addEventListener('dispose', gone);
  }
  w.on[layer] = { name, change };
  dress(m, w);
}
export const wears = (m: T.Material, layer: Layer) => !!all.get(m)?.on[layer];
// Takes a layer off everything.
export function strip(layer: Layer) {
  for (const [m, w] of all) {
    if (!w.on[layer]) continue;
    w.on[layer] = undefined;
    dress(m, w);
    if (ORDER.some((l) => w.on[l])) continue;
    m.onBeforeCompile = w.before;
    m.removeEventListener('dispose', w.gone);
    all.delete(m);
  }
}
export const isMesh = (o: T.Object3D): o is T.Mesh => o instanceof T.Mesh;
// A mesh like this one with another material, only there so that its shader can be made.
export function like(o: T.Mesh, m: T.Material | T.Material[]) {
  const many = o instanceof T.InstancedMesh,
    twin = many ? new T.InstancedMesh(o.geometry, m, 1) : new T.Mesh(o.geometry, m);
  twin.scale.setScalar(0);
  twin.frustumCulled = false;
  if (many && o.instanceColor && twin instanceof T.InstancedMesh)
    twin.instanceColor = new T.InstancedBufferAttribute(new Float32Array(3), 3);
  return twin;
}
// A material with the shader this one has now, to be changed without anyone seeing it. It wears the same: its stand-in is in the scene for a
// moment, and whoever looks for what is not dressed yet must not put a layer on it twice.
export function copy(m: T.Material) {
  const twin = m.clone(),
    w = all.get(m),
    key = w?.key ?? m.customProgramCacheKey();
  twin.onBeforeCompile = w?.before ?? shaderOf(m);
  twin.customProgramCacheKey = () => key;
  for (const l of ORDER) {
    const on = w?.on[l];
    if (on) wear(twin, l, on.name, on.change);
  }
  return twin;
}
// Materials that say the same here have the same shader, so one stand-in is enough for them.
export const sameShader = (m: T.Material, o: T.Mesh) =>
  [
    m.customProgramCacheKey(),
    ...[m.type, m.side, m.vertexColors, m.transparent, m.alphaTest > 0, m.blending, m.depthWrite],
    m instanceof T.MeshLambertMaterial && [!!m.map, !!m.emissiveMap, m.flatShading],
    o instanceof T.InstancedMesh && (o.instanceColor ? 'tinted' : 'many'),
    Object.keys(o.geometry.attributes).sort(),
  ].join();
export const nextFrame = () => new Promise(requestAnimationFrame);
// New shaders take the graphics chip up to a second in all, and the ride would stand still for it. So each is made for a stand-in first, beside
// the ride, and drawn once where nobody sees it: some of the work is only done then.
export async function rehearse(
  jobs: T.Mesh[],
  R: Pick<T.WebGLRenderer, 'compileAsync'>,
  cam: T.Camera,
  scene: T.Scene,
) {
  const group = new T.Group();
  if (jobs.length) await R.compileAsync(group.add(...jobs), cam, scene);
  for (const job of jobs) {
    scene.add(job);
    await nextFrame();
    await nextFrame();
    scene.remove(job);
  }
  // Nobody takes anything off them any more.
  for (const { material } of jobs) for (const m of Array.isArray(material) ? material : [material]) all.delete(m);
}
