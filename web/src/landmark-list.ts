// Landmarks that the map only has as a block, made by hand. One is a few hundred bytes: where it is, its shape with its sizes, its colours and
// its light. To add one, copy a line that looks like it and read docs/landmarks.md. tests/js/landmarks.test.mjs looks at all of them.
// All sizes are metres, heights count from the ground beside it. No names of companies, no logos, no pictures that are somebody's.
import type { Point } from './types.ts';
type Hex = `#${string}`;
// Heights with half a width, or a radius, from the ground up.
export type Profile = Point[];
// Four straight sides of glass that meet in a point. beam: how high its ray of light goes at night.
export interface Pyramid {
  is: 'pyramid';
  half: number; // of a side
  high: number;
  beam?: number;
}
// middle: how high the middle of the ball is. foot: a low round hall around it, its radius and height.
export interface Ball {
  is: 'ball';
  r: number;
  middle: number;
  foot?: Point;
}
// A tower of iron bars, square. Up to `legs` it stands on four legs. decks: floors, each from, to, and half its width.
export interface Lattice {
  is: 'lattice';
  sides: Profile;
  legs: number;
  decks: [low: number, high: number, half: number][];
}
// A round shaft with legs leaning on it, a pod around its top, and a needle. Each is a profile.
export interface Mast {
  is: 'mast';
  shaft: Profile;
  legs: { turns: number[]; line: Profile; wide: number }; // turns: where they stand, counterclockwise from east
  pod: Profile;
  needle: Profile;
}
// A wheel with cabins, on four legs, and a fifth that holds it from the side. first: where one cabin is, in degrees up from the way it faces.
export interface Wheel {
  is: 'wheel';
  hub: number; // its height
  rim: number; // radius
  cabins: { count: number; at: number; r: number; first: number };
  axle: number; // half its length
  feet: Point; // where a leg stands: along the axle and along the wheel, from the middle
  brace?: number; // how far away the fifth leg stands
}
export interface Landmark {
  id: string;
  name: string;
  at: [lat: number, lon: number]; // its middle, which is inside its building on the map
  open?: true; // the map has no building there, so none is taken away
  turn: number; // degrees, counterclockwise: 0 is square to north, and a wheel then runs from south to north
  shape: Pyramid | Ball | Lattice | Mast | Wheel;
  colors: [Hex, ...Hex[]]; // of its surface
  light: [Hex, ...Hex[]]; // and at night
  size: { from: 'scan'; year: number } | { from: 'map' } | { from: 'guess' };
  guess?: string; // what of its shape nobody measured
}
const VEGAS = { from: 'scan', year: 2022 } as const;
export const LANDMARKS: Landmark[] = [
  {
    id: 'luxor',
    name: 'Luxor',
    at: [36.095466, -115.175829],
    turn: 0,
    shape: { is: 'pyramid', half: 92.5, high: 106.6, beam: 620 },
    colors: ['#3a3430', '#c9c2b2'],
    light: ['#ffffff'],
    size: VEGAS,
  },
  {
    id: 'sphere',
    name: 'Sphere',
    at: [36.121255, -115.16203],
    turn: 0,
    shape: { is: 'ball', r: 76.5, middle: 34.9, foot: [85, 5] },
    colors: ['#23262e', '#9aa0a6'],
    light: ['#1b2bd6', '#7a2bd6', '#e0359c', '#ff8a3a'],
    size: VEGAS,
  },
  {
    id: 'vegas-eiffel',
    name: 'Eiffel Tower',
    at: [36.112468, -115.172096],
    turn: 45,
    shape: {
      is: 'lattice',
      sides: [
        [0, 32.5],
        [6, 29],
        [12, 25.5],
        [20, 21.5],
        [28, 18.9],
        [36, 17],
        [40, 12.9],
        [48, 11.2],
        [56, 9.6],
        [62, 8.8],
        [68, 7.5],
        [74, 6.8],
        [82, 6],
        [90, 5.3],
        [98, 4.7],
        [106, 4.2],
        [114, 3.8],
        [122, 3.5],
        [130, 3.2],
        [139, 3],
        [149, 3],
        [156, 2],
        [160, 1.4],
        [164, 0.3],
      ],
      legs: 62,
      decks: [
        [31.5, 36.5, 18.4],
        [59.5, 62.5, 10.5],
        [139.5, 145.5, 5.3],
      ],
    },
    colors: ['#6e5c4b', '#4c4038'],
    light: ['#ffb765', '#fff4dc'],
    size: VEGAS,
  },
  {
    id: 'strat',
    name: 'The Strat',
    at: [36.147408, -115.155509],
    turn: 0,
    shape: {
      is: 'mast',
      shaft: [
        [0, 6.5],
        [160, 5.6],
        [225, 5.6],
        [243, 9.5],
      ],
      legs: {
        turns: [55, 178, 300],
        line: [
          [0, 22],
          [60, 18],
          [80, 16],
          [100, 14],
          [120, 12.6],
          [145, 11],
          [175, 9],
          [210, 7.6],
          [243, 9.5],
        ],
        wide: 5,
      },
      pod: [
        [243, 9.5],
        [252, 21],
        [256, 27],
        [260, 27],
        [263, 25],
        [267, 21.5],
        [272, 20.5],
        [273, 12],
        [279, 10.4],
        [281, 8.5],
        [288, 7.2],
        [290, 2.2],
      ],
      needle: [
        [290, 2],
        [320, 1.7],
        [350, 0.5],
      ],
    },
    colors: ['#d9d3c8', '#8f8a84', '#39424c'],
    light: ['#ff4fb0', '#7d6bff', '#45c8ff'],
    size: VEGAS,
    guess: 'How thick it is between 160 and 250 m',
  },
  {
    id: 'high-roller',
    name: 'High Roller',
    at: [36.117682, -115.16815],
    open: true,
    turn: 0,
    shape: {
      is: 'wheel',
      hub: 89.2,
      rim: 72,
      cabins: { count: 28, at: 78.4, r: 3.4, first: 12.67 },
      axle: 18.5,
      feet: [4.5, 25],
      brace: 86,
    },
    colors: ['#e6e7e8', '#5b6a78'],
    light: ['#ff3d9a', '#7d5bff', '#2fb9ff', '#31e0b0'],
    size: VEGAS,
  },
];
