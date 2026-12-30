import { test as base, expect, request } from '@playwright/test';
import { historyTabName } from '../labels.js';
import { closeContexts } from '../close-contexts.js';
import { screenshotWidths, screenshotViews, screenshotForms, screenshotSettings, screenshotName } from '../screenshot-candidates.js';
import { readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const test = base.extend({
  caregiverContexts: async ({ browser }, use) => {
    let first, second;
    try {
      first = await browser.newContext({ locale: 'en-US', timezoneId: 'Europe/Berlin' });
      second = await browser.newContext({ locale: 'en-US', timezoneId: 'Europe/Berlin' });
    } catch (error) {
      try { await closeContexts([first, second]); }
      catch (cleanupError) { console.error('Browser context cleanup after setup failure:', cleanupError); }
      throw error;
    }
    try { await use({ first, second }); }
    finally { await closeContexts([first, second]); }
  },
});

const origin = 'http://127.0.0.1:13002';
const password = 'Synthetic-MVP-only-729!';
const prefix = '/api/extensions/baby-care';
let admin, member, adminCsrf, memberId;

async function login(api, username) {
  const response = await api.post('/api/v1/auth/login', { data: { username, password } });
  expect(response.status()).toBe(200);
  const body = await response.json();
  expect(body.csrfToken).toBeTruthy();
  return body.csrfToken;
}
async function sidecarCommand(command) {
  if (!['stop', 'start'].includes(command) || !process.env.BABY_CARE_CONTROL_FIFO) throw new Error('Test control channel unavailable');
  await writeFile(process.env.BABY_CARE_CONTROL_FIFO, command + '\n');
  await expect.poll(async () => {
    try { return (await fetch(origin + prefix + '/health')).status; } catch { return 0; }
  }, { timeout: 15000 }).toBe(command === 'start' ? 200 : 502);
}
async function restartYuvomi() {
  const control = process.env.BABY_CARE_CONTROL_FIFO;
  if (!control) throw new Error('Test control channel unavailable');
  const token = randomBytes(16).toString('hex');
  await writeFile(control, `restart-yuvomi:${token}\n`);
  const ready = join(dirname(control), 'yuvomi-ready');
  await expect.poll(async () => {
    try { return (await readFile(ready, 'utf8')).trim(); }
    catch (error) { if (error.code === 'ENOENT') return ''; throw error; }
  }, { timeout: 30000, message: 'Yuvomi test instance must restart and become ready' }).toBe(token);
}
async function permissions(level) {
  const response = await admin.put('/api/v1/permissions/user/' + memberId, { headers: { 'x-csrf-token': adminCsrf }, data: { modules: { 'ext:baby-care': level } } });
  expect(response.status()).toBe(200);
}
async function resetChild() {
  const csrfResponse = await admin.get(prefix + '/csrf'); expect(csrfResponse.status()).toBe(200);
  const { token } = await csrfResponse.json();
  const current = await (await admin.get(prefix + '/child')).json();
  const headers = { 'x-baby-care-csrf': token };
  if (current.child) expect((await admin.delete(prefix + '/child', { headers, data: { childId: current.child.id } })).status()).toBe(200);
  expect((await admin.post(prefix + '/child', { headers, data: {} })).status()).toBe(201);
}
async function useSession(page, api, locale = 'en', theme = 'light', numberLocale = null) {
  const cookies = (await api.storageState()).cookies;
  await page.context().addCookies(cookies.filter(cookie => cookie.name === 'yuvomi.sid'));
  await page.addInitScript(({ locale, theme, numberLocale }) => { localStorage.setItem('yuvomi-locale', locale); localStorage.setItem('yuvomi-theme', theme); if (numberLocale) localStorage.setItem('yuvomi-number-locale', numberLocale); }, { locale, theme, numberLocale });
  await page.clock.install({ time: new Date('2020-03-28T12:00:00Z') });
  await page.goto('/m/baby-care');
  await expect(page.getByRole('tab', { name: locale === 'de' ? 'Übersicht' : 'Overview' })).toBeVisible();
  await expect(page.locator('.baby-care__status')).toHaveText(locale === 'de' ? 'Aktualisiert' : 'Up to date');
}
async function tab(page, name) { await page.getByRole('tab', { name, exact: true }).click(); return page.getByRole('tabpanel', { name, exact: true }); }
async function assertWeekGeometry(chart) {
  await expect(chart.locator('.baby-care__week-stack')).toHaveCount(7);
  const problems = await chart.locator('.baby-care__week-stack').evaluateAll(stacks => stacks.flatMap((stack, index) => {
    const box = stack.getBoundingClientRect();
    const bars = [...stack.querySelectorAll('.baby-care__week-bar')].map(node => ({ box: node.getBoundingClientRect(), percent: parseFloat(node.style.height) }));
    const errors = [];
    let bottom = box.bottom - parseFloat(getComputedStyle(stack).borderBottomWidth);
    for (const bar of bars) {
      if (bar.percent === 0 && bar.box.height > 0.1) errors.push(`column ${index}: zero has height`);
      if (Math.abs(bar.box.bottom - bottom) > 1) errors.push(`column ${index}: gap or wrong baseline`);
      bottom = bar.box.top;
    }
    return errors;
  }));
  expect(problems).toEqual([]);
}
async function assertTimelineGeometry(axis, singleLine) {
  await expect(axis).toBeVisible();
  const problems = await axis.evaluate((node, singleLine) => {
    const bounds = node.getBoundingClientRect(), ticks = [...node.querySelectorAll('span')].filter(tick => getComputedStyle(tick).display !== 'none');
    const errors = [];
    for (const tick of ticks) {
      const box = tick.getBoundingClientRect();
      if (box.left < bounds.left - 1 || box.right > bounds.right + 1 || tick.scrollWidth > tick.clientWidth + 1) errors.push('tick outside axis or clipped');
      if (singleLine) {
        const range = document.createRange(); range.selectNodeContents(tick);
        if (range.getClientRects().length !== 1) errors.push('tick wraps');
      }
    }
    for (let i = 1; i < ticks.length; i++) if (ticks[i - 1].getBoundingClientRect().right > ticks[i].getBoundingClientRect().left + 1) errors.push('ticks overlap');
    return errors;
  }, singleLine);
  expect(problems).toEqual([]);
}
async function capture(page, category, action) {
  const panel = await tab(page, category);
  await panel.getByRole('button', { name: action, exact: true }).click();
  return page.locator('.baby-care__capture');
}
async function save(form) {
  await form.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(form).toBeHidden();
}
async function eventCard(page, text) {
  const panel = await tab(page, historyTabName);
  const card = panel.locator('article').filter({ hasText: text });
  await expect(card).toHaveCount(1);
  return card;
}

test.beforeAll(async () => {
  ({ memberId } = JSON.parse(await readFile(new URL('../.auth/fixture.json', import.meta.url), 'utf8')));
  admin = await request.newContext({ baseURL: origin, extraHTTPHeaders: { origin } });
  member = await request.newContext({ baseURL: origin, extraHTTPHeaders: { origin } });
  adminCsrf = await login(admin, 'test-admin');
  await login(member, 'test-member');
});
test.afterAll(async () => { await admin?.dispose(); await member?.dispose(); });
test.beforeEach(async () => {
  // The target has a per-IP in-memory API limit; each test gets a fresh budget.
  await restartYuvomi();
  await sidecarCommand('stop'); await sidecarCommand('start');
  await permissions('write'); await resetChild();
});

test('login, module navigation and all five tabs', async ({ page }) => {
  await page.goto('/login');
  await page.locator('#username').fill('test-admin');
  await page.locator('#password').fill(password);
  await page.locator('#auth-form').getByRole('button', { name: /sign in|log in/i }).click();
  await expect(page).not.toHaveURL(/\/login/);
  await page.locator('.nav-sidebar').getByRole('link', { name: 'Baby Care', exact: true }).click();
  await expect(page).toHaveURL(/\/m\/baby-care$/);
  for (const name of ['Overview', 'Nutrition', 'Sleep', 'Diapers', historyTabName]) {
    const panel = await tab(page, name); await expect(panel).toBeVisible();
  }
});

test('breastfeeding modes and editing retain their recorded state', async ({ page }) => {
  await useSession(page, admin);
  let form = await capture(page, 'Nutrition', 'Breastfeeding');
  await form.getByLabel('Recording').selectOption('knownEnd');
  await form.getByLabel('Start time').fill('2020-03-28T09:00');
  await form.getByLabel('End time', { exact: true }).fill('2020-03-28T09:20');
  await form.getByRole('radio', { name: 'Left' }).check();
  await form.getByLabel('Notes (optional)').fill('completed synthetic'); await save(form);
  form = await capture(page, 'Nutrition', 'Breastfeeding');
  await form.getByLabel('Recording').selectOption('unknownDuration');
  await form.getByLabel('Start time').fill('2020-03-28T10:00');
  await form.getByLabel('Notes (optional)').fill('unknown synthetic'); await save(form);
  form = await capture(page, 'Nutrition', 'Breastfeeding');
  await form.getByLabel('Start time').fill('2020-03-28T11:00');
  await form.getByLabel('Notes (optional)').fill('active synthetic'); await save(form);
  for (const [text, mode] of [['completed synthetic', 'knownEnd'], ['unknown synthetic', 'unknownDuration'], ['active synthetic', 'liveTimer']]) {
    const card = await eventCard(page, text); await expect(card).toBeVisible();
    await card.getByRole('button', { name: 'Edit' }).click();
    form = page.locator('.baby-care__capture'); await expect(form.getByLabel('Recording')).toHaveValue(mode);
    await form.getByLabel('Notes (optional)').fill(text + ' edited'); await save(form);
    await expect((await eventCard(page, text + ' edited'))).toBeVisible();
  }
  await tab(page, 'Overview');
  const active = page.locator('.baby-care__event[data-active="true"]').filter({ hasText: 'active synthetic edited' });
  await expect(active).toBeVisible(); await active.getByRole('button', { name: 'Stop now' }).click();
  await expect(active).toHaveCount(0);
});

test('complementary food capture, shared corrections and separate statistics', async ({ browser }, testInfo) => {
  const english = await browser.newContext({ locale: 'de-DE', timezoneId: 'Europe/Berlin' });
  try {
  const page = await english.newPage();
  await useSession(page, admin, 'en', 'light', 'en-US');
  const englishLocales = await page.evaluate(async () => { const i18n = await import('/i18n.js'); return { browser: navigator.language, app: i18n.getLocale(), numbers: i18n.getFormatLocale() }; });
  expect(englishLocales).toEqual({ browser: 'de-DE', app: 'en', numbers: 'de-DE' });
  const overview = await tab(page, 'Overview');
  await page.setViewportSize({ width: 320, height: 900 });
  await testInfo.attach('food-overview-actions-320-en-light', { body: await overview.locator('.baby-care__actions').screenshot({ animations: 'disabled' }), contentType: 'image/png' });
  let form = await capture(page, 'Overview', 'Complementary food');
  await form.getByLabel('Food or meal').fill('Pear puree');
  await form.getByLabel('Notes (optional)').fill('synthetic food');
  for (const width of [320, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await testInfo.attach(`food-capture-${width}-en-light`, { body: await form.screenshot({ animations: 'disabled' }), contentType: 'image/png' });
  }
  await save(form);
  let card = await eventCard(page, 'synthetic food');
  await expect(card).toContainText('Amount unknown');
  await page.setViewportSize({ width: 320, height: 900 });
  await testInfo.attach('food-history-unknown-320-en-light', { body: await card.screenshot({ animations: 'disabled' }), contentType: 'image/png' });
  const unknownNutrition = await tab(page, 'Nutrition');
  await expect(unknownNutrition.locator('.baby-care__statistics')).toContainText('Unknown amounts: 1');
  await page.setViewportSize({ width: 390, height: 900 });
  await testInfo.attach('food-day-unknown-390-en-light', { body: await unknownNutrition.locator('.baby-care__statistics-summary').screenshot({ animations: 'disabled' }), contentType: 'image/png' });
  card = await eventCard(page, 'synthetic food');
  await card.getByRole('button', { name: 'Edit', exact: true }).click();
  form = page.locator('.baby-care__capture');
  await form.getByLabel('Amount eaten (g, optional)').fill('0');
  await page.setViewportSize({ width: 768, height: 900 });
  await testInfo.attach('food-edit-zero-768-en-light', { body: await form.screenshot({ animations: 'disabled' }), contentType: 'image/png' });
  await save(form);
  card = await eventCard(page, 'synthetic food'); await expect(card).toContainText('0 g');
  await card.getByRole('button', { name: 'Edit', exact: true }).click();
  form = page.locator('.baby-care__capture');
  const quantity = form.getByLabel('Amount eaten (g, optional)');
  await quantity.fill('0.5');
  expect(await quantity.evaluate(node => node.validity.stepMismatch)).toBe(true);
  await quantity.fill('1');
  await save(form);
  card = await eventCard(page, 'synthetic food'); await expect(card).toContainText('1 g');
  await card.getByRole('button', { name: 'Edit', exact: true }).click();
  form = page.locator('.baby-care__capture');
  await expect(form.getByLabel('Amount eaten (g, optional)')).toHaveValue('1');
  await form.getByLabel('Notes (optional)').fill('synthetic food corrected');
  await save(form);
  const latestFood = (await (await page.request.get(prefix + '/events/latest')).json()).events.find(item => item.type === 'complementary_food');
  expect(latestFood.details.grams).toBe(1);
  card = await eventCard(page, 'synthetic food corrected');
  await card.getByRole('button', { name: 'Edit', exact: true }).click();
  form = page.locator('.baby-care__capture');
  await form.getByLabel('Amount eaten (g, optional)').fill('0');
  await save(form);
  form = await capture(page, 'Nutrition', 'Complementary food');
  await form.getByLabel('Food or meal').fill('Carrot');
  await form.getByLabel('Amount eaten (g, optional)').fill('35');
  await save(form);
  const second = await browser.newContext({ locale: 'en-US', timezoneId: 'Europe/Berlin' });
  try {
    const shared = await second.newPage(); await useSession(shared, member, 'de', 'dark');
    const sharedHistory = await tab(shared, 'Tagesverlauf');
    const sharedCard = sharedHistory.locator('article').filter({ hasText: 'synthetic food' });
    await expect(sharedCard).toHaveCount(1);
    await expect(sharedCard).toBeVisible();
    await expect(sharedCard).toContainText('0 g');
    await shared.setViewportSize({ width: 390, height: 900 });
    await testInfo.attach('food-history-zero-390-de-dark', { body: await sharedCard.screenshot({ animations: 'disabled' }), contentType: 'image/png' });
    for (const [view, name] of [['Übersicht', 'overview'], ['Ernährung', 'nutrition'], ['Schlaf', 'sleep'], ['Windeln', 'diapers'], ['Tagesverlauf', 'history']]) {
      const panel = await tab(shared, view);
      if (name === 'history') await expect(panel.locator('article').filter({ hasText: 'synthetic food' })).toHaveCount(1);
      else await expect(panel.locator('.baby-care__statistics .baby-care__metrics')).toBeVisible();
      await testInfo.attach(`redesign-${name}-390-de-dark-full`, { body: await shared.screenshot({ fullPage: true, animations: 'disabled' }), contentType: 'image/png' });
    }
    const sharedNutrition = await tab(shared, 'Ernährung');
    await testInfo.attach('food-nutrition-actions-390-de-dark', { body: await sharedNutrition.locator('.baby-care__actions').screenshot({ animations: 'disabled' }), contentType: 'image/png' });
    const sharedForm = await capture(shared, 'Ernährung', 'Beikost');
    await testInfo.attach('food-capture-390-de-dark', { body: await sharedForm.screenshot({ animations: 'disabled' }), contentType: 'image/png' });
  } finally { await second.close(); }
  const nutrition = await tab(page, 'Nutrition');
  await expect(nutrition.locator('.baby-care__statistics')).toContainText('Food meals: 2');
  await expect(nutrition.locator('.baby-care__statistics')).toContainText('Food: known amount: 35 g');
  await expect(nutrition.locator('.baby-care__statistics')).toContainText('Unknown amounts: 0');
  await expect(nutrition.locator('.baby-care__statistics')).toContainText('Bottle consumed: 0 ml');
  for (const width of [320, 768]) {
    await page.setViewportSize({ width, height: 900 });
    await testInfo.attach(`food-day-known-${width}-en-light`, { body: await nutrition.locator('.baby-care__statistics-summary').screenshot({ animations: 'disabled' }), contentType: 'image/png' });
  }
  await nutrition.getByRole('button', { name: 'Week', exact: true }).click();
  const foodChart = nutrition.locator('.baby-care__week-comparison').filter({ hasText: 'Complementary food by day' });
  await expect(foodChart).toContainText('35 g');
  await expect(foodChart).not.toContainText('ml');
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await testInfo.attach(`food-week-known-${width}-en-light`, { body: await foodChart.screenshot({ animations: 'disabled' }), contentType: 'image/png' });
  }
  await tab(page, historyTabName);
  await page.getByLabel('Category').selectOption('complementary_food');
  card = await eventCard(page, 'synthetic food');
  page.once('dialog', dialog => dialog.accept());
  await card.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(card).toHaveCount(0);
  await tab(page, 'Nutrition');
  await expect(page.getByRole('tabpanel', { name: 'Nutrition' }).locator('.baby-care__statistics')).toContainText('Food meals: 1');
  // Create only synthetic records via the API, then restore historical values in this run's isolated database.
  const { token } = await (await admin.get(prefix + '/csrf')).json();
  const { child } = await (await admin.get(prefix + '/child')).json();
  const legacy = [
    { id: '00000000-0000-4000-8000-000000000091', type: 'complementary_food', details: { food: 'Legacy pear', grams: 1 }, notes: 'legacy food synthetic' },
    { id: '00000000-0000-4000-8000-000000000092', type: 'bottle', details: { ml: 1 }, notes: 'legacy bottle synthetic' },
  ];
  for (const event of legacy) expect((await admin.post(prefix + '/events', { headers: { 'x-baby-care-csrf': token }, data: { ...event, childId: child.id, startedAt: '2020-03-28T09:00:00Z', endedAt: null } })).status()).toBe(201);
  const control = process.env.BABY_CARE_CONTROL_FIFO;
  if (!/^\/tmp\/baby-care-qualification\.[A-Za-z0-9]{8}\/control$/.test(control || '')) throw Error('Expected isolated test database');
  await sidecarCommand('stop');
  try {
    const db = new DatabaseSync(join(dirname(control), 'data', 'baby-care.sqlite'));
    try {
      const update = db.prepare('UPDATE events SET details = ? WHERE id = ? AND child_id = ? AND type = ?');
      expect(update.run(JSON.stringify({ food: 'Legacy pear', grams: 12.3456 }), legacy[0].id, child.id, legacy[0].type).changes).toBe(1);
      expect(update.run(JSON.stringify({ ml: 0.0001 }), legacy[1].id, child.id, legacy[1].type).changes).toBe(1);
    } finally { db.close(); }
  } finally { await sidecarCommand('start'); }
  await page.reload();
  await expect(page.locator('.baby-care__status')).toHaveText('Up to date');
  await page.setViewportSize({ width: 768, height: 900 });
  await tab(page, historyTabName);
  for (const [notes, amount, field, raw] of [
    ['legacy food synthetic', '12.3456 g', 'Amount eaten (g, optional)', '12.3456'],
    ['legacy bottle synthetic', '0,0001 ml', 'Consumed volume (ml)', '0.0001'],
  ]) {
    const legacyCard = await eventCard(page, notes);
    await expect(legacyCard).toContainText(amount);
    await testInfo.attach(`food-legacy-${field.startsWith('Amount') ? 'food' : 'bottle'}-history-768-en-light`, { body: await legacyCard.screenshot({ animations: 'disabled' }), contentType: 'image/png' });
    await legacyCard.getByRole('button', { name: 'Edit', exact: true }).click();
    const edit = page.locator('.baby-care__capture');
    await expect(edit.getByLabel(field)).toHaveValue(raw);
    await testInfo.attach(`food-legacy-${field.startsWith('Amount') ? 'food' : 'bottle'}-edit-768-en-light`, { body: await edit.screenshot({ animations: 'disabled' }), contentType: 'image/png' });
    await edit.getByLabel('Notes (optional)').fill(notes + ' edited');
    await save(edit);
    await expect((await eventCard(page, notes + ' edited'))).toContainText(amount);
    const response = await (await admin.get(prefix + '/events?from=2020-03-27T23%3A00%3A00Z&to=2020-03-28T23%3A00%3A00Z')).json();
    expect(response.events.find(item => item.id === legacy.find(item => item.notes === notes).id).details[field.startsWith('Amount') ? 'grams' : 'ml']).toBe(Number(raw));
  }
  const legacyNutrition = await tab(page, 'Nutrition');
  await expect(legacyNutrition.locator('.baby-care__statistics')).toContainText('47.3456 g');
  await expect(legacyNutrition.locator('.baby-care__statistics')).toContainText('0,0001 ml');
  await legacyNutrition.getByRole('button', { name: 'Week', exact: true }).click();
  await expect(legacyNutrition.locator('.baby-care__statistics')).toContainText('47.3456 g');
  await expect(legacyNutrition.locator('.baby-care__week-comparison').filter({ hasText: 'Complementary food by day' })).toContainText('47.3456 g');
  await expect(legacyNutrition.locator('.baby-care__week-comparison').filter({ hasText: 'Bottle' })).toContainText('0,0001 ml');
  } finally { await english.close(); }
});

test('bottle, diapers, totals, correction, deletion and chronological filter', async ({ page }) => {
  await useSession(page, admin);
  let form = await capture(page, 'Nutrition', 'Bottle');
  await form.getByLabel('Event time').fill('2020-03-28T11:30');
  await form.getByLabel('Consumed volume (ml)').fill('1.5');
  expect(await form.getByLabel('Consumed volume (ml)').evaluate(node => node.validity.stepMismatch)).toBe(true);
  await form.getByLabel('Consumed volume (ml)').fill('90');
  await form.getByLabel('Notes (optional)').fill('bottle synthetic'); await save(form);
  for (const [kind, time] of [['Wet', '10:00'], ['Stool', '10:10'], ['Both', '10:20']]) {
    form = await capture(page, 'Diapers', 'Diaper: ' + kind);
    await form.getByLabel('Event time').fill('2020-03-28T' + time); await save(form);
  }
  const diaperPanel = await tab(page, 'Diapers');
  await expect(diaperPanel).toContainText('Wet: 1'); await expect(diaperPanel).toContainText('Stool: 1'); await expect(diaperPanel).toContainText('Both: 1');
  const nutrition = await tab(page, 'Nutrition'); await expect(nutrition).toContainText('90 ml');
  let card = await eventCard(page, 'bottle synthetic'); await card.getByRole('button', { name: 'Edit' }).click();
  form = page.locator('.baby-care__capture'); await form.getByLabel('Consumed volume (ml)').fill('110'); await save(form);
  card = await eventCard(page, 'bottle synthetic'); await expect(card).toContainText('110 ml');
  const panel = await tab(page, historyTabName);
  const articles = panel.locator('article'); await expect(articles).toHaveCount(4);
  await expect(articles.first()).toContainText('bottle synthetic');
  await panel.getByLabel('Category').selectOption('diaper'); await expect(panel.locator('article')).toHaveCount(3);
  await panel.getByLabel('Category').selectOption('bottle');
  page.once('dialog', dialog => dialog.accept()); await panel.locator('article').first().getByRole('button', { name: 'Delete' }).click();
  await expect(panel.locator('article')).toHaveCount(0);
});

test('sleep persists through sidecar restart and then stops', async ({ page }) => {
  await useSession(page, admin);
  const form = await capture(page, 'Sleep', 'Sleep'); await save(form);
  const panel = await tab(page, 'Sleep');
  await expect(panel.locator('.baby-care__event[data-active="true"]')).toBeVisible();
  await sidecarCommand('stop'); await sidecarCommand('start');
  await page.reload(); await tab(page, 'Sleep');
  const active = panel.locator('.baby-care__event[data-active="true"]'); await expect(active).toBeVisible();
  await active.getByRole('button', { name: 'Stop now' }).click(); await expect(active).toHaveCount(0);
  await expect(panel).toContainText('Completed sleep');
});

test('tab navigation preserves drafts; capture switch discards and outage retry preserves', async ({ page }) => {
  await useSession(page, admin);
  let form = await capture(page, 'Nutrition', 'Breastfeeding');
  await form.getByLabel('Notes (optional)').fill('draft synthetic');
  await tab(page, 'Sleep'); await expect(form.getByLabel('Notes (optional)')).toHaveValue('draft synthetic');
  await (await tab(page, 'Sleep')).getByRole('button', { name: 'Sleep', exact: true }).click();
  await expect(form.getByLabel('Notes (optional)')).toHaveValue('');
  await form.getByLabel('Notes (optional)').fill('outage synthetic');
  await sidecarCommand('stop');
  await form.getByRole('button', { name: 'Save' }).click();
  await expect(form).toContainText('unavailable');
  await expect(form.getByLabel('Notes (optional)')).toHaveValue('outage synthetic');
  await sidecarCommand('start'); await form.getByRole('button', { name: 'Save' }).click(); await expect(form).toBeHidden();
  await expect(page.locator('.baby-care__event[data-active="true"]').first()).toContainText('outage synthetic');
});

test('two independent caregivers see shared records and enforce none/read/write', async ({ caregiverContexts }) => {
  const first = await caregiverContexts.first.newPage(), second = await caregiverContexts.second.newPage();
  await useSession(first, admin); await useSession(second, member);
  const form = await capture(first, 'Nutrition', 'Bottle');
  await form.getByLabel('Consumed volume (ml)').fill('75');
  await form.getByLabel('Notes (optional)').fill('shared synthetic'); await save(form);
  await second.reload(); await expect(await eventCard(second, 'shared synthetic')).toBeVisible();
  await permissions('read');
  expect((await member.get(prefix + '/status')).status()).toBe(200);
  await second.reload(); const nutrition = await tab(second, 'Nutrition');
  await expect(nutrition.getByRole('button', { name: 'Bottle', exact: true })).toBeDisabled();
  await permissions('none');
  expect((await member.get(prefix + '/status')).status()).toBe(403);
  await second.reload(); await expect(second.getByText('shared synthetic')).toHaveCount(0);
  await permissions('write');
  expect((await member.get(prefix + '/status')).status()).toBe(200);
  await second.goto('/m/baby-care'); await expect((await tab(second, 'Nutrition')).getByRole('button', { name: 'Bottle', exact: true })).toBeEnabled();
});

test('revoked member session cannot access the sidecar', async ({ browser }) => {
  const temporary = await request.newContext({ baseURL: origin, extraHTTPHeaders: { origin } });
  const context = await browser.newContext({ locale: 'en-US', timezoneId: 'Europe/Berlin' });
  try {
    const csrf = await login(temporary, 'test-member');
    const page = await context.newPage(); await useSession(page, temporary);
    const response = await temporary.post('/api/v1/auth/logout', { headers: { 'x-csrf-token': csrf } });
    expect(response.status()).toBe(200);
    expect((await page.request.get(prefix + '/status')).status()).toBe(401);
    await page.reload(); await expect(page).toHaveURL(/\/login/);
  } finally { await temporary.dispose(); await context.close(); }
});

test('administrator removes and recreates child data in Yuvomi settings', async ({ page }) => {
  await useSession(page, admin);
  const oldChild = (await (await page.request.get(prefix + '/child')).json()).child;
  expect(oldChild).toBeTruthy();
  const form = await capture(page, 'Nutrition', 'Bottle');
  await form.getByLabel('Consumed volume (ml)').fill('60');
  await form.getByLabel('Notes (optional)').fill('removal synthetic'); await save(form);
  await page.goto('/settings/modules/ext/baby-care');
  const settings = page.locator('.baby-care-settings'); await expect(settings).toBeVisible();
  page.once('dialog', dialog => dialog.accept());
  await settings.getByRole('button', { name: 'Remove all child data' }).click();
  await expect(settings.getByRole('button', { name: 'Create child record' })).toBeVisible();
  await settings.getByRole('button', { name: 'Create child record' }).click();
  await expect(settings.getByRole('button', { name: 'Remove all child data' })).toBeEnabled();
  const replacement = (await (await page.request.get(prefix + '/child')).json()).child;
  expect(replacement?.id).toBeTruthy();
  expect(replacement.id).not.toBe(oldChild.id);
  await page.goto('/m/baby-care');
  await expect(page.getByRole('tab', { name: historyTabName })).toBeVisible();
  await tab(page, historyTabName); await expect(page.getByText('removal synthetic')).toHaveCount(0);
  const fresh = await capture(page, 'Nutrition', 'Bottle');
  await fresh.getByLabel('Consumed volume (ml)').fill('45');
  await fresh.getByLabel('Notes (optional)').fill('new child synthetic'); await save(fresh);
  await expect(await eventCard(page, 'new child synthetic')).toBeVisible();
});

test('responsive layouts, keyboard selection, localization and themes', async ({ browser }) => {
  for (const [locale, theme, overview, nutrition] of [['en', 'light', 'Overview', 'Nutrition'], ['de', 'dark', 'Übersicht', 'Ernährung']]) {
    const context = await browser.newContext({ locale: locale === 'de' ? 'en-US' : 'de-DE', timezoneId: 'Europe/Berlin' });
    try {
      const page = await context.newPage(); await useSession(page, admin, locale, theme, locale === 'de' ? 'en-US' : 'de-DE');
      await expect(page.locator('html')).toHaveAttribute('lang', locale);
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      for (const width of [320, 390, 768, 1280]) {
        await page.setViewportSize({ width, height: 900 });
        await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
        if (width <= 390) {
          const tabs = page.locator('.baby-care__tabs').getByRole('tab');
          await expect(tabs).toHaveCount(5);
          let baseline;
          for (let index = 0; index < 5; index++) {
            await tabs.nth(index).click();
            // Offset geometry excludes Yuvomi's transient pressed-button transform.
            const geometry = await tabs.evaluateAll(nodes => nodes.map(node => ({ x: node.offsetLeft, y: node.offsetTop, width: node.offsetWidth, height: node.offsetHeight })));
            if (index === 0) {
              const details = await tabs.evaluateAll(nodes => {
                const container = nodes[0].parentElement, cs = getComputedStyle(container), rect = container.getBoundingClientRect();
                return { container: { width: rect.width, clientWidth: container.clientWidth, display: cs.display, columns: cs.gridTemplateColumns, gap: cs.gap, padding: cs.padding, boxSizing: cs.boxSizing }, tabs: nodes.map(node => {
                  const s = getComputedStyle(node), box = node.getBoundingClientRect();
                  const range = document.createRange(); range.selectNodeContents(node);
                  const text = range.getBoundingClientRect();
                  return { name: node.textContent, width: box.width, textWidth: text.width, gridColumn: s.gridColumn, flex: s.flex, minWidth: s.minWidth, maxWidth: s.maxWidth, padding: s.padding, border: s.borderWidth, boxSizing: s.boxSizing, fontSize: s.fontSize };
                }) };
              });
              console.log(`Navigation layout ${locale}/${theme}/${width}: ${JSON.stringify(details)}`);
              expect(details.container.display).toBe('grid');
            }
            if (!baseline) baseline = geometry;
            else expect(geometry, 'switching tabs must not change navigation geometry').toEqual(baseline);
            expect(geometry.every(box => box.width >= 44 && box.height >= 44)).toBe(true);
            expect(geometry[0].y).toBe(geometry[1].y);
            expect(geometry[1].y).toBe(geometry[2].y);
            expect(geometry[3].y).toBe(geometry[4].y);
            expect(geometry[3].y).toBeGreaterThan(geometry[2].y);
            const textProblems = await tabs.evaluateAll(nodes => nodes.flatMap(node => {
              const box = node.getBoundingClientRect(), text = node.firstChild, range = document.createRange(), lines = new Map(), problems = [];
              for (let i = 0; i < text.length; i++) {
                range.setStart(text, i); range.setEnd(text, i + 1);
                const rect = range.getBoundingClientRect(), y = Math.round(rect.top);
                lines.set(y, (lines.get(y) || '') + text.data[i]);
                if (rect.left < box.left - 0.1 || rect.right > box.right + 0.1 || rect.top < box.top - 0.1 || rect.bottom > box.bottom + 0.1) problems.push(`${node.textContent}: text outside control`);
              }
              if ([...lines.values()].some(line => line.trim().length === 1)) problems.push(`${node.textContent}: isolated character`);
              return problems;
            }));
            expect(textProblems, 'every tab label must fit without isolated characters').toEqual([]);
          }
          await tabs.nth(0).click();
          const history = page.getByRole('tab', { name: locale === 'de' ? 'Tagesverlauf' : 'Day history', exact: true });
          for (const activate of [false, true]) {
            if (activate) await history.click();
            const lineCount = await history.evaluate(node => {
              const range = document.createRange(); range.selectNodeContents(node);
              return new Set([...range.getClientRects()].filter(rect => rect.width && rect.height).map(rect => Math.round(rect.top))).size;
            });
            expect(lineCount, 'history tab label must fit on one line').toBe(1);
          }
        }
        const first = page.getByRole('tab', { name: overview }); await first.focus(); await page.keyboard.press('ArrowRight');
        const selected = page.getByRole('tab', { name: nutrition });
        await expect(selected).toHaveAttribute('aria-selected', 'true'); await expect(selected).toBeFocused();
        expect(await selected.evaluate(node => getComputedStyle(node).outlineStyle)).not.toBe('none');
        await expect(page.getByRole('tabpanel', { name: nutrition }).locator('.baby-care__statistics')).toContainText(locale === 'de' ? 'Nur erfasste Ereignisse' : 'Recorded events only');
        const panel = page.getByRole('tabpanel', { name: nutrition });
        await panel.getByRole('button', { name: locale === 'de' ? 'Woche' : 'Week', exact: true }).click();
        const expectedDate = await page.evaluate(lang => new Intl.DateTimeFormat(lang, { dateStyle: 'medium' }).format(new Date('2020-03-23T00:00:00+01:00')), locale);
        const expectedWeekday = await page.evaluate(lang => new Intl.DateTimeFormat(lang, { weekday: 'short' }).format(new Date('2020-03-23T00:00:00+01:00')), locale);
        await expect(panel.locator('.baby-care__week-label').first()).toHaveText(expectedWeekday);
        await expect(panel.locator('.baby-care__week-comparison li').first()).toContainText(expectedDate);
        await page.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
        await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
        await expect(selected).toBeVisible();
        if (width <= 390) {
          const history = page.getByRole('tab', { name: locale === 'de' ? 'Tagesverlauf' : historyTabName, exact: true });
          for (const activate of [false, true]) {
            if (activate) await history.click();
            const lines = await history.evaluate(node => {
              const text = node.firstChild, result = new Map(), range = document.createRange();
              for (let i = 0; i < text.length; i++) {
                range.setStart(text, i); range.setEnd(text, i + 1);
                const y = Math.round(range.getBoundingClientRect().top);
                result.set(y, (result.get(y) || '') + text.data[i]);
              }
              return [...result.values()].map(line => line.trim()).filter(Boolean);
            });
            expect(lines.every(line => line.length > 1), 'no orphaned tab letters at 200% text size').toBe(true);
          }
        }
        await page.evaluate(() => { document.documentElement.style.fontSize = ''; });
        await first.click();
      }
    } finally { await context.close(); }
  }
});

test('statistics show recorded day and Monday-based week with derived sleep intervals', async ({ page }, testInfo) => {
  const { token } = await (await admin.get(prefix + '/csrf')).json();
  const { child } = await (await admin.get(prefix + '/child')).json();
  const seed = [
    { type: 'breastfeeding', startedAt: '2020-03-28T07:00:00Z', endedAt: null, details: { side: 'unknown', durationUnknown: true } },
    { type: 'bottle', startedAt: '2020-03-28T08:00:00Z', endedAt: null, details: { ml: 90 } },
    { type: 'diaper', startedAt: '2020-03-28T09:00:00Z', endedAt: null, details: { kind: 'both' } },
    { type: 'sleep', startedAt: '2020-03-28T05:00:00Z', endedAt: '2020-03-28T06:00:00Z', details: {} },
    { type: 'sleep', startedAt: '2020-03-28T07:00:00Z', endedAt: '2020-03-28T08:00:00Z', details: {} },
    { type: 'breastfeeding', startedAt: '2020-03-28T10:00:00Z', endedAt: '2020-03-28T10:25:00Z', details: { side: 'left' } },
  ];
  for (const [index, ml] of [60, 120, 75, 105, 135].entries()) {
    const day = String(23 + index).padStart(2, '0');
    const start = Date.parse(`2020-03-${day}T01:00:00Z`);
    seed.push(
      { type: 'bottle', startedAt: `2020-03-${day}T08:00:00Z`, endedAt: null, details: { ml } },
      { type: 'diaper', startedAt: `2020-03-${day}T09:00:00Z`, endedAt: null, details: { kind: index % 2 ? 'stool' : 'wet' } },
      { type: 'sleep', startedAt: new Date(start).toISOString(), endedAt: new Date(start + [60, 90, 120, 45, 75][index] * 60000).toISOString(), details: {} },
    );
  }
  for (const [day, kind] of [['23', 'stool'], ['25', 'both'], ['27', 'wet']]) {
    seed.push({ type: 'diaper', startedAt: `2020-03-${day}T10:00:00Z`, endedAt: null, details: { kind } });
  }
  for (const [index, event] of seed.entries()) {
    const data = { ...event, id: `00000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`, childId: child.id, notes: '' };
    expect((await admin.post(prefix + '/events', { headers: { 'x-baby-care-csrf': token }, data })).status()).toBe(201);
  }
  await useSession(page, admin, 'en', 'light', 'de-DE');
  const nutrition = await tab(page, 'Nutrition');
  const nutritionStats = nutrition.locator('.baby-care__statistics');
  await expect(nutritionStats).toContainText('90 ml');
  await expect(nutritionStats).toContainText('Duration unknown: 1');
  await nutrition.getByRole('button', { name: 'Week', exact: true }).click();
  await expect(nutritionStats.locator('.baby-care__week-comparison').first().locator('li')).toHaveCount(7);
  await expect(nutritionStats).toContainText('585 ml');
  await expect(nutritionStats.locator('.baby-care__week-comparison').first()).toContainText('135 ml');
  await expect(nutritionStats.locator('.baby-care__week-chart').first()).toHaveAttribute('aria-hidden', 'true');
  const bottleHeights = await nutritionStats.locator('.baby-care__week-chart').first().locator('.baby-care__week-bar--nutrition').evaluateAll(nodes => nodes.map(node => parseFloat(node.style.height)));
  expect(new Set(bottleHeights).size).toBeGreaterThan(3);
  const diapers = await tab(page, 'Diapers');
  await expect(diapers.locator('.baby-care__statistics')).toContainText('Total: 9');
  await expect(diapers.locator('.baby-care__statistics')).toContainText('Both: 2');
  await expect(diapers.locator('.baby-care__week-stack .baby-care__week-bar--both')).toHaveCount(7);
  await expect(diapers.locator('.baby-care__week-comparison li')).toHaveCount(7);
  await expect(diapers.locator('.baby-care__week-comparison')).toContainText('Total: 2');
  const sleep = await tab(page, 'Sleep');
  await expect(sleep.locator('.baby-care__statistics-day li').filter({ hasText: 'Derived wake interval' }).first()).toBeVisible();
  await expect(sleep.locator('.baby-care__statistics-day')).toHaveCount(7);
  await expect(sleep.locator('.baby-care__week-comparison')).toContainText('120 min');
  await sleep.getByRole('button', { name: 'Day', exact: true }).click();
  await sleep.getByLabel('Statistics date').fill('2020-03-29');
  const dstAxis = sleep.locator('.baby-care__timeline-axis');
  await expect(dstAxis).toContainText('GMT+1');
  await expect(dstAxis).toContainText('GMT+2');
  for (const width of [320, 390]) { await page.setViewportSize({ width, height: 900 }); await assertTimelineGeometry(dstAxis, false); }
  await sleep.getByLabel('Statistics date').fill('2020-03-28');
  await expect(sleep.locator('.baby-care__statistics-day li').filter({ hasText: 'Derived wake interval' }).first()).toBeVisible();
  await expect(sleep.locator('.baby-care__timeline-axis')).not.toContainText('GMT');
  for (const width of [320, 390, 768, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    for (const name of ['Nutrition', 'Sleep', 'Diapers']) {
      const panel = await tab(page, name);
      await expect(panel.locator('.baby-care__statistics')).toContainText('Recorded events only');
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
      await testInfo.attach(`statistics-${name.toLowerCase()}-${width}-candidate`, { body: await page.screenshot({ fullPage: true, animations: 'disabled' }), contentType: 'image/png' });
    }
  }
  for (const [width, mode] of [[320, 'Day'], [390, 'Week'], [768, 'Day'], [1280, 'Week']]) {
    await page.setViewportSize({ width, height: 900 });
    const tabs = page.locator('.baby-care__tabs').getByRole('tab');
    await expect(tabs).toHaveCount(5);
    const positions = await tabs.evaluateAll(nodes => nodes.map(node => Math.round(node.getBoundingClientRect().top)));
    if (width <= 390) expect(new Set(positions).size).toBeLessThanOrEqual(2);
    for (const name of ['Nutrition', 'Sleep', 'Diapers']) {
      const panel = await tab(page, name);
      const selected = panel.getByRole('button', { name: mode, exact: true });
      await selected.click(); await expect(selected).toHaveAttribute('aria-pressed', 'true');
      const stats = panel.locator('.baby-care__statistics');
      await expect(stats).toContainText('Recorded events only');
      const target = name === 'Sleep' ? stats.locator('.baby-care__statistics-day').nth(mode === 'Week' ? 5 : 0) : stats.locator('.baby-care__statistics-summary');
      if (name === 'Sleep') {
        await expect(target.locator('li').filter({ hasText: 'Derived wake interval' }).first()).toBeVisible();
        await expect(target.locator('.baby-care__timeline-sleep').first()).toBeVisible();
        await expect(target.locator('.baby-care__timeline-wake').first()).toBeVisible();
        if (width <= 390) await assertTimelineGeometry(target.locator('.baby-care__timeline-axis'), true);
      }
      if (width <= 390) {
        await panel.getByRole('button', { name: 'Week', exact: true }).click();
        for (const chart of await stats.locator('.baby-care__week-chart').all()) await assertWeekGeometry(chart);
        if (mode === 'Day') await selected.click();
      }
      await target.evaluate(node => node.scrollIntoView({ block: 'center', inline: 'nearest' }));
      await expect.poll(async () => {
        const box = await target.boundingBox(), nav = width < 1024 ? await page.locator('.nav-bottom').boundingBox() : null;
        return !!box && box.y >= 0 && box.y + box.height <= (nav?.y ?? 900);
      }, { message: 'the full statistics region is visible above the mobile navigation' }).toBe(true);
      await testInfo.attach(`statistics-detail-${name.toLowerCase()}-${mode.toLowerCase()}-${width}-en-light`, { body: await target.screenshot({ animations: 'disabled' }), contentType: 'image/png' });
      if (mode === 'Week') {
        const chart = stats.locator('.baby-care__week-comparison').first();
        await chart.evaluate(node => node.scrollIntoView({ block: 'center', inline: 'nearest' }));
        await expect.poll(async () => {
          const box = await chart.boundingBox(), nav = width < 1024 ? await page.locator('.nav-bottom').boundingBox() : null;
          return !!box && box.y >= 0 && box.y + box.height <= (nav?.y ?? 900);
        }, { message: 'the weekly chart and its text values are visible above navigation' }).toBe(true);
        await testInfo.attach(`statistics-chart-${name.toLowerCase()}-week-${width}-en-light`, { body: await chart.screenshot({ animations: 'disabled' }), contentType: 'image/png' });
      }
    }
  }
  // Use recent synthetic records and the real host time for overview images;
  // add them after the historical-week captures so they do not extend its wakes.
  const realNow = Date.now();
  const recent = [
    { type: 'bottle', startedAt: new Date(realNow - 75 * 60000).toISOString(), endedAt: null, details: { ml: 80 } },
    { type: 'diaper', startedAt: new Date(realNow - 26 * 3600000).toISOString(), endedAt: null, details: { kind: 'wet' } },
    { type: 'sleep', startedAt: new Date(realNow - 6 * 3600000).toISOString(), endedAt: new Date(realNow - 5 * 3600000).toISOString(), details: {} },
  ];
  for (const [index, event] of recent.entries()) {
    const data = { ...event, id: `00000000-0000-4000-8000-${String(index + 201).padStart(12, '0')}`, childId: child.id, notes: '' };
    expect((await admin.post(prefix + '/events', { headers: { 'x-baby-care-csrf': token }, data })).status()).toBe(201);
  }
  await page.clock.setFixedTime(new Date(realNow)); await page.reload();
  const overview = await tab(page, 'Overview');
  await expect(overview.locator('.baby-care__metric-value').first()).toContainText(/\bhr\b/i);
  await expect(overview.locator('.baby-care__metric-value').nth(1)).toContainText(/\bday/i);
  for (const width of [320, 390, 768, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    const panel = await tab(page, 'Overview'), stats = panel.locator('.baby-care__statistics');
    await expect(stats).toContainText('Since the last recorded');
    await testInfo.attach(`statistics-overview-${width}-candidate`, { body: await page.screenshot({ fullPage: true, animations: 'disabled' }), contentType: 'image/png' });
    await stats.evaluate(node => node.scrollIntoView({ block: 'center', inline: 'nearest' }));
    await expect.poll(async () => {
      const box = await stats.boundingBox(), nav = width < 1024 ? await page.locator('.nav-bottom').boundingBox() : null;
      return !!box && box.y >= 0 && box.y + box.height <= (nav?.y ?? 900);
    }, { message: 'the overview statistics are visible above navigation' }).toBe(true);
    await testInfo.attach(`statistics-detail-overview-current-${width}-en-light`, { body: await stats.screenshot({ animations: 'disabled' }), contentType: 'image/png' });
  }
  await page.setViewportSize({ width: 320, height: 900 });
  const history = await tab(page, historyTabName);
  await history.getByLabel('Day', { exact: true }).fill('2020-03-28');
  await expect(history.locator('article')).toHaveCount(6);
  const lastDelete = history.getByRole('button', { name: 'Delete', exact: true }).last();
  await lastDelete.evaluate(node => node.scrollIntoView({ block: 'end' }));
  await expect.poll(async () => {
    const button = await lastDelete.boundingBox(), nav = await page.locator('.nav-bottom__items').boundingBox();
    return !!button && !!nav && button.y + button.height <= nav.y;
  }, { message: 'the last event action can scroll above the Yuvomi mobile navigation capsule' }).toBe(true);
  await lastDelete.click({ trial: true });
});

test('statistics details in German dark theme show unknown duration and active sleep', async ({ page }, testInfo) => {
  const { token } = await (await admin.get(prefix + '/csrf')).json();
  const { child } = await (await admin.get(prefix + '/child')).json();
  const unknown = { id: '00000000-0000-4000-8000-000000000101', childId: child.id, type: 'breastfeeding', startedAt: '2020-03-28T07:00:00Z', endedAt: null, details: { side: 'unknown', durationUnknown: true }, notes: '' };
  expect((await admin.post(prefix + '/events', { headers: { 'x-baby-care-csrf': token }, data: unknown })).status()).toBe(201);
  await useSession(page, admin, 'de', 'dark', 'en-US');
  await page.setViewportSize({ width: 390, height: 900 });
  await expect(page.locator('html')).toHaveAttribute('lang', 'de');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  let panel = await tab(page, 'Ernährung');
  let stats = panel.locator('.baby-care__statistics');
  await expect(stats).toContainText('Dauer unbekannt: 1');
  await stats.scrollIntoViewIfNeeded();
  await testInfo.attach('statistics-detail-nutrition-day-390-de-dark-unknown', { body: await stats.screenshot({ animations: 'disabled' }), contentType: 'image/png' });
  const active = { id: '00000000-0000-4000-8000-000000000102', childId: child.id, type: 'sleep', startedAt: new Date(Date.now() - 120000).toISOString(), endedAt: null, details: {}, notes: '' };
  expect((await admin.post(prefix + '/events', { headers: { 'x-baby-care-csrf': token }, data: active })).status()).toBe(201);
  const recentBottle = { id: '00000000-0000-4000-8000-000000000103', childId: child.id, type: 'bottle', startedAt: new Date(Date.now() - 75 * 60000).toISOString(), endedAt: null, details: { ml: 80 }, notes: '' };
  expect((await admin.post(prefix + '/events', { headers: { 'x-baby-care-csrf': token }, data: recentBottle })).status()).toBe(201);
  await page.clock.setFixedTime(new Date());
  await page.reload();
  await expect(page.getByRole('tab', { name: 'Übersicht' })).toBeVisible();
  await expect(page.getByRole('tabpanel', { name: 'Übersicht' }).locator('.baby-care__metric-value').first()).toContainText('Std.');
  panel = await tab(page, 'Schlaf'); stats = panel.locator('.baby-care__statistics');
  const activeDay = await page.evaluate(value => {
    const date = new Date(value), pad = number => String(number).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  }, active.startedAt);
  await panel.getByLabel('Datum für Statistik').fill(activeDay);
  await expect(stats).toContainText('Schlaf läuft');
  await expect(stats.locator('.baby-care__timeline-ongoing')).toBeVisible();
  await stats.scrollIntoViewIfNeeded();
  await testInfo.attach('statistics-detail-sleep-day-390-de-dark-active', { body: await stats.screenshot({ animations: 'disabled' }), contentType: 'image/png' });
});

test('capture unapproved visual candidates for views, forms and settings', async ({ page }, testInfo) => {
  const { token } = await (await admin.get(prefix + '/csrf')).json();
  const { child } = await (await admin.get(prefix + '/child')).json();
  const seed = [
    { type: 'breastfeeding', startedAt: '2020-03-28T07:00:00Z', endedAt: '2020-03-28T07:15:00Z', details: { side: 'left' } },
    { type: 'bottle', startedAt: '2020-03-28T08:00:00Z', endedAt: null, details: { ml: 90, milkType: 'formula' } },
    { type: 'complementary_food', startedAt: '2020-03-28T08:30:00Z', endedAt: null, details: { food: 'Pear', grams: 35 } },
    { type: 'diaper', startedAt: '2020-03-28T09:00:00Z', endedAt: null, details: { kind: 'wet' } },
    { type: 'sleep', startedAt: '2020-03-28T10:00:00Z', endedAt: '2020-03-28T11:00:00Z', details: {} },
  ];
  for (const [index, event] of seed.entries()) {
    const data = { ...event, id: `00000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`, childId: child.id, notes: '' };
    expect((await admin.post(prefix + '/events', { headers: { 'x-baby-care-csrf': token }, data })).status()).toBe(201);
  }
  await useSession(page, admin);
  async function candidate(name) {
    const screenshot = await page.screenshot({ fullPage: true, animations: 'disabled' });
    await testInfo.attach(`${name}-candidate`, { body: screenshot, contentType: 'image/png' });
    if (process.env.BABY_CARE_COMPARE_APPROVED === '1') {
      const file = `${name}.png`;
      expect(existsSync(testInfo.snapshotPath(file)), `Approved baseline missing: ${file}`).toBe(true);
      await expect(page).toHaveScreenshot(file, { fullPage: true, animations: 'disabled' });
    }
  }
  for (const width of screenshotWidths) {
    await page.setViewportSize({ width, height: 900 });
    for (const [tabName, name] of screenshotViews) {
      const panel = await tab(page, tabName);
      if (tabName !== historyTabName) await expect(panel.locator('.baby-care__statistics')).not.toContainText('Loading');
      await candidate(screenshotName(name, width));
    }
    for (const [category, action, name] of screenshotForms) {
      const form = await capture(page, category, action);
      await candidate(screenshotName(name, width));
      await form.getByRole('button', { name: 'Cancel' }).click();
    }
    await page.goto('/settings/modules/ext/baby-care');
    await expect(page.locator('.baby-care-settings')).toBeVisible(); await candidate(screenshotName(screenshotSettings, width));
    await page.goto('/m/baby-care'); await expect(page.getByRole('tab', { name: 'Overview' })).toBeVisible();
    await expect(page.locator('.baby-care__status')).toHaveText('Up to date');
  }
  // Additional relative-time fixtures leave the fixed DST scenarios above untouched.
  const anchor = Math.floor(Date.now() / 60000) * 60000;
  const recent = [
    { type: 'bottle', minutes: 25, details: { ml: 90 } },
    { type: 'complementary_food', minutes: 45, details: { food: 'Pear', grams: 35 } },
    { type: 'diaper', minutes: 70, details: { kind: 'both' } },
    { type: 'sleep', minutes: 150, endMinutes: 90, details: {} },
    { type: 'breastfeeding', minutes: 180, endMinutes: 165, details: { side: 'left' } },
  ];
  for (const [index, event] of recent.entries()) {
    const data = { id: `00000000-0000-4000-8000-${String(index + 101).padStart(12, '0')}`, childId: child.id, type: event.type, startedAt: new Date(anchor - event.minutes * 60000).toISOString(), endedAt: event.endMinutes ? new Date(anchor - event.endMinutes * 60000).toISOString() : null, details: event.details, notes: '' };
    expect((await admin.post(prefix + '/events', { headers: { 'x-baby-care-csrf': token }, data })).status()).toBe(201);
  }
  await page.clock.setFixedTime(new Date(anchor)); await page.reload();
  const scroller = page.locator('#main-content');
  async function composition(target, name) {
    await target.scrollIntoViewIfNeeded();
    const size = await scroller.evaluate(node => ({ height: node.clientHeight, max: node.scrollHeight - node.clientHeight }));
    expect(size.height).toBeGreaterThan(0);
    for (let position = 0, index = 0; ; position = Math.min(size.max, position + Math.max(1, size.height - 100)), index++) {
      await scroller.evaluate((node, y) => { node.scrollTop = y; }, position);
      await testInfo.attach(`${name}-scroll-${index}`, { body: await page.screenshot({ animations: 'disabled' }), contentType: 'image/png' });
      if (position >= size.max) break;
    }
  }
  for (const width of [320, 768, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    for (const [tabName, name] of screenshotViews) {
      if (width === 768 && tabName !== historyTabName) continue;
      const panel = await tab(page, tabName);
      await composition(panel, `food-composition-${name.replaceAll(' ', '-')}-${width}-en-light`);
    }
  }
  const german = await page.context().browser().newContext({ locale: 'en-US', timezoneId: 'Europe/Berlin', viewport: { width: 1280, height: 900 } });
  try {
    const dark = await german.newPage(); await useSession(dark, admin, 'de', 'dark');
    await dark.clock.setFixedTime(new Date(anchor)); await dark.reload();
    for (const name of ['Übersicht', 'Ernährung', 'Tagesverlauf']) {
      const panel = await tab(dark, name); await expect(panel).toBeVisible();
      await testInfo.attach(`food-desktop-${name === 'Übersicht' ? 'overview' : name === 'Ernährung' ? 'nutrition' : 'history'}-1280-de-dark`, { body: await dark.screenshot({ animations: 'disabled' }), contentType: 'image/png' });
    }
  } finally { await german.close(); }
});
