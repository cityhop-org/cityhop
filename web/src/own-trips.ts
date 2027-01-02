// The place on the home card for the trips to someone's own places, and the button that lets them enter one. Small: what works the trips out
// is only loaded for someone who has a place, and the panel with the click that opens it.
import type { Home, Point } from './types.ts';
import { el } from './element.ts';
import { myPlaces, onMine } from './my-places.ts';
import { countyAt } from './county.ts';
import { toLatLon } from './geo.ts';
const ROW = 54,
  REST = 72; // pixels of a trip, and of what stands around them. Kept free, so that nothing moves when they come
export function ownTrips() {
  let home: { at: Point; county: string } | null = null,
    panel: Promise<{ toggle: (open?: boolean) => void }> | null = null;
  const open = el('button', {
      type: 'button',
      className: 'own',
      onclick: () => {
        panel ??= import('./my-places-panel.ts').then((m) => m.myPlacesPanel(open));
        panel
          .then((p) => {
            p.toggle();
          })
          .catch((e: unknown) => {
            panel = null;
            console.warn('The panel did not come', e);
          });
      },
    }),
    root = el('div', { className: 'trips near' });
  open.setAttribute('aria-expanded', 'false');
  // Moving the button takes the focus from it, so it gets that back.
  const calmly = (change: () => void) => {
    const had = document.activeElement === open;
    change();
    if (had) open.focus({ preventScroll: true });
  };
  const draw = () => {
    const n = myPlaces().length,
      about = home;
    open.textContent = n ? 'Change your places' : 'How long to work? Add a place';
    root.style.minHeight = n ? `${n * ROW + REST}px` : '';
    if (!n || !about) {
      calmly(() => {
        root.replaceChildren(open);
      });
      return;
    }
    import('./drive-part.ts')
      .then((m) => {
        if (about !== home || !myPlaces().length) return;
        calmly(() => {
          root.replaceChildren(...m.driveParts(about, open));
        });
      })
      .catch((e: unknown) => {
        console.warn('The trips did not come', e);
      });
  };
  // Above what is nearby once there are trips, and below it while there is only the button.
  let near: HTMLElement | null = null;
  const place = (part = near) => {
    near = part;
    if (!near?.parentElement) return;
    if (myPlaces().length) near.before(root);
    else near.after(root);
  };
  onMine(() => {
    calmly(() => {
      place();
    });
    draw();
  });
  return {
    root,
    place,
    about(q: Home) {
      home = { at: toLatLon(...q.at), county: countyAt(...q.at) };
      root.replaceChildren();
      draw();
    },
  };
}
