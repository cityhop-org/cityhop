// A shape is needed once, to go to the graphics chip. After that the numbers here are a second copy of it, several MB for a square. Only those
// named in keep are read or written later. When the chip loses what it has, renew() in world.ts makes the squares again.
import * as T from '../vendor/three.module.min.js';

function letGo(this: T.BufferAttribute) {
  this.array = this.array.slice(0, 0);
}
export function onlyOnChip(g: T.BufferGeometry, keep: string[] = []) {
  for (const [name, a] of Object.entries(g.attributes))
    if (a instanceof T.BufferAttribute && !keep.includes(name)) a.onUpload(letGo);
  if (!keep.includes('index')) g.index?.onUpload(letGo);
}
