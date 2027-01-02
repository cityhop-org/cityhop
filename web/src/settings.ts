// The "Customize" window: what to show on screen. Every change applies at once and is remembered in this browser.
import type { Config } from './config.ts';
import { ui, setConfig, resetConfig, onConfig } from './config.ts';
import { TYPES } from './place-types.ts';
import { FLIGHT, BUNNY } from './flight.ts';
import { el } from './element.ts';
import { CHOICES } from './graphics.ts';
import { dialog } from './panel.ts';
// The settings that hold this kind of value.
type Having<V> = { [K in keyof Config]: Config[K] extends V ? K : never }[keyof Config];
const put = <K extends keyof Config>(k: K, v: Config[K]) => {
  const change: Partial<Config> = {};
  change[k] = v;
  setConfig(change);
};

const PRESETS: Record<string, Partial<Config>> = {
  Everything: {
    hud: 'full',
    markers: 'names',
    distance: 400,
    types: {
      food: true,
      coffee: true,
      shop: true,
      fuel: true,
      bank: true,
      health: true,
      civic: true,
      home: true,
      building: true,
    },
    listings: true,
    links: true,
    traffic: true,
    pedestrians: true,
    minimap: true,
    compass: true,
    position: true,
    speed: true,
    data: true,
  },
  'House hunting': {
    hud: 'full',
    prices: true,
    minimap: true,
    compass: true,
    markers: 'near',
    distance: 250,
    types: {
      food: true,
      coffee: true,
      shop: true,
      fuel: false,
      bank: false,
      health: true,
      civic: true,
      home: true,
      building: false,
    },
    listings: true,
    links: true,
    traffic: true,
    pedestrians: true,
    position: true,
    speed: false,
    data: false,
  },
  'Just ride': {
    hud: 'off',
    minimap: false,
    compass: false,
    markers: 'off',
    listings: false,
    links: false,
    traffic: true,
    pedestrians: true,
    position: false,
    speed: true,
    data: false,
  },
};

