// Works out the shape of squares beside the game, so that the picture does not wait for it. shapes.js sends the work.
// The address carries ?town=, because how homes look depends on the part of the country, see buildings/region.js.
import { paved } from './materials.js';
import { shape, buffers } from './tile-shape.js';
onmessage = ({ data: { id, o, wet, city } }) => {
  paved.value = city;
  let d = null;
  try {
    d = shape(o, wet);
  } catch (e) {
    console.error(e);
  }
  postMessage({ id, d }, [...buffers(d)]);
};
postMessage({ ready: true });
