import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { closeSync, constants, fstatSync, openSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { statistics } from './statistics.js';

const fail = code => { throw Object.assign(new Error(code), { code }); };
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const instant = value => {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d{1,3})?)?(?:Z|[+-]\d\d:\d\d)$/.test(value)) fail('invalid_input');
  const [date, time] = value.split('T');
  const calendar = new Date(date + 'T00:00:00Z');
  if (!Number.isFinite(calendar.getTime()) || calendar.toISOString().slice(0, 10) !== date || Number(time.slice(0, 2)) > 23 || Number(time.slice(3, 5)) > 59 || (time[5] === ':' && Number(time.slice(6, 8)) > 59)) fail('invalid_input');
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed)) fail('invalid_input');
  return new Date(parsed).toISOString();
};

export function validateEvent(input, now = Date.now(), previous = null) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) fail('invalid_input');
  if (Object.keys(input).some(k => !['id', 'childId', 'type', 'startedAt', 'endedAt', 'details', 'notes'].includes(k))) fail('invalid_input');
  const { id, childId, type, details } = input;
  if (typeof id !== 'string' || !uuid.test(id) || !Number.isSafeInteger(childId) || childId < 1 || !['breastfeeding', 'bottle', 'complementary_food', 'diaper', 'sleep', 'note'].includes(type)) fail('invalid_input');
  const startedAt = instant(input.startedAt);
  const endedAt = input.endedAt == null ? null : instant(input.endedAt);
  if (Date.parse(startedAt) > now || (endedAt && Date.parse(endedAt) > now)) fail('invalid_input');
  if (endedAt && endedAt < startedAt) fail('invalid_input');
  if (!['sleep', 'breastfeeding'].includes(type) && endedAt !== null) fail('invalid_input');
  if (!details || typeof details !== 'object' || Array.isArray(details)) fail('invalid_input');
  const keys = Object.keys(details);
  const validAmount = (value, key) => Number.isFinite(value) && value >= 0 && value <= 2000 && (Number.isInteger(value) || (previous?.type === type && previous.details?.[key] === value));
  if (type === 'breastfeeding' && (keys.some(k => !['side', 'durationUnknown'].includes(k)) || !['left', 'right', 'both', 'unknown'].includes(details.side) || ('durationUnknown' in details && (details.durationUnknown !== true || endedAt !== null)))) fail('invalid_input');
  if (type === 'bottle' && (keys.some(k => !['ml', 'milkType'].includes(k)) || !validAmount(details.ml, 'ml') || (details.milkType != null && !['breastmilk', 'formula', 'mixed', 'other'].includes(details.milkType)))) fail('invalid_input');
  if (type === 'complementary_food' && (keys.some(k => !['food', 'grams'].includes(k)) || typeof details.food !== 'string' || !details.food.trim() || details.food.length > 200 || ('grams' in details && !validAmount(details.grams, 'grams')))) fail('invalid_input');
  if (type === 'diaper' && (keys.length !== 1 || !['wet', 'stool', 'both'].includes(details.kind))) fail('invalid_input');
  if (['sleep', 'note'].includes(type) && keys.length) fail('invalid_input');
  const notes = input.notes ?? '';
  if (typeof notes !== 'string' || notes.length > 2000) fail('invalid_input');
  if (type === 'note' && !notes.trim()) fail('invalid_input');
  return { id: id.toLowerCase(), childId, type, startedAt, endedAt, details, notes };
}

