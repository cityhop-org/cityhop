// Time of day and weather, as far as the sky and the light go: sun position, sky and fog colour, lit windows, headlight. Wet streets, snow and
// what falls are in weather.ts, which comes when someone picks it.
import * as T from '../vendor/three.module.min.js';
import { setNight } from './materials.ts';
import { HAZE, VIEW, reach } from './world.ts';
import { more } from './more.ts';
import type { Weather } from './config.ts';
import type { Rider } from './types.ts';
const C = (c: string) => new T.Color(c),
  lerp = (a: T.Color, b: T.Color, k: number) => a.clone().lerp(b, k),
  day = C('#b9d3e6'),
  dusk = C('#e9a06f'),
  dark = C('#0d1626'),
  murk = C('#1b202a'); // clouds at night, lit from below by the city
// What each weather does. colour: of its sky by day, and grey: how much of the clear sky that takes the place of. sun and sky: how much light is
// left of each. near and far: where the haze starts and ends. lit: windows with a light on by day.
const AIR = {
  clear: { colour: '#b9d3e6', grey: 0, sun: 1, sky: 1, near: 1, far: 1, lit: 0, wet: 0, snow: 0, rain: 0, flakes: 0 },
  cloudy: {
    ...{ colour: '#b4bec7', grey: 0.9, sun: 0.28, sky: 1.02, near: 0.7, far: 0.95, lit: 0.06 },
    ...{ wet: 0, snow: 0, rain: 0, flakes: 0 },
  },
  rain: {
    ...{ colour: '#929ca5', grey: 1, sun: 0.1, sky: 0.86, near: 0.12, far: 0.72, lit: 0.3 },
    ...{ wet: 1, snow: 0, rain: 1, flakes: 0 },
  },
  snow: {
    ...{ colour: '#cdd4da', grey: 1, sun: 0.16, sky: 1.25, near: 0.05, far: 0.6, lit: 0.18 },
    ...{ wet: 0.35, snow: 1, rain: 0, flakes: 1 },
  },
  fog: {
    ...{ colour: '#c2c8cc', grey: 1, sun: 0.08, sky: 0.96, near: 0, far: 0.24, lit: 0.3 },
    ...{ wet: 0, snow: 0, rain: 0, flakes: 0 },
  },
} satisfies Record<Weather, Record<string, number | string>>;
// What is on the screen. sun: the hour the sun of the game stands at, see there.ts.
export interface Shown {
  hour: number;
  sun: number;
  weather: Weather;
}
const PARTS = ['grey', 'sun', 'sky', 'near', 'far', 'lit', 'wet', 'snow', 'rain', 'flakes'] as const;
// As it is at this moment, which is between two kinds while one turns into the other.
export type Air = Record<(typeof PARTS)[number], number>;
const TURN = 1.2; // seconds from one weather to the next
export function sky(scene: T.Scene) {
  const hemi = new T.HemisphereLight('#dcecff', '#6d6a52', 1.9),
    sun = new T.DirectionalLight('#fff1d6', 2.2),
    lamp = new T.SpotLight('#ffe9c4', 0, 70, 0.5, 0.6, 1.2),
    back = day.clone(),
    fog = new T.Fog('#b9d3e6', HAZE, VIEW),
    air: Air = { ...AIR.clear },
    cloud = C(AIR.clear.colour),
    now = { up: 1, low: 0 }; // how high the sun is, and how close to the horizon, from 0 to 1
  let hour = 13,
    from: Air = { ...air },
    was = cloud.clone(),
    to: Weather = 'clear',
    turned = 1; // how far it has come from one to the next
  scene.background = back;
  scene.fog = fog;
  scene.add(hemi, sun, lamp, lamp.target);
  const setTime = (h: number) => {
    hour = h;
    // simple sun: up at 6, highest at 12, down at 18
    const e = Math.sin(((h - 6) / 12) * Math.PI),
      up = Math.min(1, Math.max(0, (e + 0.12) / 0.4)),
      low = Math.max(0, 1 - Math.abs(e) / 0.28);
    Object.assign(now, { up, low });
    sun.position.set(Math.cos(((h - 6) / 12) * Math.PI), Math.max(0.08, e), 0.35);
    sun.intensity = 2.2 * up * air.sun;
    sun.color.copy(lerp(C('#fff1d6'), C('#ff9a55'), low));
    hemi.intensity = (0.35 + 1.55 * up) * air.sky;
    const open = lerp(lerp(dark, day, up), dusk, low * 0.65),
      shut = lerp(lerp(murk, cloud, up), dusk, low * 0.07),
      c = lerp(open, shut, air.grey);
    back.copy(c);
    fog.color.copy(c);
    setNight(1 - up, Math.max(1 - up, air.lit));
    lamp.intensity = (1 - up) * 260;
  };
  const turn = (k: number) => {
    turned = Math.min(1, k);
    const s = turned * turned * (3 - 2 * turned);
    for (const p of PARTS) air[p] = turned === 1 ? AIR[to][p] : from[p] + (AIR[to][p] - from[p]) * s;
    cloud.lerpColors(was, C(AIR[to].colour), s);
    setTime(hour);
  };
  return {
    air,
    now,
    sun,
    setTime,
    // atOnce: before the first picture there is nothing to turn from.
    setWeather(w: Weather, atOnce: boolean) {
      if (w === to) return;
      to = w;
      from = { ...air };
      was = cloud.clone();
      turn(atOnce ? 1 : 0);
    },
    follow(me: Rider, dt: number) {
      if (turned < 1) turn(turned + dt / TURN);
      const far = reach(me.z);
      fog.far = (VIEW + more.view + far * 0.95) * air.far;
      fog.near = (HAZE + more.view * 0.5 + far * 0.6) * air.near;
      const h = (me.h ?? 300) + me.z;
      lamp.position.set(me.x, h + 1.6, -me.y);
      lamp.target.position.set(me.x + Math.sin(me.a) * 20, h - 0.5 - me.z * 0.3, -(me.y + Math.cos(me.a) * 20));
    },
  };
}
