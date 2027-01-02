// Whether something other than homes sold shows over the homes. Small, because everybody has it: the rest is in lenses.ts and over-homes.ts.
import type { Config, Show } from './config.ts';
import { ui } from './config.ts';
import { active } from './filter.ts';
// What shows now. Who switched the homes sold off before there was a choice still sees none.
export const showing = ({ show, listings }: Pick<Config, 'show' | 'listings'>): Show =>
  show === 'sold' && !listings ? 'none' : show;
export const lensNow = () => {
  const s = showing(ui);
  return s === 'sold' || s === 'none' ? null : s;
};
// Also a filter that asks the tax records needs the rest.
export const lensNeeded = () => lensNow() !== null || active().some((f) => f.fact);
