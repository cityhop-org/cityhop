// What the page itself puts on `window`, for the code and for the tests. `var`, since only that is also found on globalThis.
// The files index.html asks for before the code is there, by address, and when it has read which files the county has.
declare var early: Record<string, Promise<Response> | undefined> | undefined;
declare var earlyPieces: { u: string; at: number; n: number; p: Promise<Response> }[] | undefined;
declare var earlyList: Promise<void> | undefined;
// The game, for the tests and the console. Made in main.ts.
interface Window {
  ride?: object;
}
