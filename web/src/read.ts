// Checks for data from outside: map files, settings a person saved, the address bar. It comes in as `unknown`, and a check looks at all of it
// before the code may call it a square or a sale. So a check has to be true: never write one that looks at less than it promises.
// Build them from small ones: list(tuple(isNumber, isString)) is [[1, 'a'], [2, 'b'], ...].
export type Check<T> = (x: unknown) => x is T;
export type Of<C> = C extends Check<infer T> ? T : never;

export const isNumber = (x: unknown): x is number => typeof x === 'number';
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
// Text that holds JSON, such as what a browser keeps for us. null when it is no JSON at all.
export function parsed(text: string | null): unknown {
  try {
    return text === null ? null : JSON.parse(text);
  } catch {
    return null;
  }
}
