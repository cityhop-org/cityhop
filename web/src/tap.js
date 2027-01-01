// Tells a tap from a drag. A press that stays put and ends soon is a tap; one that moves or is held drives the rider instead.
// It is never both, so clicking a home does not move you and steering never opens a card.
export const STILL = 8,
  HOLD = 400; // pixels, milliseconds
export function press() {
  let p = null;
  return {
    down(e, now) {
      if (p && p.id !== e.pointerId) {
        p.tap = false;
        return false;
      }
      p = { id: e.pointerId, x: e.clientX, y: e.clientY, t: now, tap: !e.button };
      return true;
    }, // a second finger is not a tap
    move(e) {
      if (p && e.pointerId === p.id && Math.hypot(e.clientX - p.x, e.clientY - p.y) > STILL) p.tap = false;
    },
    drives: (now) => !!p && (!p.tap || now - p.t > HOLD),
    mine: (e) => p?.id === e.pointerId,
    up(e, now) {
      const tap = p?.id === e.pointerId && e.type !== 'pointercancel' && p.tap && now - p.t <= HOLD;
      if (p?.id === e.pointerId) p = null;
      return tap;
    },
  };
}
