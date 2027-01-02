// A picture worked out from another one: a shader that runs over every dot of it.
import * as T from '../../vendor/three.module.min.js';
const SHEET = 'void main(){gl_Position=vec4(position.xy,0.,1.);}';
export type Uniforms = Record<string, T.IUniform>;
// One triangle that covers all of it.
export function sheet() {
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  return g;
}
export function pass(fragmentShader: string, uniforms: Uniforms, more: T.ShaderMaterialParameters = {}) {
  const geometry = sheet(),
    material = new T.ShaderMaterial({
      uniforms,
      vertexShader: SHEET,
      fragmentShader,
      depthTest: false,
      depthWrite: false,
      ...more,
    }),
    mesh = new T.Mesh(geometry, material),
    scene = new T.Scene(),
    cam = new T.Camera();
  mesh.frustumCulled = false;
  scene.add(mesh);
  return {
    draw(R: T.WebGLRenderer, to: T.WebGLRenderTarget | null) {
      R.setRenderTarget(to);
      R.render(scene, cam);
    },
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}
// A target that holds only how far away things are. The colour beside it is as small as it can be: the library wants one.
export function depthTarget(w: number, h: number, compare: boolean) {
  const depthTexture = new T.DepthTexture(w, h, T.UnsignedIntType);
  if (compare) {
    depthTexture.compareFunction = T.LessEqualCompare;
    depthTexture.minFilter = depthTexture.magFilter = T.LinearFilter;
  }
  return new T.WebGLRenderTarget(w, h, {
    format: T.RedFormat,
    minFilter: T.NearestFilter,
    magFilter: T.NearestFilter,
    depthTexture,
  });
}
export function empty(t: T.WebGLRenderTarget) {
  t.depthTexture?.dispose();
  t.dispose();
}
