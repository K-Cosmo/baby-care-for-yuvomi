import test from 'node:test';
import assert from 'node:assert/strict';
import { boundaries, fromLocal, sameLocal, localInput } from '../../modules/baby-care/time.js';

test('Berlin local days and ambiguous/nonexistent wall times respect DST', () => {
  const previous = process.env.TZ;
  process.env.TZ = 'Europe/Berlin';
  try {
    const duration = day => (Date.parse(boundaries(day)[1]) - Date.parse(boundaries(day)[0])) / 3600000;
    assert.equal(duration('2026-03-29'), 23);
    assert.equal(duration('2026-10-25'), 25);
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
