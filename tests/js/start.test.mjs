// What a visitor has to download and read before the first picture. Each file more makes everyone wait, so this is a list of what may not be
// in it, and says by which way something got in. The sizes are in tools/perf-limits.json.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { files, pack, packRoute } from '../../tools/bundle.mjs';
const SRC = join(import.meta.dirname, '../../web/src');
// A file's own imports, without those of types.
const imports = (file) =>
  [...readFileSync(file, 'utf8').matchAll(/^(?:import|export) (?!type )[^;]*?from '(\.[^']+\.ts)';/gm)].map((m) =>
    join(dirname(file), m[1]),
  );
// Every file that one needs at once, and the way it was found.
function ways(from) {
  const way = new Map([[from, [from]]]);
  for (const [file, before] of way) for (const i of imports(file)) if (!way.has(i)) way.set(i, [...before, i]);
  return new Map([...way].map(([file, w]) => [basename(file), w.map((f) => basename(f)).join(' > ')]));
}
const LATER = [
  ...['second.ts', 'searchbox.ts', 'anywhere.ts', 'streets.ts', 'names.ts', 'minimap.ts', 'map-labels.ts'],
  ...['traffic.ts', 'traffic-model.ts', 'pedestrians.ts', 'markers.ts', 'listings.ts', 'layers.ts', 'links.ts'],
  ...['switches.ts', 'way-out.ts', 'home-far.ts'],
  ...['sound-switch.ts', 'live.ts', 'sound.ts', 'desk.ts', 'noise.ts', 'riding.ts', 'around.ts', 'ears.ts'],
  ...['settings.ts', 'flight.ts', 'compass.ts', 'framestrip.ts', 'project.ts', 'quality.ts'],
  ...[
    'home-card.ts',
    'homes.ts',
    'nearby.ts',
    'hover.ts',
    'flat-mesh.ts',
    'lit-flats.ts',
    'saved-home.ts',
    'saved-panel.ts',
    'garden.ts',
    'street-objects.ts',
    'gates.ts',
    'parts.ts',
    'parts-file.ts',
    'deck.ts',
    'fountains.ts',
    'landmarks.ts',
    'landmark-list.ts',
    'landmark-shapes.ts',
    'part-shapes.ts',
    'desert.ts',
    'finish.ts',
    'about.ts',
  ],
  ...[
    'coverage.ts',
    'filterpanel.ts',
    'over-homes.ts',
    'home-lens.ts',
    'lenses.ts',
    'paint.ts',
    'sourcepanel.ts',
    'debug-panel.ts',
    'xray.ts',
    'origins.ts',
    'origins-file.ts',
    'xray-trees.ts',
    'testride.ts',
  ],
  ...[
    'graphics.ts',
    'looks.ts',
    'pass.ts',
    'casters.ts',
    'shadows.ts',
    'corners.ts',
    'mirror.ts',
    'glow.ts',
    'heaven.ts',
  ],
  ...['weather.ts', 'wardrobe.ts', 'weatherpanel.ts', 'zones.ts', 'there.ts'],
  ...['here.ts', 'numbers.ts', 'graphs.ts', 'graph-words.ts', 'states.ts'],
  ...['own-trips.ts', 'my-places.ts', 'drive-part.ts', 'drive.ts', 'trips.ts', 'lookup.ts', 'my-places-panel.ts'],
  ...[
    'border-lines.ts',
    'border-tap.ts',
    'both-sides.ts',
    'sides-panel.ts',
    'districts.ts',
    'schools.ts',
    'school-zones.ts',
    'school-part.ts',
    'risk-part.ts',
    'risk-files.ts',
    'risk-layer.ts',
    'risk-paint.ts',
    'risk-words.ts',
    'people.ts',
    'people-part.ts',
  ],
  ...['walks.ts', 'route.ts', 'route-graph.ts', 'ways-file.ts'],
  ...['beyond.ts', 'lines.ts', 'seam.ts', 'shift.ts', 'horizon.ts', 'appear.ts'],
];
test('the start needs nothing that can come later', () => {
  const start = ways(join(SRC, 'main.ts'));
  for (const f of ['world.ts', 'rider.ts', 'tile-shape.ts']) assert.ok(start.has(f), `${f} is found`);
  assert.deepEqual(
    LATER.filter((f) => start.has(f)).map((f) => start.get(f)),
    [],
    'load it with import(), or from second.ts',
  );
});
test('sound is only loaded once someone wants it', () => {
  const later = ways(join(SRC, 'second.ts'));
  assert.ok(later.has('sound-switch.ts'));
  for (const f of ['live.ts', 'sound.ts', 'desk.ts', 'riding.ts']) assert.ok(!later.has(f), later.get(f));
});
test('the worker gets only what makes squares', () => {
  const worker = ways(join(SRC, 'worker.ts'));
  assert.ok(worker.has('house.ts'));
  for (const f of ['main.ts', 'world.ts', 'net.ts', 'config.ts', ...LATER]) assert.ok(!worker.has(f), worker.get(f));
});
test('packed, the start is three files of ours, and the rest comes as one', async () => {
  const output = await pack(SRC),
    plain = (list) => list.map((f) => f.replace(/-[\w-]{8}\.js$/, '')).sort();
  assert.deepEqual(plain(files(output, 'main.js')), ['shape', 'start']);
  assert.deepEqual(plain(files(output, 'worker.js')), ['shape']);
});
test('packed, the worker that finds the way is one file, and only its own', async () => {
  const output = (await packRoute(SRC)).filter((f) => f.type === 'chunk');
  assert.deepEqual(
    output.map((f) => f.fileName),
    ['route-worker.js'],
  );
  assert.deepEqual(output[0].moduleIds.map((m) => basename(m)).sort(), [
    'read.ts',
    'route-graph.ts',
    'route-worker.ts',
    'ways-file.ts',
  ]);
  assert.ok(output[0].code.length < 12e3, `${output[0].code.length} bytes`);
});
