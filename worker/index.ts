// Serves the US counties from R2, on the same address as the game. Everything else is a plain file and never gets here.
// The other things are the weather, see weather.ts, and how many people are here, see people.ts.
import { People, aboutPeople, people } from './people.ts';
import type { Counter } from './people.ts';
import { Weather, placeIn } from './weather.ts';
export { People, Weather };
// Only these kinds of map file can be asked for: no listing, no history, nothing else that may be in the bucket.
const KEY =
  /^(status\/(jobs|storage)\.json|versions\/\d{2}\.json|(streets|names)\/[0-9a-f]{10}\/[a-z0-9_]{3,24}\.json\.gz|map\/\d{5}\/[0-9a-f]{10}\.(pack|json\.gz)|photo\/\d{5}\/[0-9a-f]{10}\.photo\.(pack|json\.gz)|addr\/\d{5}\/[0-9a-f]{10}\.addr\.json\.gz|points\/\d{5}\/[0-9a-f]{10}\.points\.(pack|json\.gz)|water\/\d{5}\/[0-9a-f]{10}\.water\.json\.gz|sold\/\d{5}\/[0-9a-f]{10}\.sold\.json\.gz|objects\/\d{5}\/[0-9a-f]{10}\.objects\.json\.gz|roofs\/\d{5}\/[0-9a-f]{10}\.roofs\.json\.gz|parts\/\d{5}\/[0-9a-f]{10}\.parts\.json\.gz|origins\/\d{5}\/[0-9a-f]{10}\.origins\.json\.gz|gates\/\d{5}\/[0-9a-f]{10}\.gates\.json\.gz|trees\/\d{5}\/[0-9a-f]{10}\.trees\.(pack|json\.gz)|near\/\d{5}\/[0-9a-f]{10}\.near\.json\.gz|schools\/\d{5}\/[0-9a-f]{10}\.schools\.json\.gz|ways\/\d{5}\/[0-9a-f]{10}\.ways\.(pack|json\.gz)|roads\/\d{5}\/[0-9a-f]{10}\.roads\.json\.gz|districts\/\d{5}\/[0-9a-f]{10}\.districts\.json\.gz|zones\/\d{5}\/[0-9a-f]{10}\.zones\.json\.gz|flood\/\d{5}\/[0-9a-f]{10}\.flood\.json\.gz|fire\/\d{5}\/[0-9a-f]{10}\.fire\.json\.gz|people\/\d{5}\/[0-9a-f]{10}\.people\.json\.gz|ethnicity\/\d{5}\/[0-9a-f]{10}\.ethnicity\.json\.gz|facts\/\d{5}\/[0-9a-f]{10}\.facts\.(pack|json\.gz)|find\/\d{5}\/[0-9a-f]{10}\.find\.json\.gz|around\/\d{5}\/[0-9a-f]{10}\.around\.json\.gz)$/;
const BIGGEST = 4e6; // bytes in one answer from a pack; a square is a few KB

// The little we need of a bucket. range: only these bytes.
interface Range {
  offset: number;
  length: number;
}
interface Bucket {
  get: (key: string, how?: { range: Range }) => Promise<{ body: BodyInit | null; size: number } | null>;
}

export function wanted(header: string | null, size: number): Range | null {
  // "bytes=100-199" to {offset, length}, or null when it makes no sense
  const m = /^bytes=(\d+)-(\d+)$/.exec(header || '');
  if (!m) return null;
  const offset = +m[1],
    end = Math.min(+m[2], size - 1),
    length = end - offset + 1;
  return length > 0 && length <= BIGGEST ? { offset, length } : null;
}

// What every answer with a file says about it. Browsers keep a piece of a file only when the file has a tag. Its name is made from its content, so
// that is the tag. The lists that change have none.
function about(key: string): Record<string, string> {
  const mark = /\/([0-9a-f]{10})\./.exec(key)?.[1];
  return {
    'cache-control': /^(versions|status)\//.test(key) ? 'public, max-age=60' : 'public, max-age=31536000, immutable',
    'content-type': key.endsWith('.json') ? 'application/json' : 'application/octet-stream',
    'x-content-type-options': 'nosniff',
    'accept-ranges': 'bytes',
    ...(mark && { etag: `"${mark}"` }),
  };
}

// What Cloudflare gives us of ourselves: the same Worker, by way of the cache of an entrypoint.
interface Loop {
  exports?: { Weather?: { fetch: (r: Request) => Promise<Response> } };
}
export default {
  async fetch(request: Request, env: { MAPS: Bucket; PEOPLE?: Counter }, loop?: Loop): Promise<Response> {
    const key = new URL(request.url).pathname.slice('/us/'.length);
    if (aboutPeople(request.method, key)) return people(request, env.PEOPLE);
    if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Not allowed', { status: 405 });
    // A clean address: anything after a question mark would get round the cache.
    if (placeIn(key)) return (loop?.exports?.Weather ?? Weather).fetch(new Request(new URL(`/us/${key}`, request.url)));
    if (!KEY.test(key)) return new Response('Not found', { status: 404 });
    const headers = about(key);
    if (!key.endsWith('.pack')) {
      const file = await env.MAPS.get(key);
      return file
        ? new Response(file.body, { headers })
        : new Response('Not found', { status: 404, headers: { 'cache-control': 'public, max-age=60' } });
    }
    // A pack can be hundreds of MB, so it only comes in pieces.
    const range = wanted(request.headers.get('range'), Infinity);
    if (!range) return new Response('Ask for a range of bytes', { status: 416 });
    const file = await env.MAPS.get(key, { range });
    if (!file) return new Response('Not found', { status: 404 });
    const length = Math.min(range.length, file.size - range.offset);
    return new Response(file.body, {
      status: 206,
      headers: {
        ...headers,
        'content-range': `bytes ${range.offset}-${range.offset + length - 1}/${file.size}`,
        'content-length': String(length),
      },
    });
  },
};
