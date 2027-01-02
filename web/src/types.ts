// The few things every part of the game shares. Only types: nothing of this reaches the browser. What is in the map files is in formats.ts.
import type * as T from '../vendor/three.module.min.js';
import type { Trees } from './buildings/trees.ts';
import type { Built } from './tile-shape.ts';
import type { Planted } from './planting.ts';
import type { Piece } from './lit-flats.ts';
import type { Walkways } from './sidewalks.ts';
import type { Building, Looks, FlatRecord, Sale, SaleRecord, TaxRecord } from './formats.ts';

export type Point = [x: number, y: number];
export type Vec3 = [number, number, number];
// A place to start from: metres from the town's origin, and the way to look.
export type Spot = [x: number, y: number, heading?: number];
// The height of the ground at a spot.
export type Ground = (x: number, y: number) => number;
export interface Rect {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

// One straight piece of a road: where it starts, its step to the end, that length squared, and its width. In metres.
export interface Segment {
  x: number;
  y: number;
  dx: number;
  dy: number;
  l2: number;
  w: number;
  walk?: number; // metres beyond its edge that a sidewalk takes, where we draw one
}
// The middle of a marked bay in a car park, the way it looks, away from the aisle, and whether it ends its row.
export type Stall = [x: number, y: number, ox: number, oy: number, end: boolean];
// What a building may know about its square while it is planned. See plans() in tile-shape.ts.
export interface Site {
  photo?: boolean;
  entries: Building[];
  walls?: string;
  roofs?: unknown[];
  levels?: Map<number, number>; // the floors of a building, where they are known
  outlines: (Point[] | null)[];
  streets: Segment[];
  lanes: Segment[];
  aisles: Segment[];
  drives: [path: Point[], width: number][];
  lawns: [from: Point, to: Point, width: number][];
  stalls?: Stall[]; // written by places/lots.ts
  looks?: Map<number, { colour?: number; glass: boolean; hotel: boolean }>; // what the map says of a building, by its place
  ground: Ground;
  solid: (x: number, y: number, me?: number) => boolean;
  blocked: (a: Point, b: Point, me?: number) => boolean;
}

// The person who rides. h is the ground below, null while it is not known. z is above the ground, floor the roof they stand on.
export interface Rider {
  x: number;
  y: number;
  a: number;
  v: number;
  h: number | null;
  dist: number;
  z: number;
  vz: number;
  floor: number;
  held: boolean;
}

// A building as a box with its outline, to tell what stands in the way.
export interface Hull extends Rect {
  P: Point[];
  z: number;
  top: number;
}
// A building that stops a rider, see walls.ts: its outline in metres from the town's origin, and its top above the sea.
export interface Solid {
  P: Point[];
  top: number;
  low?: number; // where it begins, for what stands above the street
}
export interface Wall extends Solid {
  box: [x0: number, y0: number, x1: number, y1: number];
}
// A label in the 3D view, on a home or a building.
export interface Pin {
  d: { kind: string; text: string; x?: number; y?: number };
  price: string;
  more: string;
  z?: number;
  colour?: string;
  ink?: string;
  outline?: Point[]; // of its building, for the card
  flat?: Piece; // the one it points at
}
// Someone in the city, as far as pins and cards need to know. a: the way they look.
export interface Looker {
  x: number;
  y: number;
  a?: number;
  z?: number;
  h?: number | null;
}
// A label on the small map, see map-labels.ts. side: of its dot, kept while you ride.
export interface Label {
  kind: string;
  x: number;
  y: number;
  text: string;
  full: string;
  sale?: SaleRecord;
  side?: Point;
}
// A building in New York with flats sold, from sold.ts.
export interface SoldBuilding {
  n: number; // its place in the list of its square
  levels: number; // how many floors it has
  q: Hull;
  records: SaleRecord[];
  worth: (s: FlatRecord) => string;
  floors: Map<number, FlatRecord[]>;
  pieces: Piece[]; // what lights up, once flat-mesh.ts is there
  label?: Label | null;
  labelled?: number; // the version of the filters it was made for
  seen?: {
    version: number;
    pieces: { piece: Piece; flats: FlatRecord[] }[];
    count: number;
    middle: number;
    month: string;
    pins: Map<string, Pin>;
  };
}
// A building elsewhere with homes sold, from sold-homes.ts.
export interface SoldHome {
  P: Point[];
  top: number;
  q: Hull | null;
  sales: Sale[];
  version?: number;
  pin?: Pin | null;
  seen?: Sale[];
  at?: Point;
}
// A building as homes.ts sees it when someone clicks. home is its place in a row of townhouses.
interface Picked<Square> extends Rect {
  t: Square;
  n: number;
  home: number;
  P: Point[];
  id: string;
  kind: number;
  year: number;
  type: string;
  lo: number;
  top: number;
  at: Point;
  seen: boolean; // false for one that stands inside another
  tax?: TaxRecord;
  sales?: Sale[];
  flats?: FlatRecord[];
  flat?: Piece; // the one that was clicked
}
// Something with a name or a price on it, in metres from the town's origin.
export interface Place {
  x: number;
  y: number;
  z: number;
  name: string;
  cat?: string;
  type?: string;
  address?: string;
  listed?: boolean;
  label?: Label;
  w?: number; // how wide its name is on the screen, in pixels
}
// One building in the far mesh of its square, see buildings/detail.ts.
export interface Item {
  n: number;
  x: number;
  y: number;
  reach: number;
  start: number;
  count: number;
  mesh: T.Mesh | null;
  gone?: boolean; // drawn in parts instead, see parts.ts
  keep?: T.TypedArray;
}
// A landmark of landmark-list.ts: what X-ray says of it.
export interface ByHand {
  name: string;
  size: { from: 'scan'; year: number } | { from: 'map' | 'guess' };
  guess?: string;
}
// The buildings of a square that are drawn in parts, see parts.ts.
export interface InParts {
  mesh: T.Mesh;
  of: Map<number, { walls: Wall[]; count: number; guessed: boolean; made?: ByHand }>; // by their place in the list
  also: Set<number>; // buildings that are in one of them
  guess: Point[]; // which corners of the mesh are a guess: from, to
  sized: [from: number, to: number, measured: boolean][]; // and which are of a landmark made by hand
  alone: Wall[]; // what is no building, such as the tower of a bridge
  things: { walls: Wall[]; made: ByHand }[]; // and which landmark of it is made by hand
}
// A square that is loaded or on its way. Until build() in tile-mesh.ts has run, only the first three are there.
export interface Tile {
  i: number;
  j: number;
  near?: boolean;
  g?: T.Group;
  H?: Float32Array;
  sea?: boolean;
  jets?: number[]; // the jets of fountains in it, x and y in turn, see fountains.ts
  wet?: Uint8Array; // where water is, 32 x 32 spots, see horizon.ts
  far?: T.Mesh | null;
  items?: Item[];
  close?: number;
  design?: (n: number) => Built | null;
  outlines?: (Point[] | null)[];
  moved?: Map<number, Point[]>; // the walls of those that are not drawn on their outline
  entries?: Building[];
  looks?: Looks[]; // what the map says about the looks of some of them
  doors?: Point[];
  taxed?: TaxRecord[];
  years?: number[];
  cells?: number[]; // where its trees stand, as in the file
  walls?: string; // what each is made of by the records, one digit each
  walks?: Point[][];
  lines?: [path: Point[], wide: boolean][];
  plan?: Path2D[]; // those lines on the small map, wide ones first
  roads?: [name: string, path: Point[]][];
  walkways?: Walkways; // which of its streets have a sidewalk, as far as the map says
  trees?: Trees;
  flown?: string; // the year of the laser scan that its measured trees are from
  planted?: Planted; // what garden.ts draws close by
  places?: Place[];
  gates?: { group: T.Group; leaves: [leaf: T.Group, side: number][] }[];
  tint?: T.Mesh; // the overlay of quality.ts
  sharp?: boolean | 'in'; // true: asked for, 'in': on the ground
  used?: string; // its sources, see square.ts
  stale?: boolean | 'coming'; // has to be built again, or that is under way
  parts?: InParts;
  unbury?: () => void; // gives back the street on the water below a bridge, see deck.ts
  signs?: T.Mesh | null; // on its buildings, four corners each
  rehang?: () => void; // gives back the signs that had no wall behind them any more, see parts-signs.ts
  hulls?: (Hull | null)[];
  solids?: Map<string, Wall[]>; // in a grid, by cell
  sold?: SoldBuilding[];
  homes?: SoldHome[];
  soldMesh?: T.Mesh;
  again?: (() => T.Mesh | undefined) | null;
  picks?: Picked<Tile>[] | null;
}
export type Home = Picked<Tile>;
