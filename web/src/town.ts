// Where we are: which town or county the address asks for, and the folder its files are in. Needs nothing else, so the worker can use it.
// Which town: New York with no name, or one we do not know. "local" is a town you built yourself into web/data/, see CONTRIBUTING.md;
// it is never published.
export const TOWNS: Record<string, { name: string; data: string; local?: boolean; county?: boolean }> = {
  nyc: { name: 'New York (Manhattan)', data: 'data/nyc/' },
  local: { name: 'Your own town', data: 'data/', local: true },
};
export const FIRST = 'nyc';
const asked = new URLSearchParams('location' in globalThis ? location.search : '').get('town') ?? '';
// A five digit Census code opens that county, from one packed file with its index beside it. Online the files have a
// fingerprint in their name, listed per state in us/versions/; on the machine that builds them they sit in data/us/.
export const COUNTIES = 'data/us/',
  county = /^\d{5}$/.test(asked) ? asked : null;
if (county) TOWNS[county] = { name: 'County ' + county, data: COUNTIES + county + '/', county: true };
export const town = Object.hasOwn(TOWNS, asked) ? asked : FIRST,
  DATA = TOWNS[town].data;
