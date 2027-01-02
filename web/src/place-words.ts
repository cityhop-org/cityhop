// What the line of places says, and the names that new-place.ts watches. Only words, no page.
import type { Names } from './crossing.ts';
import type { Part, PartId } from './place-line.ts';
import type { Here } from './where.ts';
import { LEVELS } from './school-zones.ts';
type Schools = Pick<Here, 'district' | 'high' | 'year' | 'zoned' | 'about'>;
const sentences = (all: string[]) =>
  all
    .filter(Boolean)
    .map((s) => s.replace(/\.?$/, '.'))
    .join(' ');
// The assigned elementary school where somebody publishes the zones, and the district everywhere else. Never a guess at a school: a spot whose
// zone names none, because families choose, has its district too.
export function schoolPart({ district, high, year, zoned, about }: Schools): Part {
  const own = zoned.at(0)?.schools.length ? (zoned.at(0)?.name ?? '') : '',
    districts = [district?.name, high?.name].filter(Boolean).join(', then '),
    of = districts && `School district: ${districts}`,
    choice = LEVELS.flatMap((l, n) => {
      const z = zoned.at(n);
      if (!z || !n) return [];
      return `${l}: ${z.schools.length ? z.name : 'by choice'}`;
    });
  if (!own || !about)
    return { text: district?.name ?? '', tip: district ? sentences([of, year && `School year ${year}`]) : '' };
  return {
    text: own,
    tip: sentences([`Assigned elementary school: ${own}`, ...choice, of, `School year ${about.year}`, about.note]),
  };
}
// fact: what homes cost in the zip code. slow: whether the smaller ones are worth saying, see new-place.ts.
export function partsOf(h: Here, fact: string, slow: boolean): Record<PartId, Part> {
  const none: Part = { text: '', tip: '' };
  return {
    city: {
      text: h.city === null ? 'Outside any city' : (h.city?.name ?? ''),
      tip: h.city ? `City or town: ${h.city.name}` : 'No city or town here',
    },
    county: { text: h.county && `${h.county}, ${h.short}`, tip: `County: ${h.county}, ${h.state}` },
    zip: h.zip && slow ? { text: h.zip.name, tip: fact || `Zip code ${h.zip.name}` } : none,
    school: slow ? schoolPart(h) : none,
  };
}
export function namesOf(h: Here, slow: boolean): Names {
  const { text } = schoolPart(h),
    zone = text !== (h.district?.name ?? '');
  return {
    state: h.state || null,
    county: h.county || null,
    city: h.city === undefined ? null : (h.city?.name ?? ''),
    school: slow && text ? text + (zone ? ' zone' : '') : null,
  };
}
