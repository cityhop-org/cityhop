// Writes the TypeScript types of schemas/world/ beside the schemas: make schema. tests/js/schema.test.mjs fails when they are old.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { compileFromFile } from 'json-schema-to-typescript';

const FOLDER = join(import.meta.dirname, '../schemas/world');
export const TYPES = join(FOLDER, 'building.ts');
export const types = () =>
  compileFromFile(join(FOLDER, 'building.schema.json'), {
    bannerComment: '// Made from building.schema.json by make schema. Change that file, not this one.',
    style: { singleQuote: true, printWidth: 120 },
  });
if (import.meta.main) writeFileSync(TYPES, await types());
