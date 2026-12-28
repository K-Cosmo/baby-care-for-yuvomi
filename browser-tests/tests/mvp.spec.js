import { test as base, expect, request } from '@playwright/test';
import { historyTabName } from '../labels.js';
import { closeContexts } from '../close-contexts.js';
import { screenshotWidths, screenshotViews, screenshotForms, screenshotSettings, screenshotName } from '../screenshot-candidates.js';
import { readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { dirname, join } from 'node:path';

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
async function useSession(page, api, locale = 'en', theme = 'light') {
  const cookies = (await api.storageState()).cookies;
  await page.context().addCookies(cookies.filter(cookie => cookie.name === 'yuvomi.sid'));
  await page.addInitScript(({ locale, theme }) => { localStorage.setItem('yuvomi-locale', locale); localStorage.setItem('yuvomi-theme', theme); }, { locale, theme });
  await page.clock.install({ time: new Date('2020-03-28T12:00:00Z') });
  await page.goto('/m/baby-care');
  await expect(page.getByRole('tab', { name: locale === 'de' ? 'Übersicht' : 'Overview' })).toBeVisible();
  await expect(page.locator('.baby-care__status')).toHaveText(locale === 'de' ? 'Aktualisiert' : 'Up to date');
}
async function tab(page, name) { await page.getByRole('tab', { name, exact: true }).click(); return page.getByRole('tabpanel', { name, exact: true }); }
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

test('bottle, diapers, totals, correction, deletion and chronological filter', async ({ page }) => {
  await useSession(page, admin);
  let form = await capture(page, 'Nutrition', 'Bottle');
  await form.getByLabel('Event time').fill('2020-03-28T11:30');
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
    const context = await browser.newContext({ locale: locale === 'de' ? 'de-DE' : 'en-US', timezoneId: 'Europe/Berlin' });
    try {
      const page = await context.newPage(); await useSession(page, admin, locale, theme);
      await expect(page.locator('html')).toHaveAttribute('lang', locale);
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      for (const width of [320, 390, 768, 1280]) {
        await page.setViewportSize({ width, height: 900 });
        await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
        const first = page.getByRole('tab', { name: overview }); await first.focus(); await page.keyboard.press('ArrowRight');
        const selected = page.getByRole('tab', { name: nutrition });
        await expect(selected).toHaveAttribute('aria-selected', 'true'); await expect(selected).toBeFocused();
        expect(await selected.evaluate(node => getComputedStyle(node).outlineStyle)).not.toBe('none');
        await first.click();
      }
    } finally { await context.close(); }
  }
});

test('capture unapproved visual candidates for views, forms and settings', async ({ page }, testInfo) => {
  const { token } = await (await admin.get(prefix + '/csrf')).json();
  const { child } = await (await admin.get(prefix + '/child')).json();
  const seed = [
    { type: 'breastfeeding', startedAt: '2020-03-28T07:00:00Z', endedAt: '2020-03-28T07:15:00Z', details: { side: 'left' } },
    { type: 'bottle', startedAt: '2020-03-28T08:00:00Z', endedAt: null, details: { ml: 90, milkType: 'formula' } },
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
      await tab(page, tabName); await candidate(screenshotName(name, width));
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
});
