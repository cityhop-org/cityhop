// The strip under the search box: directions slide past a fixed pointer in the middle as you turn.
const NAMES: Record<number, string | undefined> = {
    0: 'N',
    45: 'NE',
    90: 'E',
    135: 'SE',
    180: 'S',
    225: 'SW',
    270: 'W',
    315: 'NW',
  },
  WIDE = 150; // degrees visible at once
export const degrees = (a: number) => ((((a * 180) / Math.PI) % 360) + 360) % 360;
// What is on the strip for a heading: [{deg, at, name}], where "at" goes from 0 (left end) to 1 (right end).
export function marks(deg: number, wide = WIDE) {
  const out: { deg: number; at: number; name: string }[] = [];
  for (let d = Math.ceil((deg - wide / 2) / 15) * 15; d <= deg + wide / 2; d += 15) {
    const n = ((d % 360) + 360) % 360;
    out.push({ deg: n, at: (d - deg) / wide + 0.5, name: NAMES[n] || '' });
  }
  return out;
}
export function compass(canvas: HTMLCanvasElement) {
  let was = '',
    ink: ((name: string) => string) | undefined;
  return (a: number) => {
    const deg = degrees(a),
      w = canvas.clientWidth,
      h = canvas.clientHeight;
    if (!w) return;
    const theme = String(document.documentElement.dataset.theme),
      now = `${deg.toFixed(1)}${w}${theme}`;
    if (now === was) return; // nothing moved
    if (!was.endsWith(theme) || !ink) {
      const css = getComputedStyle(document.documentElement);
      ink = (n) => css.getPropertyValue(n).trim();
    }
    was = now;
    const k = devicePixelRatio || 1;
    if (canvas.width !== Math.round(w * k) || canvas.height !== Math.round(h * k)) {
      canvas.width = Math.round(w * k);
      canvas.height = Math.round(h * k);
    }
    const g = canvas.getContext('2d');
    if (!g) return;
    g.setTransform(k, 0, 0, k, 0, 0);
    g.clearRect(0, 0, w, h);
    g.shadowColor = 'rgba(0,0,0,.75)';
    g.shadowBlur = 4 * k;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    for (const m of marks(deg)) {
      const x = m.at * w,
        main = m.name.length === 1;
      g.globalAlpha = Math.min(1, Math.min(m.at, 1 - m.at) * 6);
      if (m.name) {
        g.font = `600 ${main ? 13 : 10}px ${ink('--ui')}`;
        g.fillStyle = m.name === 'N' ? '#6ee79a' : '#fff';
        g.fillText(m.name, x, h / 2 + 3);
      } else {
        g.fillStyle = 'rgba(255,255,255,.7)';
        g.fillRect(Math.round(x), h / 2, 1, 6);
      }
    }
    g.globalAlpha = 1;
    g.fillStyle = '#fff';
    g.beginPath();
    g.moveTo(w / 2 - 4, 0);
    g.lineTo(w / 2 + 4, 0);
    g.lineTo(w / 2, 5);
    g.fill();
    canvas.setAttribute('aria-label', `Heading ${Math.round(deg) % 360} degrees`);
  };
}
