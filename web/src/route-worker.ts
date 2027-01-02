// Finds the way beside the game, so that the picture does not wait for it. route.ts sends the work. It is packed on its own, see
// tools/bundle.mjs: nobody downloads it before the first question. What someone asks stays in here, on their own device.
import { graphOf, metresFrom, ways } from './route-graph.ts';
import type { Graph } from './route-graph.ts';
import { isWays } from './ways-file.ts';
import type { WaysFile } from './ways-file.ts';
import { saved } from './read.ts';
import type { Answer, Question, Streets } from './route.ts';

const files = new Map<string, WaysFile | null>();
let graph: { of: string; g: Graph } | null = null;
const open = async (b: ArrayBuffer) => {
  const text = await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
  return saved(isWays, JSON.parse(text)) ?? null;
};
function answer(q: Question): Answer {
  const have = q.counties.flatMap((code) => {
    const file = files.get(code);
    return file ? [{ code, file }] : [];
  });
  // The line is drawn from the origin of the first county, so without that one there is none.
  if (have[0]?.code !== q.counties[0]) return { id: q.id, ways: null };
  const of = have.map((h) => h.code).join();
  if (graph?.of !== of) graph = { of, g: graphOf(have.map((h) => h.file)) };
  const { g } = graph,
    at = (spot: Question['from']) => metresFrom(g.origin, spot);
  return { id: q.id, ways: ways(g, q.by, at(q.from), q.to.map(at), q.most) };
}
const take = async (data: Streets | Question) => {
  if (data.code !== undefined) {
    files.set(data.code, await open(data.zipped).catch(() => null));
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
