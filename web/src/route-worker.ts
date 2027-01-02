// Finds the way beside the game, so that the picture does not wait for it. route.ts sends the work. It is packed on its own, see
// tools/bundle.mjs: nobody downloads it before the first question. What someone asks stays in here, on their own device.
import { graphOf, metresFrom, ways } from './route-graph.ts';
import type { Graph, Part } from './route-graph.ts';
import { isRoads, isWaysSquare, partOf } from './ways-file.ts';
import { saved } from './read.ts';
import type { Answer, Question, Streets } from './route.ts';

const parts = new Map<string, Part | null>();
let graph: { of: string; g: Graph } | null = null;
async function open({ zipped, square }: Streets): Promise<Part | null> {
  const text = await new Response(new Blob([zipped]).stream().pipeThrough(new DecompressionStream('gzip'))).text(),
    file: unknown = JSON.parse(text);
  if (!square) return saved(isRoads, file) ?? null;
  const streets = saved(isWaysSquare, file);
  return streets ? partOf(square.head, [square.i, square.j], streets) : null;
}
function answer(q: Question): Answer {
  const have = q.parts.flatMap((name) => parts.get(name) ?? []);
  // With a hole in the map, a way round would look longer than it is, or not be found.
  if (!have.length || have.length < q.parts.length) return { id: q.id, ways: null };
  const of = `${q.origin.join()} ${q.parts.join()}`;
  if (graph?.of !== of) graph = { of, g: graphOf(have, q.origin) };
  const { g } = graph,
    at = (spot: Question['from']) => metresFrom(g.origin, spot);
  return { id: q.id, ways: ways(g, q.by, at(q.from), q.to.map(at), q.most, q.back) };
}
const take = async (data: Streets | Question) => {
  if (data.name !== undefined) {
    parts.set(data.name, await open(data).catch(() => null));
    return;
  }
  try {
    postMessage(answer(data));
  } catch (e) {
    console.error(e);
    const none: Answer = { id: data.id, ways: null };
    postMessage(none);
  }
};
// One after the other: a question may need the streets that came just before it.
let busy = Promise.resolve();
onmessage = ({ data }: MessageEvent<Streets | Question>) => {
  busy = busy.then(() => take(data));
};
