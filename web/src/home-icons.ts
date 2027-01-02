// The small line icons of the home card, grey and in the style of those over the map: a 24 x 24 outline. Loaded with the card.
import { TYPES } from './place-types.ts';
const ICONS: Record<string, string | undefined> = {
  grocery:
    'M2.500 4H5l2.500 11h10.500l2.500-8H6M9 18.500a1 1 0 1 0 0 2 1 1 0 0 0 0-2zM16.500 18.500a1 1 0 1 0 0 2 1 1 0 0 0 0-2z',
  pharmacy: TYPES.health[2],
  cafe: TYPES.coffee[2],
  restaurant: TYPES.food[2],
  gym: 'M7 7v10M17 7v10M3.500 9.500v5M20.500 9.500v5M7 12h10',
  park: 'M12 21v-7M12 16.500c-4 0-6-2.200-6-5 0-1.800 1-3.200 2.300-4C8.700 5 10.100 3 12 3s3.300 2 3.700 4.500c1.300.8 2.300 2.200 2.300 4 0 2.800-2 5-6 5z',
  playground: 'M5 21L9 4h6l4 17M10.500 4v11M13.500 4v11M9.500 15h5',
  school: 'M2 9l10-5 10 5-10 5zM6 12v5l6 3 6-3v-5',
  daycare: 'M4 12h7v8H4zM13 12h7v8h-7zM8.500 4h7v8h-7z',
  doctor: 'M6 3H4.500v6a4.500 4.500 0 0 0 9 0V3H12M9 13.500V16a5 5 0 0 0 10 0v-2M19 10a2 2 0 1 1 0 4 2 2 0 0 1 0-4z',
  hospital: 'M5 21V3h14v18M3 21h18M12 7v6M9 10h6M10 21v-4h4v4',
  train: 'M6 4h12v12H6zM6 10h12M9 13v.1M15 13v.1M8.500 16L6 21M15.500 16l2.500 5',
  bus: 'M4 5h16v12H4zM4 11h16M7.500 14v.1M16.500 14v.1M7 17v3M17 17v3',
  walk: 'M13.500 2.500a1.600 1.600 0 1 0 0 3.200 1.600 1.600 0 0 0 0-3.200zM8 21.500l3-6.500M12 8.500l-1 5 4 3 1 5M12 8.500L8 11v3.500M12 8.500l2.500 3.500H18',
  drive: 'M3.500 17v-4.500l2-5.500h13l2 5.500V17zM3.500 12.500h17M7 15v.1M17 15v.1M6 17v2M18 17v2',
};
const NS = 'http://www.w3.org/2000/svg';
// It says nothing to a screen reader: the words beside it do.
export function icon(name: string) {
  const s = document.createElementNS(NS, 'svg'),
    p = document.createElementNS(NS, 'path');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('aria-hidden', 'true');
  p.setAttribute('d', ICONS[name] ?? '');
  s.append(p);
  return s;
}
