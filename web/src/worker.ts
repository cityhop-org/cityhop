// Works out the shape of squares beside the game, so that the picture does not wait for it. shapes.ts sends the work.
// The address carries ?town=, because how homes look depends on the part of the country, see buildings/region.ts.
import { paved } from './materials.ts';
import { shape, buffers } from './tile-shape.ts';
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
