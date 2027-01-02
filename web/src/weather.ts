// What weather does to the city: clouds, wet streets with a soft shine, snow on what faces up, and drops and flakes around the camera. The sky,
// the light and the haze are in sky.ts. Loaded when someone picks a weather. In clear weather every material is as it was, so that costs nothing.
import * as T from '../vendor/three.module.min.js';
import type { Air } from './sky.ts';
import { mBuild, mGlow, mHere, mLeaf, mPool, mRoad, mSold, mTree, paved, trustOf } from './materials.ts';
const wet = { value: 0 },
  snow = { value: 0 },
  haze = { value: new T.Color() },
  night = { value: 0 }, // how dark it is
  city = { value: 0 }; // how many lights there are to shine in the street
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches,
  phone = () => matchMedia('(pointer: coarse)').matches;
const NOISE = `float wh(vec2 p){p=fract(p*vec2(.1031,.1030));p+=dot(p,p.yx+33.33);return fract((p.x+p.y)*p.x*7.);}
float wn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(wh(i),wh(i+vec2(1,0)),f.x),mix(wh(i+vec2(0,1)),wh(i+1.),f.x),f.y);}`;
// How each kind of surface takes it. up: how much it faces up. grass and road say what the ground is; lie: how well snow stays; hard: how much
// it shines when wet.
const KINDS = {
  thing: 'lie=.9;hard=.25;',
  build: 'lie=.96;hard=.5*up;soak=.1+.2*up;',
  road: `up=1.;{float grass=step(1.12*diffuseColor.r,diffuseColor.g),tar=(1.-grass)*max(step(diffuseColor.r,.25),max(step(.56,diffuseColor.r),step(.2,diffuseColor.r-diffuseColor.b)));hard=1.-.9*grass;soak=mix(.25,.42,tar);
   lie=mix(.92,.16+.5*smoothstep(.34,.66,wn(vWx.xz*.17)*.42+wn(vWx.zx*.8)*.28+wn(vWx.xz*3.7)*.18+wn(vWx.xz*13.)*.12),tar);}`,
  ground: `up=1.;{float sea=smoothstep(.4,.6,texture2D(uWater,vMapUv).r),grass=smoothstep(-.01,.03,diffuseColor.g-diffuseColor.r);hard=(1.-.92*grass)*(1.-sea);soak=.28*(1.-sea);lie=.95*(1.-sea);}`,
  tree: 'lie=.66;hard=0.;soak=.15;bare=1.;',
};
type Kind = keyof typeof KINDS;
// Walls, most of what there is to see, only get a little darker in the rain: the rest is skipped for them.
const takes = (kind: Kind) => `#include <emissivemap_fragment>
if(uWet+uSnow>0.){vec3 wUp=(viewMatrix*vec4(0.,1.,0.,0.)).xyz;float up=dot(nonPerturbedNormal,wUp),lie=0.,hard=0.,soak=.12,bare=0.;${KINDS[kind]}
 if(bare*uSnow>0.){float g=dot(diffuseColor.rgb,vec3(.3,.6,.1));diffuseColor.rgb=mix(diffuseColor.rgb,g*vec3(1.1,.95,.8),.6*uSnow);}
 if(up<.06&&bare<.5)diffuseColor.rgb*=1.-uWet*soak;
 else{float far=length(vViewPosition),cover=0.;
 if(uSnow>0.&&lie>0.){float n=wn(vWx.xz*.31)*.6+wn(vWx.xz*1.7)*.4,grain=far<60.?.09*(wn(vWx.xz*7.)-.5)*(1.-smoothstep(10.,60.,far)):0.;
  cover=lie*(bare>0.?smoothstep(-.12,.85,up)*(.45+.55*smoothstep(.25,.75,wn(vWx.xz*5.+vWx.y*3.)*.6+wn(vWx.zx*13.-vWx.y*7.)*.4)):smoothstep(.22,.62,up+(n-.5)*.3))*smoothstep(n*.55,n*.55+.45,uSnow);
  diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.93,.94,.95)*(.88+.12*n+grain),cover);}
 float w=uWet*(1.-cover);
 if(w*hard>.02){float pool=smoothstep(.5,.68,wn(vWx.xz*.14+7.)*.62+wn(vWx.xz*.8)*.38),f=pow(1.-clamp(dot(normalize(vViewPosition),wUp),0.,1.),4.);
  f=w*hard*(.05+.95*f)*mix(.34,.85,pool);diffuseColor.rgb*=1.-w*soak*(.8+.4*pool);diffuseColor.rgb*=1.-f;totalEmissiveRadiance+=uHaze*f;
  #ifdef SHINES
  // Lights along the street, as a wet street shows them: long, soft and only far off. Where they stand is made up.
  if(uNight>.1&&far>4.&&far<170.){float az=atan(vWx.x-cameraPosition.x,vWx.z-cameraPosition.z)*26.,s=smoothstep(.52,.95,wn(vec2(az,far*.02)))*.8+smoothstep(.6,1.,wn(vec2(az*2.7+9.,far*.05)))*.6;
   totalEmissiveRadiance+=mix(vec3(1.,.62,.3),vec3(1.,.3,.16),step(.84,wn(vec2(az*.9,3.)))*.7)*s*uNight*uCity*w*hard*smoothstep(4.,22.,far)*(1.-smoothstep(70.,170.,far))*mix(.07,.27,pool);}
  #endif
 }else diffuseColor.rgb*=1.-w*soak;}
}`;
// Flats and houses that sold keep more of their colour in the haze than the city around them.
const SHINE = `vec3 own=gl_FragColor.rgb;
#include <fog_fragment>
gl_FragColor.rgb=mix(gl_FragColor.rgb,own,.4);`;
type Shader = Parameters<T.Material['onBeforeCompile']>[0];
// Gives a material its weather, and takes it off again: the shader it had is kept, so going back takes no time.
function wardrobe() {
  const worn = new Map<T.Material, () => void>();
  function wear(m: T.Material, name: string, change: (s: Shader) => void) {
    if (worn.has(m)) return;
    const shaped: { onBeforeCompile: (s: Shader, r: T.WebGLRenderer) => void } = m,
      before = shaped.onBeforeCompile,
      key = m.customProgramCacheKey();
    m.onBeforeCompile = (s, r) => {
      before(s, r);
      change(s);
    };
    m.customProgramCacheKey = () => `${key} in the weather: ${name}`;
    m.needsUpdate = true;
    const gone = () => worn.delete(m);
    m.addEventListener('dispose', gone);
    worn.set(m, () => {
      m.removeEventListener('dispose', gone);
      m.onBeforeCompile = before;
      m.customProgramCacheKey = () => key;
      m.needsUpdate = true;
    });
  }
  return {
    wear,
    on: (m: T.Material) => worn.has(m),
    strip() {
      for (const off of worn.values()) off();
      worn.clear();
    },
  };
}
const isMesh = (o: T.Object3D): o is T.Mesh => o instanceof T.Mesh;
// A mesh like this one with another material, only there so that its shader can be made.
function like(o: T.Mesh, m: T.Material | T.Material[]) {
  const many = o instanceof T.InstancedMesh,
    twin = many ? new T.InstancedMesh(o.geometry, m, 1) : new T.Mesh(o.geometry, m);
  twin.scale.setScalar(0);
  twin.frustumCulled = false;
  if (many && o.instanceColor && twin instanceof T.InstancedMesh)
    twin.instanceColor = new T.InstancedBufferAttribute(new Float32Array(3), 3);
  return twin;
}
// Materials that say the same here have the same shader, so one stand-in is enough for them.
const sameShader = (m: T.Material, o: T.Mesh) =>
  [
    m.customProgramCacheKey(),
    ...[m.type, m.side, m.vertexColors, m.transparent, m.alphaTest > 0, m.blending, m.depthWrite],
    m instanceof T.MeshLambertMaterial && [!!m.map, !!m.emissiveMap, m.flatShading],
    o instanceof T.InstancedMesh && (o.instanceColor ? 'tinted' : 'many'),
    Object.keys(o.geometry.attributes).sort(),
  ].join();
