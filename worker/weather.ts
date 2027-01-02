// What the weather is at a place now, from the National Weather Service: free, for the whole US, without a key. The game asks us and not them,
// so they never learn who looks where, and they are asked once for everyone. A place is a corner of a grid of 0.1 degree, about 7 miles.
// Nothing else can be asked: not another address, and no place outside the US. Terms: weather.gov/documentation/services-web-api
const ASK = /^weather\/(\d\d\.\d),(-\d{2,3}\.\d)\.json$/,
  SERVICE = 'https://api.weather.gov/',
  // They want to know which program asks. The project, and nobody's name.
  WHO = '(cityhop.org, github.com/cityhop-org/cityhop)',
  FRESH = 15 * 60, // seconds an answer is kept
  AGAIN = 5 * 60, // and how long we leave them alone when there was none
  OLD = 2 * 3600e3, // ms after which an observation says nothing about now
  PATIENCE = 4000, // ms for all questions together
  STATIONS = 3; // the closest airports, in turn, until one has an answer
const AREAS: [south: number, north: number, west: number, east: number][] = [
  [24.3, 49.5, -125, -66.8],
  [51, 71.5, -180, -129.8], // Alaska
  [18.8, 22.4, -160.3, -154.7], // Hawaii
  [17.6, 18.6, -67.4, -64.5], // Puerto Rico and the Virgin Islands
];
// The place in an address, or null when we do not answer it.
export function placeIn(key: string): [lat: number, lon: number] | null {
  const m = ASK.exec(key);
  if (!m) return null;
  const lat = +m[1],
    lon = +m[2];
  return AREAS.some(([s, n, w, e]) => lat >= s && lat <= n && lon >= w && lon <= e) ? [lat, lon] : null;
}
// What lies at the end of a path in an answer, unknown until it is looked at.
function dig(x: unknown, ...path: (string | number)[]) {
  let at: unknown = x;
  for (const k of path) {
    if (typeof at !== 'object' || at === null) return undefined;
    at = Object.entries(at).find(([name]) => name === String(k))?.[1];
  }
  return at;
}
const items = (x: unknown): unknown[] => (Array.isArray(x) ? x : []),
  number = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : null);
const SNOW = /snow|ice_pellets|ice_crystals/,
  RAIN = /rain|drizzle|hail|thunder|squall|unknown/,
  DIM = /fog|haze|smoke|dust|sand|ash|mist/;
