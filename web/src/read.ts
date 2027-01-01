// Checks for data from outside: map files, settings a person saved, the address bar. It comes in as `unknown`, and a check looks at all of it
// before the code may call it a square or a sale. So a check has to be true: never write one that looks at less than it promises.
// Build them from small ones: list(tuple(isNumber, isString)) is [[1, 'a'], [2, 'b'], ...].
// A check can also say how to save a file that does not pass: `mend` gives a copy without the bad parts, and that is checked again. So one bad
// record does not take a whole county away. Only a file that did not pass is mended, so a good one costs nothing extra. See net.ts.
export type Mend = (x: unknown) => unknown;
export type Check<T> = ((x: unknown) => x is T) & { mend?: Mend };
export type Of<C> = C extends Check<infer T> ? T : never;

// Finite: JSON has no NaN, but 1e999 is read as Infinity.
export const isNumber = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
// 0, 1, 2 and so on: a count, or a place in a file.
export const isCount = (x: unknown): x is number => Number.isInteger(x) && isNumber(x) && x >= 0;
// Both ends are fine too.
export const between =
  (low: number, high: number): Check<number> =>
  (x): x is number =>
    isNumber(x) && x >= low && x <= high;
export const isString = (x: unknown): x is string => typeof x === 'string';
export const isBoolean = (x: unknown): x is boolean => typeof x === 'boolean';
export const isObject = (x: unknown): x is Record<string, unknown> =>
  typeof x === 'object' && x !== null && !Array.isArray(x);

export const list =
  <T>(is: Check<T>): Check<T[]> =>
  (x): x is T[] =>
    Array.isArray(x) && x.every((v) => is(v));
export const table =
  <T>(is: Check<T>): Check<Record<string, T>> =>
  (x): x is Record<string, T> =>
    isObject(x) && Object.values(x).every((v) => is(v));
// May be missing.
export const maybe =
  <T>(is: Check<T>): Check<T | undefined> =>
  (x): x is T | undefined =>
    x === undefined || is(x);
export const orNull =
  <T>(is: Check<T>): Check<T | null> =>
  (x): x is T | null =>
    x === null || is(x);
export const oneOf =
  <const T extends string | number | boolean>(...all: T[]): Check<T> =>
  (x): x is T =>
    all.some((a) => a === x);
// A list whose places each have a meaning of their own. More at the end is fine: that is how a file format grows.
export const tuple =
  <S extends Check<unknown>[]>(...parts: S): Check<{ [K in keyof S]: Of<S[K]> }> =>
  (x): x is { [K in keyof S]: Of<S[K]> } =>
    Array.isArray(x) && parts.every((is, i) => is(x[i]));
// An object with at least these fields. Ones it has besides are fine.
export const fields = <S extends Record<string, Check<unknown>>>(parts: S): Check<{ [K in keyof S]: Of<S[K]> }> => {
  const all = Object.entries(parts);
  return (x): x is { [K in keyof S]: Of<S[K]> } => isObject(x) && all.every(([k, is]) => is(x[k]));
};

export const isNumbers = list(isNumber);

// The same check, with a way to mend what does not pass.
export const mending = <T>(is: Check<T>, mend: Mend): Check<T> =>
  Object.assign((x: unknown): x is T => is(x), { mend });
// x when it passes, or once it is mended. Else undefined.
export function saved<T>(is: Check<T>, x: unknown): T | undefined {
  if (is(x)) return x;
  const y = is.mend?.(x);
  return is(y) ? y : undefined;
}
// What passes of a list or a table, mended where that helps. Anything else stays as it is, for the check to refuse.
export const sift =
  (is: Check<unknown>): Mend =>
  (x) => {
    if (Array.isArray(x)) return x.map((v) => saved(is, v)).filter((v) => v !== undefined);
    if (!isObject(x)) return x;
    const good: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(x)) {
      const y = saved(is, v);
      if (y !== undefined) good[k] = y;
    }
    return good;
  };
// For a field that may be missing: better none than a bad one.
export const spare =
  (is: Check<unknown>): Mend =>
  (x) =>
    saved(is, x);
// Mends these fields of an object, each in its own way.
export const mendFields =
  (parts: Record<string, Mend>): Mend =>
  (x) =>
    isObject(x) ? { ...x, ...Object.fromEntries(Object.entries(parts).map(([k, mend]) => [k, mend(x[k])])) } : x;
// Text that holds JSON, such as what a browser keeps for us. null when it is no JSON at all.
export function parsed(text: string | null): unknown {
  try {
    return text === null ? null : JSON.parse(text);
  } catch {
    return null;
  }
}
