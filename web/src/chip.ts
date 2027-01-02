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
// Takes one list of a shape off the chip. The library only does that for a whole shape, and would leave this one until the browser cleans up.
// So for a moment the shape has nothing but this. The others stay where they are: the library knows them by themselves.
export function dropList(g: T.BufferGeometry, name: string) {
  const { attributes, index } = g;
  if (!(name in attributes)) return;
  g.attributes = { [name]: attributes[name] };
  g.index = null;
  g.dispose();
  g.attributes = attributes;
  g.index = index;
  g.deleteAttribute(name);
}
