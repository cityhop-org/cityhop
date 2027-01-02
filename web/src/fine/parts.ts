// What comes from extra/ and most/: Ultra has the first, Max both.
import type * as Extra from './extra/index.ts';
import type * as Most from './most/index.ts';
export type Parts = typeof Extra & Partial<typeof Most>;
