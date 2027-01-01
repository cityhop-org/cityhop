// Is the lint as strict as we say? Feeds it a file of mistakes, in which the comment at the end of a line names the rules that must
// notice it, and fails when one is let through.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  copyFileSync,
  globSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '../..'),
  box = mkdtempSync(join(tmpdir(), 'lint-'));
// What Oxlint finds in a folder, asked as `make lint` does: [{file, line, rule, text}]
function findings(folder) {
  const args = ['--disable-nested-config', '-f', 'json'],
    done = spawnSync(join(ROOT, 'node_modules/.bin/oxlint'), args, { cwd: folder, encoding: 'utf8', maxBuffer: 1e9 });
  assert.equal(done.status, 1, `Oxlint did not run, or let everything through:\n${done.stdout}${done.stderr}`);
  return JSON.parse(done.stdout).diagnostics.map((d) => ({
    file: d.filename,
    line: d.labels[0]?.span.line,
    rule: /\((.+)\)$/.exec(d.code ?? '')?.[1] ?? 'error',
    text: d.message,
  }));
}
after(() => rmSync(box, { recursive: true }));

test('no mistake gets through', () => {
  for (const d of ['web/src', 'worker', 'tools']) mkdirSync(join(box, d), { recursive: true });
  for (const f of ['.oxlintrc.json', 'tsconfig.json']) copyFileSync(join(ROOT, f), join(box, f));
  symlinkSync(join(ROOT, 'node_modules'), join(box, 'node_modules')); // Oxlint looks for its type checker beside the code
  const other = 'export const one = 1;\nexport const two = 2;\nexport interface Three {\n  a: number;\n}\n',
    bad = (kind) => readFileSync(join(ROOT, `tests/fixtures/lint/bad.${kind}.txt`), 'utf8'),
    files = { 'web/src/bad.ts': bad('ts'), 'worker/bad.ts': bad('ts'), 'tools/bad.mjs': bad('mjs') };
  for (const [name, text] of Object.entries(files)) writeFileSync(join(box, name), text);
  for (const d of ['web/src', 'worker']) writeFileSync(join(box, d, 'other.ts'), other);
  writeFileSync(join(box, 'web/src/badName.ts'), other);
  writeFileSync(join(box, 'web/src/long.ts'), 'console.log(1);\n'.repeat(1001));
  const branches = 'if (one) console.log(1);\n'.repeat(15);
  writeFileSync(join(box, 'web/src/branches.ts'), `export function f(one: boolean) {\n${branches}}\n`);

  const found = findings(box),
    at = (file, line) => new Set(found.filter((f) => f.file === file && (!line || f.line === line)).map((f) => f.rule));
  const missed = [];
  for (const [name, text] of Object.entries(files))
    text.split('\n').forEach((l, i) => {
      const want = / \/\/ ([a-z -]+)$/.exec(l)?.[1].split(' ') ?? [],
        got = at(name, i + 1);
      for (const rule of want) if (!got.has(rule)) missed.push(`${name}:${i + 1} ${rule}`);
    });
  assert.deepEqual(missed, []);
  assert.ok(at('web/src/badName.ts').has('filename-case'));
  assert.ok(at('web/src/long.ts').has('max-lines'));
  assert.ok(at('web/src/branches.ts').has('complexity'));
  const fine = files['web/src/bad.ts'].split('\n').findIndex((l) => l.includes('as const')) + 1;
  assert.equal(at('web/src/bad.ts', fine).size, 0, '`as const` is allowed');
});

test('no comment switches a rule off', () => {
  const off = globSync(['web/src/**/*.ts', 'worker/**/*.ts'], { cwd: ROOT }).flatMap((name) =>
    readFileSync(join(ROOT, name), 'utf8')
      .split('\n')
      .flatMap((l, i) => (/(oxlint|eslint)-disable/.test(l) ? [`${name}:${i + 1}`] : [])),
  );
  assert.deepEqual(off, [], 'Fix the code instead');
});

// Given up when we left ESLint, because Oxlint did not have them. See #119.
test('Oxlint still lacks the four rules we had before', () => {
  const rules = JSON.parse(
      execFileSync(join(ROOT, 'node_modules/.bin/oxlint'), ['--rules', '-f', 'json'], { encoding: 'utf8' }),
    ),
    names = new Set(rules.map((r) => r.value));
  assert.ok(names.has('no-explicit-any'));
  for (const r of [
    'no-unsafe-never',
    'restrict-comparison-operands',
    'no-unnecessary-type-annotations',
    'no-unused-destructure-type-properties',
  ])
    assert.ok(
      !names.has(r),
      `Good news: Oxlint has ${r} now. Add "typescript/${r}" to .oxlintrc.json, and take it off this list`,
    );
});
