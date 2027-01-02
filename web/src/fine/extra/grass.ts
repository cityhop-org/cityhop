// Blades of grass close to the rider, where the ground itself says that it is grass. For that the ground is drawn once from above, with streets
// and houses on it, into a small picture: its colour, whether it is grass, and how high it lies. Each blade looks itself up there, and is as
// small as nothing where none grows. Many thin ones right around the rider, and fewer wide ones up to where the eye cannot tell.
import * as T from '../../../vendor/three.module.min.js';
import type { Casters } from '../casters.ts';
import { VALUES } from '../light.ts';
import { empty } from '../pass.ts';
const SIDE = 64, // metres that the picture covers
  DOTS = 1024,
  UP = 80, // metres above the rider it is taken from, and as many below
  AGAIN = 6; // frames until it is taken anew
// so many blades along each side of a square of so many metres, and how wide each is, in metres
const RINGS = [
  { many: 290, side: 13, wide: 0.006, tall: 0.085 },
  { many: 330, side: 44, wide: 0.017, tall: 0.1 },
];
function ring({ many, side, wide, tall }: (typeof RINGS)[number], values: Record<string, T.IUniform>) {
  const count = many * many,
    at = new Float32Array(count * 15),
    index = new Uint32Array(count * 9),
    shape = new T.BufferGeometry(),
    m = new T.MeshLambertMaterial({ side: T.DoubleSide });
  for (let i = 0; i < count; i++) {
    for (let j = 0; j < 5; j++) at.set([i, j, 0], i * 15 + j * 3);
    index.set(
      [0, 1, 2, 2, 1, 3, 2, 3, 4].map((k) => i * 5 + k),
      i * 9,
    );
  }
  shape.setAttribute('position', new T.BufferAttribute(at, 3));
  shape.setIndex(new T.BufferAttribute(index, 1));
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, values);
    s.vertexShader = s.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
uniform sampler2D uLawn;uniform highp sampler2D uLawnFar;uniform vec3 uLawnAt;uniform vec4 uLawnEye;varying vec3 vBlade;
vec3 h3(vec2 p){vec3 q=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973));q+=dot(q,q.yxz+33.33);return fract((q.xxy+q.yzz)*q.zyx);}`,
      )
      .replace(
        '#include <beginnormal_vertex>',
        `vec2 cell=vec2(mod(position.x,${many}.),floor(position.x/${many}.));vec3 own=h3(cell),two=h3(cell+71.);
vec2 spot=(cell+own.xy)*${(side / many).toFixed(6)};spot=uLawnEye.xz+mod(spot-uLawnEye.xz+${(side / 2).toFixed(1)},${side.toFixed(1)})-${(side / 2).toFixed(1)};
vec2 q=(spot-uLawnAt.xz)/${SIDE}.+.5;q.y=1.-q.y;vec4 lawn=textureLod(uLawn,q,0.);float gone=length(spot-uLawnEye.xz)/${(side / 2).toFixed(1)};
float turn=own.z*6.2831853,up=position.y*.5-mod(position.y,2.)*.5;up=position.y>3.5?1.:floor(position.y*.5)*.45;
float grown=step(.5,lawn.a)*step(two.x*.55+.45,1.-gone*gone*.9+.1)*smoothstep(1.,.85,gone)*(.55+.6*two.y)*(.75+.5*sin(spot.x*.7+sin(spot.y*.9)*2.)*sin(spot.y*.6));
// Short along its edges, as a lawn is that someone cuts.
vec2 rim=vec2(.16,0.)/${SIDE}.;grown*=mix(.3,1.,smoothstep(.55,1.,(textureLod(uLawn,q+rim,0.).a+textureLod(uLawn,q-rim,0.).a+textureLod(uLawn,q+rim.yx,0.).a+textureLod(uLawn,q-rim.yx,0.).a)*.25));
vec2 lean=vec2(cos(turn+two.z*9.),sin(turn+two.z*9.))*(.25+.5*two.z)+vec2(.16,.07)*sin(uLawnEye.w*1.7+spot.x*.5+spot.y*.33+two.x);
vec3 objectNormal=normalize(vec3(lean.x*.5+sin(turn)*.3,1.,lean.y*.5+cos(turn)*.3));`,
      )
      .replace(
        '#include <begin_vertex>',
        `float thick=max(${wide},distance(spot,cameraPosition.xz)*.0011)*(1.-up*.75)*(position.y>3.5?0.:mod(position.y,2.)*2.-1.);