export function openStore(path, { now = Date.now } = {}) {
  if (path !== ':memory:') {
    const directory = statSync(dirname(resolve(path)));
    if (!directory.isDirectory() || (directory.mode & 0o077) !== 0) throw Error('Data directory must be private');
    const fd = openSync(path, constants.O_WRONLY | constants.O_APPEND | constants.O_CREAT | constants.O_NOFOLLOW, 0o600);
    try { const file = fstatSync(fd); if (!file.isFile() || (file.mode & 0o077) !== 0) throw Error('Database file must be private'); }
    finally { closeSync(fd); }
  }
  const db = new DatabaseSync(path);
  try {
    db.exec('PRAGMA foreign_keys=ON; PRAGMA secure_delete=ON; PRAGMA busy_timeout=5000;');
    const version = db.prepare('PRAGMA user_version').get().user_version;
    if (version !== 0 && version !== 3) throw Error('Unsupported database version');
    if (version === 0 && db.prepare("SELECT 1 FROM sqlite_schema WHERE name NOT LIKE 'sqlite_%' LIMIT 1").get()) throw Error('Unsupported database version');
    if (version === 0) db.exec(`BEGIN IMMEDIATE;
    CREATE TABLE children (id INTEGER PRIMARY KEY AUTOINCREMENT, yuvomi_user_id INTEGER NOT NULL UNIQUE CHECK(yuvomi_user_id > 0), created_at TEXT NOT NULL);
    CREATE TABLE events (id TEXT PRIMARY KEY, child_id INTEGER NOT NULL REFERENCES children(id) ON DELETE CASCADE,
      type TEXT NOT NULL, started_at TEXT NOT NULL, ended_at TEXT, details TEXT NOT NULL, notes TEXT NOT NULL,
      creator INTEGER NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, revision INTEGER NOT NULL);
    CREATE INDEX events_history ON events(child_id, started_at DESC, id DESC);
    CREATE TABLE requests (id TEXT PRIMARY KEY, payload TEXT NOT NULL, child_id INTEGER NOT NULL REFERENCES children(id) ON DELETE CASCADE);
      CREATE INDEX events_type_time ON events(child_id, type, started_at DESC, id DESC);
      PRAGMA user_version=3; COMMIT;`);
    const columns = db.prepare('PRAGMA table_info(children)').all().map(column => column.name);
    const uniqueMember = db.prepare('PRAGMA index_list(children)').all().some(index => index.unique && db.prepare(`PRAGMA index_info('${index.name.replaceAll("'", "''")}')`).all().map(column => column.name).join(',') === 'yuvomi_user_id');
    if (columns.join(',') !== 'id,yuvomi_user_id,created_at' || !uniqueMember) throw Error('Unsupported database version');
  } catch (error) {
    db.close();
    throw error;
  }
  const row = value => value && ({ id: value.id, childId: value.child_id, type: value.type, startedAt: value.started_at,
    endedAt: value.ended_at, details: JSON.parse(value.details), notes: value.notes, creator: value.creator,
    createdAt: value.created_at, updatedAt: value.updated_at, revision: value.revision });
  const tx = fn => { db.exec('BEGIN IMMEDIATE'); try { const result = fn(); db.exec('COMMIT'); return result; } catch (e) { db.exec('ROLLBACK'); throw e; } };
  const get = id => row(db.prepare('SELECT * FROM events WHERE id=?').get(id));
  const overlap = e => {
    if (!['sleep', 'breastfeeding'].includes(e.type)) return;
    const unknown = e.type === 'breastfeeding' && e.details.durationUnknown === true;
    if (!unknown && e.endedAt === null && db.prepare(`SELECT 1 FROM events WHERE child_id=? AND type=? AND id<>? AND ended_at IS NULL AND COALESCE(json_extract(details,'$.durationUnknown'),0)<>1 LIMIT 1`).get(e.childId, e.type, e.id)) fail('active_timer');
    if (unknown) {
      if (db.prepare(`SELECT 1 FROM events WHERE child_id=? AND type=? AND id<>? AND ((COALESCE(json_extract(details,'$.durationUnknown'),0)=1 AND started_at=?) OR (COALESCE(json_extract(details,'$.durationUnknown'),0)<>1 AND started_at<=? AND COALESCE(ended_at,'9999')>?)) LIMIT 1`).get(e.childId, e.type, e.id, e.startedAt, e.startedAt, e.startedAt)) fail('overlap');
    } else if (db.prepare(`SELECT 1 FROM events WHERE child_id=? AND type=? AND id<>? AND ((COALESCE(json_extract(details,'$.durationUnknown'),0)=1 AND started_at>=? AND started_at<COALESCE(?, '9999')) OR (COALESCE(json_extract(details,'$.durationUnknown'),0)<>1 AND started_at<COALESCE(?, '9999') AND COALESCE(ended_at,'9999')>?)) LIMIT 1`).get(e.childId, e.type, e.id, e.startedAt, e.endedAt, e.endedAt, e.startedAt)) fail('overlap');
  };
  return {
    close: () => db.close(),
    suggestions: childId => {
      const end = now(), start = new Date(end - 30 * 86400000).toISOString(), until = new Date(end).toISOString();
      const groups = { bottleMl: new Map(), foodNames: new Map(), foodGrams: new Map() };
      const add = (group, key, value, time, id) => {
        const previous = group.get(key);
        if (!previous) group.set(key, { value, time, id, count: 1, key: String(key) });
        else { previous.count++; if (time > previous.time || (time === previous.time && id > previous.id)) Object.assign(previous, { value, time, id }); }
      };
      const amount = value => typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 2000;
      for (const event of db.prepare("SELECT id,type,started_at,details FROM events WHERE child_id=? AND type IN ('bottle','complementary_food') AND started_at>=? AND started_at<=? ORDER BY started_at DESC,id DESC").iterate(childId, start, until)) {
        const details = JSON.parse(event.details);
        if (event.type === 'bottle' && amount(details.ml)) add(groups.bottleMl, details.ml, details.ml, event.started_at, event.id);
        if (event.type === 'complementary_food') {
          if (typeof details.food === 'string') {
            const name = details.food.trim().replace(/\s+/gu, ' ');
            if (name && name.length <= 200) add(groups.foodNames, name.toLowerCase(), name, event.started_at, event.id);
          }
          if (amount(details.grams)) add(groups.foodGrams, details.grams, details.grams, event.started_at, event.id);
        }
      }
      const rank = group => [...group.values()].sort((a, b) => b.count - a.count || b.time.localeCompare(a.time) || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0)).slice(0, 5).map(item => item.value);
      return Object.fromEntries(Object.entries(groups).map(([key, group]) => [key, rank(group)]));
    },
    statistics: (childId, boundaries) => {
      const normalized = boundaries.map(instant);
      db.exec('BEGIN');
      try { const result = statistics(db, normalized, now(), childId); db.exec('COMMIT'); return result; }
      catch (error) { db.exec('ROLLBACK'); throw error; }
    },
    children: () => db.prepare('SELECT id, yuvomi_user_id AS yuvomiUserId, created_at AS createdAt FROM children ORDER BY id').all(),
    child: id => db.prepare('SELECT id, yuvomi_user_id AS yuvomiUserId, created_at AS createdAt FROM children WHERE id=?').get(id) ?? null,
    createChild: yuvomiUserId => tx(() => {
      if (!Number.isSafeInteger(yuvomiUserId) || yuvomiUserId < 1) fail('invalid_input');
      if (db.prepare('SELECT 1 FROM children WHERE yuvomi_user_id=?').get(yuvomiUserId)) fail('conflict');
      const result = db.prepare('INSERT INTO children(yuvomi_user_id,created_at) VALUES(?,?)').run(yuvomiUserId, new Date().toISOString());
      return db.prepare('SELECT id, yuvomi_user_id AS yuvomiUserId, created_at AS createdAt FROM children WHERE id=?').get(result.lastInsertRowid);
    }),
    removeChild: id => tx(() => { if (!db.prepare('DELETE FROM children WHERE id=?').run(id).changes) fail('not_found'); }),
    create: (input, creator) => tx(() => {
      const previous = typeof input?.id === 'string' && uuid.test(input.id) ? get(input.id.toLowerCase()) : null;
      const e = validateEvent(input, now(), previous), payload = createHash('sha256').update(JSON.stringify(e)).digest('hex');
      if (!db.prepare('SELECT 1 FROM children WHERE id=?').get(e.childId)) fail('not_found');
      const prev = db.prepare('SELECT payload FROM requests WHERE id=?').get(e.id);
      if (prev) { const result = get(e.id); if (prev.payload !== payload || !result) fail('conflict'); return result; }
      overlap(e);
      const recordedAt = new Date().toISOString();
      db.prepare('INSERT INTO events VALUES(?,?,?,?,?,?,?,?,?,?,?)').run(e.id, e.childId, e.type, e.startedAt, e.endedAt, JSON.stringify(e.details), e.notes, creator, recordedAt, recordedAt, 1);
      db.prepare('INSERT INTO requests VALUES(?,?,?)').run(e.id, payload, e.childId);
      return get(e.id);
    }),
    update: (childId, id, revision, input) => tx(() => {
      const prior = get(id); if (!prior || prior.childId !== childId) fail('not_found');
      if (!Number.isSafeInteger(revision) || revision !== prior.revision) fail('stale_revision');
      const e = validateEvent(input, now(), prior); if (e.id !== id || e.childId !== prior.childId || e.type !== prior.type) fail('invalid_input');
      overlap(e);
      db.prepare('UPDATE events SET started_at=?,ended_at=?,details=?,notes=?,updated_at=?,revision=revision+1 WHERE id=?').run(e.startedAt, e.endedAt, JSON.stringify(e.details), e.notes, new Date().toISOString(), id);
      return get(id);
    }),
    remove: (childId, id, revision) => tx(() => { const prior = get(id); if (!prior || prior.childId !== childId) fail('not_found'); if (!Number.isSafeInteger(revision) || prior.revision !== revision) fail('stale_revision'); db.prepare('DELETE FROM events WHERE id=? AND child_id=?').run(id, childId); }),
    active: id => db.prepare("SELECT * FROM events WHERE child_id=? AND ended_at IS NULL AND type IN ('sleep','breastfeeding') AND COALESCE(json_extract(details,'$.durationUnknown'),0)<>1 ORDER BY started_at DESC,id DESC").all(id).map(row),
    latest: id => ['breastfeeding', 'bottle', 'complementary_food', 'diaper', 'sleep', 'note'].map(type => row(db.prepare('SELECT * FROM events WHERE child_id=? AND type=? ORDER BY started_at DESC,id DESC LIMIT 1').get(id, type))).filter(Boolean),
    sleepNeighbors: (id, from, to) => {
      const a = instant(from), b = instant(to); if (a >= b) fail('invalid_input');
      const before = row(db.prepare("SELECT * FROM events WHERE child_id=? AND type='sleep' AND started_at < ? ORDER BY started_at DESC,id DESC LIMIT 1").get(id, a));
      const after = row(db.prepare("SELECT * FROM events WHERE child_id=? AND type='sleep' AND started_at >= ? ORDER BY started_at ASC,id ASC LIMIT 1").get(id, b));
      return [before, after].filter(Boolean);
    },
    history: (id, from, to, cursor = null) => {
      const a = instant(from), b = instant(to); if (a >= b) fail('invalid_input');
      if (cursor && (!cursor.startedAt || !uuid.test(cursor.id ?? ''))) fail('invalid_input');
      const at = cursor ? instant(cursor.startedAt) : '9999';
      return db.prepare(`SELECT * FROM events WHERE child_id=? AND started_at < ? AND (started_at >= ? OR (type IN ('sleep','breastfeeding') AND COALESCE(json_extract(details,'$.durationUnknown'),0)<>1 AND (ended_at IS NULL OR ended_at > ?))) AND (started_at < ? OR (started_at = ? AND id < ?)) ORDER BY started_at DESC,id DESC LIMIT 101`).all(id,b,a,a,at,at,cursor?.id ?? '').map(row);
    },
  };
}
