import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { historyTabName } from '../../browser-tests/labels.js';
import { closeContexts } from '../../browser-tests/close-contexts.js';
import { screenshotWidths, screenshotViews, screenshotForms, screenshotSettings, screenshotName } from '../../browser-tests/screenshot-candidates.js';

test('history tab locator matches the observed localized accessible names', async () => {
  const load = async locale => JSON.parse(await readFile(new URL(`../../modules/baby-care/locales/${locale}.json`, import.meta.url), 'utf8'));
  assert.equal((await load('en')).history, 'Day history');
  assert.equal((await load('de')).history, 'Tagesverlauf');
  assert.equal(historyTabName, 'Day history');
});

test('browser cleanup attempts both contexts and reports failures', async () => {
  const calls = [];
  const failure = Error('synthetic close failure');
  await assert.rejects(closeContexts([
    { close: async () => { calls.push('first'); throw failure; } },
    { close: async () => { calls.push('second'); } },
  ]), error => error instanceof AggregateError && error.errors.length === 1 && error.errors[0] === failure);
  assert.deepEqual(calls, ['first', 'second']);
});

test('all twenty screenshot and baseline names are distinct', () => {
  const names = screenshotWidths.flatMap(width => [
    ...screenshotViews.map(([, name]) => screenshotName(name, width)),
    ...screenshotForms.map(([, , name]) => screenshotName(name, width)),
    screenshotName(screenshotSettings, width),
  ]);
  assert.deepEqual(names, [320, 1280].flatMap(width => [
    'overview', 'nutrition', 'sleep-view', 'diapers', 'day history',
    'breastfeeding', 'bottle', 'sleep-capture', 'diaper-wet', 'settings',
  ].map(name => `${name}-${width}`)));
  assert.equal(names.length, 20);
  assert.equal(new Set(names).size, 20);
});
