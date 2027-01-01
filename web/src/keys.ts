// Who gets a key: the ride, or the control that has the focus. A panel can stay open while riding, so only real typing holds the ride back.
export const typing = (e: Event) =>
  e.target instanceof Element && e.target.matches('input:not([type=checkbox]),select,textarea');
// For a panel beside the city. Space and Enter press the control that has the focus, every other key goes on to the ride. After a click with
// the mouse the focus is let go, so the next key rides. Someone who uses the keyboard keeps their place.
export function rideOn(box: HTMLElement) {
  let mouse = false;
  const free = () => {
    const at = document.activeElement;
    if (mouse && at instanceof HTMLElement && box.contains(at)) at.blur();
  };
  box.addEventListener('pointerdown', () => (mouse = true));
  box.addEventListener('change', free);
  box.addEventListener('click', (e) => {
    if (e.target instanceof Element && e.target.closest('button')) free();
  });
  for (const n of ['keydown', 'keyup'] as const)
    box.addEventListener(n, (e) => {
      mouse = false;
      const press = e.key === ' ' || e.key === 'Enter';
      if (press && e.target instanceof Element && e.target.closest('button,a,input,summary')) e.stopPropagation();
    });
}
