// Walls of two buildings in one plane, both facing the same way: the graphics chip then draws now one, now the other, and they flicker.
// Looks at the triangles that are drawn, not at the code that makes them, so it finds every way in which it can go wrong.
// Runs in Node and, sent there as text, in the page. So it may not use anything from outside itself.
//   buildings  [{n, position, index}], one for each building, index being only its own corners
//   answer     [{a, b, area}], square metres of wall that two buildings share
export function onePlane(buildings) {
  const NEAR = 0.05, // metres
    WIDE = 0.5, // metres: neighbours on a map often overlap by a hand, which nobody sees
    LEAST = 6; // square metres: a porch or a sign may touch the house next door
  const read = ({ n, position: p, index }) => {
    const q = { n, x0: 1e9, x1: -1e9, y0: 1e9, y1: -1e9, planes: new Map() };
    for (let i = 0; i + 2 < index.length; i += 3) {
      const [a, b, c] = [index[i] * 3, index[i + 1] * 3, index[i + 2] * 3];
      const ux = p[b] - p[a],
        uh = p[b + 1] - p[a + 1],
        uy = p[b + 2] - p[a + 2],
        vx = p[c] - p[a],
        vh = p[c + 1] - p[a + 1],
        vy = p[c + 2] - p[a + 2];
      const nx = uh * vy - uy * vh,
        nh = uy * vx - ux * vy,
        ny = ux * vh - uh * vx,
        l = Math.hypot(nx, nh, ny);
      if (l < 1e-3 || Math.abs(nh / l) > 0.01) continue; // roofs and ground
      const X = nx / l,
        Y = ny / l,
        d = p[a] * X + p[a + 2] * Y,
        along = [a, b, c].map((k) => p[k + 2] * X - p[k] * Y),
        high = [a, b, c].map((k) => p[k + 1]);
      for (const k of [a, b, c]) {
        q.x0 = Math.min(q.x0, p[k]);
        q.x1 = Math.max(q.x1, p[k]);
        q.y0 = Math.min(q.y0, p[k + 2]);
        q.y1 = Math.max(q.y1, p[k + 2]);
      }
      const key = `${X.toFixed(3)} ${Y.toFixed(3)} ${d.toFixed(2)}`,
        own = q.planes.get(key) ?? { X, Y, d, boxes: new Map() },
        box = [Math.min(...along), Math.max(...along), Math.min(...high), Math.max(...high)];
      own.boxes.set(box.map((v) => v.toFixed(2)).join(), box); // two triangles of one rectangle count once
      q.planes.set(key, own);
    }
    return q;
  };
  const shared = (p, q) => {
    if (p.X * q.X + p.Y * q.Y < 0.9999) return 0;
    let sum = 0;
    for (const b of q.boxes.values()) {
      // The ends of b as p sees them: how far along p, and how far in front of it.
      const ends = [b[0], b[1]].map((t) => {
        const x = q.X * q.d - q.Y * t,
          y = q.Y * q.d + q.X * t;
        return { s: y * p.X - x * p.Y, out: x * p.X + y * p.Y - p.d };
      });
      if (ends[1].s - ends[0].s < WIDE) continue;
      const out = (s) => ends[0].out + ((ends[1].out - ends[0].out) * (s - ends[0].s)) / (ends[1].s - ends[0].s);
      for (const a of p.boxes.values()) {
        const s0 = Math.max(a[0], ends[0].s),
          s1 = Math.min(a[1], ends[1].s),
          h = Math.min(a[3], b[3]) - Math.max(a[2], b[2]);
        if (s1 - s0 >= WIDE && h >= 0.05 && Math.abs(out((s0 + s1) / 2)) < NEAR) sum += (s1 - s0) * h;
      }
    }
    return sum;
  };
  const list = buildings.map(read).sort((a, b) => a.x0 - b.x0),
    out = [];
  list.forEach((a, i) => {
    for (let j = i + 1; j < list.length && list[j].x0 < a.x1 + 1; j++) {
      const b = list[j];
      if (b.y0 > a.y1 + 1 || a.y0 > b.y1 + 1) continue;
      let area = 0;
      for (const p of a.planes.values()) for (const q of b.planes.values()) area += shared(p, q);
      if (area > LEAST) out.push({ a: a.n, b: b.n, area: Math.round(area) });
    }
  });
  return out;
}
