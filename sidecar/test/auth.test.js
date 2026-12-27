import test from 'node:test';
import assert from 'node:assert/strict';
import { authorize } from '../src/auth.js';

const origin = 'http://example.test';
const cookie = 'yuvomi.sid=synthetic';
const identity = (level, scope = 'family') => ({
  user: { id: 1, access_scope: scope },
  permissions: { modules: { 'ext:baby-care': level } },
});
const reply = (body, status = 200) => async () => Response.json(body, { status });

test('no human session never calls upstream', async () => {
  for (const value of ['', 'other=abc', 'yuvomi.display=abc', cookie + '; yuvomi.display=abc']) {
    assert.equal(await authorize(value, origin, () => { assert.fail('unexpected upstream'); }), 401);
  }
});

test('explicit family read/write permissions only', async () => {
  for (const level of ['read', 'write']) assert.equal(await authorize(cookie, origin, reply(identity(level))), 200);
  for (const level of ['none', 'unexpected', undefined]) assert.equal(await authorize(cookie, origin, reply(identity(level))), 403);
  for (const scope of ['display', 'split_guest', 'unknown']) assert.equal(await authorize(cookie, origin, reply(identity('write', scope))), 403);
});

test('only session cookie is forwarded; no redirects', async () => {
  assert.equal(await authorize('other=secret; ' + cookie, origin, async (url, options) => {
    assert.equal(url.href, origin + '/api/v1/auth/me');
    assert.equal(options.headers.cookie, cookie);
    assert.equal(options.redirect, 'manual');
    return Response.json(identity('read'));
  }), 200);
});

test('upstream failures fail closed', async () => {
  assert.equal(await authorize(cookie, origin, reply({}, 401)), 401);
  assert.equal(await authorize(cookie, origin, reply({}, 403)), 403);
  assert.equal(await authorize(cookie, origin, reply({}, 429)), 502);
  assert.equal(await authorize(cookie, origin, reply({})), 502);
  assert.equal(await authorize(cookie, origin, async () => { throw Error('offline'); }), 502);
});

test('permission changes and session revocation apply to the next request', async () => {
  let level = 'read';
  let active = true;
  let calls = 0;
  const upstream = async () => {
    calls++;
    return active ? Response.json(identity(level)) : Response.json({}, { status: 401 });
  };
  assert.equal(await authorize(cookie, origin, upstream), 200);
  level = 'none';
  assert.equal(await authorize(cookie, origin, upstream), 403);
  active = false;
  assert.equal(await authorize(cookie, origin, upstream), 401);
  assert.equal(calls, 3);
});

test('malformed upstream identities and permissions fail closed', async () => {
  for (const body of [null, { user: { id: 0, access_scope: 'family' } },
    { user: { id: 1, access_scope: 'family', deactivated_at: '2026-01-01' }, permissions: { modules: { 'ext:baby-care': 'write' } } }]) {
    assert.notEqual(await authorize(cookie, origin, reply(body)), 200);
  }
  assert.equal(await authorize(cookie, origin, async () => new Response('{', { status: 200 })), 502);
});
