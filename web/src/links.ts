// Links out to listing sites for the zip code the rider is in. We only link: nothing is read from those sites.
type Link = [text: string, href: string];
export function linksFor(zip: string): Link[] {
  if (!/^\d{5}$/.test(zip)) return [];
  const r = 'https://www.redfin.com/zipcode/' + zip,
    z = 'https://www.zillow.com/homes/' + zip + '_rb/';
  return [
    ['Zillow', z],
    ['Redfin: buy', r],
    ['Redfin: rent', r + '/apartments-for-rent'],
  ];
}
// Look one address up. A web search finds its page on whichever listing site has it.
export const lookUp = (address: string, zip?: string) =>
  'https://www.google.com/search?q=' +
  encodeURIComponent(`"${address}" ${zip || ''} for sale or rent`.replace('  ', ' '));
// The same for one home on the card. Without an address only its zip code can be looked up; an estimated one is searched loosely.
export function homeLinks(address?: string | null, zip?: string, guess?: boolean): Link[] {
  const all = linksFor(zip || '')
    .slice(0, 2)
    .map(([text, href]): Link => [text.split(':')[0], href]);
  if (!address) return all;
  if (guess) return [...all, ['Search nearby address', lookUp(address, zip).replaceAll('%22', '')]];
  return [
    [
      'Zillow',
      `https://www.zillow.com/homes/${encodeURIComponent(`${address} ${zip || ''}`.trim().replace(/[\s,/#]+/g, '-'))}_rb/`,
    ],
    ...all.slice(1),
    ['Search this address', lookUp(address, zip)],
  ];
}
let shown: string | undefined;
export function showLinks(box: Element, zip: string) {
  if (zip === shown) return;
  shown = zip;
  box.replaceChildren(
    ...linksFor(zip).map(([text, href]) =>
      Object.assign(document.createElement('a'), {
        textContent: text,
        href,
        target: '_blank',
        rel: 'noopener noreferrer',
      }),
    ),
  );
}
