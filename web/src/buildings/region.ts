// What homes usually look like in each part of the country, as chances. Not what a certain house looks like: that needs photos.
// brick, stucco: share of homes with those walls, the rest have boards. hip: roofs that slope on all sides. pitch: lowest and
// range of the slope. shutters: share with them. tile: clay tile roofs, used where no aerial photo gives the colour. dry: a desert, with gravel for
// lawns, palms, and walls of blocks between the yards. casino: its hotels light their edges at night.
import type { Color } from '../../vendor/three.module.min.js';
import type * as desert from './desert.ts';
import { county } from '../town.ts';
export interface Area {
  states: string[];
  brick: number;
  stucco: number;
  hip: number;
  pitch: [lowest: number, range: number];
  shutters: number;
  tile: number;
  dry?: boolean;
  casino?: boolean;
}
const AREAS: Record<string, Area> = {
  southwest: {
    states: ['04', '06', '32', '35'],
    brick: 0.03,
    stucco: 0.85,
    hip: 0.5,
    pitch: [0.27, 0.14],
    shutters: 0.07,
    tile: 0.4,
  },
  florida: { states: ['12'], brick: 0.06, stucco: 0.76, hip: 0.7, pitch: [0.33, 0.15], shutters: 0.2, tile: 0.3 },
  hawaii: { states: ['15'], brick: 0.01, stucco: 0.25, hip: 0.65, pitch: [0.3, 0.18], shutters: 0.03, tile: 0 },
  texas: { states: ['48', '40'], brick: 0.72, stucco: 0.08, hip: 0.55, pitch: [0.42, 0.2], shutters: 0.25, tile: 0.02 },
  northwest: {
    states: ['41', '53', '16', '30', '02'],
    brick: 0.06,
    stucco: 0.06,
    hip: 0.28,
    pitch: [0.4, 0.2],
    shutters: 0.12,
    tile: 0,
  },
  mountain: {
    states: ['08', '49', '56'],
    brick: 0.38,
    stucco: 0.24,
    hip: 0.3,
    pitch: [0.4, 0.18],
    shutters: 0.18,
    tile: 0.02,
  },
  midwest: {
    states: ['17', '18', '19', '20', '26', '27', '29', '31', '38', '39', '46', '55'],
    brick: 0.38,
    stucco: 0.04,
    hip: 0.36,
    pitch: [0.45, 0.22],
    shutters: 0.35,
    tile: 0,
  },
  northeast: {
    states: ['09', '10', '23', '24', '25', '33', '34', '36', '42', '44', '50'],
    brick: 0.24,
    stucco: 0.04,
    hip: 0.25,
    pitch: [0.52, 0.26],
    shutters: 0.5,
    tile: 0,
  },
};
// Where it hardly ever rains. Counties and not states, since most of California and Arizona's north are something else. Riverside and San
// Bernardino in California are left out: most of their people live on the wet side of the mountains.
const DRY = new Set(
    '32003 32023 04012 04013 04015 04019 04021 04023 04027 06025 35013 35017 35023 35029 48141 48377 48389'.split(' '),
  ),
  CASINO = new Set(['32003', '32031', '34001', '28047']);
const DESERT: Area = {
  states: [],
  brick: 0.02,
  stucco: 0.96,
  hip: 0.62,
  pitch: [0.24, 0.1],
  shutters: 0.03,
  tile: 0.7,
  dry: true,
};
export const isDry = (code: string | null | undefined) => DRY.has(code ?? '');
const ofState = (code: string | null): Area | null =>
  Object.values(AREAS).find((a) => a.states.includes((code ?? '').slice(0, 2))) ?? null; // null: the South, which the first town was made for
export const regionOf = (code: string | null): Area | null => {
  const a = isDry(code) ? DESERT : ofState(code);
  return a && CASINO.has(code ?? '') ? { ...a, casino: true } : a;
};
const first = regionOf(county);
export const isCasino = (code: string | null = county) => CASINO.has(code ?? '');
// The part of the country the square that is being shaped is in. Over a state line it can be another one than where the page was opened.
export let here = first;
export const shapeIn = (code?: string) => {
  here = code ? regionOf(code) : first;
};
// The number house.ts reads its walls from: brick below .62, boards around .7, stucco above .88.
export function wallsFrom(a: Area, v: number) {
  if (v < a.brick) return (v / a.brick) * 0.6;
  return v < a.brick + a.stucco ? 0.95 : 0.7;
}
export const SANDY = ['#b0775a', '#b98d6d', '#a07460', '#bd9c7c', '#93715f', '#a98f7b']; // the tiles of newer desert homes
export const TILES = ['#a8583a', '#b46a48', '#9c5236', '#b9825f', '#8f6a55'];
// Clay tile is redder than any shingle. Such roofs keep their colour, others are greyed.
export const isTile = (c: Color) => c.r > c.b * 1.7 && c.r > c.g * 1.25;

// What only deserts and casino cities need, loaded when a square of one is near. Both the page and the worker wait for it before they shape such
// a square, see need().
export const extra: { desert: typeof desert | null } = { desert: null };
// covered: whether it has a street with a roof over it, which is drawn by the same file.
export async function need(code: string | null = county, covered = false) {
  if (!extra.desert && (covered || isDry(code) || isCasino(code))) extra.desert = await import('./desert.ts');
}
