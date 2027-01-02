// How many windows a wall has beside each other. The walls are drawn with these, and a flat that sold lights up whole ones (flat-walls.ts).

const NARROW = 2; // metres: an office wall too short for windows
// On an office wall, which is also what a plain building gets. 0 when it is too short for windows.
export const officeBays = (l: number) => (l < NARROW ? 0 : Math.max(1, Math.round(l / 3.6)));
// On a wall with a window every `room` metres, such as of a hotel.
export const roomBays = (l: number, room: number) => Math.max(0, Math.floor((l - 0.8) / room));
export const HOTEL = 3.9; // metres per window
// The same for a block of flats H metres high.
export const flatRoom = (H: number) => (H > 24 ? 4.4 : 3.3);
