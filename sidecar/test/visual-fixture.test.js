import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { openStore } from '../src/store.js';
import { visualEvents, referenceInstant } from '../../browser-tests/fixtures/visual-data.js';

const root = fileURLToPath(new URL('../..', import.meta.url));
const visualClock = fileURLToPath(new URL('../../browser-tests/visual-clock.js', import.meta.url));
const sidecarEntry = fileURLToPath(new URL('../src/server.js', import.meta.url));

test('visual fixture is deterministic, bounded and matches independent weekly totals', () => {
  const now = Date.parse(referenceInstant), rows = visualEvents(1);
  assert.deepEqual(rows, visualEvents(1)); assert.equal(rows.length, 163);
  const store = openStore(':memory:', { now: () => now });
  store.createChild(101);
  try {
    for (const row of rows) store.create(row, 1);
    const boundaries = Array.from({ length: 8 }, (_, i) => new Date(Date.parse('2026-12-27T23:00:00Z') + i * 86400000).toISOString());
    const days = store.statistics(1, boundaries).days;
    assert.deepEqual(days.map(day => day.bottle.ml), [342, 394, 360, 498, 450, 502, 454]);
    assert.deepEqual(days.map(day => day.complementaryFood.grams), [51, 65, 79, 52, 48, 121, 85]);
    assert.deepEqual(days.map(day => day.complementaryFood.unknownAmount), [0, 0, 0, 1, 0, 0, 0]);
    assert.deepEqual(days.map(day => day.diapers.total), [5, 6, 7, 8, 9, 5, 6]);
    assert.deepEqual(days.map(day => day.sleep.completedMs / 60000), [215, 270, 300, 305, 270, 280, 295]);
    assert.equal(rows.filter(row => row.endedAt === null && row.type === 'sleep').length, 1);
    assert.equal(rows.filter(row => row.endedAt === null && row.type === 'breastfeeding' && !row.details.durationUnknown).length, 1);
  } finally { store.close(); }
});

test('visual clock rejects execution outside the isolated sidecar', () => {
  const result = spawnSync(process.execPath, ['--import', visualClock, '-e', 'throw Error("should not execute")'], { cwd: root, env: { ...process.env, DATA_PATH: '/tmp/not-an-isolated-database' }, encoding: 'utf8' });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Visual clock requires the isolated test sidecar/);
  assert.doesNotMatch(result.stderr, /should not execute/);
});

test('visual clock recognizes Node’s absolute sidecar entrypoint before validating its temporary directory', () => {
  const dir = `/tmp/baby-care-qualification.${randomBytes(4).toString('hex')}/data`;
  const env = { ...process.env, DATA_PATH: `${dir}/baby-care.sqlite`, HOST: '127.0.0.1', PORT: '13001', YUVOMI_INTERNAL_URL: 'http://127.0.0.1:13000', ALLOWED_ORIGIN: 'http://127.0.0.1:13002' };
  const result = spawnSync(process.execPath, ['--import', visualClock, sidecarEntry], { cwd: root, env, encoding: 'utf8' });
  assert.notEqual(result.status, 0);
  assert.doesNotMatch(result.stderr, /Visual clock requires the isolated test sidecar/);
  assert.match(result.stderr, /ENOENT/);
});
