// Works out the shape of squares beside the game, so that the picture does not wait for it. shapes.ts sends the work.
// The address carries ?town=, because how homes look depends on the part of the country, see buildings/region.ts.
import { need } from './buildings/region.ts';
import { paved } from './materials.ts';
import { shape, buffers } from './tile-shape.ts';
import type { Answer, Question } from './shapes.ts';
import type { Shape } from './tile-shape.ts';
// The types here are those of a page. This form of postMessage is the one that a page and a worker share.
const say = (answer: Answer, transfer: ArrayBuffer[] = []) => {
  postMessage(answer, { transfer });
};
const answer = async ({ id, o, wet, city }: Question) => {
  let d: Shape | null = null;
  try {
    await need(o.county, !!o.a);
    paved.value = city;
    d = shape(o, wet);
  } catch (e) {
    console.error(e);
  }
  say({ id, d }, [...buffers(d)]);
};
need().catch(() => {}); // the same file as the page, asked for before the first square comes
onmessage = ({ data }: MessageEvent<Question>) => {
  void answer(data);
};
say({ ready: true });
