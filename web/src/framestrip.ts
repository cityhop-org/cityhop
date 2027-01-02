// The rolling graph of frame times at the bottom of the readout, for while you ride. G shows and hides it.
import { frames, health } from './frames.ts';
import { fields, isNumber } from './read.ts';
const N = 240,
  H = 26,
  TOP = 50; // frames shown, height in px, and the ms at the top edge
// How long the graphics chip itself took, where the browser will say. One question at a time; the answer comes a few frames later.
const isTimer = fields({ TIME_ELAPSED_EXT: isNumber, GPU_DISJOINT_EXT: isNumber });
export function chipClock(gl: WebGLRenderingContext | WebGL2RenderingContext) {
  const x: unknown = gl.getExtension('EXT_disjoint_timer_query_webgl2');
  if (!isTimer(x) || !('createQuery' in gl)) return null;
  let asked: WebGLQuery | null = null,
    open = false,
    spot = 0;
  return {
    start(at: number) {
      if (asked) {
        if (!gl.getQueryParameter(asked, gl.QUERY_RESULT_AVAILABLE)) return;
        if (!gl.getParameter(x.GPU_DISJOINT_EXT))
          frames.chip[spot] = Number(gl.getQueryParameter(asked, gl.QUERY_RESULT)) / 1e6;
        gl.deleteQuery(asked);
      }
      asked = gl.createQuery();
      spot = at;
      gl.beginQuery(x.TIME_ELAPSED_EXT, asked);
      open = true;
    },
    stop() {
      if (open) {
        gl.endQuery(x.TIME_ELAPSED_EXT);
        open = false;
      }
    },
  };
}
// The numbers beside the graph, from the last 240 frames.
export function summary(f = frames) {
  const gaps = [...f.gap].filter((g) => g > 0 && g < 2000),
    chip = [...f.chip].filter((c) => c > 0).sort((a, b) => a - b),
    sum = (a: number[]) => a.reduce((t, v) => t + v, 0);
  return {
    fps: gaps.length ? Math.round((1000 * gaps.length) / sum(gaps)) : 0,
    late: sum([...f.late]),
    worst: Math.round(Math.max(0, ...gaps)),
    work: health().load * 0.167,
    chip: chip.length ? chip[chip.length >> 1] : null,
    files: sum([...f.files]),
  };
}
// One line under the graph: what went wrong in the last 4 seconds, or where the time goes when nothing did. In pieces, the important one first: one
// that has no room is left out whole, see .paced in style.css.
export function words(
  s: Pick<ReturnType<typeof summary>, 'late' | 'worst' | 'work' | 'chip'>,
  cause: string,
  hasChip: boolean,
) {
  if (s.late) return [`${s.late} late`, `worst ${s.worst} ms`, cause];
  const unknown = hasChip ? '\u2026' : 'n/a';
  return ['0 late', `code ${s.work.toFixed(1)} ms`, `chip ${s.chip == null ? unknown : s.chip.toFixed(1) + ' ms'}`];
}
export function frameStrip(root: HTMLElement, hasChip: boolean) {
  const c = document.createElement('canvas'),
    line = document.createElement('div'),
    pieces = [0, 1, 2].map(() => document.createElement('span')),
    r = Math.min(2, devicePixelRatio || 1);
  line.className = 'paced';
  line.append(...pieces);
  root.append(c, line);
  c.setAttribute('role', 'img');
  c.setAttribute('aria-label', 'How long each of the last 240 frames took');
  c.width = N * r;
  c.height = H * r;
  const g = c.getContext('2d');
  root.title =
    'Gray: each frame. Green: our own code. Orange: late. Blue: a file arrived. The line is 60 frames a second.';
  return () => {
    if (!g) return;
    const css = getComputedStyle(document.documentElement),
      v = (n: string) => css.getPropertyValue(n).trim(),
      y = (ms: number) => Math.min(H, (ms / TOP) * H),
      col = { warn: v('--warn'), gap: v('--line-strong'), work: v('--brand'), file: v('--sale'), line: v('--muted') };
    g.setTransform(r, 0, 0, r, 0, 0);
    g.clearRect(0, 0, N, H);
    for (let i = 0; i < N; i++) {
      const k = (frames.at + 1 + i) % N,
        gap = y(frames.gap[k]),
        work = y(frames.work[k]);
      g.fillStyle = frames.late[k] ? col.warn : col.gap;
      g.fillRect(i, H - gap, 1, gap);
      g.fillStyle = col.work;
      g.fillRect(i, H - work, 1, work);
      if (frames.files[k]) {
        g.fillStyle = col.file;
        g.fillRect(i, 0, 1, 4);
      }
    }
    g.fillStyle = col.line;
    g.globalAlpha = 0.6;
    g.fillRect(0, H - y(16.7), N, 0.5);
    g.globalAlpha = 1;
    words(summary(), frames.cause, hasChip).forEach((w, i) => (pieces[i].textContent = w));
  };
}
