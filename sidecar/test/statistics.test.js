import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { openStore } from '../src/store.js';
import { statistics } from '../src/statistics.js';
import { DecimalSum } from '../src/decimal-sum.js';

const now = Date.parse('2026-03-29T12:00:00Z');
const bounds = ['2026-03-28T23:00:00Z', '2026-03-29T22:00:00Z'];
const make = (n, type, startedAt, endedAt, details) => ({ id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`, childId: 1, type, startedAt, endedAt, details, notes: '' });

test('statistics distinguish an explicitly zero-length sleep from an empty day', () => {
  const store = openStore(':memory:', { now: () => now });
  store.createChild(101);
  try {
    assert.equal(store.statistics(1, bounds).days[0].sleep.completedCount, 0);
    store.create(make(99, 'sleep', '2026-03-29T08:00:00Z', '2026-03-29T08:00:00Z', {}), 1);
    const sleep = store.statistics(1, bounds).days[0].sleep;
    assert.equal(sleep.completedCount, 1); assert.equal(sleep.completedMs, 0);
    store.remove(1, '00000000-0000-4000-8000-000000000099', 1);
    assert.equal(store.statistics(1, bounds).days[0].sleep.completedCount, 0);
    store.create(make(100, 'sleep', '2026-03-29T09:00:00Z', null, {}), 1);
    assert.equal(store.statistics(1, bounds).days[0].sleep.completedCount, 0, 'a running timer is not a completed zero-duration event');
  } finally { store.close(); }
});

test('historical decimal quantities have exact daily and period sums without binary artifacts', () => {
  const tiny = new DecimalSum(); tiny.add(Number.MIN_VALUE); assert.equal(Number(tiny.toString()), Number.MIN_VALUE);
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE children(id INTEGER); INSERT INTO children VALUES(1); CREATE TABLE events(id TEXT,child_id INTEGER,type TEXT,started_at TEXT,ended_at TEXT,details TEXT)');
  const insert = db.prepare('INSERT INTO events VALUES(?,1,?,?,NULL,?)');
  try {
    insert.run('1', 'complementary_food', '2026-03-28T10:00:00.000Z', JSON.stringify({ food: 'Pear', grams: 0.1 }));
    insert.run('2', 'complementary_food', '2026-03-29T10:00:00.000Z', JSON.stringify({ food: 'Pear', grams: 0.2 }));
    insert.run('3', 'bottle', '2026-03-28T11:00:00.000Z', JSON.stringify({ ml: 12.3456 }));
    insert.run('4', 'bottle', '2026-03-29T11:00:00.000Z', JSON.stringify({ ml: 0.0001 }));
    const result = statistics(db, ['2026-03-28T00:00:00Z', '2026-03-29T00:00:00Z', '2026-03-30T00:00:00Z'], now, 1);
    assert.deepEqual(result.exactAmounts, { days: [{ bottleMl: '12.3456', foodGrams: '0.1' }, { bottleMl: '0.0001', foodGrams: '0.2' }], bottleMl: '12.3457', foodGrams: '0.3' });
    assert.equal(result.days[1].bottle.ml, 0.0001);
  } finally { db.close(); }
});

test('statistics split DST-day intervals, retain unknowns, and reflect corrections and deletion', () => {
  const store = openStore(':memory:', { now: () => now });
  store.createChild(101);
  try {
    const empty = store.statistics(1, bounds);
    assert.equal(empty.days[0].diapers.total, 0); assert.equal(empty.lastSleepEndAt, null); assert.equal(empty.activeSleep, false);
    const events = [
      make(1, 'breastfeeding', '2026-03-28T22:30:00Z', '2026-03-29T00:30:00Z', { side: 'left' }),
      make(2, 'breastfeeding', '2026-03-29T08:00:00Z', null, { side: 'unknown', durationUnknown: true }),
      make(3, 'breastfeeding', '2026-03-29T09:00:00Z', null, { side: 'both' }),
      make(4, 'bottle', '2026-03-29T07:00:00Z', null, { ml: 0 }),
      make(5, 'diaper', '2026-03-29T06:00:00Z', null, { kind: 'both' }),
      make(6, 'sleep', '2026-03-28T22:00:00Z', '2026-03-28T23:30:00Z', {}),
      make(7, 'sleep', '2026-03-29T01:00:00Z', '2026-03-29T02:00:00Z', {}),
      make(8, 'sleep', '2026-03-29T04:00:00Z', null, {}),
    ];
    for (const event of events) store.create(event, 1);
    const result = store.statistics(1, bounds), day = result.days[0];
    assert.equal(day.breastfeeding.completedMs, 90 * 60000);
    assert.equal(day.breastfeeding.ongoingMs, 180 * 60000);
    assert.equal(day.breastfeeding.unknownDuration, 1);
    assert.deepEqual(day.breastfeeding.sides, { left: 0, right: 0, both: 1, unknown: 1 });
    assert.deepEqual(day.bottle, { count: 1, ml: 0 });
    assert.deepEqual(day.diapers, { total: 1, wet: 0, stool: 0, both: 1 });
    assert.equal(day.sleep.completedMs, 90 * 60000); assert.equal(day.sleep.ongoingMs, 480 * 60000);
    assert.deepEqual(day.sleep.timeline.segments.map(item => item.kind), ['sleep', 'wake', 'sleep', 'wake', 'ongoing']);
    assert.equal(result.latestMealAt, '2026-03-29T09:00:00.000Z');
    assert.equal(result.lastSleepEndAt, '2026-03-29T02:00:00.000Z'); assert.equal(result.activeSleep, true);
    store.update(1, events[4].id, 1, { ...events[4], details: { kind: 'wet' } });
    assert.equal(store.statistics(1, bounds).days[0].diapers.wet, 1);
    store.remove(1, events[4].id, 2);
    assert.equal(store.statistics(1, bounds).days[0].diapers.total, 0);
    assert.throws(() => store.statistics(1, [bounds[1], bounds[0]]), { code: 'invalid_input' });
    assert.throws(() => store.statistics(1, Array(9).fill(bounds[0])), { code: 'invalid_input' });
  } finally { store.close(); }
});

test('statistics union inconsistent overlaps and bound the timeline without truncating aggregates', () => {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE children(id INTEGER); INSERT INTO children VALUES(1); CREATE TABLE events(id TEXT,child_id INTEGER,type TEXT,started_at TEXT,ended_at TEXT,details TEXT)');
  const insert = db.prepare('INSERT INTO events VALUES(?,1,?,?,?,?)');
  try {
    insert.run('1', 'sleep', '2026-03-29T10:00:00.000Z', '2026-03-29T11:00:00.000Z', '{}');
    insert.run('2', 'sleep', '2026-03-29T10:30:00.000Z', '2026-03-29T11:30:00.000Z', '{}');
    insert.run('3', 'sleep', '2026-03-29T10:45:00.000Z', null, '{}');
    let result = statistics(db, bounds, now, 1).days[0].sleep;
    assert.equal(result.completedMs, 90 * 60000); assert.equal(result.ongoingMs, 30 * 60000);
    assert.deepEqual(result.timeline.segments.map(item => item.kind), ['sleep', 'ongoing']);
    db.exec('DELETE FROM events');
    for (let i = 0; i < 1100; i++) {
      const start = Date.parse('2026-03-29T00:00:00Z') + i * 30000;
      insert.run(String(i), 'sleep', new Date(start).toISOString(), new Date(start + 15000).toISOString(), '{}');
    }
    result = statistics(db, bounds, Date.parse('2026-03-30T00:00:00Z'), 1).days[0].sleep;
    assert.equal(result.completedMs, 1100 * 15000);
    assert.deepEqual(result.timeline, { complete: false, segments: [] });
  } finally { db.close(); }
});

test('duration splits across local day boundaries in the autumn clock change', () => {
  const store = openStore(':memory:', { now: () => Date.parse('2026-10-27T00:00:00Z') });
  store.createChild(101);
  try {
    store.create(make(1, 'breastfeeding', '2026-10-24T21:30:00Z', '2026-10-25T01:30:00Z', { side: 'both' }), 1);
    const result = store.statistics(1, ['2026-10-23T22:00:00Z', '2026-10-24T22:00:00Z', '2026-10-25T23:00:00Z']);
    assert.equal(result.days[0].breastfeeding.count, 1);
    assert.equal(result.days[1].breastfeeding.count, 0);
    assert.equal(result.days[0].breastfeeding.completedMs, 30 * 60000);
    assert.equal(result.days[1].breastfeeding.completedMs, 210 * 60000);
    assert.equal(Date.parse(result.days[1].to) - Date.parse(result.days[1].from), 25 * 3600000);
  } finally { store.close(); }
});
