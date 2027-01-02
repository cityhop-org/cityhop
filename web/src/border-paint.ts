// How a border looks: solid for a county, a long and a short dash for a school district, dashed for a city,
// dotted for a zip code, and a colour for each. First on the ground, then the
// curtain over it, which only shows close by. Dashes grow with the distance, so that from the air they are still dashes.
import * as T from '../vendor/three.module.min.js';
import { KINDS } from './areas.ts';
import { COLOURS } from './border-looks.ts';
const HALF = '0.30', // metres from the middle of the line to its side
  PIXELS = '1.90', // but never less than this on the screen
  HIGH = '3.2', // metres, the curtain
  CLOSE = '130.'; // metres, from where on it shows
// What both shaders begin with. vUnit: half of how wide the line is here.
const shared = `
uniform float pixel; uniform vec3 colours[${KINDS.length}];
varying float vSide, vAlong, vFar, vUnit; flat varying int vKind;
`;
const vertex = (moved: string) => `
attribute vec2 way; attribute float side, along, kind;
${shared}
void main() {
  vec3 p = position;
  vSide = side; vAlong = along; vKind = int(kind + .5);
  vFar = distance(p, cameraPosition);
  vUnit = max(${HALF}, pixel * vFar * ${PIXELS});
  ${moved}
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.);
}`;
// part: how far a spot is from the ink of its line, below zero inside it.
const fragment = (body: string) => `
${shared}
uniform vec2 haze;
float part(float across) {
  if (vKind == ${KINDS.indexOf('counties')}) return across - 1.;
  bool zone = vKind >= ${KINDS.indexOf('uppers')} && vKind <= ${KINDS.indexOf('firsts')};
  float grow = exp2(ceil(log2(vUnit / ${HALF}) - .01)) * ${HALF},
    period = (vKind == ${KINDS.indexOf('cities')} ? 15. : vKind == ${KINDS.indexOf('zips')} ? 6. : zone ? 7. : 22.) * grow,
    full = period / vUnit,
    q = abs(fract(vAlong / period) - .5) * full;
  if (vKind == ${KINDS.indexOf('zips')}) return length(vec2(q, across)) - 1.25;
  if (zone) return max(q - full * .22, across - .8);
  if (vKind == ${KINDS.indexOf('cities')}) return max(q - full * .3, across - 1.);
  return max(min(q - full * .27, full * .43 - q), across - 1.); // a dash, a short one, a dash
}
void main() {
  ${body}
  gl_FragColor.a *= 1. - smoothstep(haze.x, haze.y, vFar);
  if (gl_FragColor.a < .01) discard;
  #include <colorspace_fragment>
}`;
export function paints() {
  const uniforms = {
      pixel: { value: 0.001 },
      haze: { value: new T.Vector2(350, 1150) },
      colours: { value: KINDS.map((k) => new T.Color(COLOURS[k])) },
    },
    material = (moved: string, body: string) =>
      new T.ShaderMaterial({
        uniforms,
        vertexShader: vertex(moved),
        fragmentShader: fragment(body),
        transparent: true,
        depthWrite: false,
        side: T.DoubleSide,
      });
  return {
    materials: [
      // A dark rim lets it show on light concrete as well as on dark asphalt. It is lifted towards the eye, the farther the more, or the
      // ground would flicker through.
      material(
        `p.xz += way * side * vUnit * 1.9;
  p.y += .3;
  p += normalize(cameraPosition - p) * vFar * .004;`,
        `float d = part(abs(vSide) * 1.9), soft = fwidth(vSide) * 1.9, ink = 1. - smoothstep(-soft, soft, d);
  gl_FragColor = vec4(mix(vec3(.01, .05, .04), colours[vKind], ink), max(ink * .95, .38 * (1. - smoothstep(.2, .7, d))));`,
      ),
      material(
        `p.y += .2 + (side * .5 + .5) * ${HIGH};`,
        `float up = vSide * .5 + .5, ink = 1. - smoothstep(0., .6, part(0.));
  gl_FragColor = vec4(colours[vKind], .34 * pow(1. - up, 1.6) * mix(.3, 1., ink));
  gl_FragColor.a *= (1. - smoothstep(35., ${CLOSE}, vFar)) * smoothstep(1., 5., vFar);`,
      ),
    ],
    pixel: () => uniforms.pixel.value,
    // How large a pixel is a metre away, and where the haze begins.
    fit(cam: T.PerspectiveCamera, fog: T.Scene['fog']) {
      uniforms.pixel.value = (2 * Math.tan((cam.fov * Math.PI) / 360)) / innerHeight;
      if (fog instanceof T.Fog) uniforms.haze.value.set(fog.near, fog.far * 1.05);
    },
  };
}
