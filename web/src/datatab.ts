// The "Data" tab: where the town's data is right now, from the server's disk to the graphics chip, updated while you look.
import * as T from '../vendor/three.module.min.js';
import { isNumber, isObject } from './read.ts';
import { net, latency } from './net.ts';
import { frames, health } from './frames.ts';
import { KEEP, SOON, VIEW, tiles, world } from './world.ts';
import { me } from './rider.ts';
import { S } from './tile-mesh.ts';
import { el } from './element.ts';
export function size(b: number) {
  const few = (v: number) => v.toFixed(v < 10 ? 1 : 0);
  if (b < 1e3) return `${Math.round(b)} B`;
  if (b < 1e6) return `${few(b / 1e3)} KB`;
  return b < 1e9 ? `${few(b / 1e6)} MB` : `${(b / 1e9).toFixed(1)} GB`;
}
// Memory the graphics chip needs for what is loaded: triangle data, tree and car positions, and unpacked photos.
const drawn = (o: T.Object3D) =>
  o instanceof T.Mesh || o instanceof T.Line || o instanceof T.Points || o instanceof T.Sprite ? o : null;
// The pixels of a photo, 0 while it is not there.
const pixels = (image: unknown) => {
  if (typeof image !== 'object' || image === null) return 0;
  return 'width' in image && 'height' in image && isNumber(image.width) && isNumber(image.height)
    ? image.width * image.height
    : 0;
};
const bytes = (shape: unknown) => {
  if (!(shape instanceof T.BufferGeometry)) return 0;
  const all: unknown = shape.attributes;
  // Not the length of its numbers here: they are let go once the chip has them, see chip.ts.
  const own = (a: T.BufferAttribute) => a.count * a.itemSize * a.array.BYTES_PER_ELEMENT;
  let n = shape.index ? own(shape.index) : 0;
  for (const a of isObject(all) ? Object.values(all) : [])
    if (a instanceof T.BufferAttribute) n += own(a);
    else if (a instanceof T.InterleavedBufferAttribute) n += a.array.byteLength;
  return n;
};
// The pictures a material wears.
const pictures = (m: unknown) =>
  isObject(m) ? [m.map, m.emissiveMap, m.alphaMap].filter((t) => t instanceof T.Texture) : [];
