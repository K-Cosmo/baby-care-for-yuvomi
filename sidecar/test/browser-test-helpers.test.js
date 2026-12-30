import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { historyTabName } from '../../browser-tests/labels.js';
import { closeContexts } from '../../browser-tests/close-contexts.js';
import { opaqueSrgb, contrastRatio, relativeLuminance } from '../../browser-tests/color-contrast.js';
import { screenshotWidths, screenshotViews, screenshotForms, screenshotSettings, screenshotName } from '../../browser-tests/screenshot-candidates.js';

test('history tab locator matches the observed localized accessible names', async () => {
  const load = async locale => JSON.parse(await readFile(new URL(`../../modules/baby-care/locales/${locale}.json`, import.meta.url), 'utf8'));
  assert.equal((await load('en')).history, 'Day history');
  assert.equal((await load('de')).history, 'Tagesverlauf');
  assert.equal(historyTabName, 'Day history');
});

test('darkening reported light and dark primary backgrounds retains contrast', () => {
  for (const [channels, foreground] of [
    [[0.668141, 0.57531, 0.937286], 'rgb(10, 10, 12)'],
    [[0.410329, 0.245961, 0.831906], 'rgb(255, 255, 255)'],
  ]) {
    const color = values => `color(srgb ${values.join(' ')})`;
    const normal = color(channels), hovered = color(channels.map(channel => channel * 0.88));
    assert.ok(relativeLuminance(hovered) < relativeLuminance(normal));
    assert.ok(contrastRatio(foreground, hovered) >= 4.5);
  }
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

test('all twenty-two screenshot and baseline names are distinct', () => {
  const names = screenshotWidths.flatMap(width => [
    ...screenshotViews.map(([, name]) => screenshotName(name, width)),
    ...screenshotForms.map(([, , name]) => screenshotName(name, width)),
    screenshotName(screenshotSettings, width),
  ]);
  assert.deepEqual(names, [320, 1280].flatMap(width => [
    'overview', 'nutrition', 'sleep-view', 'diapers', 'day history', 'statistics',
    'breastfeeding', 'bottle', 'sleep-capture', 'diaper-wet', 'settings',
  ].map(name => `${name}-${width}`)));
  assert.equal(names.length, 22);
  assert.equal(new Set(names).size, 22);
});

test('contrast handles computed rgb and color(srgb) channels without masking unsupported colors', () => {
  assert.deepEqual(opaqueSrgb('rgb(255, 0, 0)'), [1, 0, 0]);
  assert.deepEqual(opaqueSrgb('color(srgb 1 0 0 / 1)'), [1, 0, 0]);
  assert.equal(contrastRatio('rgb(255, 255, 255)', 'rgb(0, 0, 0)'), 21);
  const rgb = contrastRatio('rgb(10, 10, 12)', 'rgb(179, 157, 245)');
  const normalized = contrastRatio('rgb(10, 10, 12)', 'color(srgb 0.7019607843137254 0.615686274509804 0.9607843137254902)');
  assert.ok(Math.abs(rgb - 8.532193407538491) < 1e-10);
  assert.ok(Math.abs(rgb - normalized) < 1e-10);
  const [red, green, blue] = opaqueSrgb('oklab(0.62795536 0.22486306 0.1258463)');
  assert.ok(Math.abs(red - 1) < 1e-5 && green < 1e-5 && blue < 1e-5, 'known sRGB red converts from Oklab');
  assert.ok(Math.abs(contrastRatio('rgb(10, 10, 12)', 'oklab(0.719907 0.0554826 -0.120992)') - 7.647480421953902) < 1e-7);
  assert.throws(() => opaqueSrgb('rgba(10, 10, 12, 0.5)'), { code: 'unmeasurable_color', message: /Non-opaque/ });
  assert.throws(() => opaqueSrgb('color(display-p3 0.5 0.5 0.5)'), { code: 'unmeasurable_color', message: /Unsupported/ });
  assert.throws(() => opaqueSrgb('oklab(0.7 0.5 0.5)'), { code: 'unmeasurable_color', message: /Out-of-gamut/ });
});
