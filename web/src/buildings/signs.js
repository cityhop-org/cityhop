// All shop signs of one tile: names in plain bold letters on one shared picture, so a tile's signs cost one draw call.
import * as T from '../../vendor/three.module.min.js';
import {mSign} from '../materials.js';
import {at} from './kit.js';

const ROW = 56, FONT = '700 40px system-ui, sans-serif';
export function signs(list) {
  if (!list.length) return null;
  const c = document.createElement('canvas'), g = c.getContext('2d');
  let x = 0, y = 0; c.width = 1024; g.font = FONT; // resizing a canvas resets its font
  const spots = list.map(s => { const w = Math.min(1016, Math.ceil(g.measureText(s.name).width) + 10); if (x + w > 1024) { x = 0; y += ROW; } const o = {x, y, w}; x += w + 4; return o; });
  c.height = Math.min(4096, y + ROW); g.font = FONT; g.textBaseline = 'middle';
  const pos = [], nor = [], uv = [], idx = [];
  list.forEach((s, i) => {
    const o = spots[i]; if (o.y + ROW > c.height) return;
    g.fillStyle = s.color; g.fillText(s.name, o.x + 5, o.y + ROW / 2, o.w - 10);
    const w = Math.min(s.w, s.h * 1.9 * o.w / ROW), h = w * ROW / o.w, n = pos.length / 3; // keep the letters' shape
    for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { const p = at(s.W, s.s + a * w / 2, s.z + b * h / 2, .24); pos.push(p[0], p[2], -p[1]); nor.push(s.W.dy, 0, s.W.dx); uv.push((o.x + (a > 0 ? o.w : 0)) / 1024, 1 - (o.y + (b < 0 ? ROW : 0)) / c.height); }
    idx.push(n, n + 1, n + 2, n, n + 2, n + 3);
  });
  const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8;
  const b = new T.BufferGeometry(); b.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); b.setAttribute('normal', new T.Float32BufferAttribute(nor, 3)); b.setAttribute('uv', new T.Float32BufferAttribute(uv, 2)); b.setIndex(idx);
  return new T.Mesh(b, mSign(t));
}
