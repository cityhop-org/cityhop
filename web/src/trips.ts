// The trips from homes to someone's own places. The card and the list of saved homes both ask here, so they say the same.
import { drive, national, rushOf } from './drive.ts';
import { countyOf } from './route.ts';
import type { Drive, Place } from './drive.ts';
import type { Trip } from './drive-words.ts';
const known = new Map<string, Trip>(),
  asking = new Map<string, Promise<Trip>>();
// A metre more or less is the same home.
const near = ({ at, county }: Place) => `${countyOf(county)} ${at.map((v) => v.toFixed(5)).join()}`;
const keyOf = (home: Place, place: Place) => `${near(home)} ${near(place)}`;
// As far as it is known by now.
export const tripNow = (home: Place, place: Place): Trip =>
  known.get(keyOf(home, place)) ?? { drive: undefined, rush: null };
// One after the other: the second may need the same files, and has them then.
let busy: Promise<unknown> = Promise.resolve();
export function tripTo(home: Place, place: Place): Promise<Trip> {
  const key = keyOf(home, place),
    before = asking.get(key);
  if (before) return before;
  const ask = async (): Promise<Trip> => {
    const way: Drive | null = await drive(home, place),
      trip = { drive: way, rush: rushOf(await national(), home.county, place.county) };
    known.set(key, trip);
    if (!way) asking.delete(key); // asked again next time
    return trip;
  };
  const got = busy.then(ask).catch((): Trip => {
    asking.delete(key);
    return { drive: null, rush: null };
  });
  busy = got;
  asking.set(key, got);
  return got;
}
