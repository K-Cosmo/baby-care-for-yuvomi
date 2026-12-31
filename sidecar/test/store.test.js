import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { openStore as openEmptyStore, validateEvent } from '../src/store.js';
import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';

const event = { id: '00000000-0000-4000-8000-000000000001', childId: 1, type: 'sleep', startedAt: '2026-03-29T00:30:00Z', endedAt: null, details: {}, notes: '' };
const options = { now: () => Date.parse('2027-01-01T00:00:00Z') };
const openStore = (path, opts) => { const fresh = path === ':memory:' || !existsSync(path); const store = openEmptyStore(path, opts); if (fresh) store.createChild(101); return store; };
test('completed sleep with a future end is rejected and accepted once the end is past', () => {
  const sleep = { ...event, startedAt: '2026-12-29T20:00:00Z', endedAt: '2026-12-29T22:10:00Z' };
  assert.throws(() => validateEvent(sleep, Date.parse('2026-12-29T21:30:00Z')), { code: 'invalid_input' });
  assert.equal(validateEvent(sleep, Date.parse('2026-12-29T22:11:00Z')).endedAt, '2026-12-29T22:10:00.000Z');
  assert.throws(() => validateEvent({ ...sleep, endedAt: '2026-12-29T19:00:00Z' }, Date.parse('2026-12-29T22:11:00Z')), { code: 'invalid_input' });
});
test('small food quantities and aggregates remain unchanged through correction', () => {
  const dir = mkdtempSync(join(process.cwd(), '.baby-store-'));
  const path = join(dir, 'test.sqlite');
  const first = { ...event, type: 'complementary_food', details: { food: 'Pear', grams: 0.0001 } };
  const second = { ...first, id: '00000000-0000-4000-8000-000000000002', details: { food: 'Apple', grams: 0.0002 } };
  const bottle = { ...event, id: '00000000-0000-4000-8000-000000000003', type: 'bottle', details: { ml: 12.3456 } };
  const bounds = ['2026-03-29T00:00:00Z', '2026-03-30T00:00:00Z'];
  let store;
  try {
    store = openStore(path, options);
    assert.throws(() => store.create(first, 1), { code: 'invalid_input' });
    assert.throws(() => store.create(bottle, 1), { code: 'invalid_input' });
    store.create({ ...first, details: { food: 'Pear', grams: 1 } }, 1);
    store.create({ ...second, details: { food: 'Apple', grams: 1 } }, 2);
    store.create({ ...bottle, details: { ml: 12 } }, 1);
    store.close(); store = null;
    const raw = new DatabaseSync(path);
    try {
      const update = raw.prepare('UPDATE events SET details=? WHERE id=?');
      const request = raw.prepare('UPDATE requests SET payload=? WHERE id=?');
      for (const legacy of [first, second, bottle]) {
        update.run(JSON.stringify(legacy.details), legacy.id);
        const canonical = { ...legacy, startedAt: '2026-03-29T00:30:00.000Z' };
        request.run(createHash('sha256').update(JSON.stringify(canonical)).digest('hex'), legacy.id);
      }
    }
    finally { raw.close(); }
    store = openStore(path, options);
    assert.equal(store.create(first, 1).details.grams, 0.0001);
    assert.equal(store.create(bottle, 1).details.ml, 12.3456);
    assert.equal(store.statistics(1, bounds).days[0].complementaryFood.grams, 0.0003);
    assert.equal(store.statistics(1, bounds).exactAmounts.days[0].foodGrams, '0.0003');
    const updated = store.update(1, first.id, 1, { ...first, notes: 'corrected' });
    assert.equal(updated.details.grams, 0.0001);
    assert.throws(() => store.update(1, first.id, 2, { ...first, details: { food: 'Pear', grams: 0.0003 } }), { code: 'invalid_input' });
    assert.equal(store.history(1, ...bounds).find(item => item.id === first.id).details.grams, 0.0001);
    assert.equal(store.update(1, first.id, 2, { ...first, details: { food: 'Pear', grams: 1 } }).details.grams, 1);
    assert.equal(store.update(1, bottle.id, 1, { ...bottle, notes: 'legacy' }).details.ml, 12.3456);
    assert.throws(() => store.update(1, bottle.id, 2, { ...bottle, details: { ml: 12.75 } }), { code: 'invalid_input' });
  } finally { store?.close(); rmSync(dir, { recursive: true, force: true }); }
});
test('complementary food persists, distinguishes unknown from zero, and corrects statistics', () => {
  const dir = mkdtempSync(join(process.cwd(), '.baby-store-'));
  const path = join(dir, 'test.sqlite');
  const food = { ...event, type: 'complementary_food', endedAt: null, details: { food: 'Pear' } };
  const zero = { ...food, id: '00000000-0000-4000-8000-000000000002', details: { food: 'Carrot', grams: 0 } };
  const bounds = ['2026-03-28T23:00:00Z', '2026-03-29T22:00:00Z'];
  let a, b;
  try {
    a = openStore(path, options);
    for (const details of [{}, { food: '  ' }, { food: 'x'.repeat(201) }, { food: 'Pear', grams: null }, { food: 'Pear', grams: -1 }, { food: 'Pear', grams: 0.5 }, { food: 'Pear', grams: 2001 }, { food: 'Pear', extra: 1 }]) assert.throws(() => a.create({ ...food, details }, 1), { code: 'invalid_input' });
    const maximum = { ...food, id: '00000000-0000-4000-8000-000000000005', details: { food: 'Pear', grams: 2000 } };
    const minimumBottle = { ...food, id: '00000000-0000-4000-8000-000000000006', type: 'bottle', details: { ml: 1 } };
    assert.equal(a.create(maximum, 1).details.grams, 2000); assert.equal(a.create(minimumBottle, 1).details.ml, 1);
    a.remove(1, maximum.id, 1); a.remove(1, minimumBottle.id, 1);
    a.create(food, 1); a.create(zero, 2); a.close(); a = openStore(path, options); b = openStore(path, options);
    assert.deepEqual(b.statistics(1, bounds).days[0].complementaryFood, { count: 2, grams: 0, unknownAmount: 1 });
    assert.equal(b.latest(1).find(item => item.type === 'complementary_food').details.grams, 0);
    assert.equal(b.history(1, ...bounds).length, 2);
    const previous = { ...food, id: '00000000-0000-4000-8000-000000000003', startedAt: '2026-03-28T22:30:00Z', details: { food: 'Banana', grams: 25 } };
    a.create(previous, 1);
    const bottle = { ...food, id: '00000000-0000-4000-8000-000000000004', type: 'bottle', startedAt: '2026-03-29T00:10:00Z', details: { ml: 80 } };
    a.create(bottle, 1);
    const week = b.statistics(1, ['2026-03-27T23:00:00Z', ...bounds]);
    assert.deepEqual(week.days.map(day => day.complementaryFood), [{ count: 1, grams: 25, unknownAmount: 0 }, { count: 2, grams: 0, unknownAmount: 1 }]);
    assert.deepEqual(week.days[1].bottle, { count: 1, ml: 80 });
    assert.equal(week.latestMealAt, '2026-03-29T00:30:00.000Z');
    b.update(1, food.id, 1, { ...food, details: { food: 'Pear puree', grams: 12 } });
    assert.throws(() => a.remove(1, food.id, 1), { code: 'stale_revision' });
    assert.deepEqual(a.statistics(1, bounds).days[0].complementaryFood, { count: 2, grams: 12, unknownAmount: 0 });
    a.remove(1, zero.id, 1); b.remove(1, food.id, 2); a.remove(1, previous.id, 1);
    assert.deepEqual(a.statistics(1, bounds).days[0].complementaryFood, { count: 0, grams: 0, unknownAmount: 0 });
  } finally { a?.close(); b?.close(); rmSync(dir, { recursive: true, force: true }); }
});
test('migrations, retry, revisions and active timer survive restart', () => {
  const dir = mkdtempSync(join(process.cwd(), '.baby-store-'));
  try {
    const path = join(dir, 'test.sqlite');
    let store = openStore(path, options);
    const first = store.create(event, 7);
    assert.equal(first.revision, 1);
    assert.equal(store.create(event, 7).id, first.id);
    assert.throws(() => store.create({ ...event, notes: 'changed' }, 7), { code: 'conflict' });
    store.close();
    store = openStore(path, options);
    assert.equal(store.active(1)[0].id, first.id);
    const stopped = store.update(1, first.id, 1, { ...event, endedAt: '2026-03-29T01:30:00Z' });
    assert.equal(stopped.revision, 2);
    assert.throws(() => store.update(1, first.id, 1, event), { code: 'stale_revision' });
    assert.equal(store.history(1, '2026-03-28T23:00:00Z', '2026-03-29T22:00:00Z').length, 1);
    store.remove(1, first.id, 2);
    assert.throws(() => store.create(event, 7), { code: 'conflict' });
    store.close();
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('invalid details, overlapping timers and conflicting starts are rejected', () => {
  const store = openStore(':memory:', options);
  try {
    assert.throws(() => store.create({ ...event, type: 'bottle', details: { ml: -1 } }, 1), { code: 'invalid_input' });
    assert.throws(() => store.create({ ...event, startedAt: '2026-02-30T00:00:00Z' }, 1), { code: 'invalid_input' });
    assert.throws(() => store.create({ ...event, startedAt: '2999-01-01T00:00:00Z' }, 1), { code: 'invalid_input' });
    store.create(event, 1);
    assert.throws(() => store.create({ ...event, id: '00000000-0000-4000-8000-000000000002', startedAt: '2026-03-29T01:00:00Z' }, 1), { code: 'active_timer' });
  } finally { store.close(); }
});

test('separate connections enforce revisions and child deletion removes records', () => {
  const dir = mkdtempSync(join(process.cwd(), '.baby-store-'));
  try {
    const path = join(dir, 'test.sqlite');
    const a = openStore(path, options), b = openStore(path, options);
    try {
      a.create(event, 1);
      const corrected = b.update(1, event.id, 1, { ...event, notes: 'updated' });
      assert.equal(corrected.revision, 2);
      assert.throws(() => a.remove(1, event.id, 1), { code: 'stale_revision' });
      a.removeChild(1);
      assert.equal(b.child(1), null);
      assert.equal(b.active(1).length, 0);
      assert.throws(() => b.create(event, 1), { code: 'not_found' });
      assert.notEqual(b.createChild(102).id, 1);
    } finally { a.close(); b.close(); }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('deleted event notes are not retained in duplicate-submission records', () => {
  const dir = mkdtempSync(join(process.cwd(), '.baby-store-'));
  try {
    const path = join(dir, 'test.sqlite');
    const store = openStore(path, options);
    store.create({ ...event, notes: 'synthetic private note' }, 1);
    store.remove(1, event.id, 1);
    store.close();
    const db = new DatabaseSync(path, { readOnly: true });
    try { assert.equal(db.prepare('SELECT payload FROM requests WHERE id=?').get(event.id).payload.includes('synthetic private note'), false); }
    finally { db.close(); }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('adjacent intervals are allowed but corrections cannot create overlap', () => {
  const store = openStore(':memory:', options);
  const secondId = '00000000-0000-4000-8000-000000000002';
  try {
    store.create({ ...event, endedAt: '2026-03-29T01:00:00Z' }, 1);
    store.create({ ...event, id: secondId, startedAt: '2026-03-29T01:00:00Z', endedAt: '2026-03-29T02:00:00Z' }, 2);
    assert.throws(() => store.update(1, secondId, 1, { ...event, id: secondId, startedAt: '2026-03-29T00:59:00Z', endedAt: '2026-03-29T02:00:00Z' }), { code: 'overlap' });
    assert.equal(store.history(1, '2026-03-29T01:00:00Z', '2026-03-30T00:00:00Z').length, 1);
  } finally { store.close(); }
});

test('a newer unknown schema is refused without modifying its version', () => {
  const dir = mkdtempSync(join(process.cwd(), '.baby-store-'));
  try {
    const path = join(dir, 'test.sqlite');
    writeFileSync(path, '', { mode: 0o600 });
    const db = new DatabaseSync(path);
    db.exec('PRAGMA user_version=4'); db.close();
    assert.throws(() => openStore(path, options), /Unsupported database version/);
    const check = new DatabaseSync(path, { readOnly: true });
    try { assert.equal(check.prepare('PRAGMA user_version').get().user_version, 4); }
    finally { check.close(); }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('known sleep boundaries outside the day can bound a wake interval', () => {
  const store = openStore(':memory:', options);
  try {
    store.create({ ...event, startedAt: '2026-03-28T20:00:00Z', endedAt: '2026-03-28T21:00:00Z' }, 1);
    const next = { ...event, id: '00000000-0000-4000-8000-000000000002', startedAt: '2026-03-30T06:00:00Z', endedAt: '2026-03-30T07:00:00Z' };
    store.create(next, 1);
    const bounds = store.sleepNeighbors(1, '2026-03-28T23:00:00Z', '2026-03-29T22:00:00Z');
    assert.deepEqual(bounds.map(item => item.id), [event.id, next.id]);
    assert.equal(store.history(1, '2026-03-28T23:00:00Z', '2026-03-29T22:00:00Z').length, 0);
  } finally { store.close(); }
});

test('version 1 databases are rejected without losing events', () => {
  const dir = mkdtempSync(join(process.cwd(), '.baby-store-'));
  try {
    const path = join(dir, 'test.sqlite');
    const original = openStore(path, options);
    original.create(event, 1); original.close();
    const old = new DatabaseSync(path);
    old.exec('PRAGMA user_version=1'); old.close();
    assert.throws(() => openStore(path, options), /Unsupported database version/);
    const check = new DatabaseSync(path, { readOnly: true });
    try { assert.equal(check.prepare('PRAGMA user_version').get().user_version, 1); assert.equal(check.prepare('SELECT id FROM events').get().id, event.id); }
    finally { check.close(); }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('breastfeeding distinguishes unknown duration, completed events, active timers and overlaps', () => {
  const store = openStore(':memory:', options);
  const item = (n, start, end, extra = {}) => ({ ...event, id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`, type: 'breastfeeding', startedAt: start, endedAt: end, details: { side: 'left', ...extra } });
  try {
    const unknown = item(11, '2026-03-29T08:00:00Z', null, { durationUnknown: true });
    const known = item(12, '2026-03-29T09:00:00Z', '2026-03-29T09:30:00Z');
    const live = item(13, '2026-03-29T10:00:00Z', null);
    store.create(unknown, 1); store.create(known, 1); store.create(live, 1);
    assert.deepEqual(store.active(1).map(e => e.id), [live.id]);
    assert.equal(store.history(1, '2026-03-30T00:00:00Z', '2026-03-31T00:00:00Z').some(e => e.id === unknown.id), false);
    assert.throws(() => store.create(item(14, '2026-03-29T11:00:00Z', null), 1), { code: 'active_timer' });
    assert.throws(() => store.create(item(15, '2026-03-29T09:15:00Z', null, { durationUnknown: true }), 1), { code: 'overlap' });
    assert.throws(() => store.create(item(16, '2026-03-29T07:30:00Z', '2026-03-29T08:30:00Z'), 1), { code: 'overlap' });
    assert.throws(() => store.create(item(17, '2026-03-29T08:00:00Z', null, { durationUnknown: true }), 1), { code: 'overlap' });
    assert.throws(() => store.create(item(18, '2026-03-29T06:00:00Z', '2026-03-29T07:00:00Z', { durationUnknown: true }), 1), { code: 'invalid_input' });
    assert.throws(() => store.update(1, live.id, 2, live), { code: 'stale_revision' });
    store.update(1, live.id, 1, { ...live, endedAt: '2026-03-29T10:20:00Z' });
    assert.equal(store.active(1).length, 0);
  } finally { store.close(); }
});

test('history keysets use event time and id across pages after retrospective capture and correction', () => {
  const store = openStore(':memory:', options);
  try {
    for (let n = 1; n <= 115; n++) store.create({ ...event, id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`, type: 'diaper', startedAt: '2026-03-29T10:00:00Z', details: { kind: 'wet' } }, 1);
    const early = { ...event, id: '00000000-0000-4000-8000-000000000116', type: 'note', startedAt: '2026-03-29T08:00:00Z', details: {}, notes: 'synthetic' };
    store.create(early, 1);
    store.update(1, early.id, 1, { ...early, startedAt: '2026-03-29T11:00:00Z' });
    const from = '2026-03-29T00:00:00Z', to = '2026-03-30T00:00:00Z';
    const first = store.history(1, from, to).slice(0, 100), last = first.at(-1);
    const second = store.history(1, from, to, { startedAt: last.startedAt, id: last.id });
    const all = [...first, ...second];
    assert.equal(all.length, 116); assert.equal(new Set(all.map(e => e.id)).size, 116);
    assert.equal(all[0].id, early.id);
    for (let i = 1; i < all.length; i++) assert.ok(all[i-1].startedAt > all[i].startedAt || (all[i-1].startedAt === all[i].startedAt && all[i-1].id > all[i].id));
  } finally { store.close(); }
});
