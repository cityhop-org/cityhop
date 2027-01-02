// The dev server in a copy of the repository without us/, as it is right after cloning. Everything it needs is copied, because it looks
// for us/ beside itself.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { cpSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const ROOT = join(import.meta.dirname, '../..');
test('without county files the dev server says there are none, and keeps going', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'serve-'));
  for (const f of ['serve.mjs', 'need-node.mjs', 'ts.mjs']) cpSync(join(ROOT, 'tools', f), join(dir, 'tools', f));
  cpSync(join(ROOT, 'worker'), join(dir, 'worker'), { recursive: true });
  for (const f of ['package.json', 'web', 'node_modules']) symlinkSync(join(ROOT, f), join(dir, f)); // only read
  const port = 20000 + (process.pid % 20000),
    server = spawn(process.execPath, [join(dir, 'tools/serve.mjs'), String(port)], {
      stdio: ['ignore', 'pipe', 'inherit'],
    });
  t.after(() => {
    server.kill();
    rmSync(dir, { recursive: true });
  });
  await new Promise((done) => server.stdout.once('data', done));
  const at = `http://127.0.0.1:${port}/`,
    list = await fetch(at + 'us/versions/36.json');
  assert.equal(list.status, 200);
  assert.deepEqual(await list.json(), {});
  assert.equal((await fetch(at)).status, 200, 'still there for the next question');
});
