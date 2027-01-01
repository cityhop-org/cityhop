// Lets Node run our .ts files: node --import ./tools/run-ts.mjs <file>. Node 22.18 and newer can do that by itself, and then this does
// nothing. Delete it, and `load` in ts.mjs, once nobody uses an older Node.
import { register } from 'node:module';
if (!process.features.typescript) {
  process.setSourceMapsEnabled(true);
  register('./ts.mjs', import.meta.url);
}
