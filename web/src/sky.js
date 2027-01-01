// Time of day: sun position, sky and fog colour, lit windows, headlight.
import * as T from '../vendor/three.module.min.js';
import { setNight } from './materials.js';
import { VIEW, reach } from './world.js';
const C = (c) => new T.Color(c),
  lerp = (a, b, k) => a.clone().lerp(b, k),
  day = C('#b9d3e6'),
  dusk = C('#e9a06f'),
  dark = C('#0d1626');
export function sky(scene) {
  const hemi = new T.HemisphereLight('#dcecff', '#6d6a52', 1.9),
    sun = new T.DirectionalLight('#fff1d6', 2.2),
    lamp = new T.SpotLight('#ffe9c4', 0, 70, 0.5, 0.6, 1.2);
  scene.background = day.clone();
  scene.fog = new T.Fog('#b9d3e6', 350, VIEW);
  scene.add(hemi, sun, lamp, lamp.target);
  return {
    setTime(h) {
      // simple sun: up at 6, highest at 12, down at 18
      const e = Math.sin(((h - 6) / 12) * Math.PI),
        up = Math.min(1, Math.max(0, (e + 0.12) / 0.4)),
        low = Math.max(0, 1 - Math.abs(e) / 0.28);
      sun.position.set(Math.cos(((h - 6) / 12) * Math.PI), Math.max(0.08, e), 0.35);
      sun.intensity = 2.2 * up;
      sun.color.copy(lerp(C('#fff1d6'), C('#ff9a55'), low));
      hemi.intensity = 0.35 + 1.55 * up;
      const c = lerp(lerp(dark, day, up), dusk, low * 0.65);
      scene.background.copy(c);
      scene.fog.color.copy(c);
      setNight(1 - up);
      lamp.intensity = (1 - up) * 260;
    },
    follow(me) {
      const far = reach(me.z);
      scene.fog.far = VIEW + far * 0.95;
      scene.fog.near = 350 + far * 0.6;
      const h = (me.h ?? 300) + me.z;
      lamp.position.set(me.x, h + 1.6, -me.y);
      lamp.target.position.set(me.x + Math.sin(me.a) * 20, h - 0.5 - me.z * 0.3, -(me.y + Math.cos(me.a) * 20));
    },
  };
}
