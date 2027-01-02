// What a flood zone and a class of wildfire are called, what they mean in the words of FEMA and the Forest Service, and how they look. The
// patterns say as much as the colours, so that nobody has to tell blue from orange. Used by the card, the map and its legend.
// The same order as KINDS in pipeline/us_flood.py.
export const FLOOD = ['coast', 'high', 'floodway', 'moderate', 'levee', 'unknown', 'water', 'unmapped'] as const;
export type Flood = (typeof FLOOD)[number];
// minimal: on the map, and in none of its shapes. elsewhere: nobody can say, for the digital map only has some towns of this county.
export type FloodHere = Flood | 'minimal' | 'elsewhere';
// 0: the Forest Service's map says nothing or almost nothing there. Then low, medium, high, very high.
export const FIRE = ['low', 'low', 'medium', 'high', 'very high'] as const;
const YEARLY = 'a flood that has a 1% chance of happening in any year';
export const MEANS: Record<FloodHere, [line: string, more: string]> = {
  coast: ['high risk', `FEMA expects ${YEARLY} to reach this area, with waves from the sea.`],
  high: ['high risk', `FEMA expects ${YEARLY} to reach this area.`],
  floodway: [
    'high risk',
    `FEMA expects ${YEARLY} to reach this area. It is part of the floodway, which has to stay open for the water.`,
  ],
  moderate: [
    'moderate risk',
    'Outside the high-risk area. FEMA maps a flood with a 0.2% chance in any year here, or shallow water in a 1% flood.',
  ],
  levee: [
    'behind a levee',
    'FEMA maps a lower risk here because of a levee. Levees can fail, or water can go over them.',
  ],
  unknown: ['risk not known', 'FEMA has not worked out the risk here. Its map says that flooding is possible.'],
  water: ['open water', 'The map shows open water here.'],
  unmapped: ['not mapped', 'FEMA\u2019s digital map leaves this area out. That says nothing about the risk.'],
  elsewhere: [
    'not mapped here',
    'FEMA\u2019s digital map only has some towns of this county, and not this spot. That says nothing about the risk: ask the town for its paper map.',
  ],
  minimal: [
    'minimal hazard',
    'Outside the areas that FEMA maps as high or moderate risk. That is not the same as no risk.',
  ],
};
export const isHigh = (k: FloodHere) => k === 'high' || k === 'coast' || k === 'floodway';
// How a class compares with the rest of the country: see https://wildfirerisk.org/about/methods/.
export const COMPARED: readonly string[] = [
  'The map shows none or almost none here. That is not the same as no risk: embers fly far, and houses can set each other on fire.',
  'Lower than at least 60% of the country.',
  'Between the 40th and the 70th percentile of the country.',
  'Between the 70th and the 90th percentile of the country.',
  'Among the highest 10% of the country.',
];
export type Pattern = 'bars' | 'blots' | 'waves' | 'lines' | 'dots' | 'grid' | 'cross';
export interface Look {
  name: string;
  short: string; // on the small map, where a layer has one line
  ink: string;
  fill: number; // how strong the colour under the pattern is
  pattern: Pattern;
}
// Light to dark goes with the risk, in both. Nothing is filled: solid blue on a street looks like water, and nobody is to be frightened. What is not known is grey, with crosses: never empty.
export const FLOOD_LOOK: Record<Exclude<FloodHere, 'minimal' | 'water'>, Look> = {
  coast: { name: 'High, with waves', short: 'high, waves', ink: '#08306b', fill: 0.5, pattern: 'waves' },
  high: { name: 'High', short: 'high', ink: '#08519c', fill: 0.3, pattern: 'bars' },
  floodway: { name: 'High', short: 'high', ink: '#08519c', fill: 0.3, pattern: 'bars' },
  moderate: { name: 'Moderate', short: 'moderate', ink: '#6baed6', fill: 0.25, pattern: 'lines' },
  levee: { name: 'Behind a levee', short: 'levee', ink: '#6baed6', fill: 0.1, pattern: 'grid' },
  unknown: { name: 'Not known or not mapped', short: 'not known', ink: '#8a8f98', fill: 0.12, pattern: 'cross' },
  unmapped: { name: 'Not known or not mapped', short: 'not known', ink: '#8a8f98', fill: 0.12, pattern: 'cross' },
  elsewhere: { name: 'Not known or not mapped', short: 'not known', ink: '#8a8f98', fill: 0.12, pattern: 'cross' },
};
export const FIRE_LOOK: (Look | null)[] = [
  null,
  null,
  { name: 'Medium', short: 'medium', ink: '#fdae61', fill: 0.16, pattern: 'dots' },
  { name: 'High', short: 'high', ink: '#e8590c', fill: 0.3, pattern: 'grid' },
  { name: 'Very high', short: 'very high', ink: '#8b0000', fill: 0.35, pattern: 'blots' },
];
export const NO_FIRE: Look = { name: 'Not known', short: 'not known', ink: '#8a8f98', fill: 0.12, pattern: 'cross' };
