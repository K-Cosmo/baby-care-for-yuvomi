import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { openStore } from '../src/store.js';
import { createApp } from '../src/server.js';

const clock = () => Date.parse('2027-01-01T12:00:00Z');
const event = (id, childId) => ({ id: `00000000-0000-4000-8000-${String(id).padStart(12, '0')}`, childId, type: 'sleep', startedAt: '2027-01-01T01:00:00Z', endedAt: null, details: {}, notes: '' });
const boundaries = ['2027-01-01T00:00:00Z', '2027-01-02T00:00:00Z'];

test('schema 3 isolates profiles, simultaneous timers, revisions, statistics and deletion across restart', () => {
  const dir = mkdtempSync(join(process.cwd(), '.children-test-')), path = join(dir, 'data.sqlite');
  let db = openStore(path, { now: clock });
  try {
    assert.deepEqual(db.children(), []);
    const a = db.createChild(101), b = db.createChild(102);
    assert.throws(() => db.createChild(101), { code: 'conflict' });
    assert.throws(() => db.createChild(0), { code: 'invalid_input' });
    db.create(event(1, a.id), 1); db.create(event(2, b.id), 2);
    assert.equal(db.active(a.id).length, 1); assert.equal(db.active(b.id).length, 1);
    assert.throws(() => db.create(event(1, b.id), 2), { code: 'conflict' });
    assert.equal(db.history(a.id, ...boundaries)[0].childId, a.id);
    assert.equal(db.history(b.id, ...boundaries)[0].childId, b.id);
    assert.deepEqual(db.statistics(a.id, boundaries).days, db.statistics(b.id, boundaries).days);
    assert.throws(() => db.create(event(3, a.id), 1), { code: 'active_timer' });
    assert.throws(() => db.update(b.id, event(1, a.id).id, 1, event(1, a.id)), { code: 'not_found' });
    assert.throws(() => db.remove(b.id, event(1, a.id).id, 1), { code: 'not_found' });
    assert.equal(db.statistics(a.id, boundaries).activeSleep, true);
    db.close(); db = openStore(path, { now: clock });
    assert.equal(db.active(b.id).length, 1);
    db.removeChild(a.id);
    assert.equal(db.active(b.id).length, 1);
    assert.throws(() => db.statistics(a.id, boundaries), { code: 'not_found' });
    db.close(); db = null;
    const raw = new DatabaseSync(path);
    try {
      assert.equal(raw.prepare('PRAGMA user_version').get().user_version, 3);
      assert.equal(raw.prepare('SELECT count(*) AS n FROM requests WHERE child_id=?').get(a.id).n, 0);
      assert.throws(() => raw.prepare('INSERT INTO children(yuvomi_user_id, created_at) VALUES(?,?)').run(102, '2027-01-01T00:00:00Z'), /UNIQUE/);
    }
    finally { raw.close(); }
  } finally { db?.close(); rmSync(dir, { recursive: true, force: true }); }
});

