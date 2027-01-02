// Quick rocket controls in the side panel. They change the same settings as the Customize window.
import { ui, setConfig, onConfig } from './config.ts';
import type { Config } from './config.ts';
type Numbers = 'climb' | 'air' | 'fast';
type Switches = 'hover' | 'float' | 'walls';
type Options<V> = [title: string, options: [value: V, mi: string, km?: string][]];
type Choices = Partial<Record<Numbers, Options<number>> & Record<Switches, Options<boolean>>>;
export const FLIGHT: Record<'climb' | 'air', Options<number>> & Record<'hover', Options<boolean>> = {
  climb: [
    'Climb and dive',
    [
      [12, 'Gentle'],
      [25, 'Normal'],
      [60, 'Fast'],
    ],
  ],
  air: [
    'Speed in the air',
    [
      [134, '300 mph', '480 km/h'],
      [268, '600 mph', '965 km/h'],
      [536, '1,200 mph', '1,930 km/h'],
    ],
  ],
  hover: [
    'When you let go',
    [
      [false, 'Fall'],
      [true, 'Hover'],
    ],
  ],
};
// The same for the bunny, in metres per second.
export const BUNNY: Record<'fast', Options<number>> & Record<'float', Options<boolean>> = {
  fast: [
    'Top speed in the air',
    [
      [134, '300 mph', '480 km/h'],
      [447, '1,000 mph', '1,610 km/h'],
      [894, '2,000 mph', '3,220 km/h'],
    ],
  ],
  float: [
    'Gravity',
    [
      [false, 'On'],
      [true, 'Off'],
    ],
  ],
};
// And for every ride.
export const WALLS: Record<'walls', Options<boolean>> = {
  walls: [
    'Buildings',
    [
      [true, 'Solid'],
      [false, 'Ride through'],
    ],
  ],
};
export function flight(root: HTMLElement, choices: Choices = FLIGHT) {
  const all: [b: HTMLButtonElement, k: Numbers | Switches, v: number | boolean, mi: string, km: string][] = [];
  const add = <V extends number | boolean>(
    k: Numbers | Switches,
    choice: Options<V> | undefined,
    change: (v: V) => Partial<Config>,
  ) => {
    if (!choice) return;
    const [title, options] = choice,
      t = document.createElement('div'),
      g = document.createElement('div');
    t.className = 'mini';
    t.textContent = title;
    g.className = 'seg thin';
    g.setAttribute('role', 'group');
    g.setAttribute('aria-label', title);
    for (const [v, mi, km] of options) {
      const b = document.createElement('button');
      b.type = 'button';
      b.onclick = () => {
        setConfig(change(v));
        b.blur();
      };
      all.push([b, k, v, mi, km || mi]);
      g.append(b);
    }
    root.append(t, g);
  };
  add('climb', choices.climb, (climb) => ({ climb }));
  add('air', choices.air, (air) => ({ air }));
  add('hover', choices.hover, (hover) => ({ hover }));
  add('fast', choices.fast, (fast) => ({ fast }));
  add('float', choices.float, (float) => ({ float }));
  add('walls', choices.walls, (walls) => ({ walls }));
  onConfig(() => {
    for (const [b, k, v, mi, km] of all) {
      b.textContent = ui.units === 'mph' ? mi : km;
      b.setAttribute('aria-pressed', String(ui[k] === v));
    }
  });
}