float hill=uLawnAt.y+${UP}.-textureLod(uLawnFar,q,0.).r*${2 * UP}.;
vec3 transformed=vec3(spot.x,hill-.01,spot.y)+(grown>.05?vec3(cos(turn)*thick+lean.x*up*up*${tall}*grown,up*${tall}*grown+.01,sin(turn)*thick+lean.y*up*up*${tall}*grown):vec3(0.));
vBlade=lawn.rgb*lawn.rgb*(.9+.95*up)*(.85+.3*own.z);vBlade=mix(vBlade,vBlade*vec3(1.35,1.15,.6),step(.9,two.y)*up);`,
      );
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vBlade;')
      .replace('#include <color_fragment>', 'diffuseColor.rgb=vBlade;')
      // A blade is lit as the lawn is, whichever side one sees.
      .replace(
        '#include <normal_fragment_begin>',
        'float faceDirection=1.;vec3 normal=normalize(vNormal),nonPerturbedNormal=normal;',
      );
  };
  const key = `grass ${many}`;
  m.customProgramCacheKey = () => key;
  const mesh = new T.Mesh(shape, m);
  mesh.frustumCulled = false;
  mesh.name = 'grass';
  return mesh;
}
export function grass(scene: T.Scene) {
  // As in mirror.ts: no second shader for this alone.
  const target = Object.assign(
      new T.WebGLRenderTarget(DOTS, DOTS, {
        colorSpace: T.SRGBColorSpace,
        depthTexture: new T.DepthTexture(DOTS, DOTS, T.UnsignedIntType),
      }),
      { isXRRenderTarget: true },
    ),
    half = SIDE / 2,
    cam = new T.OrthographicCamera(-half, half, half, -half, 0, 2 * UP),
    nothing = new T.MeshBasicMaterial({
      side: T.DoubleSide,
      color: '#000',
      opacity: 0,
      transparent: true,
      blending: T.NoBlending,
    }),
    soil = new T.Scene(),
    solid = new T.Scene(),
    eye = { value: new T.Vector4() },
    at = { value: new T.Vector3() },
    values = {
      uLawn: { value: target.texture },
      uLawnFar: { value: target.depthTexture },
      uLawnAt: at,
      uLawnEye: eye,
    },
    rings = RINGS.map((r) => ring(r, values)),
    lights = scene.children.filter((o) => o instanceof T.Light);
  let n = 0;
  soil.matrixWorldAutoUpdate = solid.matrixWorldAutoUpdate = false;
  solid.overrideMaterial = nothing;
  // Not one of the city's things, so they are neither in the shadow maps nor in the corners.
  for (const r of rings) scene.add(r);
  return {
    // Before the city is drawn. me: where the rider is, things: what casters.ts found.
    draw(R: T.WebGLRenderer, me: T.Vector3, things: Casters) {
      eye.value.set(me.x, me.y, me.z, (performance.now() / 1000) % 1000);
      if (n++ % AGAIN) return;
      const dot = SIDE / DOTS;
      at.value.set(Math.round(me.x / dot) * dot, me.y, Math.round(me.z / dot) * dot);
      cam.position.copy(at.value).setY(me.y + UP);
      cam.up.set(0, 0, -1);
      cam.lookAt(at.value);
      cam.updateMatrixWorld();
      soil.children.length = solid.children.length = 0;
      // The same lights as in the city, or every material would need another shader for this.
      soil.children.push(...lights, ...things.ground.children, ...things.roads);
      soil.fog = scene.fog;
      solid.children.push(...things.solid.children);
      VALUES.uAbove.value = 1;
      R.setRenderTarget(target);
      R.render(soil, cam);
      VALUES.uAbove.value = 0;
      R.autoClear = false;
      R.render(solid, cam);
      R.autoClear = true;
    },
    show(yes: boolean) {
      for (const r of rings) r.visible = yes;
    },
    dispose() {
      empty(target);
      nothing.dispose();
      soil.children.length = solid.children.length = 0;
      for (const r of rings) {
        r.removeFromParent();
        r.geometry.dispose();
        r.material.dispose();
      }
    },
  };
}
