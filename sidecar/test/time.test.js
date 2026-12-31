import test from 'node:test';
import assert from 'node:assert/strict';
import { boundaries, fromLocal, sameLocal, localInput, periodBoundaries, elapsedParts, formatDuration, timelineTicks, hasOffsetTransition } from '../../modules/baby-care/time.js';

test('duration formatting keeps nonzero days, hours and minutes in the application locale', () => {
  for (const [locale, expected] of [['de', ['0 Min.', '59 Min.', '1 Std.', '1 Std. 5 Min.', '1 Tg. 1 Min.']], ['en', ['0 min', '59 min', '1 hr', '1 hr 5 min', '1 day 1 min']]]) {
    assert.deepEqual([0, 59, 60, 65, 1441].map(minutes => formatDuration(minutes * 60000, locale)), expected);
  }
  assert.equal(formatDuration((2469 * 1440 + 7 * 60 + 22) * 60000, 'en'), '2,469 days 7 hr 22 min');
  assert.throws(() => formatDuration(NaN, 'en'), /invalid_time/);
});

test('elapsed durations use minutes, hours and days without rounding up', () => {
  assert.deepEqual(elapsedParts(59 * 60000), [['minute', 59]]);
  assert.deepEqual(elapsedParts(60 * 60000), [['hour', 1], ['minute', 0]]);
  assert.deepEqual(elapsedParts(1439 * 60000), [['hour', 23], ['minute', 59]]);
  assert.deepEqual(elapsedParts(1500 * 60000), [['day', 1], ['hour', 1]]);
  assert.deepEqual(elapsedParts(-1), [['minute', 0]]);
  assert.throws(() => elapsedParts(NaN), /invalid_time/);
});

test('Berlin local days and ambiguous/nonexistent wall times respect DST', () => {
  const previous = process.env.TZ;
  process.env.TZ = 'Europe/Berlin';
  try {
    const duration = day => (Date.parse(boundaries(day)[1]) - Date.parse(boundaries(day)[0])) / 3600000;
    assert.equal(duration('2026-03-29'), 23);
    assert.equal(duration('2026-10-25'), 25);
    const spring = boundaries('2026-03-29'), autumn = boundaries('2026-10-25');
    assert.equal(hasOffsetTransition(...spring), true);
    assert.equal(hasOffsetTransition(...autumn), true);
    assert.equal(hasOffsetTransition(...boundaries('2026-03-28')), false);
    assert.equal(new Date(timelineTicks(...spring)[1]).toISOString(), '2026-03-29T04:00:00.000Z');
    assert.equal(new Date(timelineTicks(...autumn)[1]).toISOString(), '2026-10-25T05:00:00.000Z');
    const springWeek = periodBoundaries('2026-03-29', 'week');
    assert.equal(springWeek.length, 8);
    assert.equal(springWeek[0], '2026-03-22T23:00:00.000Z');
    assert.equal(springWeek[7], '2026-03-29T22:00:00.000Z');
    const autumnWeek = periodBoundaries('2026-10-25', 'week');
    assert.equal(autumnWeek[0], '2026-10-18T22:00:00.000Z');
    assert.equal(autumnWeek[7], '2026-10-25T23:00:00.000Z');
    assert.throws(() => fromLocal('2026-03-29T02:30'), /invalid_time/);
    assert.throws(() => fromLocal('2026-10-25T02:30'), /invalid_time/);
    assert.equal(fromLocal('2026-03-29T03:30'), '2026-03-29T01:30:00.000Z');
    assert.equal(sameLocal('2026-10-25T02:30', '2026-10-25T01:30:00.123Z'), true);
    assert.equal(localInput(new Date('2026-03-29T01:30:47.123Z')), '2026-03-29T03:30');
    assert.equal(sameLocal('2026-03-29T03:30', '2026-03-29T01:30:47.123Z'), true);
    assert.throws(() => fromLocal('2026-03-29T03:30:47'), /invalid_time/);
  } finally {
    if (previous === undefined) delete process.env.TZ; else process.env.TZ = previous;
  }
});
