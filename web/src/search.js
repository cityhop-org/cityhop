const words = {
  rd: 'road',
  ave: 'avenue',
  ln: 'lane',
  ct: 'court',
  cir: 'circle',
  st: 'street',
  dr: 'drive',
  pl: 'place',
  trl: 'trail',
  pkwy: 'parkway',
  blvd: 'boulevard',
  ter: 'terrace',
  sq: 'square',
  way: 'way',
};
export const normalize = (s) =>
  s
    .toLowerCase()
    .replace(/[.,]/g, ' ')
    .trim()
    .split(/\s+/)
    .map((w) => words[w] || w)
    .join(' ');
export function searchIndex(destinations, streets) {
  const entries = Object.entries({ ...destinations, ...streets }).map(([name, point]) => ({
    name,
    point,
    key: normalize(name),
  }));
  return (query) => {
    const q = normalize(query);
    if (!q) return [];
    const exact = [],
      prefix = [],
      other = [];
    for (const row of entries) {
      if (row.key === q) exact.push(row);
      else if (row.key.startsWith(q)) prefix.push(row);
      else if (!/^\d/.test(q) && row.key.includes(q)) other.push(row);
    }
    return [...exact, ...prefix, ...other].slice(0, 12);
  };
}
export function insideTown(x, y, rings) {
  let inside = false;
  for (const ring of rings)
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [a, b] = ring[i],
        [c, d] = ring[j];
      if (b > y !== d > y && x < a + ((c - a) * (y - b)) / (d - b)) inside = !inside;
    }
  return inside;
}
// '3003 Carlsbad Bl' to 'Carlsbad Bl': most places have no house numbers yet, so take people to the street.
export const withoutNumber = (q) => (/^\d+\s+\S/.test(q) ? q.replace(/^\d+\s+/, '') : '');
