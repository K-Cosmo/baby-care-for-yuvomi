import test from 'node:test';
import assert from 'node:assert/strict';
import { summarize, orderedEvents, lineSegments, formatFoodAmount, chartScale, breastSides } from '../../modules/baby-care/summary.js';

test('breast-side assignments count both on each side and exclude unknown from the denominator', () => {
  const day = (left, right, both, unknown) => ({ breastfeeding: { sides: { left, right, both, unknown } } });
  assert.deepEqual(breastSides([]), { left: 0, right: 0, total: 0, unknown: 0 });
  assert.deepEqual(breastSides([day(2, 0, 0, 0)]), { left: 2, right: 0, total: 2, unknown: 0 });
  assert.deepEqual(breastSides([day(0, 2, 0, 0)]), { left: 0, right: 2, total: 2, unknown: 0 });
  assert.deepEqual(breastSides([day(0, 0, 3, 0)]), { left: 3, right: 3, total: 6, unknown: 0 });
  assert.deepEqual(breastSides([day(3, 2, 3, 2)]), { left: 6, right: 5, total: 11, unknown: 2 });
  assert.deepEqual(breastSides([day(0, 0, 0, 4)]), { left: 0, right: 0, total: 0, unknown: 4 });
});

test('historical quantities retain their shortest stored decimal representation in DE and EN', () => {
  for (const [locale, unknown, expected] of [
    ['de-DE', 'Menge unbekannt', ['0\u00a0g', '5e-324\u00a0g', '0,0001\u00a0g', '0,000999\u00a0g', '0,001\u00a0g', '0,5\u00a0g', '12,3456\u00a0g', '35\u00a0g']],
    ['en-US', 'Amount unknown', ['0\u00a0g', '5e-324\u00a0g', '0.0001\u00a0g', '0.000999\u00a0g', '0.001\u00a0g', '0.5\u00a0g', '12.3456\u00a0g', '35\u00a0g']],
  ]) {
    assert.equal(formatFoodAmount(undefined, locale, unknown), unknown);
    assert.deepEqual([0, Number.MIN_VALUE, 0.0001, 0.000999, 0.001, 0.5, 12.3456, 35].map(value => formatFoodAmount(value, locale, unknown)), expected);
    assert.equal(formatFoodAmount(12.3456, locale, unknown, 'ml'), locale === 'de-DE' ? '12,3456\u00a0ml' : '12.3456\u00a0ml');
    assert.equal(formatFoodAmount(0.0001, locale, unknown, 'ml'), locale === 'de-DE' ? '0,0001\u00a0ml' : '0.0001\u00a0ml');
    assert.equal(formatFoodAmount('0.30000000000000004', locale, unknown, 'ml'), locale === 'de-DE' ? '0,30000000000000004\u00a0ml' : '0.30000000000000004\u00a0ml');
  }
});

test('today totals use recorded point events and clip completed sleep to local-day instants', () => {
  const from = '2026-03-28T23:00:00Z', to = '2026-03-29T22:00:00Z';
  const events = [
    { type: 'breastfeeding', startedAt: '2026-03-29T01:00:00Z', details: {} },
    { type: 'bottle', startedAt: '2026-03-29T02:00:00Z', details: { ml: 90 } },
    { type: 'diaper', startedAt: '2026-03-29T03:00:00Z', details: { kind: 'both' } },
    { type: 'diaper', startedAt: to, details: { kind: 'wet' } },
    { type: 'sleep', startedAt: '2026-03-28T22:00:00Z', endedAt: '2026-03-29T01:00:00Z', details: {} },
    { type: 'sleep', startedAt: '2026-03-29T21:30:00Z', endedAt: '2026-03-29T22:30:00Z', details: {} },
    { type: 'sleep', startedAt: '2026-03-29T12:00:00Z', endedAt: null, details: {} },
  ];
  assert.deepEqual(summarize(events, from, to), { breastfeeding: 1, bottle: 1, volume: 90, wet: 0, stool: 0, both: 1, sleepMinutes: 150 });
});

test('ordered event pages collapse duplicates and use actual start and deterministic id', () => {
  const rows = [
    { id: 'b', revision: 1, startedAt: '2026-03-29T10:00:00Z', createdAt: '2026-03-29T20:00:00Z' },
    { id: 'a', revision: 1, startedAt: '2026-03-29T10:00:00Z', createdAt: '2026-03-29T21:00:00Z' },
    { id: 'c', revision: 1, startedAt: '2026-03-29T08:00:00Z' },
    { id: 'c', revision: 2, startedAt: '2026-03-29T11:00:00Z' },
  ];
  assert.deepEqual(orderedEvents(rows).map(row => row.id), ['c', 'b', 'a']);
  assert.equal(orderedEvents(rows)[0].revision, 2);
});

test('line segments never bridge missing or unknown values and preserve zero', () => {
  assert.deepEqual(lineSegments([null, 0, 2, null, 3, 0, undefined]), [[1, 2], [4, 5]]);
  assert.deepEqual(lineSegments([0]), []);
});


test('chart scales are stable, zero-based, evenly spaced and never alter values', () => {
  for (const [values, options] of [[[], {}], [[0, 0], {}], [[1], {}], [[0.0001], {}], [[Number.MIN_VALUE], {}], [[12.3456, 12.3456], {}], [[1234567], {}], [[1, 7], { integer: true }], [[11.2], { hours: true }]]) {
    const original = [...values], scale = chartScale(values, options);
    assert.deepEqual(values, original);
    assert.equal(scale.ticks[0], 0);
    assert.ok(scale.maximum >= Math.max(0, ...values));
    assert.equal(scale.maximum, scale.ticks.at(-1));
    const step = scale.ticks[1] - scale.ticks[0];
    assert.ok(step > 0);
    for (let i = 1; i < scale.ticks.length; i++) assert.ok(Math.abs((scale.ticks[i] - scale.ticks[i - 1]) - step) <= Math.max(step * 1e-10, Number.MIN_VALUE));
    if (options.integer) assert.ok(scale.ticks.every(Number.isInteger));
    for (const value of values) assert.ok(value / scale.maximum >= 0 && value / scale.maximum <= 1);
    assert.deepEqual(chartScale(values, options), scale);
  }
  assert.deepEqual(chartScale([150]).ticks, [0, 50, 100, 150]);
  assert.deepEqual(chartScale([100]).ticks, [0, 25, 50, 75, 100]);
  assert.deepEqual(chartScale([11.2], { hours: true }).ticks, [0, 3, 6, 9, 12]);
});
