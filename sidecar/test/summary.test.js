import test from 'node:test';
import assert from 'node:assert/strict';
import { summarize, orderedEvents, barPercentages } from '../../modules/baby-care/summary.js';

test('weekly chart scaling preserves stacked totals and zero values', () => {
  assert.deepEqual(barPercentages([[0, 0, 0], [1, 2, 1], [0, 2, 0]]), [[0, 0, 0], [25, 50, 25], [0, 50, 0]]);
  assert.deepEqual(barPercentages([[0], [0]]), [[0], [0]]);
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
