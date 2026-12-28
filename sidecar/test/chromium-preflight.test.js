import test from 'node:test';
import assert from 'node:assert/strict';
import { checkChromium } from '../../browser-tests/chromium-preflight.js';

test('Chromium preflight launches a page with sandbox enabled and closes it', async () => {
  const messages = [], calls = [];
  const chromium = { launch: async options => {
    calls.push(options);
    return { newPage: async () => ({ close: async () => calls.push('page closed') }), close: async () => calls.push('browser closed') };
  } };
  assert.equal(await checkChromium(chromium, { log: value => messages.push(value), error: value => messages.push(value) }), true);
  assert.deepEqual(calls, [{ headless: true, chromiumSandbox: true, timeout: 15000 }, 'page closed', 'browser closed']);
  assert.match(messages.join('\n'), /PASS/);
});

test('Chromium preflight exposes missing shared library failure', async () => {
  const messages = [];
  const chromium = { launch: async () => { throw Error('error while loading shared libraries: libasound.so.2: cannot open shared object file'); } };
  assert.equal(await checkChromium(chromium, { log: value => messages.push(value), error: value => messages.push(value) }), false);
  assert.match(messages.join('\n'), /libasound\.so\.2/);
  assert.match(messages.join('\n'), /Missing shared library: libasound\.so\.2/);
  assert.match(messages.join('\n'), /sandbox remains enabled/);
});
