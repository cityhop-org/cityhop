// Tells a tap from a drag. A press that stays put and ends soon is a tap; one that moves or is held drives the rider instead.
// It is never both, so clicking a home does not move you and steering never opens a card.
export const STILL = 8,
  HOLD = 400; // pixels, milliseconds
// Of the event, only what is looked at.
type Where = Pick<PointerEvent, 'pointerId' | 'clientX' | 'clientY'>;
type Id = Pick<PointerEvent, 'pointerId'>;
interface Press {
  id: number;
  x: number;
  y: number;
  t: number;
  tap: boolean;
}
export function press() {
  let p: Press | null = null;
  return {
    down(e: Where & Pick<PointerEvent, 'button'>, now: number) {
      if (p && p.id !== e.pointerId) {
        p.tap = false;
        return false;
      }
      p = { id: e.pointerId, x: e.clientX, y: e.clientY, t: now, tap: !e.button };
      return true;
    }, // a second finger is not a tap
    move(e: Where) {
      if (p && e.pointerId === p.id && Math.hypot(e.clientX - p.x, e.clientY - p.y) > STILL) p.tap = false;
    },
    drives: (now: number) => !!p && (!p.tap || now - p.t > HOLD),
    // Nothing is pressed any more, whatever was heard of it.
    drop() {
      p = null;
    },
    mine: (e: Id) => p?.id === e.pointerId,
    up(e: Id & Pick<PointerEvent, 'type'>, now: number) {
      const tap = p?.id === e.pointerId && e.type !== 'pointercancel' && p.tap && now - p.t <= HOLD;
      if (p?.id === e.pointerId) p = null;
      return tap;
    },
  };
}
