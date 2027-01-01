// The lit flat under a click, and what the card says about where it is. Apart from lit-flats.ts, because the first picture does without it.
import type { Piece } from './lit-flats.ts';
import type { Path } from './flat-walls.ts';
import { sideOf } from './flat-rules.ts';

const CLOSE = 0.6; // metres from a piece that still count as a click on it
// How far (x, y) is from a path.
function awayFrom({ points, closed }: Path, x: number, y: number) {
  let best = Infinity;
  points.forEach(([a, b], i) => {
    if (!closed && i === points.length - 1) return;
    const [c, d] = points[(i + 1) % points.length],
      dx = c - a,
      dy = d - b,
      u = Math.max(0, Math.min(1, ((x - a) * dx + (y - b) * dy) / (dx * dx + dy * dy || 1)));
    best = Math.min(best, Math.hypot(a + dx * u - x, b + dy * u - y));
  });
  return best;
}
// The piece at a spot on the walls, z metres above the sea.
export function pieceAt(pieces: Piece[], x: number, y: number, z: number, ok: (p: Piece) => boolean): Piece | null {
  const near = pieces.filter((p) => z > p.low - 0.1 && z < p.high + 0.1 && ok(p)),
    far = (p: Piece) => Math.min(...p.paths.map((path) => awayFrom(path, x, y)));
  const at = (kind: Piece['kind']) => near.find((p) => p.kind === kind && far(p) < CLOSE);
  return at('flat') ?? at('floor') ?? null;
}
// Where the piece is, for the card, and why it is a guess. Short, so that the mark behind it stays on the same line.
export function whereabouts({ kind, at, lines }: Piece): { text: string; why: string } {
  const one = at.storeys > 1 ? `Floors ${at.floor} and ${at.floor + at.storeys - 1}` : `Floor ${at.floor}`,
    floor = at.top ? 'Top floor' : one,
    side = at.lines.length === 1 ? sideOf(at.lines[0], lines.plan.perFloor) : undefined,
    unknown = `${floor}, side not known`;
  if (kind === 'floor')
    return {
      text: unknown,
      why: 'The sale does not say clearly which part of the floor it is, so a line marks the whole floor',
    };
  const many = lines.perFloor,
    wide =
      `It is drawn as wide as one of about ${many} ${many > 1 ? 'flats' : 'flat'} on a floor, a number ` +
      (lines.seen ? 'from the other flats sold here' : 'from the size of the floor');
  if (side) return { text: `${floor}, perhaps the ${side}`, why: `${at.lines[0]} may stand for ${side}. ${wide}` };
  const joined = at.lines.length > 1 ? `. ${at.lines.join(' and ')} look like flats made into one` : '';
  return {
    text: unknown,
    why: `The place on the wall is a guess. Flats with the same letter or number are usually above each other, but no public record says on which side. ${wide}${joined}`,
  };
}
