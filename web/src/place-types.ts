// Kinds of places: name, colour and icon (a 24 x 24 outline). Used by the labels over the view and the signs on shops.
export const TYPES: Record<string, [name: string, colour: string, icon: string]> = {
  food: ['Food', '#ff9f5a', 'M7 3v6a2.5 2.5 0 0 0 5 0V3M9.500 11.500V21M17 21V3c-3 2-3 7 0 9'],
  coffee: ['Coffee', '#d8a878', 'M4 9h12v5a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4zM16 10h2a2 2 0 0 1 0 5h-2M8 3v3M12 3v3'],
  shop: ['Shops', '#c79bff', 'M5 8h14l-1 13H6zM9 8V6a3 3 0 0 1 6 0v2'],
  fuel: [
    'Gas',
    '#ff6b6b',
    'M5 21V5a2 2 0 0 1 2-2h5a2 2 0 0 1 2 2v16M3 21h13M8 7h3M14 12h2a1.500 1.500 0 0 1 1.500 1.500V16a1.500 1.500 0 0 0 3 0V9l-3-3',
  ],
  bank: ['Banks', '#7fd1ff', 'M3 9l9-6 9 6zM6 9v9M10 9v9M14 9v9M18 9v9M3 21h18'],
  health: ['Health', '#5fe0c0', 'M9.500 4h5v5.500H20v5h-5.500V20h-5v-5.500H4v-5h5.500z'],
  civic: ['Schools and civic', '#ffd166', 'M5 21V4h13l-3 4 3 4H5'],
  home: ['Home tax values', '#4ade80', 'M4 11l8-7 8 7v10H4zM10 21v-6h4v6'],
  building: ['Named buildings', '#aab3c0', 'M6 21V3h12v18M10 7h4M10 11h4M10 15h4'],
};
const OF: Record<string, string> = {
  restaurant: 'food',
  fast_food: 'food',
  pub: 'food',
  bar: 'food',
  ice_cream: 'food',
  cafe: 'coffee',
  fuel: 'fuel',
  bank: 'bank',
  atm: 'bank',
  dentist: 'health',
  clinic: 'health',
  hospital: 'health',
  doctors: 'health',
  pharmacy: 'health',
  veterinary: 'health',
  building: 'building',
  shop: 'shop',
  car_rental: 'shop',
};
export const typeOf = (c = '') => OF[c] || 'civic';
// civic also catches every kind not named above, from post boxes to bike rentals, so the small map's Schools needs its own list.
const SCHOOLS = new Set(['school', 'kindergarten', 'prep_school', 'college', 'university']);
export const isSchool = (c = '') => SCHOOLS.has(c);
const LONG = 18;
// A name cut at a word where that leaves enough of it.
export function shorten(name: string, most = LONG) {
  const s = name.trim();
  if (s.length <= most) return s;
  const cut = s.slice(0, most - 1),
    at = cut.lastIndexOf(' ');
  return (at > most * 0.55 ? cut.slice(0, at) : cut).replace(/[\s,&-]+$/, '') + '\u2026';
}