// Makes the window and gives back how to open it. main.ts does both with the first click on its button.
export function settings() {
  const sync: (() => void)[] = [];
  const check = (text: string, get: () => boolean, set: (on: boolean) => void) => {
    const i: HTMLInputElement = el('input', {
      type: 'checkbox',
      onchange: () => {
        set(i.checked);
      },
    });
    sync.push(() => (i.checked = get()));
    return el('label', {}, i, text);
  };
  const flag = (k: Having<boolean>, text: string) =>
    check(
      text,
      () => ui[k],
      (v) => {
        put(k, v);
      },
    );
  const choose = <K extends Having<string | number>>(
    k: K,
    text: string,
    options: [value: Config[K], label: string, km?: string][],
  ) => {
    const s: HTMLSelectElement = el(
      'select',
      {
        onchange: () => {
          if (s.selectedIndex >= 0) put(k, options[s.selectedIndex][0]);
        },
      },
      ...options.map(([v, t]) => new Option(t, String(v))),
    );
    sync.push(() => (s.value = String(ui[k])));
    return el('label', {}, el('span', { textContent: text }), s);
  };
  // One of a few, each with a sentence that says what it does.
  const pick = <K extends Having<string>>(k: K, options: { id: Config[K]; name: string; about: string }[]) =>
    options.map(({ id, name, about }) => {
      const i: HTMLInputElement = el('input', {
        type: 'radio',
        name: k,
        onchange: () => {
          put(k, id);
        },
      });
      sync.push(() => (i.checked = ui[k] === id));
      return el('label', { className: 'grade' }, i, el('span', {}, el('b', { textContent: name }), about));
    });
  const group = (t: string, ...k: Node[]) => el('fieldset', {}, el('legend', { textContent: t }), ...k);
  const { show } = dialog(
    { id: 'custom', title: 'Customize' },
    [],
    el(
      'div',
      { className: 'row' },
      ...Object.keys(PRESETS).map((n) =>
        el('button', {
          type: 'button',
          textContent: n,
          onclick: () => {
            setConfig(PRESETS[n]);
          },
        }),
      ),
      el('button', { type: 'button', textContent: 'Reset', onclick: resetConfig }),
    ),
    el(
      'div',
      { className: 'cols' },
      group(
        'Look',
        choose('theme', 'Theme', [
          ['terminal', 'Terminal'],
          ['simple', 'Simple'],
        ]),
        choose('scale', 'Text size', [
          [0.9, 'Small'],
          [1, 'Normal'],
          [1.2, 'Large'],
          [1.4, 'Extra large'],
        ]),
        choose('units', 'Speed in', [
          ['mph', 'mph'],
          ['km/h', 'km/h'],
        ]),
      ),
      group('Graphics', ...pick('graphics', CHOICES)),
      group(
        'Places',
        choose('markers', 'Show as', [
          ['near', 'Names up close'],
          ['icons', 'Icons only'],
          ['names', 'All names'],
          ['off', 'Nothing'],
        ]),
        choose('distance', 'Up to', [
          [120, '120 m'],
          [250, '250 m'],
          [400, '400 m'],
          [600, '600 m'],
        ]),
        ...Object.entries(TYPES).map(([k, [t]]) =>
          check(
            t,
            () => ui.types[k],
            (v) => {
              setConfig({ types: { [k]: v } });
            },
          ),
        ),
      ),
      group(
        'Homes and traffic',
        flag('prices', 'Typical prices'),
        flag('listings', 'Homes sold, for rent and sale'),
        flag('links', 'Zillow and Redfin links'),
        flag('traffic', 'Simulated traffic'),
        flag('pedestrians', 'Simulated pedestrians'),
      ),
      group(
        'Sound',
        flag('sound', 'Sound of the ride and the place'),
        choose('volume', 'Volume', [
          [0.3, 'Very quiet'],
          [0.45, 'Quiet'],
          [0.6, 'Normal'],
          [0.8, 'Loud'],
          [1, 'Very loud'],
        ]),
        flag('clicks', 'With clicks of the interface'),
        el('p', { textContent: 'Made up by your browser from the map. It is not how a place really sounds.' }),
      ),
      group(
        'Controls',
        choose('build', 'Runner build', [
          [0.85, 'Slim'],
          [1, 'Medium'],
          [1.25, 'Broad'],
        ]),
        choose('turn', 'Turning', [
          [0.6, 'Slow'],
          [1, 'Normal'],
          [1.5, 'Quick'],
        ]),
        choose('gravity', 'Strength of gravity', [
          [0.17, 'Moon'],
          [1, 'Real'],
          [2.5, 'Strong'],
          [4, 'Very strong'],
        ]),
        choose('climb', 'Climb', FLIGHT.climb[1]),
        choose('air', 'Air speed', FLIGHT.air[1]),
        flag('hover', 'Rocket hovers when you let go'),
        choose('fast', 'Bunny top speed', BUNNY.fast[1]),
        flag('float', 'Bunny flies without gravity'),
        flag('walls', 'Solid buildings, for every ride'),
      ),
      group(
        'Status panel',
        choose('hud', 'Readout', [
          ['compact', 'Small'],
          ['full', 'Full'],
          ['off', 'Hidden'],
        ]),
        flag('minimap', 'Map'),
        flag('bigMap', 'Large map'),
        flag('position', 'Coordinates and zip'),
        flag('speed', 'Speed and distance'),
        flag('compass', 'Compass'),
        flag('data', 'Download and fps'),
        flag('graph', 'Frame graph'),
        flag('photos', 'Tint by photo quality'),
      ),
    ),
    el('p', { textContent: 'Press H while riding to hide or show everything on screen.' }),
  );
  onConfig(() => {
    for (const f of sync) f();
  });
  return show;
}
