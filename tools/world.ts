// Reads the long form of a building (docs/world.md), for tools and tests. Never for the browser: the checker alone is 41 KB.
import { Ajv } from 'ajv';
import type { Building } from '../schemas/world/building.ts';
import schema from '../schemas/world/building.schema.json' with { type: 'json' };

const ajv = new Ajv({ allErrors: true });
// True for a building as the schema says, and TypeScript then knows what is in it
export const isBuilding = ajv.compile<Building>(schema);

// What is wrong with it, as [where, what]. Nothing when it is right
export function problems(x: unknown): [where: string, what: string][] {
  if (isBuilding(x)) return [];
  return (isBuilding.errors ?? []).map((e) => [e.instancePath, e.message ?? e.keyword]);
}

export function readBuilding(text: string): Building {
  const x: unknown = JSON.parse(text);
  if (isBuilding(x)) return x;
  throw new Error(`Not a building: ${ajv.errorsText(isBuilding.errors)}`);
}
