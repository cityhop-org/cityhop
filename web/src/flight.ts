// Quick rocket controls in the side panel. They change the same settings as the Customize window.
import { ui, setConfig, onConfig } from './config.js';
export const FLIGHT = {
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
export const BUNNY = {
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
      [true, 'Off'],
      [false, 'On'],
    ],
  ],
};
export function flight(root, choices = FLIGHT) {
  const all = [];
  for (const [k, [title, options]] of Object.entries(choices)) {
    const t = document.createElement('div'),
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
        setConfig({ [k]: v });
        b.blur();
      };
      all.push([b, k, v, mi, km || mi]);
      g.append(b);
    }
    root.append(t, g);
  }
  onConfig(() =>
    all.forEach(([b, k, v, mi, km]) => {
      b.textContent = ui.units === 'mph' ? mi : km;
      b.setAttribute('aria-pressed', ui[k] === v);
    }),
  );
}
