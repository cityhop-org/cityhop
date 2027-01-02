// Runs in the page: what is wrong with how a panel or window is laid out, in words. For tests/smoke/margins.test.mjs.
// box: its selector. phone: whether fingers have to hit what is in it.
export function edges([box, phone]) {
  const TIGHT = 8, // px that words keep from the right edge
    TOUCH = 32, // px, the least a finger needs
    p = document.querySelector(box);
  if (!p) return [`${box} is not there`];
  const out = [],
    shown = (e) => e.checkVisibility({ opacityProperty: true, visibilityProperty: true }),
    say = (e) => {
      const words = e.textContent.trim().replace(/\s+/g, ' ').slice(0, 40);
      return `<${e.tagName.toLowerCase()}${e.id ? '#' + e.id : ''}> "${words || (e.ariaLabel ?? '')}"`;
    },
    words = (e) => {
      // The lines of text in there, as boxes.
      const all = [],
        walk = document.createTreeWalker(e, NodeFilter.SHOW_TEXT);
      for (let t = walk.nextNode(); t; t = walk.nextNode()) {
        const in_ = t.parentElement;
        if (!t.data.trim() || !shown(in_) || in_.closest('.closer,.sr,option,style,.tip,.tag,svg')) continue;
        const r = document.createRange();
        r.selectNodeContents(t);
        for (const b of r.getClientRects()) if (b.width > 1 && b.height > 1) all.push({ b, e: in_ });
      }
      return all;
    },
    // What scrolls or hides by itself inside the panel, and the panel: the part of them that can be seen.
    frame = (e) => {
      for (let q = e; q !== p; q = q.parentElement) if (getComputedStyle(q).overflowX !== 'visible') return q;
      return p;
    },
    h = p.querySelector('h2,legend'),
    title = h && shown(h) ? words(h)[0]?.b.left : undefined,
    b = p.getBoundingClientRect(),
    k = b.width / p.offsetWidth, // the text size someone chose makes all of it larger
    right = b.left + (p.clientLeft + p.clientWidth) * k;
  if (p.scrollWidth > p.clientWidth + 1) out.push(`scrolls sideways by ${p.scrollWidth - p.clientWidth} px`);
  if (b.left < -1 || b.top < -1 || b.right > innerWidth + 1 || b.bottom > innerHeight + 1)
    out.push('goes off the screen');
  // Nothing begins before the title does, or runs into the right edge.
  const left = title ?? b.left + 8;
  for (const { b: w, e } of words(p)) {
    if (frame(e) !== p) continue;
    if (w.left < left - 1) out.push(`begins ${Math.round(left - w.left)} px left of the title: ${say(e)}`);
    if (w.right > right - TIGHT + 1) out.push(`ends ${Math.round(right - w.right)} px from the edge: ${say(e)}`);
  }
  // Rows of one list, and the small titles of one panel, begin at the same place.
  const same = (all, what) => {
    const at = all.flatMap((e) => {
      const w = words(e).filter((x) => frame(x.e) === frame(e));
      const first = [...e.querySelectorAll('input,svg,select')]
        .filter(shown)
        .map((x) => x.getBoundingClientRect().left);
      return w.length ? [[Math.min(...w.map((x) => x.b.left), ...first), e]] : [];
    });
    for (const [x, e] of at)
      if (Math.abs(x - at[0][0]) > 1.5) out.push(`${what} begins ${Math.round(x - at[0][0])} px off: ${say(e)}`);
  };
  for (const list of p.querySelectorAll('ul,ol')) {
    const rows = [...list.children].filter(shown),
      tops = rows.map((r) => r.getBoundingClientRect());
    if (rows.length > 1 && tops.every((r, i) => !i || r.top >= tops[i - 1].bottom - 1)) same(rows, 'a row');
  }
  if (p.tagName === 'ASIDE') same([...p.querySelectorAll('h3')].filter(shown), 'a small title');
  // No word is cut off, and a finger can hit what there is to press.
  for (const e of p.querySelectorAll('*')) {
    const s = getComputedStyle(e);
    if (!shown(e) || e.closest('svg,.sr')) continue;
    // A name with an ellipsis is whole in its tooltip, or after a click on its row.
    const whole = s.textOverflow === 'ellipsis' && e.closest('[title],[aria-expanded],[role=option]');
    if (!whole && ['hidden', 'clip'].includes(s.overflowX) && e.scrollWidth > e.clientWidth + 1 && e.textContent.trim())
      out.push(`cut off: ${say(e)}`);
    if (!phone || !e.matches('button,select,summary,a[href],input:not([type=checkbox],[type=radio])')) continue;
    if (s.display === 'inline') continue; // a link in a sentence
    const r = e.getBoundingClientRect(),
      wide = getComputedStyle(e, '::after'),
      high = Math.max(r.height, wide.position === 'absolute' ? parseFloat(wide.height) || 0 : 0);
    if (high < TOUCH - 0.5) out.push(`only ${Math.round(high)} px high: ${say(e)}`);
  }
  return [...new Set(out)];
}
