import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { createApp } from '../src/server.js';

const prefix = '/api/extensions/baby-care';
const origin = 'https://test.example';
const event = { id: '00000000-0000-4000-8000-000000000001', childId: 1, type: 'diaper', startedAt: '2020-03-29T01:00:00Z', endedAt: null, details: { kind: 'wet' }, notes: '' };

test('API enforces session permissions, origin, CSRF, revisions and duplication', async () => {
  let level = 'write';
  let admin = true;
  const app = createApp({ yuvomiUrl: 'http://example.test', dataPath: ':memory:', allowedOrigin: origin,
    fetchImpl: async (_url, options) => _url.pathname === '/api/v1/family/members' ? Response.json({ data: [{ id: 101, display_name: 'Synthetic one' }, { id: 102, display_name: 'Synthetic two' }] }) : Response.json({ user: { id: options.headers.cookie.includes('other') ? 10 : 9, access_scope: 'family' }, permissions: { admin, modules: { 'ext:baby-care': level } } }) });
  async function call(path, { method = 'GET', body, cookie = 'yuvomi.sid=synthetic', token, requestOrigin = origin, rawUrl } = {}) {
    if (/^\/(statistics|events)(?:[/?]|$)/.test(path) && method === 'GET') path += (path.includes('?') ? '&' : '?') + 'childId=1';
    if (/^\/events\/[0-9a-f-]{36}$/.test(path) && method === 'DELETE') body = { ...body, childId: 1 };
    const request = Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))]);
    Object.assign(request, { method, url: rawUrl ?? prefix + path, headers: { cookie, origin: requestOrigin, 'content-type': 'application/json', ...(token ? { 'x-baby-care-csrf': token } : {}) } });
    const headers = {};
    const response = { setHeader: (k, v) => { headers[k.toLowerCase()] = v; }, writeHead: (code, h) => { response.code = code; Object.assign(headers, h); }, end: text => { response.body = JSON.parse(text); } };
    await app.listeners('request')[0](request, response);
    return { ...response, headers };
  }
  try {
    assert.equal((await call('', { rawUrl: 'http://[' })).code, 400);
    assert.equal((await call('/children', { cookie: '' })).code, 401);
    const stats = '/statistics?boundary=2020-03-29T00%3A00%3A00Z&boundary=2020-03-30T00%3A00%3A00Z';
    assert.equal((await call(stats, { cookie: '' })).code, 401);
    const csrf = await call('/csrf');
    assert.equal(csrf.code, 200);
    const token = csrf.body.token, cookie = 'yuvomi.sid=synthetic; ' + csrf.headers['set-cookie'].split(';')[0];
    assert.equal((await call('/children', { method: 'POST', body: { yuvomiUserId: 101 }, cookie, token })).code, 201);
    assert.equal((await call('/events', { method: 'POST', body: event, cookie })).code, 403);
    assert.equal((await call('/events', { method: 'POST', body: event, cookie, token, requestOrigin: 'https://attacker.example' })).code, 403);
    assert.equal((await call('/events', { method: 'POST', body: event, cookie: cookie.replace('synthetic', 'other'), token })).code, 403);
    level = 'read';
    assert.equal((await call(stats)).code, 200);
    assert.equal((await call('/statistics?boundary=bad&boundary=2020-03-30T00%3A00%3A00Z')).code, 400);
    assert.equal((await call(stats + '&extra=x')).code, 400);
    level = 'none';
    assert.equal((await call(stats)).code, 403);
    level = 'read';
    assert.equal((await call('/events', { method: 'POST', body: event, cookie, token })).code, 403);
    level = 'write';
    admin = false;
    assert.equal((await call('/children', { method: 'DELETE', body: {}, cookie, token })).code, 403);
    admin = true;
    assert.equal((await call('/events', { method: 'POST', body: event, cookie, token })).code, 201);
    const shared = await call('/events?from=2020-03-29T00%3A00%3A00Z&to=2020-03-30T00%3A00%3A00Z', { cookie: 'yuvomi.sid=other' });
    assert.equal(shared.body.events.length, 1);
    assert.equal(shared.body.events[0].creator, 9);
    assert.deepEqual(shared.body.sleepNeighbors, []);
    const food = { ...event, id: '00000000-0000-4000-8000-000000000002', type: 'complementary_food', details: { food: 'Pear', grams: 0 } };
    level = 'read';
    assert.equal((await call('/events', { method: 'POST', body: food, cookie, token })).code, 403);
    level = 'write';
    assert.equal((await call('/events', { method: 'POST', body: food, cookie })).code, 403);
    assert.equal((await call('/events', { method: 'POST', body: food, cookie, token })).code, 201);
    assert.deepEqual((await call(stats, { cookie: 'yuvomi.sid=other' })).body.days[0].complementaryFood, { count: 1, grams: 0, unknownAmount: 0 });
    assert.equal((await call('/events', { method: 'POST', body: { ...food, id: '00000000-0000-4000-8000-000000000003', details: { food: 'Pear', grams: -1 } }, cookie, token })).code, 400);
    assert.equal((await call('/events', { method: 'POST', body: { ...food, id: '00000000-0000-4000-8000-000000000003', details: { food: 'Pear', grams: 0.5 } }, cookie, token })).code, 400);
    assert.equal((await call('/events', { method: 'POST', body: { ...food, id: '00000000-0000-4000-8000-000000000003', type: 'bottle', details: { ml: 1.5 } }, cookie, token })).code, 400);
    assert.equal((await call('/events', { method: 'POST', body: event, cookie, token })).code, 201);
    assert.equal((await call('/events', { method: 'POST', body: { ...event, notes: 'changed' }, cookie, token })).code, 409);
    assert.equal((await call('/events', { method: 'POST', body: { ...event, creator: 10 }, cookie, token })).code, 400);
    assert.equal((await call('/events', { method: 'POST', body: { ...event, notes: 'x'.repeat(17000) }, cookie, token })).code, 413);
    const revisions = await Promise.all(['first', 'second'].map(notes => call('/events/' + event.id, {
      method: 'PATCH', body: { revision: 1, event: { ...event, notes } }, cookie, token,
    })));
    assert.deepEqual(revisions.map(result => result.code).sort(), [200, 409]);
    const stale = await call('/events/' + event.id, { method: 'DELETE', body: { revision: 1 }, cookie, token });
    assert.equal(stale.code, 409); assert.equal(stale.body.error, 'stale_revision');
    assert.equal((await call('/events/' + event.id, { method: 'DELETE', body: { revision: 2 }, cookie, token })).code, 200);
    assert.equal((await call('/children', { method: 'DELETE', body: { childId: 1 }, cookie, token })).code, 200);
    assert.equal((await call(stats)).code, 404);
    const replacement = await call('/children', { method: 'POST', body: { yuvomiUserId: 102 }, cookie, token });
    assert.equal(replacement.code, 201);
    assert.notEqual(replacement.body.child.id, 1);
    assert.equal((await call('/children', { method: 'DELETE', body: { childId: 1 }, cookie, token })).code, 404);
    assert.equal((await call('/children')).body.children[0].id, replacement.body.child.id);
  } finally { app.emit('close'); }
});

test('direct-peer rate limit fails closed without extra identity lookups', async () => {
  let lookups = 0;
  const app = createApp({ yuvomiUrl: 'http://example.test', fetchImpl: async () => {
    lookups++;
    return Response.json({ user: { id: 1, access_scope: 'family' }, permissions: { modules: { 'ext:baby-care': 'read' } } });
  } });
  try {
    let response;
    for (let i = 0; i < 301; i++) {
      const request = Readable.from([]);
      Object.assign(request, { method: 'GET', url: prefix + '/status', headers: { cookie: 'yuvomi.sid=synthetic' } });
      response = { setHeader() {}, writeHead(code) { this.code = code; }, end() {} };
      await app.listeners('request')[0](request, response);
    }
    assert.equal(response.code, 429);
    assert.equal(lookups, 300);
  } finally { app.emit('close'); }
});