// One of the five kinds of the game, or null when the station does not say. p: the properties of an observation.
export function kindOf(p: unknown) {
  const now = items(dig(p, 'presentWeather'))
      .filter((w) => dig(w, 'inVicinity') !== true && !/^VC/.test(String(dig(w, 'rawString'))))
      .map((w) => String(dig(w, 'weather'))),
    clouds = items(dig(p, 'cloudLayers')).map((c) => String(dig(c, 'amount'))),
    sight = number(dig(p, 'visibility', 'value'));
  if (now.some((w) => SNOW.test(w))) return 'snow';
  if (now.some((w) => RAIN.test(w))) return 'rain';
  // Mist one can see through for miles is not what people call fog.
  if (now.some((w) => DIM.test(w)) && sight !== null && sight < 1700) return 'fog';
  if (clouds.some((c) => /^(BKN|OVC|VV)$/.test(c))) return 'cloudy';
  return clouds.some((c) => /^(CLR|SKC|FEW|SCT)$/.test(c)) ? 'clear' : null;
}
// The same from the words of a forecast, such as "Slight Chance Light Snow". A chance is not yet rain.
export function kindIn(words: string) {
  if (!/chance/i.test(words)) {
    if (/snow|flurr|sleet|blizzard|ice pellet/i.test(words)) return 'snow';
    if (/rain|shower|drizzle|storm/i.test(words)) return 'rain';
  }
  if (/fog/i.test(words)) return 'fog';
  if (/chance|mostly cloudy|^cloudy|overcast/i.test(words)) return 'cloudy';
  return /clear|sunny|partly|few clouds/i.test(words) ? 'clear' : null;
}
export interface Answer {
  kind: ReturnType<typeof kindOf>;
  at?: string; // when it was seen, or the hour it is forecast for
  station?: string; // none: it is a forecast
  c?: number; // degrees Celsius
}
// Places keep their cell of the map of the service and their stations, so they are looked up once in the life of this Worker. Only airports:
// the others are often in someone's garden, and do not say what the sky is like.
const near = new Map<string, { grid: string; stations: string[] }>();
type Get = (path: string) => Promise<unknown>;
async function around(spot: string, get: Get) {
  const known = near.get(spot);
  if (known) return known;
  const p = dig(await get(`points/${spot}`), 'properties'),
    cell = `${String(dig(p, 'gridId'))}/${String(dig(p, 'gridX'))},${String(dig(p, 'gridY'))}`;
  if (!/^[A-Z]{3}\/\d{1,3},\d{1,3}$/.test(cell)) return null;
  const list = items(dig(await get(`gridpoints/${cell}/stations`), 'features')),
    stations = list
      .map((f) => String(dig(f, 'properties', 'stationIdentifier')))
      .filter((id) => /^[KPT][A-Z0-9]{3}$/.test(id))
      .slice(0, STATIONS),
    found = { grid: cell, stations };
  if (near.size > 500) near.clear();
  near.set(spot, found);
  return found;
}
const text = (x: unknown) => (typeof x === 'string' ? x : '');
async function seen(id: string, get: Get, now: number): Promise<Answer | null> {
  const p = dig(await get(`stations/${id}/observations/latest`), 'properties'),
    at = Date.parse(text(dig(p, 'timestamp'))),
    kind = kindOf(p);
  if (!kind || !(now - at < OLD)) return null;
  return {
    kind,
    at: new Date(at).toISOString(),
    station: text(dig(p, 'stationName')).slice(0, 80) || id,
    c: number(dig(p, 'temperature', 'value')) ?? undefined,
  };
}
async function forecast(grid: string, get: Get, now: number): Promise<Answer> {
  const hours = items(dig(await get(`gridpoints/${grid}/forecast/hourly`), 'properties', 'periods')),
    p = hours.find((h) => Date.parse(text(dig(h, 'endTime'))) > now),
    from = Date.parse(text(dig(p, 'startTime'))),
    kind = kindIn(text(dig(p, 'shortForecast'))),
    warm = number(dig(p, 'temperature'));
  if (!kind || !(from < now + OLD)) return { kind: null };
  const c = warm !== null && dig(p, 'temperatureUnit') === 'F' ? Math.round(((warm - 32) / 1.8) * 10) / 10 : warm;
  return { kind, at: new Date(from).toISOString(), c: c ?? undefined };
}
async function lookUp(lat: number, lon: number, now: number): Promise<Answer> {
  const signal = AbortSignal.timeout(PATIENCE),
    get: Get = async (path) => {
      const r = await fetch(SERVICE + path, {
        signal,
        headers: { 'user-agent': WHO, accept: 'application/geo+json' },
      });
      return r.ok ? r.json() : null;
    },
    place = await around(`${lat},${lon}`, get);
  if (!place) return { kind: null };
  for (const id of place.stations) {
    const answer = await seen(id, get, now);
    if (answer) return answer;
  }
  return forecast(place.grid, get, now);
}
// An entrypoint of its own, because Cloudflare keeps its answers for everyone (see "exports" in wrangler.jsonc). The one in index.ts may not
// have that: it would take the ranges out of the questions for map files.
export const Weather = {
  async fetch(request: Request): Promise<Response> {
    const place = placeIn(new URL(request.url).pathname.slice('/us/'.length));
    if (!place) return new Response('Not found', { status: 404 });
    const answer = await lookUp(...place, Date.now()).catch((): Answer => ({ kind: null }));
    return new Response(JSON.stringify(answer), {
      headers: {
        'cache-control': `public, max-age=${answer.kind ? FRESH : AGAIN}`,
        'content-type': 'application/json',
        'x-content-type-options': 'nosniff',
      },
    });
  },
};
