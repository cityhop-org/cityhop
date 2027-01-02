// The panel with saved homes: a short list, and two to four of them side by side. Loaded with the first click on its button.
import type { SavedHome } from './saved.ts';
import type { Cell, Drives, Line } from './saved-words.ts';
import type * as Trips from './trips.ts';
import type { Go } from './nearby.ts';
import { NOTE, onSaved, remove, removed, restore, savedHomes, stays, write } from './saved.ts';
import { asText, compare, day, glance, nameOf, SALE, UNKNOWN } from './saved-words.ts';
import { myPlaces, onMine } from './my-places.ts';
import { isHere, linkTo, openSaved, showSaved, standAt } from './saved-home.ts';
import { el } from './home-parts.ts';
import { hopTo } from './hop.ts';
import { say } from './share.ts';
import { panel } from './panel.ts';
import { FIRST } from './town.ts';
const MANHATTAN = '36061', // New York's own map is this county
  FEW = 2,
  MANY = 4;
interface Game {
  go: Go; // moves the rider
  card: () => Promise<{ openAt: (x: number, y: number, flat?: string) => Promise<boolean> }>;
}
// A small ~ or dot after a value. What it means is read aloud, and said once below the table.
const sign = (kind: string, text: string, meaning: string) =>
  el(
    'i',
    { className: kind },
    text && el('span', { textContent: text, ariaHidden: 'true' }),
    el('span', { className: 'sr', textContent: ` (${meaning})` }),
  );
