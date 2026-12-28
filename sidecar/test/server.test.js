import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createApp } from '../src/server.js';

test('read-only HTTP probe', async (t) => {
  const server = createApp({ yuvomiUrl: 'http://example.test', fetchImpl: async () => Response.json({
    user: { id: 1, access_scope: 'family' },
    permissions: { modules: { 'ext:baby-care': 'read' } },
  }) });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = 'http://127.0.0.1:' + server.address().port + '/api/extensions/baby-care';
  assert.equal((await fetch(base + '/health')).status, 200);
  assert.equal((await fetch(base + '/status')).status, 401);
  const response = await fetch(base + '/status', { headers: { cookie: 'yuvomi.sid=synthetic' } });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: 'ready' });
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.equal((await fetch(base + '/status', { method: 'POST' })).status, 405);
  assert.equal((await fetch(base + '/missing')).status, 404);
});

test('German and English locale keys agree', async () => {
  const load = async (locale) => JSON.parse(await readFile(new URL('../../modules/baby-care/locales/' + locale + '.json', import.meta.url), 'utf8'));
  assert.deepEqual(Object.keys(await load('de')).sort(), Object.keys(await load('en')).sort());
});

test('permission label uses the translation namespace in both locales', async () => {
  const moduleDir = new URL('../../modules/baby-care/', import.meta.url);
  const manifest = JSON.parse(await readFile(new URL('module.json', moduleDir), 'utf8'));
  const labelKey = manifest.capabilities.permissions.module.labelKey;
  assert.equal(labelKey, 'extensions.baby-care.title');
  for (const [locale, expected] of [['de', 'Babypflege'], ['en', 'Baby Care']]) {
    const messages = JSON.parse(await readFile(new URL('locales/' + locale + '.json', moduleDir), 'utf8'));
    assert.equal(messages[labelKey.slice('extensions.baby-care.'.length)], expected);
  }
});

test('household settings entry uses a valid localized Yuvomi label key', async () => {
  const moduleDir = new URL('../../modules/baby-care/', import.meta.url);
  const manifest = JSON.parse(await readFile(new URL('module.json', moduleDir), 'utf8'));
  assert.deepEqual(manifest.settings.sections, ['household']);
  assert.equal(manifest.settings.labelKey, 'title');
  assert.match(manifest.settings.labelKey, /^[a-z][a-z0-9._-]{0,79}$/);
  assert.ok((await readFile(new URL(manifest.settings.entry, moduleDir), 'utf8')).includes('export async function render'));
  for (const locale of ['de', 'en']) {
    const messages = JSON.parse(await readFile(new URL(`locales/${locale}.json`, moduleDir), 'utf8'));
    assert.ok(messages[manifest.settings.labelKey]);
  }
});