export function onChip(scene: Pick<T.Object3D, 'traverse'>) {
  const seen = new Set<unknown>(),
    first = (x: unknown) => !seen.has(x) && !!seen.add(x);
  let shapes = 0,
    photos = 0;
  scene.traverse((o) => {
    const d = drawn(o);
    if (!d) return;
    const g: unknown = d.geometry,
      skin: unknown = d.material;
    if (first(g)) shapes += bytes(g);
    if (o instanceof T.InstancedMesh)
      shapes += o.instanceMatrix.array.byteLength + (o.instanceColor?.array.byteLength || 0);
    const skins: unknown[] = Array.isArray(skin) ? skin : [skin];
    for (const t of skins.flatMap(pictures)) if (t.image && first(t)) photos += pixels(t.image) * 4 * 1.33;
  });
  return { shapes, photos };
}
export function dataTab(scene: T.Scene) {
  const rows = [
    ['disk', 'On the server\u2019s disk', 'The whole town, as plain files. No database.'],
    [
      'sent',
      'Sent to you this visit',
      'Only the squares near you, compressed. Your browser may also keep copies for next time.',
    ],
    [
      'chip',
      'Unpacked on your graphics chip',
      'The same squares turned into triangles and full-size photos. This is the real limit, not the download.',
    ],
  ];
  const cells: Record<string, { n: HTMLElement; s: HTMLElement; bar: HTMLElement }> = {},
    answers: Record<string, HTMLElement> = {},
    list = el(
      'div',
      { className: 'stack3' },
      ...rows.map(([id, t, d]) => {
        const n = el('b'),
          s = el('small'),
          bar = el('i');
        cells[id] = { n, s, bar };
        return el(
          'div',
          {},
          el('h3', { textContent: t }),
          n,
          s,
          el('span', { className: 'track' }, bar),
          el('p', { textContent: d }),
        );
      }),
    );
  const per = el('p', { className: 'per' }),
    c = el('canvas', { width: 640, height: 560, className: 'grid' });
  c.setAttribute('role', 'img');
  c.setAttribute('aria-label', 'Map of the town\u2019s squares, showing which are loaded');
  const key = el(
      'div',
      { className: 'keys' },
      ...[
        ['off', 'On disk only'],
        ['on', 'Loaded'],
        ['sharp', 'Loaded, sharp photo'],
        ['you', 'You'],
      ].map(([k, t]) => el('span', {}, el('i', { className: k }), t)),
    ),
    log = el('ol', { className: 'log' });
  const steps = el(
    'ol',
    {},
    ...[
      'Work out where you will be in about 4 seconds, from your speed and direction.',
      `Ask for any missing square within ${VIEW - SOON} m of that point, nearest first, a few files at a time. The higher you fly, the farther it looks.`,
      'Unpack each one and build its shapes. Squares close to you then get the sharp photo.',
      `Forget squares more than about ${((VIEW + KEEP - 150) / 1000).toFixed(1)} km behind you, which frees the memory.`,
    ].map((t) => el('li', { textContent: t })),
  );
  const wire = el(
    'div',
    { className: 'stack3 wire' },
    ...[
      ['wait', 'Typical wait', 'From asking for a file to having all of it. The middle of your last 30.'],
      ['asks', 'Requests', 'Squares side by side are fetched together to keep this low.'],
      ['from', 'Answered from', 'The Cloudflare data centre nearest to you, by airport code.'],
    ].map(([k, t, d]) => {
      const n = el('b');
      answers[k] = n;
      return el('div', {}, el('h3', { textContent: t }), n, el('p', { textContent: d }));
    }),
  );
  const strip = el('canvas', { width: 960, height: 96, className: 'strip' }),
    tale = el('p', { className: 'per' }),
    why = el('ol', { className: 'log' });
  strip.setAttribute('role', 'img');
  strip.setAttribute('aria-label', 'How long each of the last 240 frames took');
  const smooth = el('section', {}, el('h3', { textContent: 'Smoothness, last 4 seconds' }), strip, tale, why);
  const pace = () => {
    const g = strip.getContext('2d');
    if (!g) return;
    const css = getComputedStyle(document.documentElement),
      v = (n: string) => css.getPropertyValue(n).trim(),
      h = health();
    g.clearRect(0, 0, 960, 96);
    for (let i = 0; i < 240; i++) {
      const k = (frames.at + 1 + i) % 240,
        ms = frames.gap[k],
        y = Math.min(92, ms * 1.4),
        w = Math.min(92, frames.work[k] * 1.4);
      g.fillStyle = ms > 50 ? v('--warn') : v('--line-strong');
      g.fillRect(i * 4, 96 - y, 3, y);
      g.fillStyle = v('--brand');
      g.fillRect(i * 4, 96 - w, 3, w);
    }
    tale.textContent = `Typical frame ${h.typical.toFixed(0)} ms, slowest 1 in 100 ${h.slow.toFixed(0)} ms. Our own work fills ${h.load}% of each frame (green). Pauses this visit: ${h.stalls}.`;
    why.replaceChildren(
      ...frames.stalls.map((s) =>
        el('li', {}, el('code', { textContent: `${s.ms} ms` }), el('span', { textContent: s.why })),
      ),
    );
  };
  const root = el(
    'div',
    {},
    smooth,
    wire,
    list,
    per,
    el(
      'div',
      { className: 'half' },
      el('div', {}, el('h3', { textContent: 'The town, square by square' }), c, key),
      el(
        'div',
        {},
        el('h3', { textContent: 'Latest files' }),
        log,
        el('h3', { textContent: 'How it decides what to load' }),
        steps,
      ),
    ),
  );
  const draw = (names: string[]) => {
    const g = c.getContext('2d');
    if (!g) return;
    const k = names.map((q) => q.split('_').map(Number)),
      x = k.map((q) => q[0]),
      y = k.map((q) => q[1]),
      x0 = Math.min(...x),
      y1 = Math.max(...y),
      nx = Math.max(...x) - x0 + 1,
      ny = y1 - Math.min(...y) + 1,
      d = Math.min(c.width / nx, c.height / ny),
      css = getComputedStyle(document.documentElement),
      v = (n: string) => css.getPropertyValue(n).trim(),
      ox = (c.width - nx * d) / 2;
    g.clearRect(0, 0, c.width, c.height);
    for (const q of names) {
      const [i, j] = q.split('_').map(Number),
        t = tiles.get(q),
        X = ox + (i - x0) * d,
        Y = (y1 - j) * d;
      const there = t?.sharp ? '--text' : '--brand';
      g.fillStyle = v(t?.g ? there : '--line');
      g.fillRect(X + 1, Y + 1, d - 2, d - 2);
      if (t && !t.g) {
        g.strokeStyle = v('--warn');
        g.lineWidth = 3;
        g.strokeRect(X + 3, Y + 3, d - 6, d - 6);
      }
    }
    const X = ox + (me.x / S - x0) * d,
      Y = (y1 + 1 - me.y / S) * d;
    g.save();
    g.translate(X, Y);
    g.rotate(me.a);
    g.beginPath();
    g.moveTo(0, -15);
    g.lineTo(10, 11);
    g.lineTo(-10, 11);
    g.closePath();
    g.fillStyle = v('--sale');
    g.strokeStyle = v('--bg');
    g.lineWidth = 4;
    g.stroke();
    g.fill();
    g.restore();
  };
  return {
    root,
    update() {
      const idx = world.idx;
      if (!idx) return;
      pace();
      const ms = latency();
      answers.wait.textContent = ms == null ? '\u2013' : `${ms} ms`;
      answers.asks.textContent = String(net.files);
      answers.from.textContent = net.from || 'this computer';
      const b = idx.bytes ?? { shapes: 0, photos: 0, sharp: 0 },
        all = b.shapes + b.photos + b.sharp,
        chip = onChip(scene),
        used = chip.shapes + chip.photos,
        top = Math.max(all, net.bytes, used),
        on = [...tiles.values()].filter((t) => t.g).length;
      const put = (id: string, n: string, s: string, v: number) => {
        cells[id].n.textContent = n;
        cells[id].s.textContent = s;
        cells[id].bar.style.width = `${Math.max(0.5, (v / top) * 100)}%`;
      };
      put(
        'disk',
        all ? size(all) : 'unknown',
        `shapes ${size(b.shapes)}, photos ${size(b.photos)}, sharp photos ${size(b.sharp)}`,
        all,
      );
      put(
        'sent',
        size(net.bytes),
        `${net.files} files${all ? `, ${((net.bytes / all) * 100).toFixed(net.bytes / all < 0.1 ? 1 : 0)}% of the town` : ''}`,
        net.bytes,
      );
      put(
        'chip',
        size(used),
        `${on} of ${idx.tiles.length} squares: shapes ${size(chip.shapes)}, photos ${size(chip.photos)}`,
        used,
      );
      const acres = (idx.tiles.length * S * S) / 4046.86;
      per.textContent = all
        ? `Per acre: ${size((b.shapes + b.photos) / acres)} for shapes and basic photos, ${size(all / acres)} with sharp photos. The town is ${Math.round(acres).toLocaleString('en-US')} acres.`
        : '';
      log.replaceChildren(
        ...net.log
          .slice(-7)
          .reverse()
          .map((f) =>
            el(
              'li',
              {},
              el('code', { textContent: f.name }),
              el('span', { textContent: `${size(f.bytes)}, ${Math.round(f.ms)} ms` }),
            ),
          ),
      );
      draw(idx.tiles);
    },
  };
}
