// What the higher graphics settings add, in numbers. Normal has none of it.
export interface Look {
  pixels: number; // at most so many for each point of the screen. Normal has 1.75
  over: number; // times as many as the screen has
  shadows: number; // dots along one side of each shadow map, 0 for none
  reach: readonly number[]; // metres from the middle to the side of each shadow map, the closest first
  corners: 0 | 1 | 2; // darker corners: none, fine, finer
  mirror: number; // dots along one side of what glass and water reflect, 0 for none
  sky: boolean;
  detail: boolean; // materials close by
  glow: boolean; // around lights at night
  extra: boolean; // all of extra/: softer shadows, light that bounces, what is really there in glass, depth, haze
  farther: number; // metres of view more than Normal
}
export const LOOKS = {
  high: {
    pixels: 2,
    over: 1,
    shadows: 2048,
    reach: [26, 110, 480],
    corners: 1,
    mirror: 256,
    sky: true,
    detail: true,
    glow: true,
    extra: false,
    farther: 0,
  },
  ultra: {
    pixels: 2,
    over: 1,
    shadows: 4096,
    reach: [22, 80, 300, 1200],
    corners: 2,
    mirror: 512,
    sky: true,
    detail: true,
    glow: true,
    extra: false,
    farther: 900,
  },
  max: {
    pixels: 2,
    over: 1,
    shadows: 4096,
    reach: [22, 80, 300, 1200],
    corners: 2,
    mirror: 512,
    sky: true,
    detail: true,
    glow: true,
    extra: true,
    farther: 900,
  },
} satisfies Record<string, Look>;