const nextFrame = () => new Promise(requestAnimationFrame);
const kindOf = (m: T.Material): Kind => {
  if (m === mBuild) return 'build';
  if (m === mRoad) return 'road';
  if (m === mLeaf || m === mTree) return 'tree';
  return trustOf(m) ? 'ground' : 'thing';
};
const SOLD: T.Material[] = [mSold, mGlow, mHere],
  shine = (s: Shader) => {
    s.fragmentShader = s.fragmentShader.replace('#include <fog_fragment>', SHINE);
  };
const inWeather = (kind: Kind) => (s: Shader) => {
  Object.assign(s.uniforms, { uWet: wet, uSnow: snow, uHaze: haze, uNight: night, uCity: city });
  if (kind === 'ground') s.uniforms.uWater = s.uniforms.uW;
  s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWx;').replace(
    '#include <project_vertex>',
    `#include <project_vertex>
{vec4 p=vec4(transformed,1.);
#ifdef USE_INSTANCING
p=instanceMatrix*p;
#endif
vWx=(modelMatrix*p).xyz;}`,
  );
  s.fragmentShader = s.fragmentShader
    .replace(
      '#include <common>',
      `#include <common>\nvarying vec3 vWx;uniform float uWet,uSnow;uniform vec3 uHaze;${kind === 'ground' || kind === 'road' ? '\n#define SHINES\nuniform float uNight,uCity;' : ''}${kind === 'ground' ? 'uniform sampler2D uWater;' : ''}${NOISE}`,
    )
    .replace('#include <emissivemap_fragment>', takes(kind));
};
// Soft clouds over the plain sky. They are drawn behind everything, and end in the haze above the horizon.
function clouds() {
  const grey = { value: 0 },
    time = { value: 0 },
    m = new T.ShaderMaterial({
      uniforms: { uHaze: haze, uGrey: grey, uT: time },
      vertexShader:
        'varying vec3 vD;void main(){vD=position;gl_Position=projectionMatrix*vec4(mat3(viewMatrix)*position,1.);gl_Position.z=gl_Position.w*.99999;}',
      fragmentShader: `varying vec3 vD;uniform vec3 uHaze;uniform float uGrey,uT;${NOISE}
void main(){vec3 d=normalize(vD);float h=max(d.y,0.);vec2 p=d.xz/(h+.16)*1.15+uT*vec2(.012,.005);
float n=wn(p)*.5+wn(p*2.1+3.7)*.28+wn(p*4.3+1.3)*.15+wn(p*9.+5.)*.07,lump=smoothstep(.25,.75,n);
gl_FragColor=vec4(uHaze*mix(1.,mix(.74,1.17,lump),smoothstep(.03,.42,h)),uGrey);
#include <colorspace_fragment>
}`,
      transparent: true,
      depthWrite: false,
      side: T.DoubleSide,
    }),
    mesh = new T.Mesh(new T.SphereGeometry(1, 24, 12), m);
  mesh.frustumCulled = false;
  mesh.renderOrder = -5;
  return { mesh, grey, time };
}
// Drops or flakes in a box around the eye. Each falls by itself in the shader and comes in again on the other side of the box, so that they
// stand in the city and not on the glass. Thinner than a pixel, they get as wide as one and fainter instead.
const BOX = { rain: [46, 26, 46], flakes: [34, 20, 34] };
function falling(what: keyof typeof BOX, count: number) {
  const corner = new Float32Array(count * 12),
    chance = new Float32Array(count * 16),
    index = new Uint32Array(count * 6),
    g = new T.BufferGeometry();
  for (let i = 0; i < count; i++) {
    corner.set([-1, 0, 0, 1, 0, 0, -1, 1, 0, 1, 1, 0], i * 12);
    const own = [Math.random(), Math.random(), Math.random(), Math.random()];
    chance.set([...own, ...own, ...own, ...own], i * 16);
    index.set(
      [0, 1, 2, 2, 1, 3].map((k) => i * 4 + k),
      i * 6,
    );
  }
  g.setAttribute('position', new T.BufferAttribute(corner, 3));
  g.setAttribute('aR', new T.BufferAttribute(chance, 4));
  g.setIndex(new T.BufferAttribute(index, 1));
  const uniforms = {
    uEye: { value: new T.Vector3() },
    uSpeed: { value: new T.Vector3() },
    uT: { value: 0 },
    uMuch: { value: 0 },
    uHaze: haze,
  };
  const rain = `vec3 q=aR.xyz*B;float v=8.+3.*aR.w;q+=uT*vec3(.9,-v,.4);q=mod(q-uEye+B*.5,B)-B*.5;
 vec3 way=(vec3(.9,-v,.4)-uSpeed)*.055;way*=min(1.,2.2/max(length(way),.01));float d=length(q),w=max(.0045,d*.0008);
 vec3 side=normalize(cross(way,q)+1e-5);q+=side*position.x*w+way*(position.y-.5);
 vA=uMuch*.5*min(1.,.0045/w*2.2)*smoothstep(1.2,3.,d)*(1.-smoothstep(B.x*.3,B.x*.5,d));vP=vec2(position.x,position.y*2.-1.);`,
    flakes = `vec3 q=aR.xyz*B;float v=.9+.7*aR.w,s=aR.w*40.;q+=uT*vec3(.35,-v,.15)+vec3(sin(uT*.9+s),0.,cos(uT*.7+s*1.7))*.35;q=mod(q-uEye+B*.5,B)-B*.5;
 float d=length(q),own=.014+.016*aR.w,w=max(own,d*.0016);vec4 e=viewMatrix*vec4(q,0.);e.xy+=(position.xy*vec2(1.,2.)-vec2(0.,1.))*w;q=(vec4(e.xyz,0.)*viewMatrix).xyz;
 vA=uMuch*.9*min(1.,own/w*1.5)*smoothstep(.8,2.,d)*(1.-smoothstep(B.x*.32,B.x*.5,d));vP=vec2(position.x,position.y*2.-1.);`;
  const m = new T.ShaderMaterial({
      uniforms,
      vertexShader: `attribute vec4 aR;uniform vec3 uEye,uSpeed;uniform float uT,uMuch;varying float vA;varying vec2 vP;
void main(){const vec3 B=vec3(${BOX[what].map((n) => n.toFixed(1)).join()});${what === 'rain' ? rain : flakes}
gl_Position=projectionMatrix*viewMatrix*vec4(q+uEye,1.);}`,
      fragmentShader: `uniform vec3 uHaze;varying float vA;varying vec2 vP;
void main(){gl_FragColor=vec4(${what === 'rain' ? 'uHaze*1.15+.1,vA*(1.-vP.y*vP.y)' : 'uHaze*.5+.45,vA*(1.-smoothstep(.45,1.,length(vP)))'});
#include <colorspace_fragment>
}`,
      transparent: true,
      depthWrite: false,
      side: T.DoubleSide,
    }),
    mesh = new T.Mesh(g, m);
  mesh.frustumCulled = false;
  mesh.renderOrder = 5;
  mesh.visible = false;
  let much = 0;
  return {
    mesh,
    step(want: number, eye: T.Vector3, speed: T.Vector3, dt: number) {
      much += (want - much) * Math.min(1, dt * 2);
      mesh.visible = much > 0.01;
      if (!mesh.visible) return;
      uniforms.uMuch.value = much;
      uniforms.uT.value += dt;
      uniforms.uEye.value.copy(eye);
      uniforms.uSpeed.value.copy(speed);
    },
  };
}
const DRY = ['dry', 'estimated people']; // the sea, and people on the street
const AGAIN = 20; // frames between looks for what has come new: squares, hedges, cars
// own: what nothing lies on, the rider.
export function weather(
  scene: T.Scene,
  cam: T.Camera,
  R: Pick<T.WebGLRenderer, 'compileAsync'>,
  air: Air,
  own: T.Object3D,
) {
  const clothes = wardrobe(),
    over = clouds(),
    few = phone() ? 0.35 : 1,
    drops = calm() ? [] : [falling('rain', Math.round(4200 * few)), falling('flakes', Math.round(5200 * few))],
    dry = new Set<T.Object3D>(),
    eye = new T.Vector3(),
    speed = new T.Vector3(),
    step = new T.Vector3();
  let frame = 0,
    seen = false,
    have = 0, // 0: nothing, 1: clouds, 2: also what lies on the ground
    sewing = false,
    making = Promise.resolve(),
    here = false; // the clouds and the drops, whose shaders are made first
  const tried = new Set<string>(); // what has a shader by now
  own.traverse((o) => dry.add(o));
  // Every material that takes the weather, once, with a mesh that has it.
  const wearers = (deep: boolean) => {
    const all = new Map<T.Material, T.Mesh>();
    scene.traverse((o) => {
      if (!isMesh(o) || dry.has(o) || DRY.includes(o.name)) return;
      const list: unknown[] = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of list) {
        if (!(m instanceof T.Material) || all.has(m)) continue;
        if (SOLD.includes(m) || (deep && m instanceof T.MeshLambertMaterial && !m.transparent)) all.set(m, o);
      }
    });
    return all;
  };
  const put = (m: T.Material, as = m) => {
    if (SOLD.includes(as)) clothes.wear(m, 'sold', shine);
    else clothes.wear(m, kindOf(as), inWeather(kindOf(as)));
  };
  const dress = () => {
    for (const m of wearers(have === 2).keys()) put(m);
  };
  // New shaders take the graphics chip up to a second in all, and the ride would stand still for it. So each is made for a stand-in first,
  // beside the ride, and drawn once where nobody sees it: some of the work is only done then. The open panel asks for it, see main.ts.
  async function make() {
    const jobs: T.Mesh[] = here ? [] : [over.mesh, ...drops.map((d) => d.mesh)].map((m) => like(m, m.material));
    for (const [m, o] of wearers(true)) {
      const same = sameShader(m, o);
      if (tried.has(same) || clothes.on(m)) continue;
      tried.add(same);
      const twin = m.clone(),
        key = m.customProgramCacheKey(),
        shaped: { onBeforeCompile: (s: Shader, r: T.WebGLRenderer) => void } = m;
      twin.onBeforeCompile = shaped.onBeforeCompile;
      twin.customProgramCacheKey = () => key;
      put(twin, m);
      jobs.push(like(o, twin));
    }
    const group = new T.Group();
    if (jobs.length) await R.compileAsync(group.add(...jobs), cam, scene);
    for (const job of jobs) {
      scene.add(job);
      await nextFrame();
      await nextFrame();
      scene.remove(job);
    }
    if (!here) scene.add(over.mesh, ...drops.map((d) => d.mesh));
    here = true;
  }
  const prepare = () =>
    (making = making.then(make).catch((e: unknown) => {
      console.warn('The weather comes with a pause', e);
    }));
  async function sew(want: number) {
    sewing = true;
    await prepare();
    let n = 0;
    for (const m of wearers(want === 2).keys()) {
      if (n++ % 6 === 0) await nextFrame();
      put(m);
    }
    have = want;
    sewing = false;
  }
  // What the surfaces wear, going by the weather that is on: nothing new while the stand-ins are still at it.
  function change() {
    if (sewing) return;
    const want = air.wet + air.snow > 0 ? 2 : Math.ceil(air.grey);
    if (want > have) void sew(want);
    else if (want < have && wet.value < 0.01 && snow.value < 0.01) {
      clothes.strip();
      have = frame = 0;
      wet.value = snow.value = 0;
    } else if (have && frame++ % AGAIN === 0) dress();
  }
  function soak(dt: number) {
    const near = have === 2 ? Math.min(1, dt * 1.6) : 0;
    wet.value += (air.wet - wet.value) * near;
    snow.value += (air.snow - snow.value) * near;
    night.value = mPool.opacity;
    city.value = 0.3 + 0.7 * paved.value;
    if (scene.fog) haze.value.copy(scene.fog.color);
  }
  const move = (dt: number) => {
    soak(dt);
    over.grey.value += (here ? air.grey - over.grey.value : 0) * Math.min(1, dt * 3);
    over.mesh.visible = over.grey.value > 0.004;
    if (!calm()) over.time.value += dt;
    change();
    step.copy(cam.position).sub(eye);
    if (seen && dt > 0 && step.length() < 60) speed.lerp(step.divideScalar(dt), 0.2);
    eye.copy(cam.position);
    seen = true;
    drops.forEach((d, i) => {
      d.step(i ? air.flakes : air.rain, eye, speed, dt);
    });
  };
  return { move, prepare, ready: () => here };
}
