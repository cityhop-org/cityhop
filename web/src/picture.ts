// "Take a picture": the ride stands still, the game takes its time for one picture, and that can be saved. Loaded with the first click.
import { el } from './element.ts';
import type { graphics } from './graphics.ts';
export function pictures(camera: ReturnType<typeof graphics>) {
  let rider = true;
  const words = el('p'),
    bar = el('progress', { max: 1, value: 0, ariaLabel: 'How far the picture is' }),
    button = (textContent: string, onclick: () => void) => el('button', { type: 'button', textContent, onclick }),
    save = button('Save', () => {
      camera.keep((blob) => {
        const url = URL.createObjectURL(blob);
        el('a', {
          href: url,
          download: `cityhop-${document.title
            .replace('Cityhop: ', '')
            .toLowerCase()
            .replace(/[^a-z]+/g, '-')
            .replace(/^-|-$/g, '')}.png`,
        }).click();
        setTimeout(() => {
          URL.revokeObjectURL(url);
        }, 1000);
      });
    }),
    alone = button('Without the rider', () => {
      rider = !rider;
      alone.textContent = rider ? 'Without the rider' : 'With the rider';
      take();
    }),
    back = button('Back to the ride', close),
    box = el('div', { id: 'shot', className: 'p', role: 'status', hidden: true }, words, bar, save, alone, back);
  let timer = 0;
  document.body.append(box);
  function tell() {
    const k = camera.taken();
    bar.value = k;
    save.disabled = k < 1;
    words.textContent = k < 1 ? 'Everything stands still while the picture gets better.' : 'The picture is ready.';
    if (k >= 1) clearInterval(timer);
  }
  function take() {
    clearInterval(timer);
    camera.shoot(rider).catch((e: unknown) => {
      console.error(e);
      close();
    });
    tell();
    timer = setInterval(tell, 200);
  }
  function close() {
    clearInterval(timer);
    box.hidden = true;
    document.body.classList.remove('bare', 'shooting');
    camera.ride();
  }
  box.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Escape') close();
  });
  return () => {
    document.body.classList.add('bare', 'shooting');
    box.hidden = false;
    take();
    back.focus();
  };
}
