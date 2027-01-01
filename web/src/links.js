// Links out to listing sites for the zip code the rider is in. We only link: nothing is read from those sites.
export function linksFor(zip) {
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
export const lookUp = (address, zip) =>
  'https://www.google.com/search?q=' +
  encodeURIComponent(`"${address}" ${zip || ''} for sale or rent`.replace('  ', ' '));
// The same for one home on the card. Without an address only its zip code can be looked up; an estimated one is searched loosely.
export function homeLinks(address, zip, guess) {
  const [z, r] = linksFor(zip || ''),
    all = zip
      ? [
          ['Zillow: ' + zip, z[1]],
          ['Redfin: ' + zip, r[1]],
        ]
      : [];
  if (!address) return all;
  if (guess) return [['Search nearby address', lookUp(address, zip).replaceAll('%22', '')], ...all];
  return [
    ['Search this address', lookUp(address, zip)],
    [
      'Zillow',
      `https://www.zillow.com/homes/${encodeURIComponent(`${address} ${zip || ''}`.trim().replace(/[\s,/#]+/g, '-'))}_rb/`,
    ],
    ...all.slice(1),
  ];
}
let shown;
export function showLinks(box, zip) {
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
