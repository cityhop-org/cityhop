// Extra data drawn over the city, such as school results. Each layer describes itself, so a new one needs no code here.
// data/layers.json.gz: [{id, name, about, source, url, license, updated, updated_by, on, records: [[x, y, name, value], ...]}, ...]
import { isLayers } from './formats.ts';
import type { LayerFile } from './formats.ts';
import type { Place } from './types.ts';
import { gz } from './net.ts';
import { DATA } from './town.ts';
import { at } from './world.ts';
import { on } from './sources.ts';
import { ui, setConfig } from './config.ts';
export interface Layer extends LayerFile {
  places: LayerPlace[];
}
// One of its records as a label in the view. z is 0 until the ground below it is known.
export interface LayerPlace extends Place {
  layer: Layer;
}
export const layers: Layer[] = [];
export const shown = (l: { id: string; on: boolean }, choices = ui.layers) =>
  choices.includes('-' + l.id) ? false : choices.includes('+' + l.id) || l.on;
export const choose = (l: { id: string }, on: boolean) => {
  setConfig({ layers: [...ui.layers.filter((c) => c.slice(1) !== l.id), (on ? '+' : '-') + l.id] });
};
export async function loadLayers() {
  if (!on('layers') || layers.length) return layers;
  const all = await gz(DATA + 'layers.json.gz', isLayers).catch((): LayerFile[] => []);
  for (const file of all) {
    const l: Layer = { ...file, places: [] };
    l.places = l.records.map(([x, y, name, value]) => ({
      x,
      y,
      z: 0,
      name: value + ' · ' + name,
      cat: l.id === 'schools' ? 'school' : '',
      type: 'layer',
      layer: l,
    }));
    layers.push(l);
  }
  return layers;
}
// Places of the layers that are on, near the rider. Heights are only known where squares are loaded.
export function layerPlaces(me: { x: number; y: number }, far: number) {
  const out: { p: LayerPlace; d: number }[] = [];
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
const el = <K extends keyof HTMLElementTagNameMap>(
  t: K,
  p: Partial<HTMLElementTagNameMap[K]> = {},
  ...k: (Node | string)[]
): HTMLElementTagNameMap[K] => {
  const e = Object.assign(document.createElement(t), p);
  e.append(...k);
  return e;
};
export const credit = (l: LayerFile) => [
  el('a', { href: l.url, textContent: l.source, target: '_blank', rel: 'noopener noreferrer' }),
  `. Updated ${l.updated}, added by ${l.updated_by}.`,
];
export function layerSwitches(root: HTMLElement) {
  if (layers.length) root.hidden = false;
  const boxes = layers.map((l): [Layer, HTMLInputElement] => {
    const i: HTMLInputElement = el('input', {
      type: 'checkbox',
      checked: shown(l),
      onchange: () => {
        choose(l, i.checked);
      },
    });
    root.append(el('label', {}, i, l.name), el('p', {}, l.about + ' ', ...credit(l)));
    return [l, i];
  });
  return () => {
    boxes.forEach(([l, i]) => (i.checked = shown(l)));
  };
}
