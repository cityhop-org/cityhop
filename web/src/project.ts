// Links about the project itself, at the bottom of the menu. An empty one is not shown.
type Kind = 'source' | 'donate';
type Links = Record<Kind, string>;
const KINDS: Kind[] = ['source', 'donate'];
export const LINKS: Links = {
  source: 'https://github.com/cityhop-org/cityhop',
  donate: '', // the Open Collective or GitHub Sponsors page
};
// Stamped by pipeline/site.py when the site is published: the day and the commit it was made from.
export const VERSION = { day: '', commit: '' };
// {text, href}: '2026.12.31 · 1a2b3c4' with a link to exactly that code, or 'dev' on someone's own computer.
export const versionTag = (v = VERSION, links = LINKS) =>
  /^[0-9a-f]{40}$/.test(v.commit)
    ? { text: `${v.day} · ${v.commit.slice(0, 7)}`, href: `${links.source}/commit/${v.commit}` }
    : { text: 'dev', href: links.source };
const NAME: Links = { source: 'Code on GitHub', donate: 'Donate' };
export function projectLinks(root: Element, links = LINKS) {
  for (const k of KINDS)
    if (links[k])
      root.append(
        Object.assign(document.createElement('a'), {
          href: links[k],
          textContent: NAME[k],
          target: '_blank',
          rel: 'noopener noreferrer',
        }),
      );
}
// The same links as small buttons in the bottom right corner.
const ICON: Record<Kind, [box: string, path: string]> = {
    source: [
      '0 0 16 16',
      'M8 0c4.420 0 8 3.580 8 8a8.013 8.013 0 0 1-5.450 7.590c-.4.080-.550-.170-.550-.380 0-.270.010-1.130.010-2.200 0-.750-.250-1.230-.540-1.480 1.780-.2 3.650-.880 3.650-3.950 0-.880-.310-1.590-.820-2.150.080-.2.360-1.020-.080-2.120 0 0-.670-.220-2.200.820-.640-.180-1.320-.270-2-.270-.680 0-1.360.090-2 .270-1.530-1.030-2.200-.820-2.200-.820-.440 1.100-.160 1.920-.080 2.120-.510.560-.820 1.280-.820 2.150 0 3.060 1.860 3.750 3.640 3.950-.230.2-.440.550-.510 1.070-.460.210-1.610.550-2.330-.660-.150-.240-.6-.830-1.230-.820-.670.010-.270.380.010.530.340.190.730.9.820 1.130.160.450.680 1.310 2.690.940 0 .670.010 1.300.010 1.490 0 .210-.150.450-.550.380A7.995 7.995 0 0 1 0 8c0-4.420 3.580-8 8-8Z',
    ],
    donate: ['0 0 24 24', 'M12 21s-8-5.200-8-11a4.600 4.600 0 0 1 8-3 4.600 4.600 0 0 1 8 3c0 5.800-8 11-8 11z'],
  },
  SHORT: Links = { source: 'Open source', donate: 'Donate' };
export function cornerLinks(root: HTMLElement, links = LINKS) {
  const NS = 'http://www.w3.org/2000/svg';
  for (const k of KINDS)
    if (links[k]) {
      const a = document.createElement('a'),
        s = document.createElementNS(NS, 'svg'),
        p = document.createElementNS(NS, 'path'),
        t = document.createElement('span');
      s.setAttribute('viewBox', ICON[k][0]);
      s.setAttribute('aria-hidden', 'true');
      p.setAttribute('d', ICON[k][1]);
      s.append(p);
      t.textContent = SHORT[k];
      Object.assign(a, {
        href: links[k],
        title: NAME[k],
        ariaLabel: SHORT[k],
        target: '_blank',
        rel: 'noopener noreferrer',
      });
      a.append(s, t);
      root.append(a);
    }
  if (links.source) {
    const v = versionTag();
    root.append(
      Object.assign(document.createElement('a'), {
        className: 'version',
        href: v.href,
        textContent: v.text,
        title: 'The version you are playing',
        target: '_blank',
        rel: 'noopener noreferrer',
      }),
    );
  }
  root.hidden = !root.childElementCount;
}
