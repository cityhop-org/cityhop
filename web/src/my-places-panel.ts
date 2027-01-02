// The panel where someone enters their own places: work, family, or something else. Loaded with the first click on its button.
import { el } from './element.ts';
import { panel } from './panel.ts';
import { now } from './county.ts';
import { forget, keep, MOST, myPlaces, onMine } from './my-places.ts';
import { lookup } from './lookup.ts';
import type { Hit } from './lookup.ts';
const CSS = `
#mine{zoom:var(--k,1);--panel:var(--bg);right:16px;top:70px;width:340px;max-width:calc(100vw - 32px);max-height:calc((100vh - 150px)/var(--k,1));overflow:auto;padding:0 0 14px;z-index:3;font-size:14px;line-height:20px}
#mine h2{padding:12px 48px 2px 18px;font:600 16px/24px var(--ui);letter-spacing:0;text-transform:none;color:var(--text);outline:0}#mine :is(p,ul){margin:0;padding:0;list-style:none}#mine p{padding:0 18px;font-size:13px;color:var(--muted)}#mine small{display:block;font-size:13px;color:var(--muted)}
#mine .have{padding-top:10px}#mine .have li{display:flex;align-items:flex-start;gap:12px;padding:8px 18px;border-top:1px solid var(--line)}#mine .have div{flex:1;min-width:0;overflow-wrap:anywhere}#mine .have b{font-weight:600}#mine .have button{min-height:40px;padding:0;border:0;background:none;color:var(--text);font:13px/20px var(--ui);letter-spacing:0;text-transform:none;text-decoration:underline;text-underline-offset:3px}
#mine form{padding:12px 18px 0;border-top:1px solid var(--line)}#mine .have+form{margin-top:4px}#mine .what{display:flex;gap:6px;margin-bottom:10px}#mine .what button{flex:1;min-height:40px;padding:0 6px;border-color:var(--line);letter-spacing:0;text-transform:none;font-size:13px}#mine .what [aria-pressed=true]{background:var(--on);border-color:var(--on);color:var(--on-ink)}
#mine input{display:block;width:100%;min-height:42px;padding:0 11px;border:1px solid var(--line-strong);border-radius:var(--r-in);background:none;color:var(--text);font:14px/20px var(--ui)}#mine input::placeholder{color:var(--muted);opacity:1}
#mine .hits button{display:block;width:100%;min-height:44px;padding:8px 18px;border:0;border-radius:0;background:none;color:var(--text);font:14px/20px var(--ui);letter-spacing:0;text-align:left;text-transform:none}#mine .hits :is(button:hover,button:focus-visible){background:color-mix(in srgb,var(--text) 8%,transparent)}#mine .say{padding:8px 18px 0;min-height:28px}
/* The card comes back when this is closed. */
body:has(#mine:not([hidden])) #home{visibility:hidden}
@media(max-width:700px){#mine{left:0;right:0;top:auto;bottom:0;width:auto;max-width:none;max-height:calc(80dvh/var(--k,1));padding-bottom:calc(14px + env(safe-area-inset-bottom))}#mine input{font-size:16px}}
`;
const NAMES = ['Work', 'Family', 'Other'],
  PAUSE = 350; // milliseconds without typing
let made: ReturnType<typeof build> | null = null;
// There is one, whoever asks: the home card, or the panel for what shows over homes. button: what opened it first.
export const myPlacesPanel = (button: HTMLElement) => (made ??= build(button));
function build(button: HTMLElement) {
  document.head.append(el('style', { textContent: CSS }));
  let kind = NAMES[0],
    turn = 0,
    pause: ReturnType<typeof setTimeout> | undefined;
  const have = el('ul', { className: 'have' }),
    say = el('p', { className: 'say' }),
    hits = el('ul', { className: 'hits' }),
    input = el('input', {
      type: 'search',
      name: 'my-place',
      placeholder: 'Address, town or place',
      ariaLabel: 'Where it is',
      autocomplete: 'off',
      spellcheck: false,
      oninput: () => {
        clearTimeout(pause);
        pause = setTimeout(() => void look(), PAUSE);
      },
    }),
    kinds = NAMES.map((name) =>
      el('button', {
        type: 'button',
        textContent: name,
        onclick: () => {
          kind = name;
          draw();
          input.focus();
        },
      }),
    ),
    what = el('div', { className: 'what' }, ...kinds),
    form = el(
      'form',
      {
        onsubmit: (e) => {
          e.preventDefault();
          clearTimeout(pause);
          void look();
        },
      },
      what,
      input,
    );
  what.setAttribute('role', 'group');
  what.setAttribute('aria-label', 'What it is');
  say.setAttribute('role', 'status');
  const { title, toggle } = panel(
    {
      id: 'mine',
      title: 'Places that matter to you',
      what: 'your places',
      button,
      changed(open) {
        if (!open) return;
        kind = NAMES.find((n) => !myPlaces().some((p) => p.name === n)) ?? NAMES[0];
        clear();
        draw();
      },
    },
    el('p', {
      textContent: 'Each home then says how long the drive is. They stay in this browser.',
    }),
    have,
    form,
    say,
    hits,
  );
  function clear() {
    turn++;
    clearTimeout(pause);
    input.value = say.textContent = '';
    hits.replaceChildren();
  }
  function choose(h: Hit) {
    if (h.ask) {
      input.value = h.ask;
      void look();
      return;
    }
    const kept = keep({
      name: kind === 'Other' ? h.title.slice(0, 40) : kind,
      title: h.title,
      sub: h.sub,
      at: [+h.at[0].toFixed(6), +h.at[1].toFixed(6)],
      county: h.county,
    });
    clear();
    if (kept) {
      toggle(false);
      button.focus();
    } else say.textContent = 'This browser does not let us keep it, so it is gone when you close the page.';
  }
  async function look() {
    const q = input.value.trim(),
      mine = ++turn;
    if (q.length < 3) {
      hits.replaceChildren();
      say.textContent = '';
      return;
    }
    say.textContent = 'Looking\u2026';
    const r = await lookup(q, now.county ?? '36061').catch(() => null);
    if (mine !== turn) return;
    say.textContent = r ? r.say : 'The lists did not come. Try again.';
    hits.replaceChildren(
      ...(r?.hits ?? []).map((h) =>
        el(
          'li',
          {},
          el(
            'button',
            {
              type: 'button',
              onclick: () => {
                choose(h);
              },
            },
            h.title,
            el('small', { textContent: h.sub }),
          ),
        ),
      ),
    );
  }
  function draw() {
    const all = myPlaces();
    have.replaceChildren(
      ...all.map((p) =>
        el(
          'li',
          {},
          el(
            'div',
            {},
            el('b', { textContent: p.name }),
            el('small', { textContent: p.name === p.title ? p.sub : `${p.title}, ${p.sub}` }),
          ),
          el('button', {
            type: 'button',
            textContent: 'Remove',
            ariaLabel: `Remove ${p.name}`,
            onclick: () => {
              forget(p.name);
              title.focus();
            },
          }),
        ),
      ),
    );
    have.hidden = !all.length;
    const full = all.length >= MOST;
    form.hidden = full;
    if (full) say.textContent = 'Remove one to enter another.';
    kinds.forEach((b, n) => {
      b.setAttribute('aria-pressed', String(NAMES[n] === kind));
    });
  }
  onMine(() => {
    say.textContent = '';
    draw();
  });
  return { toggle };
}