export function savedPanel(button: HTMLElement, { go, card }: Game) {
  let chosen: string[] | null = null, // ids, null: nobody has chosen yet, so the first few
    side = false; // side by side
  const asked = new Set<string>(); // trips by car
  const undo = el('div', { className: 'undo', hidden: true }),
    body = el('div', { className: 'in' }),
    both = el('button', { type: 'button', className: 'main' }),
    copy = el('button', { type: 'button' }),
    text = el('textarea', {
      className: 'text',
      readOnly: true,
      hidden: true,
      ariaLabel: 'Your list as text, to copy by hand',
    }),
    where = el('p', { className: 'src where' }),
    legend = el(
      'p',
      { className: 'src marks' },
      el('i', { className: 'best' }),
      'lowest, closest or quickest ',
      el('i', { className: 'est', textContent: '~' }),
      'not certain.',
    ),
    foot = el('footer', {}, el('div', { className: 'do' }, both, copy), legend, text),
    { box, title, toggle } = panel(
      {
        id: 'saved',
        title: 'Saved homes',
        what: 'saved homes',
        button,
        // First out of a note, then out of the panel.
        escape(on) {
          if (!(on instanceof HTMLTextAreaElement)) return false;
          title.focus();
          return true;
        },
        changed(open) {
          undo.hidden = true;
          asked.clear(); // what did not come is asked for again
          if (open) draw();
        },
      },
      where,
      undo,
      body,
      foot,
    );
  undo.setAttribute('role', 'status');
  const picked = () => {
    const all = savedHomes(),
      ids = chosen ?? all.slice(0, MANY).map((h) => h.id);
    return all.filter((h) => ids.includes(h.id));
  };
  const visit = (h: SavedHome) => (e: MouseEvent) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button) return;
    e.preventDefault();
    if (!isHere(h)) {
      hopTo(linkTo(h));
      return;
    }
    const bad = go(standAt(h));
    if (bad) {
      say(bad);
      return;
    }
    toggle(false);
    void card()
      .then((c) => openSaved(h, go, c))
      .then((there) => {
        if (!there) say('There is no home on the map at that spot any more. What you saved is still in your list.');
      });
  };
  const goThere = (h: SavedHome) =>
    el('a', {
      className: 'go',
      href: linkTo(h),
      textContent: 'Go there',
      ariaLabel: `Go to ${nameOf(h)}`,
      onclick: visit(h),
    });
  const noteOf = (h: SavedHome) => {
    const t = el('textarea', {
      value: h.note,
      rows: 1,
      maxLength: NOTE,
      placeholder: 'Add a note',
      ariaLabel: `Your note about ${nameOf(h)}`,
      oninput: () => {
        write(h.id, t.value);
      },
    });
    return t;
  };
  const name = (h: SavedHome) => [nameOf(h), h.facts.about && sign('est', '~', 'estimated address')];
  const row = (h: SavedHome, several: boolean, full: boolean) => {
    const tick = el('input', {
      type: 'checkbox',
      checked: picked().includes(h),
      ariaLabel: `Compare ${nameOf(h)}`,
      onchange: () => {
        const ids = picked().map((p) => p.id);
        chosen = tick.checked ? [...ids, h.id] : ids.filter((id) => id !== h.id);
        draw();
        body.querySelector<HTMLElement>(`[data-id="${h.id}"] input`)?.focus();
      },
    });
    tick.disabled = full && !tick.checked;
    const li = el(
      'li',
      {},
      el(
        'label',
        {},
        several && tick,
        el(
          'span',
          {},
          el('b', {}, ...name(h)),
          el('small', { className: 'price', textContent: glance(h.facts) }),
          el('small', { textContent: h.county }),
        ),
      ),
      noteOf(h),
      el(
        'div',
        { className: 'row' },
        goThere(h),
        el('button', {
          type: 'button',
          textContent: 'Remove',
          ariaLabel: `Remove ${nameOf(h)}`,
          onclick: () => {
            remove(h.id);
            tellUndo();
          },
        }),
        el('small', { textContent: `Facts from ${day(h.seen)}` }),
      ),
    );
    li.dataset.id = h.id;
    return li;
  };
  function tellUndo() {
    const h = removed();
    undo.hidden = !h;
    if (!h) return;
    const back = el('button', {
      type: 'button',
      textContent: 'Undo',
      onclick: () => {
        if (!restore()) {
          undo.replaceChildren('Your list is full. Remove another home first.');
          return;
        }
        undo.hidden = true;
        body.querySelector<HTMLElement>(`[data-id="${h.id}"] a`)?.focus();
      },
    });
    undo.replaceChildren(el('span', { textContent: `Removed: ${nameOf(h)}` }), back);
    back.focus();
  }
  const value = (c: Cell, best: string) =>
    el(
      'td',
      { className: c.text ? '' : 'none' },
      c.text || UNKNOWN,
      c.unsure && sign('est', '~', 'not certain'),
      c.best && sign('best', '', best),
      c.more && el('small', { textContent: c.more }),
    );
  const head = (label: string, scope: string) => {
    const h = el('th', { textContent: label });
    h.setAttribute('scope', scope);
    return h;
  };
  const line = (l: Line) =>
    el(
      'tr',
      { className: [l.first && 'first', l.label === SALE && 'big'].filter(Boolean).join(' ') },
      head(l.label, 'row'),
      ...l.cells.map((c) => value(c, l.best)),
    );
  // The trips by car to the places someone entered. They come one by one, and the table is drawn again with each.
  let trips: typeof Trips | null = null;
  const placeOf = ({ at, town }: SavedHome) => ({ at, county: town === FIRST ? MANHATTAN : town });
  function drivesOf(homes: readonly SavedHome[]): Drives[] {
    const mine = myPlaces(),
      m = trips;
    if (!mine.length) return [];
    if (!m) {
      void import('./trips.ts').then((got) => {
        trips = got;
        draw();
      });
      return mine.map(({ name }) => ({ name, trips: homes.map(() => ({ drive: undefined, rush: null })) }));
    }
    return mine.map((p) => ({
      name: p.name,
      trips: homes.map((h) => {
        const key = `${h.id} ${p.at.join()}`;
        if (!asked.has(key)) {
          asked.add(key);
          void m.tripTo(placeOf(h), p).then(redraw);
        }
        return m.tripNow(placeOf(h), p);
      }),
    }));
  }
  function table(homes: SavedHome[]) {
    const tops = homes.map((h) => {
      const th = head('', 'col');
      th.append(el('b', {}, ...name(h).flatMap((n) => n || [])), goThere(h));
      return th;
    });
    const lines = compare(homes, drivesOf(homes));
    return el(
      'table',
      {},
      el('thead', {}, el('tr', {}, el('td'), ...tops)),
      el(
        'tbody',
        {},
        ...lines.map(line),
        el('tr', { className: 'first' }, head('Your note', 'row'), ...homes.map((h) => el('td', {}, noteOf(h)))),
        el(
          'tr',
          {},
          head('Facts from', 'row'),
          ...homes.map((h) => el('td', { className: 'date', textContent: day(h.seen) })),
        ),
      ),
    );
  }
  function draw() {
    if (box.hidden) return;
    const all = savedHomes(),
      some = picked();
    side &&= some.length >= FEW;
    box.classList.toggle('wide', side);
    box.style.setProperty('--n', String(some.length));
    title.textContent = side ? `${some.length} homes side by side` : 'Saved homes';
    both.hidden = all.length < FEW;
    both.disabled = some.length < FEW;
    both.textContent = side ? 'Back to the list' : `Compare ${some.length < FEW ? '' : some.length}`.trim();
    both.title = both.disabled ? 'Choose two to four homes' : '';
    foot.hidden = !all.length;
    copy.textContent = 'Copy as text';
    text.hidden = true;
    where.textContent = stays()
      ? 'Kept in this browser only. No account, and your list is not sent anywhere. Clearing your browser data removes it.'
      : 'This browser does not let us keep your list, so it is gone when you close the page.';
    legend.hidden = !side;
    where.hidden = side;
    if (side) {
      body.replaceChildren(table(some));
      return;
    }
    if (!all.length) {
      body.replaceChildren(
        el('p', {
          className: 'empty',
          textContent:
            'None yet. Click a home, then \u201cSave\u201d on its card. With two or more you can compare them here.',
        }),
      );
      return;
    }
    body.replaceChildren(el('ul', {}, ...all.map((h) => row(h, all.length >= FEW, some.length >= MANY))));
  }
  both.onclick = () => {
    side = !side;
    undo.hidden = true;
    draw();
    box.scrollTop = 0;
    title.focus({ preventScroll: true });
  };
  const copyText = async () => {
    const homes = side ? picked() : savedHomes(),
      t = asText(homes, side ? drivesOf(homes) : []);
    try {
      await navigator.clipboard.writeText(t);
      copy.textContent = 'Copied';
    } catch {
      text.hidden = false;
      text.value = t;
      text.select();
    }
  };
  copy.onclick = () => void copyText();
  // Not while someone writes a note: the box they write in would be made again under their hands.
  function redraw() {
    const on = document.activeElement;
    if (!(on instanceof HTMLTextAreaElement && box.contains(on))) draw();
  }
  onSaved(redraw);
  onMine(redraw);
  showSaved();
  // The county this page was opened with can be far behind by now. A link back to it differs only after the #, which loads nothing.
  addEventListener('hashchange', () => {
    if (location.hash.startsWith('#saved=')) location.reload();
  });
  return { toggle };
}