test('legacy database is rejected without replacing its data', () => {
  const dir = mkdtempSync(join(process.cwd(), '.children-test-')), path = join(dir, 'old.sqlite');
  try {
    writeFileSync(path, '', { mode: 0o600, flag: 'wx' });
    const raw = new DatabaseSync(path); raw.exec('CREATE TABLE legacy(value TEXT); INSERT INTO legacy VALUES(\'preserved\'); PRAGMA user_version=2'); raw.close();
    assert.throws(() => openStore(path), /Unsupported database version/);
    const after = new DatabaseSync(path); try { assert.equal(after.prepare('SELECT value FROM legacy').get().value, 'preserved'); after.exec('PRAGMA user_version=0'); } finally { after.close(); }
    assert.throws(() => openStore(path), /Unsupported database version/);
    const unversioned = new DatabaseSync(path); try { assert.equal(unversioned.prepare('SELECT value FROM legacy').get().value, 'preserved'); } finally { unversioned.close(); }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('profile writes require valid upstream membership and household authorization', async () => {
  let members = [{ id: 101, display_name: 'Same' }, { id: 102, display_name: 'Same' }], available = true, level = 'write', admin = true;
  const app = createApp({ yuvomiUrl: 'http://example.test', dataPath: ':memory:', allowedOrigin: 'https://test.example', fetchImpl: async (url) => {
    if (url.pathname === '/api/v1/family/members') return available ? Response.json({ data: members }) : new Response('', { status: 503 });
    if (url.pathname === '/api/v1/auth/users') return Response.json({ data: [{ id: 101, display_name: 'Renamed' }, { id: 102, display_name: 'Same' }] });
    return Response.json({ user: { id: 9, access_scope: 'family' }, permissions: { admin, modules: { 'ext:baby-care': level } } });
  } });
  async function call(path, method = 'GET', body, token, cookie = 'yuvomi.sid=test') {
    const req = Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))]);
    Object.assign(req, { method, url: '/api/extensions/baby-care' + path, headers: { cookie, origin: 'https://test.example', 'content-type': 'application/json', ...(token ? { 'x-baby-care-csrf': token } : {}) } });
    const headers = {}, res = { setHeader(k,v) { headers[k.toLowerCase()] = v; }, writeHead(code) { this.code = code; }, end(text) { this.body = JSON.parse(text); } };
    await app.listeners('request')[0](req, res); return { ...res, headers };
  }
  try {
    const csrf = await call('/csrf'), token = csrf.body.token, cookie = 'yuvomi.sid=test; ' + csrf.headers['set-cookie'].split(';')[0];
    assert.deepEqual((await call('/children')).body.children, []);
    assert.equal((await call('/children','POST',{ yuvomiUserId: 101 },token,cookie)).code, 201);
    assert.equal((await call('/children','POST',{ yuvomiUserId: 102 },token,cookie)).code, 201);
    assert.equal((await call('/children','POST',{ yuvomiUserId: 101 },token,cookie)).code, 409);
    assert.equal((await call('/children','POST',{ yuvomiUserId: 103 },token,cookie)).code, 400);
    assert.equal((await call('/children','POST',{ yuvomiUserId: -1 },token,cookie)).code, 400);
    members = [{ id: 101, display_name: 'Renamed' }, members[1]];
    assert.equal((await call('/children')).body.children[0].member.displayName, 'Renamed');
    assert.equal((await call('/events/active')).code, 400);
    assert.equal((await call('/events/active?childId=9')).code, 404);
    assert.equal((await call('/events/active?childId=1&childId=2')).code, 400);
    assert.equal((await call('/events/active?childId=garbage')).code, 400);
    for (const path of ['/events/latest', '/events?from=2020-01-01T00:00:00Z&to=2020-01-02T00:00:00Z', '/statistics?boundary=2020-01-01T00:00:00Z&boundary=2020-01-02T00:00:00Z']) {
      assert.equal((await call(path)).code, 400, `${path} requires a child ID`);
      assert.equal((await call(path + (path.includes('?') ? '&' : '?') + 'childId=999')).code, 404, `${path} rejects an unknown child`);
    }
    assert.equal((await call('/events','POST',{ ...event(1,1), startedAt: '2020-01-01T01:00:00Z' },token,cookie)).code, 201);
    const concurrent = await Promise.all([1, 2].map(childId => call('/events', 'POST', { ...event(10 + childId, childId), type: 'breastfeeding', details: { side: 'left' }, startedAt: '2020-01-01T02:00:00Z' }, token, cookie)));
    assert.deepEqual(concurrent.map(response => response.code), [201, 201]);
    const wrongChild = { ...event(1, 2), startedAt: '2020-01-01T01:00:00Z' };
    assert.equal((await call('/events/' + wrongChild.id, 'PATCH', { revision: 1, event: wrongChild }, token, cookie)).code, 404);
    assert.equal((await call('/events/' + wrongChild.id, 'DELETE', { childId: 2, revision: 1 }, token, cookie)).code, 404);
    members = members.filter(m => m.id !== 101);
    const inactive = (await call('/children')).body.children[0];
    assert.equal(inactive.member, null); assert.equal(inactive.historicalName, 'Renamed');
    assert.equal((await call('/events','POST',event(2,1),token,cookie)).body.error, 'inactive_child');
    assert.equal((await call('/events/active?childId=1')).body.events.length, 2);
    members.push({ id: 101, display_name: 'Renamed' });
    const stopped = { ...event(1,1), startedAt: '2020-01-01T01:00:00Z', endedAt: '2020-01-01T01:10:00Z' };
    assert.equal((await call('/events/' + stopped.id, 'PATCH', { revision: 1, event: stopped }, token, cookie)).code, 200);
    assert.equal((await call('/events/active?childId=1')).body.events.length, 1);
    available = false;
    assert.equal((await call('/events','POST',event(3,2),token,cookie)).code, 502);
    assert.equal((await call('/children')).code, 502);
    assert.equal((await call('/children','DELETE',{ childId: 1 },token,cookie)).code, 502);
    available = true; members = [{ id: 102, display_name: 'Same' }, { id: 102, display_name: 'Same' }];
    assert.equal((await call('/events','POST',event(4,2),token,cookie)).code, 502);
    members = [{ id: 102, display_name: 'Same' }];
    level = 'read'; available = true;
    assert.equal((await call('/children','POST',{ yuvomiUserId: 101 },token,cookie)).code, 403);
    assert.equal((await call('/members')).code, 403);
    assert.equal((await call('/events/active?childId=1')).code, 200);
    level = 'none';
    for (const path of ['/children', '/members', '/events/active?childId=1', '/events/latest?childId=1', '/events?childId=1&from=2020-01-01T00:00:00Z&to=2020-01-02T00:00:00Z', '/statistics?childId=1&boundary=2020-01-01T00:00:00Z&boundary=2020-01-02T00:00:00Z']) assert.equal((await call(path)).code, 403);
    level = 'write'; admin = false;
    assert.equal((await call('/children','DELETE',{ childId: 1 },token,cookie)).code, 403);
  } finally { app.emit('close'); }
});
