// "How a street is built": every data source drops onto the same piece of land, one after another, then the pile is
// pulled apart to show what came from where. An illustration, not the real map.
export const LAYERS = [
  {
    name: 'Hills',
    from: 'Public elevation data (AWS)',
    url: 'https://registry.opendata.aws/terrain-tiles/',
    text: 'We start with bare land. Surveys by USGS and others say how high it is. Amazon hosts them for free as "Terrain Tiles".',
  },
  {
    name: 'Photo from a plane',
    from: 'USGS',
    url: 'https://www.usgs.gov/programs/national-geospatial-program/national-map',
    text: 'The US government photographs the country from planes and gives the pictures away. They colour the ground and roofs. Big cities use them first. Other places get colours painted from the map.',
  },
  {
    name: 'Streets and outlines',
    from: 'OpenStreetMap',
    url: 'https://www.openstreetmap.org/copyright',
    text: 'Volunteers mapped the streets, shops and the outline of most buildings.',
  },
  {
    name: 'Heights',
    from: 'OpenStreetMap, counties',
    url: 'https://www.openstreetmap.org/copyright',
    text: 'Each outline rises to its height. Some are measured by the county or mapped by volunteers. The rest are estimated.',
  },
  {
    name: 'Trees',
    from: 'City records, photos, map',
    url: 'https://opendata.cityofnewyork.us/',
    text: 'New York lists its street trees. Elsewhere we look for green in the photos, or fill in woods and yards.',
  },
  {
    name: 'Windows and doors',
    from: 'Drawn by your device',
    url: '',
    text: 'Your graphics chip draws these as you ride up. They cost no download, and they are guesses.',
  },
  {
    name: 'Prices',
    from: 'City sales, Zillow Research, Census',
    url: 'https://www.zillow.com/research/data/',
    text: 'Past sales in New York, and typical prices for the area almost everywhere.',
  },
];
export const LAST = LAYERS.length,
  DROP = 1100,
  HOLD = 2500,
  END = 7000,
  SPREAD = 7; // the step after the last layer pulls the pile apart
const ease = (t: number) => {
  if (t <= 0) return 0;
  return t >= 1 ? 1 : t * t * (3 - 2 * t);
};
// Where each layer is, t ms into step k: [{z: metres above its place, a: how solid}]. In the last step they spread and settle back.
export function pose(k: number, t: number) {
  const s = k === LAST ? ease(t / 1400) * (1 - ease((t - END + 1400) / 1400)) : 0;
  return LAYERS.map((_, n) => {
    if (n < k) return { z: n * SPREAD * s, a: 1 };
    return n === k ? { z: 26 * (1 - ease(t / DROP)), a: ease((t / DROP) * 2) } : { z: 0, a: 0 };
  });
}
export const apart = (k: number, t: number) => (k === LAST ? pose(k, t)[1].z / SPREAD : 0);
interface House {
  x: number;
  y: number;
  w: number;
  d: number;
  h: number;
  roof: string;
  wall: string;
  cost: string;
}
// A corner of the drawing: metres along, back and up.
type Corner = [x: number, y: number, z?: number];
const homes: House[] = [
    { x: 4, y: 3, w: 11, d: 9, h: 6, roof: '#7b6a5c', wall: '#a4553f', cost: '$540K' },
    { x: 20, y: 3, w: 10, d: 9, h: 8.5, roof: '#5f666b', wall: '#d8cfba', cost: '$1.2M' },
    { x: 35, y: 3, w: 12, d: 9, h: 5, roof: '#8a7a63', wall: '#8f4b3a', cost: '$485K' },
  ],
  trees: [x: number, y: number][] = [
    [17.5, 4],
    [33, 4],
    [1.5, 10],
    [49, 9],
    [17, 24],
    [33, 25],
    [46, 24],
  ];
const W = 51,
  H = 28,
  dark = (c: string, m: number) =>
    '#' +
    [1, 3, 5]
      .map((i) =>
        Math.round(parseInt(c.slice(i, i + 2), 16) * (1 - m))
          .toString(16)
          .padStart(2, '0'),
      )
      .join('');
