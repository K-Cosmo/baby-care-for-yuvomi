import test from 'node:test';
import assert from 'node:assert/strict';
import { diagnosticWeek, previewWeek } from '../../browser-tests/fixtures/preview-week.js';
import { openStore } from '../src/store.js';
import { periodBoundaries } from '../../modules/baby-care/time.js';

test('synthetic preview week is deterministic and valid at the isolated reference instant', () => {
  const entries = previewWeek(1), now = Date.parse('2027-01-04T09:00:00Z');
  assert.deepEqual(entries, previewWeek(1)); assert.equal(entries.length, 144);
  const store = openStore(':memory:', { now: () => now });
  store.createChild(101);
  try {
    for (const item of entries) store.create(item, 1);
    for (const [index, day] of ['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03'].entries()) {
      const start = Date.parse(`${day}T00:00:00+01:00`), end = start + 86400000;
      const rows = entries.filter(event => Date.parse(event.startedAt) >= start && Date.parse(event.startedAt) < end);
      assert.deepEqual(['breastfeeding', 'bottle', 'complementary_food', 'sleep', 'diaper'].map(type => rows.filter(event => event.type === type).length), [5, 4, 2, 3, 5 + index % 5]);
    }
    assert.ok(entries.some(event => event.type === 'breastfeeding' && event.details.durationUnknown));
    assert.ok(entries.some(event => event.type === 'complementary_food' && !('grams' in event.details)));
    assert.ok(entries.some(event => event.type === 'complementary_food' && event.details.grams === 0));
    assert.ok(entries.some(event => event.type === 'bottle' && event.details.ml === 0));
    const stats = store.statistics(1, ['2026-12-27T23:00:00Z', '2026-12-28T23:00:00Z', '2026-12-29T23:00:00Z', '2026-12-30T23:00:00Z', '2026-12-31T23:00:00Z', '2027-01-01T23:00:00Z', '2027-01-02T23:00:00Z', '2027-01-03T23:00:00Z']);
    assert.deepEqual(stats.days.map(day => day.diapers.total), [5, 6, 7, 8, 9, 5, 6]);
    assert.ok(stats.days.every(day => day.sleep.completedMs > 0));
    assert.ok(new Set(stats.days.map(day => day.sleep.completedMs)).size > 3);
  } finally { store.close(); }
});

test('calendar week crosses the year boundary in Berlin', () => {
  const previous = process.env.TZ; process.env.TZ = 'Europe/Berlin';
  try {
    const week = periodBoundaries('2027-01-03', 'week');
    assert.equal(week[0], '2026-12-27T23:00:00.000Z');
    assert.equal(week.at(-1), '2027-01-03T23:00:00.000Z');
    assert.equal(periodBoundaries('2027-01-04', 'week')[0], week.at(-1));
  } finally { if (previous === undefined) delete process.env.TZ; else process.env.TZ = previous; }
});

test('diagnostic week uses a deterministic completed Berlin calendar week', () => {
  const now = Date.parse('2026-12-30T12:00:00Z');
  const rows = diagnosticWeek(1, now);
  assert.deepEqual(rows, diagnosticWeek(1, now));
  assert.equal(rows[0].startedAt, '2026-12-21T04:30:00.000Z');
  assert.ok(rows.every(row => Date.parse(row.startedAt) < now && (!row.endedAt || Date.parse(row.endedAt) < now)));
  const store = openStore(':memory:', { now: () => now });
  store.createChild(101);
  try { for (const row of rows) store.create(row, 1); } finally { store.close(); }
});
