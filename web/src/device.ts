// What this device can do, which says how far one sees. Never its name: those change, and say nothing about the next one.
// A page on a small screen that is only touched gets a few hundred MB of memory before the system closes it, whatever else the phone has. And
// some browsers say how much memory there is, in GB.
import { isNumber } from './read.ts';

export function isLight(memory: unknown, touched: boolean, screen: number) {
  const few = (gb: number) => isNumber(memory) && memory <= gb;
  return few(2) || (touched && (screen < 600 || few(4)));
}
const touched = 'matchMedia' in globalThis && matchMedia('(pointer: coarse) and (hover: none)').matches,
  smallest = 'screen' in globalThis ? Math.min(screen.width, screen.height) : Infinity,
  memory: unknown = 'navigator' in globalThis && 'deviceMemory' in navigator ? navigator.deviceMemory : null;
// Fewer squares, and the haze begins closer by, so that nobody sees them end.
export const light = isLight(memory, touched, smallest);