function noise(i: number, j: number) {
  const v = Math.sin(i * 127.1 + j * 311.7) * 43758.5;
  return v - Math.floor(v);
}
export function draw(c: HTMLCanvasElement, k: number, t: number, ink: (name: string) => string) {
  const g = c.getContext('2d');
  if (!g) return;
  const q = pose(k, t),
    open = apart(k, t),
    s = c.width / (58 + 54 * open),
    ox = c.width * (0.36 + 0.1 * open),
    oy = c.height * (0.24 + 0.36 * open);
  const P = (x: number, y: number, z = 0): [number, number] => [
    (x - y) * s * 0.62 + ox,
    (x + y) * s * 0.33 - z * s * 0.72 + oy,
  ];
  const poly = (col: string, pts: Corner[], line?: string, w = 0.12) => {
    g.beginPath();
    pts.forEach((p, i) => {
      g[i ? 'lineTo' : 'moveTo'](...P(...p));
    });
    g.closePath();
    if (col) {
      g.fillStyle = col;
      g.fill();
    }
    if (line) {
      g.strokeStyle = line;
      g.lineWidth = s * w;
      g.stroke();
    }
  };
  const sheet = (z: number, col: string, line: string) => {
    poly(
      col,
      [
        [0, 0, z],
        [W, 0, z],
        [W, H, z],
        [0, H, z],
      ],
      line,
    );
  };
  g.globalAlpha = 1;
  g.fillStyle = ink('--bg');
  g.fillRect(0, 0, c.width, c.height);
  const house = ({ x, y, w, d, h, roof, wall }: House, b: number) => {
    const X = x + w,
      Y = y + d,
      m = (y + Y) / 2,
      z = b + h,
      r = z + 3,
      L = '#14202a',
      side = dark(wall, 0.18);
    poly(
      wall,
      [
        [x, Y, b],
        [X, Y, b],
        [X, Y, z],
        [x, Y, z],
      ],
      L,
    );
    poly(
      side,
      [
        [X, y, b],
        [X, Y, b],
        [X, Y, z],
        [X, m, r],
        [X, y, z],
      ],
      L,
    );
    poly(
      roof,
      [
        [x, y, z],
        [X, y, z],
        [X, m, r],
        [x, m, r],
      ],
      L,
    );
    poly(
      roof,
      [
        [x, Y, z],
        [X, Y, z],
        [X, m, r],
        [x, m, r],
      ],
      L,
    );
  };
  const tree = ([x, y]: [x: number, y: number], b: number) => {
    const [u, v] = P(x, y, b),
      z = s * 0.72;
    g.fillStyle = '#5b4636';
    g.fillRect(u - s * 0.2, v - 3 * z, s * 0.4, 3 * z);
    g.fillStyle = '#4d7440';
    g.beginPath();
    g.ellipse(u, v - 5.6 * z, s * 1.9, s * 2.7, 0, 0, 7);
    g.fill();
  };
  const front = ({ x, y, w, d, h }: House, b: number) => {
    const X = x + w,
      Y = y + d,
      o = (a: number, e: number, lo: number, hi: number, col: string) => {
        poly(
          col,
          [
            [a, Y, b + lo],
            [e, Y, b + lo],
            [e, Y, b + hi],
            [a, Y, b + hi],
          ],
          '#f7f6f2',
        );
      };
    for (let f = 0; f < Math.floor(h / 2.8); f++)
      for (let i = 0; i < 3; i++) {
        const a = x + 1 + (i * (w - 1)) / 3;
        if (f || i < 1) o(a, a + 1.6, f * 2.8 + 1, f * 2.8 + 2.4, '#46545f');
      }
    o(x + w * 0.4, x + w * 0.4 + 1.2, 0, 2.3, '#4a2f28');
    o(X - 4, X - 1, 0, 2.4, '#dcd8cd');
  };
  const tag = ({ x, y, w, d, h, cost }: House, b: number) => {
    const [u, v] = P(x + w / 2, y + d / 2, b + h + (open > 0.05 ? -h * open : 0) + 7),
      e = s * 1.5;
    g.font = `600 ${e}px ${ink('--ui')}`;
    const n = g.measureText(cost).width + s * 1.4;
    g.fillStyle = '#0d7f5a';
    g.fillRect(u - n / 2, v - s * 1.3, n, s * 2.6);
    g.fillStyle = '#fff';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(cost, u, v);
  };
  // Put together, things in front must cover things behind, so houses and trees are drawn from back to front.
  const paint: ((z: number) => void)[] = [
    (z) => {
      sheet(z, '#6f7a62', '#a9b399');
      for (let r = 1; r < 5; r++) {
        g.beginPath();
        for (let a = 0; a <= 40; a++) {
          const u = (a / 40) * 6.283,
            x = 36 + Math.cos(u) * r * 3.3 * (1 + 0.12 * Math.sin(3 * u)),
            y = 13 + Math.sin(u) * r * 2.7;
          g[a ? 'lineTo' : 'moveTo'](...P(Math.min(W, Math.max(0, x)), Math.min(H, Math.max(0, y)), z));
        }
        g.strokeStyle = '#a9b399';
        g.lineWidth = s * 0.1;
        g.stroke();
      }
    },
    (z) => {
      for (let i = 0; i < 34; i++)
        for (let j = 0; j < 19; j++) {
          const x = i * 1.5,
            y = (j * 28) / 19,
            m = noise(i, j) * 0.22,
            road = y > 15 && y < 21.5,
            roof = homes.find((h) => x + 0.7 > h.x && x + 0.7 < h.x + h.w && y + 0.7 > h.y && y + 0.7 < h.y + h.d);
          poly(dark(road ? '#74777a' : (roof?.roof ?? '#8fa862'), m), [
            [x, y, z],
            [x + 1.5, y, z],
            [x + 1.5, y + 28 / 19, z],
            [x, y + 28 / 19, z],
          ]);
        }
      sheet(z, '', '#dfe8c8');
    },
    (z) => {
      if (open > 0.05) {
        g.globalAlpha *= 0.16;
        sheet(z, '#9ec5ff', '#9ec5ff');
        g.globalAlpha = q[2].a;
      }
      poly('#5b5e61', [
        [0, 16, z],
        [W, 16, z],
        [W, 22, z],
        [0, 22, z],
      ]);
      for (let x = 1; x < 50; x += 4)
        poly('#e0b53a', [
          [x, 18.8, z],
          [x + 2, 18.8, z],
          [x + 2, 19.2, z],
          [x, 19.2, z],
        ]);
      for (const h of homes) {
        poly('#c9c3b4', [
          [h.x + h.w - 4, h.y + h.d, z],
          [h.x + h.w - 1, h.y + h.d, z],
          [h.x + h.w - 1, 16, z],
          [h.x + h.w - 4, 16, z],
        ]);
        poly(
          '',
          [
            [h.x, h.y, z],
            [h.x + h.w, h.y, z],
            [h.x + h.w, h.y + h.d, z],
            [h.x, h.y + h.d, z],
          ],
          '#ffffff',
          0.2,
        );
      }
    },
    (z) => {
      for (const h of homes) house(h, z);
    },
    (z) => {
      for (const p of trees) tree(p, z);
    },
    (z) => {
      for (const h of homes) front(h, z);
    },
    (z) => {
      for (const h of homes) tag(h, z);
    },
  ];
  const lay = (n: number) => {
    if (q[n].a) {
      g.globalAlpha = q[n].a;
      paint[n](q[n].z);
    }
  };
  if (open > 0.05) for (let n = 0; n < LAST; n++) lay(n);
  else {
    lay(0);
    lay(1);
    lay(2);
    const show = (n: number, f: (z: number) => void) => {
      if (q[n].a) {
        g.globalAlpha = q[n].a;
        f(q[n].z);
      }
    };
    show(4, (z) => {
      for (const p of trees) if (p[1] < 12) tree(p, z);
    });
    for (const h of homes) {
      show(3, (z) => {
        house(h, z);
      });
      show(5, (z) => {
        front(h, z);
      });
    }
    show(4, (z) => {
      for (const p of trees) if (p[1] > 12) tree(p, z);
    });
    lay(6);
  }
  g.globalAlpha = 1;
  g.textBaseline = 'middle';
  // Name the layer that is landing, or all of them once they are apart.
  const label = (n: number, a: number) => {
    const [u, v] = P(0, H, q[n].z);
    g.globalAlpha = a;
    g.textAlign = 'right';
    g.font = `600 ${s * 1.35}px ${ink('--ui')}`;
    g.fillStyle = ink('--text');
    g.fillText(LAYERS[n].name, u - s, v);
    g.globalAlpha = 1;
  };
  if (k === LAST && open > 0.5) for (let n = 0; n < LAST; n++) label(n, (open - 0.5) * 2);
}
const el = <K extends keyof HTMLElementTagNameMap>(
  t: K,
  p: Partial<HTMLElementTagNameMap[K]> = {},
  ...k: (Node | string)[]
): HTMLElementTagNameMap[K] => {
  const e = Object.assign(document.createElement(t), p);
  e.append(...k);
  return e;
};
// The panel: picture, the list of sources, and play controls. start() plays from the top, stop() freezes it.
export function buildStreet() {
  const c = el('canvas', { width: 1400, height: 880 }),
    name = el('h3'),
    text = el('p'),
    src = el('p', { className: 'src' }),
    bar = el('i'),
    calm = matchMedia('(prefers-reduced-motion: reduce)');
  c.setAttribute('role', 'img');
  const css = getComputedStyle(document.documentElement),
    ink = (n: string) => css.getPropertyValue(n).trim();
  let k = 0,
    t = 0,
    last = 0,
    raf = 0,
    playing = false;
  const rows = [...LAYERS, { name: 'All together', from: 'One square of the map' }].map((l, n) =>
    el(
      'button',
      {
        type: 'button',
        onclick: () => {
          go(n, false);
        },
      },
      el('b', { textContent: l.name }),
      el('small', { textContent: l.from }),
    ),
  );
  const play = el('button', {
    type: 'button',
    onclick: () => {
      if (playing) pause();
      else if (k === LAST && t >= END) go(0, true);
      else {
        playing = true;
        label();
        run();
      }
    },
  });
  function label() {
    const again = k === LAST && t >= END;
    play.textContent = playing ? 'Pause' : 'Play' + (again ? ' again' : '');
  }
  const root = el(
    'div',
    { className: 'street' },
    el('div', {}, c, el('span', { className: 'track' }, bar)),
    el('ol', {}, ...rows.map((r) => el('li', {}, r))),
    el('div', { className: 'say' }, name, text, src),
    el('nav', {}, play),
  );
  name.setAttribute('aria-live', 'polite');
  const words = () => {
    const l = LAYERS.at(k);
    name.textContent = l ? `${k + 1}. ${l.name}` : 'All together';
    text.textContent = l
      ? l.text
      : 'Pulled apart, you can see where each piece came from. Packed up, one square of New York half a kilometre wide is about 25 KB, less than most photos on your phone.';
    if (l?.url)
      src.replaceChildren(
        'Source: ',
        el('a', { href: l.url, textContent: l.from, target: '_blank', rel: 'noopener noreferrer' }),
      );
    else src.replaceChildren(...(l ? [l.from] : []));
    rows.forEach((r, n) => {
      r.classList.toggle('done', n < k);
      if (n === k) r.setAttribute('aria-current', 'step');
      else r.removeAttribute('aria-current');
    });
    c.setAttribute('aria-label', name.textContent + '. ' + text.textContent);
  };
  const long = () => (k === LAST ? END : DROP + HOLD),
    paint = () => {
      const still = k === LAST ? END / 2 : DROP;
      draw(c, k, calm.matches ? still : t, ink);
      bar.style.width = `${((k + Math.min(1, t / long())) / (LAST + 1)) * 100}%`;
    };
  const tick = (now: number) => {
    t += Math.min(60, now - last);
    last = now;
    const landed = k === LAST ? t >= END / 2 && !playing : t >= DROP && !playing;
    if (playing && t >= long()) {
      if (k < LAST) {
        k++;
        t = 0;
        words();
      } else pause();
    }
    paint();
    if (playing || !landed) raf = requestAnimationFrame(tick);
  };
  function run() {
    cancelAnimationFrame(raf);
    last = performance.now();
    raf = requestAnimationFrame(tick);
  }
  function pause() {
    playing = false;
    label();
    if ((k < LAST && t >= DROP) || k === LAST) cancelAnimationFrame(raf);
  }
  function go(n: number, auto: boolean) {
    k = n;
    t = 0;
    playing = auto && !calm.matches;
    words();
    label();
    run();
  }
  return {
    root,
    start: () => {
      go(0, true);
    },
    stop() {
      playing = false;
      cancelAnimationFrame(raf);
    },
  };
}
