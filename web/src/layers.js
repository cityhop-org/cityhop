// Extra data drawn over the city, such as school results. Each layer describes itself, so a new one needs no code here.
// data/layers.json.gz: [{id, name, about, source, url, license, updated, updated_by, on, records: [[x, y, name, value], ...]}, ...]
import { gz } from './net.js';
import { DATA } from './town.js';
import { at } from './world.js';
import { on } from './sources.js';
import { ui, setConfig } from './config.js';
export const layers = [];
export const shown = (l, choices = ui.layers) =>
  choices.includes('-' + l.id) ? false : choices.includes('+' + l.id) || l.on;
export const choose = (l, on) =>
  setConfig({ layers: [...ui.layers.filter((c) => c.slice(1) !== l.id), (on ? '+' : '-') + l.id] });
export async function loadLayers() {
  if (!on('layers') || layers.length) return layers;
  const all = await gz(DATA + 'layers.json.gz').catch(() => []);
  layers.push(...all);
  for (const l of all)
    l.places = l.records.map(([x, y, name, value]) => ({
      x,
      y,
      name: value + ' · ' + name,
      cat: l.id === 'schools' ? 'school' : '',
      type: 'layer',
      layer: l,
    }));
  return layers;
}
// Places of the layers that are on, near the rider. Heights are only known where squares are loaded.
export function layerPlaces(me, far) {
  const out = [];
  if (on('layers'))
    for (const l of layers)
      if (shown(l))
        for (const p of l.places) {
          const d = Math.hypot(p.x - me.x, p.y - me.y);
          if (d < far) {
            const h = at(p.x, p.y);
            if (h != null) {
              p.z = h + 14;
              out.push({ p, d });
            }
          }
        }
  return out;
}
const el = (t, p = {}, ...k) => {
  const e = Object.assign(document.createElement(t), p);
  e.append(...k);
  return e;
};
export const credit = (l) => [
  el('a', { href: l.url, textContent: l.source, target: '_blank', rel: 'noopener noreferrer' }),
  `. Updated ${l.updated}, added by ${l.updated_by}.`,
];
export function layerSwitches(root) {
  if (layers.length) root.hidden = false;
  const boxes = layers.map((l) => {
    const i = el('input', { type: 'checkbox', checked: shown(l), onchange: () => choose(l, i.checked) });
    root.append(el('label', {}, i, l.name), el('p', {}, l.about + ' ', ...credit(l)));
    return [l, i];
  });
  return () => boxes.forEach(([l, i]) => (i.checked = shown(l)));
}
