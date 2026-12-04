import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomBytes } from 'node:crypto';
import { createApp } from '../src/server.js';

// Run only against an empty, disposable Yuvomi instance on loopback.
const origin = 'http://127.0.0.1:13000';
const password = randomBytes(24).toString('hex');
const key = 'ext:baby-care';

async function request(path, { method = 'GET', body, session, expected = 200 } = {}) {
  const headers = { accept: 'application/json', origin };
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (session) {
    headers.cookie = session.cookie;
    if (session.csrf) headers['x-csrf-token'] = session.csrf;
  }
  const response = await fetch(origin + '/api/v1' + path, {
    method, headers, body: body === undefined ? undefined : JSON.stringify(body),
    redirect: 'manual', signal: AbortSignal.timeout(10000),
  });
  assert.equal(response.status, expected, method + ' ' + path);
  return response;
}

async function login(username) {
  const response = await request('/auth/login', { method: 'POST', body: { username, password } });
  const result = await response.json();
  const cookie = response.headers.getSetCookie().map(value => value.split(';')[0]).find(value => value.startsWith('yuvomi.sid='));
  assert.ok(cookie, 'login returned a session cookie');
  assert.ok(result.csrfToken, 'login returned a CSRF token');
  return { cookie, csrf: result.csrfToken };
}

await request('/auth/setup', { method: 'POST', body: {
  username: 'test-admin', display_name: 'Synthetic admin', password,
  language: 'en', timezone: 'Europe/Berlin',
}, expected: 201 });
const admin = await login('test-admin');
const version = await (await request('/version', { session: admin })).json();
assert.equal(version.version ?? version.data?.version, '2.96.0', 'Yuvomi version');
await request('/modules', { session: admin });
const me = await (await request('/auth/me', { session: admin })).json();
assert.equal(me.permissions.modules[key], 'write', 'admin extension permission');

const server = createApp({ yuvomiUrl: origin });
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const status = 'http://127.0.0.1:' + server.address().port + '/api/extensions/baby-care/status';
async function probe(session, expected) {
  const response = await fetch(status, {
    headers: session ? { cookie: session.cookie } : {},
    signal: AbortSignal.timeout(10000),
  });
  assert.equal(response.status, expected, 'sidecar authorization');
}
try {
  await probe(null, 401);
  await probe(admin, 200);
  const created = await (await request('/auth/users', { method: 'POST', session: admin,
    body: { username: 'test-member', display_name: 'Synthetic member', password, family_role: 'parent' },
    expected: 201 })).json();
  const id = created.user?.id ?? created.data?.id ?? created.id;
  assert.ok(Number.isSafeInteger(id), 'created member ID');
  const member = await login('test-member');
  for (const [level, expected] of [['read', 200], ['none', 403], ['write', 200]]) {
    await request('/permissions/user/' + id, { method: 'PUT', session: admin, body: { modules: { [key]: level } } });
    await probe(member, expected);
  }
  await request('/auth/logout', { method: 'POST', session: member });
  await probe(member, 401);
  console.log('PASS: Yuvomi 2.96.0 admin, member read/none/write, logout and unauthenticated access');
} finally {
  await new Promise(resolve => server.close(resolve));
}
