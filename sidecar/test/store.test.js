import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { openStore } from '../src/store.js';
import { DatabaseSync } from 'node:sqlite';

const event = { id: '00000000-0000-4000-8000-000000000001', childId: 1, type: 'sleep', startedAt: '2026-03-29T00:30:00Z', endedAt: null, details: {}, notes: '' };
const options = { now: () => Date.parse('2027-01-01T00:00:00Z') };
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
    const stopped = store.update(first.id, 1, { ...event, endedAt: '2026-03-29T01:30:00Z' });
    assert.equal(stopped.revision, 2);
    assert.throws(() => store.update(first.id, 1, event), { code: 'stale_revision' });
    assert.equal(store.history(1, '2026-03-28T23:00:00Z', '2026-03-29T22:00:00Z').length, 1);
    store.remove(first.id, 2);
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
      const corrected = b.update(event.id, 1, { ...event, notes: 'updated' });
      assert.equal(corrected.revision, 2);
      assert.throws(() => a.remove(event.id, 1), { code: 'stale_revision' });
      a.removeChild(1);
      assert.equal(b.child(), null);
      assert.equal(b.active(1).length, 0);
      assert.throws(() => b.create(event, 1), { code: 'not_found' });
      assert.notEqual(b.createChild().id, 1);
    } finally { a.close(); b.close(); }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('deleted event notes are not retained in duplicate-submission records', () => {
  const dir = mkdtempSync(join(process.cwd(), '.baby-store-'));
  try {
    const path = join(dir, 'test.sqlite');
    const store = openStore(path, options);
    store.create({ ...event, notes: 'synthetic private note' }, 1);
    store.remove(event.id, 1);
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
    assert.throws(() => store.update(secondId, 1, { ...event, id: secondId, startedAt: '2026-03-29T00:59:00Z', endedAt: '2026-03-29T02:00:00Z' }), { code: 'overlap' });
    assert.equal(store.history(1, '2026-03-29T01:00:00Z', '2026-03-30T00:00:00Z').length, 1);
  } finally { store.close(); }
});

test('a newer unknown schema is refused without modifying its version', () => {
  const dir = mkdtempSync(join(process.cwd(), '.baby-store-'));
  try {
    const path = join(dir, 'test.sqlite');
    writeFileSync(path, '', { mode: 0o600 });
    const db = new DatabaseSync(path);
    db.exec('PRAGMA user_version=3'); db.close();
    assert.throws(() => openStore(path, options), /Unsupported database version/);
    const check = new DatabaseSync(path, { readOnly: true });
    try { assert.equal(check.prepare('PRAGMA user_version').get().user_version, 3); }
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

test('version 1 databases migrate without losing events', () => {
  const dir = mkdtempSync(join(process.cwd(), '.baby-store-'));
  try {
    const path = join(dir, 'test.sqlite');
    const original = openStore(path, options);
    original.create(event, 1); original.close();
    const old = new DatabaseSync(path);
    old.exec('DROP INDEX events_type_time; PRAGMA user_version=1'); old.close();
    const migrated = openStore(path, options);
    try { assert.equal(migrated.active(1)[0].id, event.id); }
    finally { migrated.close(); }
    const check = new DatabaseSync(path, { readOnly: true });
    try { assert.equal(check.prepare('PRAGMA user_version').get().user_version, 2); }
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
    assert.throws(() => store.update(live.id, 2, live), { code: 'stale_revision' });
    store.update(live.id, 1, { ...live, endedAt: '2026-03-29T10:20:00Z' });
    assert.equal(store.active(1).length, 0);
  } finally { store.close(); }
});

test('history keysets use event time and id across pages after retrospective capture and correction', () => {
  const store = openStore(':memory:', options);
  try {
    for (let n = 1; n <= 115; n++) store.create({ ...event, id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`, type: 'diaper', startedAt: '2026-03-29T10:00:00Z', details: { kind: 'wet' } }, 1);
    const early = { ...event, id: '00000000-0000-4000-8000-000000000116', type: 'note', startedAt: '2026-03-29T08:00:00Z', details: {}, notes: 'synthetic' };
    store.create(early, 1);
    store.update(early.id, 1, { ...early, startedAt: '2026-03-29T11:00:00Z' });
    const from = '2026-03-29T00:00:00Z', to = '2026-03-30T00:00:00Z';
    const first = store.history(1, from, to).slice(0, 100), last = first.at(-1);
    const second = store.history(1, from, to, { startedAt: last.startedAt, id: last.id });
    const all = [...first, ...second];
    assert.equal(all.length, 116); assert.equal(new Set(all.map(e => e.id)).size, 116);
    assert.equal(all[0].id, early.id);
    for (let i = 1; i < all.length; i++) assert.ok(all[i-1].startedAt > all[i].startedAt || (all[i-1].startedAt === all[i].startedAt && all[i-1].id > all[i].id));
  } finally { store.close(); }
});
