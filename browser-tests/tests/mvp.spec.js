import { test as base, expect, request } from '@playwright/test';
import { historyTabName } from '../labels.js';
import { closeContexts } from '../close-contexts.js';
import { screenshotWidths, screenshotViews, screenshotForms, screenshotSettings, screenshotName } from '../screenshot-candidates.js';
import { readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { createHash, randomBytes } from 'node:crypto';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { contrastRatio, relativeLuminance } from '../color-contrast.js';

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
let admin, member, adminCsrf, memberId, currentChildId;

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
  const current = await (await admin.get(prefix + '/children')).json();
  const headers = { 'x-baby-care-csrf': token };
  for (const child of current.children) expect((await admin.delete(prefix + '/children', { headers, data: { childId: child.id } })).status()).toBe(200);
  const created = await admin.post(prefix + '/children', { headers, data: { yuvomiUserId: memberId } });
  expect(created.status()).toBe(201); currentChildId = (await created.json()).child.id;
}
async function useSession(page, api, locale = 'en', theme = 'light', numberLocale = null, fixedTime = false, referenceTime = '2020-03-28T12:00:00Z') {
  const cookies = (await api.storageState()).cookies;
  await page.context().addCookies(cookies.filter(cookie => cookie.name === 'yuvomi.sid'));
  await page.addInitScript(({ locale, theme, numberLocale }) => { localStorage.setItem('yuvomi-locale', locale); localStorage.setItem('yuvomi-theme', theme); if (numberLocale) localStorage.setItem('yuvomi-number-locale', numberLocale); }, { locale, theme, numberLocale });
  if (fixedTime) await page.clock.setFixedTime(new Date(referenceTime));
  else await page.clock.install({ time: new Date(referenceTime) });
  await page.goto('/m/baby-care');
  await expect(page.getByRole('tab', { name: locale === 'de' ? 'Übersicht' : 'Overview' })).toBeVisible();
  await expect(page.locator('.baby-care__status')).toHaveText('');
}
async function tab(page, name) { await page.getByRole('tab', { name, exact: true }).click(); return page.getByRole('tabpanel', { name, exact: true }); }
async function statisticsPanel(page, category, german = false) {
  const panel = await tab(page, german ? 'Statistik' : 'Statistics');
  await panel.getByRole('button', { name: category, exact: true }).click();
  return panel.locator('.baby-care__section').filter({ has: page.getByRole('heading', { name: category, exact: true }) });
}
async function assertWeekGeometry(chart) {
  const lines = chart.locator('.baby-care__line-color');
  const deltas = await lines.evaluateAll(nodes => nodes.map(node => Number(node.getAttribute('x2')) - Number(node.getAttribute('x1'))));
  expect(deltas.every(delta => delta === 100)).toBe(true);
  const targets = await chart.locator('..').locator('.baby-care__line-point').evaluateAll(nodes => nodes.map(node => {
    const box = node.getBoundingClientRect(); return { left: box.left, right: box.right, top: box.top, bottom: box.bottom };
  }));
  // At narrow widths hit areas can overlap; the graph resolves pointer position to the closest day.
  for (const target of targets) { expect(target.right - target.left).toBeGreaterThanOrEqual(44); expect(target.bottom - target.top).toBeGreaterThanOrEqual(44); }
  for (const point of await chart.locator('..').locator('.baby-care__line-point').all()) {
    await expect(point).toHaveAttribute('aria-label', /.+/);
    const box = await point.boundingBox(); expect(box.width).toBeGreaterThanOrEqual(44); expect(box.height).toBeGreaterThanOrEqual(44);
  }
}
async function assertStatisticsReachable(page, region, width) {
  const parts = region.locator('h3, .baby-care__metric, .baby-care__side-ring, .baby-care__side-counts li, .baby-care__timeline, .baby-care__timeline-axis, .baby-care__legend > span, .baby-care__line-chart, .baby-care__chart-scale, .baby-care__line-labels, p, summary, button:not(.baby-care__line-point)');
  async function check(part) {
    if (!await part.isVisible()) return;
    await part.evaluate(node => node.scrollIntoView({ block: 'center', inline: 'nearest' }));
    await expect.poll(() => part.evaluate((node, mobile) => {
      const rect = element => { const r=element.getBoundingClientRect(); return { left:r.left, right:r.right, top:r.top, bottom:r.bottom, width:r.width, height:r.height }; };
      const main=document.querySelector('#main-content'), nav=document.querySelector('.nav-bottom'), items=document.querySelector('.nav-bottom__items');
      const box=rect(node), viewport=rect(main), capsule=mobile && items ? rect(items) : null;
      const outer=mobile && nav ? rect(nav) : null, bottom=Math.min(innerHeight, viewport.bottom, capsule?.top ?? innerHeight);
      return { reachable: !!main && (!mobile || !!capsule) && box.width>0 && box.height>0 && box.left>=Math.max(0,viewport.left) && box.right<=Math.min(innerWidth,viewport.right) && box.top>=Math.max(0,viewport.top) && box.bottom<=bottom,
        horizontal: document.documentElement.scrollWidth<=document.documentElement.clientWidth && main.scrollWidth<=main.clientWidth, box, viewport, capsule, outer, scrollTop:main.scrollTop, scrollMax:main.scrollHeight-main.clientHeight };
    }, width<1024), { message:`statistics content must scroll fully above the interactive navigation at ${width}px` }).toMatchObject({reachable:true,horizontal:true});
    if (['BUTTON','SUMMARY'].includes(await part.evaluate(node=>node.tagName))) await part.click({ trial:true });
  }
  for (const part of await parts.all()) await check(part);
  for (const detail of await region.locator('details').all()) {
    if (!await detail.isVisible()) continue;
    const summary=detail.locator('summary'); await check(summary);
    const wasOpen=await detail.evaluate(node=>node.open);
    if (!wasOpen) await summary.click();
    for (const item of await detail.locator('li').all()) await check(item);
    if (!wasOpen) { await check(summary); await summary.click(); }
  }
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
  await tab(page, category);
  const [name, kind] = action.split(': ');
  await page.locator('.baby-care__actions').getByRole('button', { name, exact: true }).click();
  const dialog = page.locator('.baby-care__capture');
  if (kind) await dialog.getByRole('radio', { name: kind, exact: true }).check();
  return dialog;
}
async function eventAction(card, action) {
  await card.getByRole('button', { name: new RegExp(`^${action}:`) }).click();
}
async function save(form) {
  await form.getByRole('button', { name: /^(Save|Start)$/ }).click();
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

test('login, module navigation and all six tabs', async ({ page }) => {
  await page.goto('/login');
  await page.locator('#username').fill('test-admin');
  await page.locator('#password').fill(password);
  await page.locator('#auth-form').getByRole('button', { name: /sign in|log in/i }).click();
  await expect(page).not.toHaveURL(/\/login/);
  // The fresh Yuvomi account has an onboarding dialog; complete it before leaving its dashboard.
  const onboarding = page.locator('.onboarding-overlay[role="dialog"]');
  await expect(onboarding).toBeVisible();
  await expect(page.locator('.nav-sidebar')).toHaveAttribute('inert', '');
  await onboarding.getByRole('button', { name: 'Skip', exact: true }).click();
  await expect(onboarding).toBeHidden();
  await expect(page.locator('#main-content .page-transition')).not.toHaveAttribute('inert');
  await page.locator('.nav-sidebar').getByRole('link', { name: 'Baby Care', exact: true }).click();
  await expect(page).toHaveURL(/\/m\/baby-care$/);
  await expect(page.locator('#main-content .page-transition')).not.toHaveAttribute('inert');
  for (const name of ['Overview', 'Nutrition', 'Sleep', 'Diapers', historyTabName, 'Statistics']) {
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
    await eventAction(card, 'Edit');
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
  await testInfo.attach('food-overview-actions-320-en-light', { body: await page.locator('.baby-care__actions').screenshot({ animations: 'disabled' }), contentType: 'image/png' });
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
  await eventAction(card, 'Edit');
  form = page.locator('.baby-care__capture');
  await form.getByLabel('Amount eaten (g, optional)').fill('0');
  await page.setViewportSize({ width: 768, height: 900 });
  await testInfo.attach('food-edit-zero-768-en-light', { body: await form.screenshot({ animations: 'disabled' }), contentType: 'image/png' });
  await save(form);
  card = await eventCard(page, 'synthetic food'); await expect(card).toContainText('0 g');
  await eventAction(card, 'Edit');
  form = page.locator('.baby-care__capture');
  const quantity = form.getByLabel('Amount eaten (g, optional)');
  await quantity.fill('0.5');
  expect(await quantity.evaluate(node => node.validity.stepMismatch)).toBe(true);
  await quantity.fill('1');
  await save(form);
  card = await eventCard(page, 'synthetic food'); await expect(card).toContainText('1 g');
  await eventAction(card, 'Edit');
  form = page.locator('.baby-care__capture');
  await expect(form.getByLabel('Amount eaten (g, optional)')).toHaveValue('1');
  await form.getByLabel('Notes (optional)').fill('synthetic food corrected');
  await save(form);
  const latestFood = (await (await page.request.get(prefix + '/events/latest?childId=' + currentChildId)).json()).events.find(item => item.type === 'complementary_food');
  expect(latestFood.details.grams).toBe(1);
  card = await eventCard(page, 'synthetic food corrected');
  await eventAction(card, 'Edit');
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
    await testInfo.attach('food-nutrition-actions-390-de-dark', { body: await shared.locator('.baby-care__actions').screenshot({ animations: 'disabled' }), contentType: 'image/png' });
    const sharedForm = await capture(shared, 'Ernährung', 'Beikost');
    await testInfo.attach('food-capture-390-de-dark', { body: await sharedForm.screenshot({ animations: 'disabled' }), contentType: 'image/png' });
  } finally { await second.close(); }
  const nutrition = await tab(page, 'Nutrition');
  await expect(nutrition.locator('.baby-care__statistics')).toContainText('Food meals: 2');
  await expect(nutrition.locator('.baby-care__statistics')).toContainText('Food: known amount: 35 g');
  await expect(nutrition.locator('.baby-care__statistics')).not.toContainText('Unknown amounts: 0');
  await expect(nutrition.locator('.baby-care__statistics')).toContainText('Bottle consumed: Not recorded');
  for (const width of [320, 768]) {
    await page.setViewportSize({ width, height: 900 });
    await testInfo.attach(`food-day-known-${width}-en-light`, { body: await nutrition.locator('.baby-care__statistics-summary').screenshot({ animations: 'disabled' }), contentType: 'image/png' });
  }
  const nutritionWeek = await statisticsPanel(page, 'Nutrition');
  await page.getByRole('tabpanel', { name: 'Statistics', exact: true }).getByRole('button', { name: 'Week', exact: true }).click();
  const foodChart = nutritionWeek.locator('.baby-care__week-comparison').filter({ hasText: 'Complementary food by day' });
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
  await eventAction(card, 'Delete');
  await expect(card).toHaveCount(0);
  await tab(page, 'Nutrition');
  await expect(page.getByRole('tabpanel', { name: 'Nutrition' }).locator('.baby-care__statistics')).toContainText('Food meals: 1');
  // Create only synthetic records via the API, then restore historical values in this run's isolated database.
  const { token } = await (await admin.get(prefix + '/csrf')).json();
  const { children: [child] } = await (await admin.get(prefix + '/children')).json();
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
  await expect(page.locator('.baby-care__status')).toHaveText('');
  await page.setViewportSize({ width: 768, height: 900 });
  await tab(page, historyTabName);
  for (const [notes, amount, field, raw] of [
    ['legacy food synthetic', '12.3456 g', 'Amount eaten (g, optional)', '12.3456'],
    ['legacy bottle synthetic', '0,0001 ml', 'Consumed volume (ml)', '0.0001'],
  ]) {
    const legacyCard = await eventCard(page, notes);
    await expect(legacyCard).toContainText(amount);
    await testInfo.attach(`food-legacy-${field.startsWith('Amount') ? 'food' : 'bottle'}-history-768-en-light`, { body: await legacyCard.screenshot({ animations: 'disabled' }), contentType: 'image/png' });
    await eventAction(legacyCard, 'Edit');
    const edit = page.locator('.baby-care__capture');
    await expect(edit.getByLabel(field)).toHaveValue(raw);
    await testInfo.attach(`food-legacy-${field.startsWith('Amount') ? 'food' : 'bottle'}-edit-768-en-light`, { body: await edit.screenshot({ animations: 'disabled' }), contentType: 'image/png' });
    await edit.getByLabel('Notes (optional)').fill(notes + ' edited');
    await save(edit);
    await expect((await eventCard(page, notes + ' edited'))).toContainText(amount);
    const response = await (await admin.get(prefix + '/events?from=2020-03-27T23%3A00%3A00Z&to=2020-03-28T23%3A00%3A00Z&childId=' + currentChildId)).json();
    expect(response.events.find(item => item.id === legacy.find(item => item.notes === notes).id).details[field.startsWith('Amount') ? 'grams' : 'ml']).toBe(Number(raw));
  }
  const legacyNutrition = await tab(page, 'Nutrition');
  await expect(legacyNutrition.locator('.baby-care__statistics')).toContainText('47.3456 g');
  await expect(legacyNutrition.locator('.baby-care__statistics')).toContainText('0,0001 ml');
  const legacyWeek = await statisticsPanel(page, 'Nutrition');
  await page.getByRole('tabpanel', { name: 'Statistics', exact: true }).getByRole('button', { name: 'Week', exact: true }).click();
  await expect(legacyWeek.locator('.baby-care__statistics')).toContainText('47.3456 g');
  await expect(legacyWeek.locator('.baby-care__week-comparison').filter({ hasText: 'Complementary food by day' })).toContainText('47.3456 g');
  await expect(legacyWeek.locator('.baby-care__week-comparison').filter({ hasText: 'Bottle' })).toContainText('0,0001 ml');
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
  let card = await eventCard(page, 'bottle synthetic');
  const editButton = card.getByRole('button', { name: /^Edit:/ }); await editButton.focus();
  await expect(editButton).toBeFocused(); await page.keyboard.press('Enter');
  form = page.locator('.baby-care__capture'); await form.getByLabel('Consumed volume (ml)').fill('110'); await save(form);
  card = await eventCard(page, 'bottle synthetic'); await expect(card).toContainText('110 ml');
  const panel = await tab(page, historyTabName);
  const articles = panel.locator('article'); await expect(articles).toHaveCount(4);
  await expect(articles.first()).toContainText('bottle synthetic');
  await panel.getByLabel('Category').selectOption('diaper'); await expect(panel.locator('article')).toHaveCount(3);
  await panel.getByLabel('Category').selectOption('bottle');
  page.once('dialog', dialog => dialog.accept()); await eventAction(panel.locator('article').first(), 'Delete');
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

test('dirty dialog cancellation is confirmed and outage retry preserves inputs', async ({ page }) => {
  await useSession(page, admin);
  let form = await capture(page, 'Nutrition', 'Breastfeeding');
  await page.keyboard.press('Escape');
  await expect(form).toBeHidden();
  form = await capture(page, 'Nutrition', 'Breastfeeding');
  await form.getByLabel('Notes (optional)').fill('draft synthetic');
  page.once('dialog', dialog => dialog.dismiss());
  await page.keyboard.press('Escape');
  await expect(form.getByLabel('Notes (optional)')).toHaveValue('draft synthetic');
  page.once('dialog', dialog => dialog.dismiss());
  await form.getByRole('button', { name: 'Cancel' }).click();
  await expect(form.getByLabel('Notes (optional)')).toHaveValue('draft synthetic');
  page.once('dialog', dialog => dialog.accept());
  await form.getByRole('button', { name: 'Cancel' }).click();
  await expect(form).toBeHidden();
  await expect(page.locator('.baby-care__actions').getByRole('button', { name: 'Breastfeeding', exact: true })).toBeFocused();
  await tab(page, 'Sleep');
  await page.locator('.baby-care__actions').getByRole('button', { name: 'Sleep', exact: true }).click();
  await expect(form.getByLabel('Notes (optional)')).toHaveValue('');
  await form.getByLabel('Notes (optional)').fill('outage synthetic');
  const started = await form.getByLabel('Start time').inputValue();
  const ended = await form.getByLabel('End (optional)').inputValue();
  const start = form.getByRole('button', { name: 'Start', exact: true });
  await sidecarCommand('stop');
  const failedPoll = page.waitForResponse(response => new URL(response.url()).pathname === prefix + '/csrf' && response.status() === 502);
  await page.clock.fastForward(30000); await failedPoll;
  await expect(form).toBeVisible(); await expect(start).toBeEnabled();
  await expect(form).toContainText('unavailable');
  await expect(form.getByLabel('Notes (optional)')).toHaveValue('outage synthetic');
  await expect(form.getByLabel('Start time')).toHaveValue(started); await expect(form.getByLabel('End (optional)')).toHaveValue(ended);
  await start.click();
  await expect(form).toContainText('unavailable');
  await expect(form.getByLabel('Notes (optional)')).toHaveValue('outage synthetic');
  await expect(form.getByLabel('Start time')).toHaveValue(started); await expect(form.getByLabel('End (optional)')).toHaveValue(ended);
  await sidecarCommand('start'); await expect(start).toBeEnabled(); await start.click(); await expect(form).toBeHidden();
  await expect(page.locator('.baby-care__event[data-active="true"]').first()).toContainText('outage synthetic');
});

test('two independent caregivers see shared records and enforce none/read/write', async ({ caregiverContexts }) => {
  const first = await caregiverContexts.first.newPage(), second = await caregiverContexts.second.newPage();
  const referenceTime = Date.now();
  await useSession(first, admin, 'en', 'light', null, false, referenceTime); await useSession(second, member, 'en', 'light', null, false, referenceTime);
  const form = await capture(first, 'Nutrition', 'Bottle');
  await form.getByLabel('Consumed volume (ml)').fill('75');
  await form.getByLabel('Notes (optional)').fill('shared synthetic'); await save(form);
  await second.reload(); await expect(await eventCard(second, 'shared synthetic')).toBeVisible();
  const sharedSuggestions = await capture(second, 'Nutrition', 'Bottle');
  await expect(sharedSuggestions.getByRole('button', { name: '75', exact: true })).toBeVisible();
  await sharedSuggestions.getByRole('button', { name: 'Cancel', exact: true }).click();
  await permissions('read');
  expect((await member.get(prefix + '/status')).status()).toBe(200);
  await second.reload(); const nutrition = await tab(second, 'Nutrition');
  await expect(second.locator('.baby-care__actions').getByRole('button', { name: 'Bottle', exact: true })).toBeDisabled();
  await permissions('none');
  expect((await member.get(prefix + '/status')).status()).toBe(403);
  await second.reload(); await expect(second.getByText('shared synthetic')).toHaveCount(0);
  await permissions('write');
  expect((await member.get(prefix + '/status')).status()).toBe(200);
  await second.goto('/m/baby-care'); await tab(second, 'Nutrition'); await expect(second.locator('.baby-care__actions').getByRole('button', { name: 'Bottle', exact: true })).toBeEnabled();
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
  const oldChild = (await (await page.request.get(prefix + '/children')).json()).children[0];
  expect(oldChild).toBeTruthy();
  const form = await capture(page, 'Nutrition', 'Bottle');
  await form.getByLabel('Consumed volume (ml)').fill('60');
  await form.getByLabel('Notes (optional)').fill('removal synthetic'); await save(form);
  await page.goto('/settings/modules/ext/baby-care');
  const settings = page.locator('.baby-care-settings'); await expect(settings).toBeVisible();
  page.once('dialog', dialog => dialog.accept());
  await settings.getByRole('button', { name: /Remove all child data/ }).click();
  await expect(settings.getByRole('button', { name: 'Link child' })).toBeVisible();
  await settings.getByLabel('Select family member').selectOption(String(memberId));
  await settings.getByRole('button', { name: 'Link child' }).click();
  await expect(settings.getByRole('button', { name: /Remove all child data/ })).toBeEnabled();
  const replacement = (await (await page.request.get(prefix + '/children')).json()).children[0];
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
          await expect(tabs).toHaveCount(6);
          let baseline;
          for (let index = 0; index < 6; index++) {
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
            const rows = new Set(geometry.map(box => box.y));
            expect(rows.size).toBeLessThanOrEqual(3);
            expect(geometry[0].y).toBe(geometry[1].y);
            if (rows.size === 2) { expect(geometry[1].y).toBe(geometry[2].y); expect(geometry[3].y).toBe(geometry[5].y); }
            else { expect(geometry[2].y).toBe(geometry[3].y); expect(geometry[4].y).toBe(geometry[5].y); }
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
        await expect(page.getByRole('tabpanel', { name: nutrition }).locator('.baby-care__statistics .baby-care__metrics')).toBeVisible();
        const panel = await statisticsPanel(page, nutrition, locale === 'de');
        await page.getByRole('tabpanel', { name: locale === 'de' ? 'Statistik' : 'Statistics', exact: true }).getByRole('button', { name: locale === 'de' ? 'Woche' : 'Week', exact: true }).click();
        const expectedDate = await page.evaluate(lang => new Intl.DateTimeFormat(lang, { dateStyle: 'medium' }).format(new Date('2020-03-23T00:00:00+01:00')), locale);
        const weekday = panel.locator('.baby-care__line-labels > .baby-care__weekday').first();
        await expect(weekday).toBeVisible();
        const compact = await weekday.locator('.baby-care__weekday--compact').isVisible();
        await expect(weekday.locator(compact ? '.baby-care__weekday--compact' : '.baby-care__weekday--normal')).toHaveText(locale === 'de' || compact ? 'Mo' : 'Mon');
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
  const { children: [child] } = await (await admin.get(prefix + '/children')).json();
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
  // Berlin week containing the DST transition. Counts are derived independently from the fixture above.
  const expectedWeek = [
    { date:'2020-03-23', weekday:'Monday', status:'past', total:2 },
    { date:'2020-03-24', weekday:'Tuesday', status:'past', total:1 },
    { date:'2020-03-25', weekday:'Wednesday', status:'past', total:2 },
    { date:'2020-03-26', weekday:'Thursday', status:'past', total:1 },
    { date:'2020-03-27', weekday:'Friday', status:'past', total:2 },
    { date:'2020-03-28', weekday:'Saturday', status:'current', total:1 },
    { date:'2020-03-29', weekday:'Sunday', status:'future', total:0 },
  ];
  const weekBoundaries = ['2020-03-22T23:00:00.000Z','2020-03-23T23:00:00.000Z','2020-03-24T23:00:00.000Z','2020-03-25T23:00:00.000Z','2020-03-26T23:00:00.000Z','2020-03-27T23:00:00.000Z','2020-03-28T23:00:00.000Z','2020-03-29T22:00:00.000Z'];
  const query = new URLSearchParams(); for (const boundary of weekBoundaries) query.append('boundary', boundary);
  const weekResponse = await admin.get(`${prefix}/statistics?${query}&childId=${currentChildId}`); expect(weekResponse.status()).toBe(200);
  const week = await weekResponse.json();
  expect(week.days.map(day => day.from)).toEqual(weekBoundaries.slice(0,-1));
  expect(week.days.map(day => day.diapers.total)).toEqual(expectedWeek.map(day => day.total));
  await useSession(page, admin, 'en', 'light', 'de-DE', true);
  const nutrition = await statisticsPanel(page, 'Nutrition');
  const nutritionStats = nutrition.locator('.baby-care__statistics');
  await expect(nutritionStats).toContainText('90 ml');
  await expect(nutritionStats).toContainText('Duration unknown: 1');
  await page.getByRole('tabpanel', { name: 'Statistics', exact: true }).getByRole('button', { name: 'Week', exact: true }).click();
  const statisticsControls = page.getByRole('tabpanel', { name: 'Statistics', exact: true });
  await expect(statisticsControls.getByRole('button', { name: 'Next period' })).toBeDisabled();
  await expect(statisticsControls.locator('.baby-care__period-label')).toContainText('2020');
  await expect(nutritionStats.locator('.baby-care__week-comparison').first().getByText('Exact values')).toBeVisible();
  await expect(nutritionStats.locator('.baby-care__week-comparison').first().locator('li')).toHaveCount(7);
  await expect(nutritionStats).toContainText('585 ml');
  await expect(nutritionStats.locator('.baby-care__week-comparison').first()).toContainText('135 ml');
  await expect(nutritionStats.locator('.baby-care__line-chart svg').first()).toHaveAttribute('aria-hidden', 'true');
  const bottleHeights = await nutritionStats.locator('.baby-care__line-chart').first().locator('.baby-care__line-marker').evaluateAll(nodes => nodes.map(node => parseFloat(node.style.top)));
  expect(new Set(bottleHeights).size).toBeGreaterThan(3);
  const graph = nutritionStats.locator('.baby-care__line-chart').first();
  await expect(graph.locator('.baby-care__line-point')).not.toHaveCount(0);
  await expect(nutritionStats.locator('.baby-care__line-targets, .baby-care__chart-readout')).toHaveCount(0);
  for (const point of [graph.locator('.baby-care__line-point').first(), graph.locator('.baby-care__line-point').last()]) {
    await point.focus(); await expect(point).toBeFocused();
    const text = await point.getAttribute('aria-label');
    await expect(graph.locator('.baby-care__tooltip-value')).toHaveText(text.split(': ').at(-1));
    await page.keyboard.press('Enter'); await expect(graph.locator('.baby-care__tooltip-value')).toHaveText(text.split(': ').at(-1));
    const before = await graph.boundingBox();
    const bounds = await graph.locator('.baby-care__chart-tooltip').boundingBox();
    expect(bounds.x).toBeGreaterThanOrEqual(before.x - 1); expect(bounds.x + bounds.width).toBeLessThanOrEqual(before.x + before.width + 1);
    expect(bounds.y).toBeGreaterThanOrEqual(before.y - 1); expect(bounds.y + bounds.height).toBeLessThanOrEqual(before.y + before.height + 1);
    const index = Number(await point.getAttribute('data-day-index'));
    await page.mouse.move(before.x + before.width * (50 + 100 * index) / 700, before.y + before.height / 2);
    await expect(graph.locator('.baby-care__tooltip-value')).toHaveText(text.split(': ').at(-1));
    const after = await graph.boundingBox(); expect(after.width).toBe(before.width); expect(after.height).toBe(before.height);
  }
  await page.mouse.move(0, 0); await expect(graph.locator('.baby-care__chart-tooltip')).toBeHidden();
  const diapers = await statisticsPanel(page, 'Diapers');
  await expect(diapers.locator('.baby-care__statistics')).toContainText('Total: 9');
  await expect(diapers.locator('.baby-care__statistics')).toContainText('Both: 2');
  const diaperPoints = diapers.locator('.baby-care__line-point');
  const recordedDays = expectedWeek.filter(day => day.status !== 'future' && day.total > 0);
  await expect(diaperPoints).toHaveCount(recordedDays.length);
  for (const [index, day] of recordedDays.entries()) {
    const formatted = await page.evaluate(value => new Intl.DateTimeFormat('en', { dateStyle:'medium', timeZone:'Europe/Berlin' }).format(new Date(`${value}T12:00:00Z`)), day.date);
    const text = await diaperPoints.nth(index).getAttribute('aria-label');
    expect(text).toContain(`${day.weekday}, ${formatted}:`);
    expect(text).toContain(`Total: ${day.total}`);
  }
  await expect(diapers.locator('.baby-care__weekday[data-future="true"]')).toHaveCount(1);
  await expect(diapers.locator('.baby-care__weekday[data-future="true"]')).toHaveAttribute('aria-label','Sunday');
  await expect(diapers.locator('.baby-care__week-comparison li').last()).toContainText('Future');
  await expect(diapers.locator('.baby-care__week-comparison li')).toHaveCount(7);
  await expect(diapers.locator('.baby-care__week-comparison')).toContainText('Total: 2');
  const sleep = await statisticsPanel(page, 'Sleep');
  await expect(sleep.locator('.baby-care__statistics-day li').filter({ hasText: 'Derived wake interval' }).first()).toHaveCount(1);
  await expect(sleep.locator('.baby-care__statistics-day')).toHaveCount(7);
  await expect(sleep.locator('.baby-care__week-comparison')).toContainText('2 hr');
  await page.getByRole('tabpanel', { name: 'Statistics', exact: true }).getByRole('button', { name: 'Day', exact: true }).click();
  await page.clock.setFixedTime(new Date('2020-03-30T12:00:00Z'));
  await page.getByRole('tabpanel', { name: 'Statistics', exact: true }).locator('.baby-care__period-picker summary').click();
  await page.getByRole('tabpanel', { name: 'Statistics', exact: true }).getByLabel('Statistics date', { exact: true }).fill('2020-03-29');
  const dstAxis = sleep.locator('.baby-care__timeline-axis');
  await expect(dstAxis).toContainText('GMT+1');
  await expect(dstAxis).toContainText('GMT+2');
  for (const width of [320, 390]) { await page.setViewportSize({ width, height: 900 }); await assertTimelineGeometry(dstAxis, false); }
  await page.getByRole('tabpanel', { name: 'Statistics', exact: true }).getByLabel('Statistics date', { exact: true }).fill('2020-03-28');
  await expect(sleep.locator('.baby-care__statistics-day li').filter({ hasText: 'Derived wake interval' }).first()).toHaveCount(1);
  await expect(sleep.locator('.baby-care__timeline-axis')).not.toContainText('GMT');
  await page.clock.setFixedTime(new Date('2020-03-28T12:00:00Z'));
  for (const width of [320, 390, 768, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    for (const name of ['Nutrition', 'Sleep', 'Diapers']) {
      const panel = await statisticsPanel(page, name);
      await expect(panel.locator('.baby-care__statistics .baby-care__metrics')).toBeVisible();
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
      await testInfo.attach(`statistics-${name.toLowerCase()}-${width}-candidate`, { body: await page.screenshot({ fullPage: true, animations: 'disabled' }), contentType: 'image/png' });
    }
  }
  for (const [width, mode] of [[320, 'Day'], [390, 'Week'], [768, 'Day'], [1280, 'Week']]) {
    await page.setViewportSize({ width, height: 900 });
    const tabs = page.locator('.baby-care__tabs').getByRole('tab');
    await expect(tabs).toHaveCount(6);
    const positions = await tabs.evaluateAll(nodes => nodes.map(node => Math.round(node.getBoundingClientRect().top)));
    if (width <= 390) expect(new Set(positions).size).toBeLessThanOrEqual(3);
    for (const name of ['Nutrition', 'Sleep', 'Diapers']) {
      const panel = await statisticsPanel(page, name);
      const selected = page.getByRole('tabpanel', { name: 'Statistics', exact: true }).getByRole('button', { name: mode, exact: true });
      await selected.click(); await expect(selected).toHaveAttribute('aria-pressed', 'true');
      const stats = panel.locator('.baby-care__statistics');
      await expect(stats.locator('.baby-care__metrics')).toBeVisible();
      const target = name === 'Sleep' ? stats.locator('.baby-care__statistics-day').nth(mode === 'Week' ? 5 : 0) : stats.locator('.baby-care__statistics-summary');
      if (name === 'Sleep') {
        await expect(target.locator('li').filter({ hasText: 'Derived wake interval' }).first()).toHaveCount(1);
        await expect(target.locator('.baby-care__timeline-sleep').first()).toBeVisible();
        await expect(target.locator('.baby-care__timeline-wake').first()).toBeVisible();
        if (width <= 390) await assertTimelineGeometry(target.locator('.baby-care__timeline-axis'), true);
      }
      if (width <= 390) {
        await page.getByRole('tabpanel', { name: 'Statistics', exact: true }).getByRole('button', { name: 'Week', exact: true }).click();
        for (const chart of await stats.locator('.baby-care__line-chart').all()) await assertWeekGeometry(chart);
        if (mode === 'Day') await selected.click();
      }
      await assertStatisticsReachable(page, target, width);
      await testInfo.attach(`statistics-detail-${name.toLowerCase()}-${mode.toLowerCase()}-${width}-en-light`, { body: await target.screenshot({ animations: 'disabled' }), contentType: 'image/png' });
      if (mode === 'Week') {
        const chart = stats.locator('.baby-care__week-comparison').first();
        await assertStatisticsReachable(page, chart, width);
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
  await expect(overview.locator('.baby-care__metric-value').nth(1)).toHaveText('Not recorded');
  for (const width of [320, 390, 768, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    const panel = await tab(page, 'Overview'), stats = panel.locator('.baby-care__statistics');
    await expect(stats).toContainText('Total diaper changes');
    await testInfo.attach(`statistics-overview-${width}-candidate`, { body: await page.screenshot({ fullPage: true, animations: 'disabled' }), contentType: 'image/png' });
    await assertStatisticsReachable(page, stats, width);
    await testInfo.attach(`statistics-detail-overview-current-${width}-en-light`, { body: await stats.screenshot({ animations: 'disabled' }), contentType: 'image/png' });
  }
  await page.setViewportSize({ width: 320, height: 900 });
  const history = await tab(page, historyTabName);
  await history.getByLabel('Day', { exact: true }).fill('2020-03-28');
  await expect(history.locator('article')).toHaveCount(6);
  const lastDelete = history.locator('article').last().getByRole('button', { name: /^Delete:/ });
  await lastDelete.evaluate(node => node.scrollIntoView({ block: 'end' }));
  await expect.poll(async () => {
    const button = await lastDelete.boundingBox(), nav = await page.locator('.nav-bottom__items').boundingBox();
    return !!button && !!nav && button.y + button.height <= nav.y;
  }, { message: 'the last event action can scroll above the Yuvomi mobile navigation capsule' }).toBe(true);
  await lastDelete.click({ trial: true });
});

test('statistics details in German dark theme show unknown duration and active sleep', async ({ page }, testInfo) => {
  const { token } = await (await admin.get(prefix + '/csrf')).json();
  const { children: [child] } = await (await admin.get(prefix + '/children')).json();
  const unknown = { id: '00000000-0000-4000-8000-000000000101', childId: child.id, type: 'breastfeeding', startedAt: '2020-03-28T07:00:00Z', endedAt: null, details: { side: 'unknown', durationUnknown: true }, notes: '' };
  expect((await admin.post(prefix + '/events', { headers: { 'x-baby-care-csrf': token }, data: unknown })).status()).toBe(201);
  await useSession(page, admin, 'de', 'dark', 'en-US');
  await page.setViewportSize({ width: 390, height: 900 });
  await expect(page.locator('html')).toHaveAttribute('lang', 'de');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  let panel = await statisticsPanel(page, 'Ernährung', true);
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
  panel = await statisticsPanel(page, 'Schlaf', true); stats = panel.locator('.baby-care__statistics');
  const activeDay = await page.evaluate(value => {
    const date = new Date(value), pad = number => String(number).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  }, active.startedAt);
  await page.getByRole('tabpanel', { name: 'Statistik', exact: true }).locator('.baby-care__period-picker summary').click();
  await page.getByRole('tabpanel', { name: 'Statistik', exact: true }).getByLabel('Datum für Statistik', { exact: true }).fill(activeDay);
  await expect(stats).toContainText('Schlaf läuft');
  await expect(stats.locator('.baby-care__timeline-ongoing')).toBeVisible();
  await stats.scrollIntoViewIfNeeded();
  await testInfo.attach('statistics-detail-sleep-day-390-de-dark-active', { body: await stats.screenshot({ animations: 'disabled' }), contentType: 'image/png' });
});

test('capture unapproved visual candidates for views, forms and settings', async ({ page }, testInfo) => {
  const { token } = await (await admin.get(prefix + '/csrf')).json();
  const { children: [child] } = await (await admin.get(prefix + '/children')).json();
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
      if (tabName !== historyTabName && tabName !== 'Statistics') await expect(panel.locator('.baby-care__statistics')).not.toContainText('Loading');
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
    await expect(page.locator('.baby-care__status')).toHaveText('');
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

test('module asset responses retain full URL, status and body identity', async ({ page }, testInfo) => {
  const expected = Object.fromEntries(await Promise.all(['index.js','style.css','summary.js','time.js','locales/de.json','locales/en.json'].map(async name => [name, createHash('sha256').update(await readFile(`modules/baby-care/${name}`)).digest('hex')])));
  const responses=[], tasks=[];
  page.on('response', response => {
    const url=new URL(response.url());
    const match=url.pathname.match(/^\/api\/v1\/modules\/assets\/baby-care\/(index\.js|style\.css|summary\.js|time\.js|locales\/(?:de|en)\.json)$/);
    if (!match) return;
    tasks.push((async()=>{
      const status=response.status(), body=status===200?await response.body():null;
      responses.push({url:url.href,method:response.request().method(),status,name:match[1],sha256:body===null?null:createHash('sha256').update(body).digest('hex'),bytes:body?.length??null,contentLength:response.headers()['content-length']??null,cacheControl:response.headers()['cache-control']??null,etag:response.headers()['etag']??null,lastModified:response.headers()['last-modified']??null,serviceWorker:response.fromServiceWorker()});
    })());
  });
  await useSession(page, admin);
  await page.reload(); await expect(page.getByRole('tab',{name:'Overview',exact:true})).toBeVisible();
  await Promise.all(tasks);
  await testInfo.attach('module-asset-responses.json',{body:Buffer.from(JSON.stringify({expected,responses},null,2)),contentType:'application/json'});
  for(const [name,hash] of Object.entries(expected)) {
    const observed=responses.filter(response=>response.name===name);
    expect(observed.length,`missing ${name}: ${JSON.stringify(responses)}`).toBeGreaterThan(0);
    expect(observed.some(response=>response.status===200 && response.sha256===hash),`missing matching 200 for ${name}: ${JSON.stringify(observed)}`).toBe(true);
    for(const response of observed) {
      expect(response.method,JSON.stringify(response)).toBe('GET');
      expect(response.serviceWorker,JSON.stringify(response)).toBe(false);
      expect(response.status===304 || response.status===200 && response.sha256===hash,`unexpected asset response ${JSON.stringify(response)}`).toBe(true);
    }
  }
});

test('primary capture button states preserve contrast and disabled interaction', async ({ browser }) => {
  for(const [locale,theme] of [['en','light'],['de','dark']]) {
    const context=await browser.newContext({locale:locale==='de'?'de-DE':'en-US',timezoneId:'Europe/Berlin'});
    try {
      const page=await context.newPage(); await useSession(page,admin,locale,theme);
      await page.locator('.baby-care__actions').getByRole('button',{name:locale==='de'?'Notiz':'Note',exact:true}).click();
      const dialog=page.locator('.baby-care__capture'), notes=dialog.getByLabel(locale==='de'?'Notizen':'Notes',{exact:true});
      await notes.fill(`Synthetic ${locale} button test`);
      const primary=dialog.locator('button[type=submit]');
      const readColors=()=>primary.evaluate(node=>({foreground:getComputedStyle(node).color,background:getComputedStyle(node).backgroundColor,opacity:Number(getComputedStyle(node).opacity)}));
      const normal=await readColors(); expect(contrastRatio(normal.foreground,normal.background)).toBeGreaterThanOrEqual(4.5);
      await primary.hover(); await primary.evaluate(async node=>{await Promise.all(node.getAnimations().filter(a=>a instanceof CSSTransition && a.transitionProperty==='background-color').map(a=>a.finished.catch(()=>{})));});
      const hover=await readColors(); expect(contrastRatio(hover.foreground,hover.background)).toBeGreaterThanOrEqual(4.5); expect(relativeLuminance(hover.background)).toBeLessThan(relativeLuminance(normal.background));
      await dialog.getByRole('button',{name:locale==='de'?'Abbrechen':'Cancel',exact:true}).focus(); await page.keyboard.press('Tab'); await expect(primary).toBeFocused();
      expect(await primary.evaluate(node=>getComputedStyle(node).outlineStyle)).not.toBe('none');
      let unblock, entered; const pending=new Promise(resolve=>{unblock=resolve;}), intercepted=new Promise(resolve=>{entered=resolve;});
      await page.route('**/api/extensions/baby-care/events',async route=>{if(route.request().method()==='POST'){entered();await pending;} await route.continue();});
      const submit=primary.click();
      try { await intercepted; await expect(primary).toBeDisabled(); const disabled=await readColors(); expect(disabled.opacity).toBeLessThan(normal.opacity); }
      finally { unblock(); }
      await submit; await expect(dialog).toBeHidden();
    } finally { await context.close(); }
  }
});

test('polling shares caregiver changes and retains interaction state without overlapping refreshes', async ({ caregiverContexts }) => {
  const first=await caregiverContexts.first.newPage(), second=await caregiverContexts.second.newPage();
  const {token}=await (await admin.get(prefix+'/csrf')).json(), {children:[child]}=await (await admin.get(prefix+'/children')).json();
  for(let i=0;i<15;i++) {
    const event={id:`00000000-0000-4000-8000-${String(i+301).padStart(12,'0')}`,childId:child.id,type:'bottle',startedAt:`2020-03-28T08:${String(i).padStart(2,'0')}:00.000Z`,endedAt:null,details:{ml:50+i},notes:`Synthetic poll ${i}`};
    expect((await admin.post(prefix+'/events',{headers:{'x-baby-care-csrf':token},data:event})).status()).toBe(201);
  }
  await useSession(first,admin); await useSession(second,member);
  const history=await tab(second,historyTabName); await history.getByLabel('Category').selectOption('bottle');
  const original=history.locator('article').filter({hasText:'Synthetic poll 14'}); await expect(original).toHaveCount(1);
  await original.evaluate(node=>{window.__pollOriginal=node;});
  await original.getByRole('button',{name:/^Edit:/}).focus();
  await second.evaluate(()=>{const main=document.querySelector('#main-content');main.scrollTop=main.scrollHeight/2;});
  const initialScroll=await second.locator('#main-content').evaluate(node=>node.scrollTop);
  let release, entered, calls=0;
  const gate=new Promise(resolve=>{release=resolve;}), firstRequest=new Promise(resolve=>{entered=resolve;});
  const hold=async route=>{calls++;if(calls===1){entered();await gate;}await route.continue();};
  await second.route('**/api/extensions/baby-care/csrf',hold);
  try {
    await second.clock.fastForward(30000); await firstRequest;
    await second.clock.fastForward(30000); expect(calls,'an in-flight refresh must not start another').toBe(1);
    const histories=[];
    const onResponse=response=>{if(response.url().includes('/api/extensions/baby-care/events?') && response.status()===200) histories.push(response);};
    second.on('response',onResponse); release();
    await expect.poll(()=>calls,{message:'queued refresh starts after the first completes'}).toBe(2);
    await expect.poll(()=>histories.length,{message:'both refreshes complete history and today requests'}).toBeGreaterThanOrEqual(4);
    await Promise.all(histories.map(response=>response.finished())); second.off('response',onResponse);
    await expect(original).toHaveCount(1);
    expect(await original.evaluate(node=>node===window.__pollOriginal),'unchanged history card is retained').toBe(true);
    await expect(original.getByRole('button',{name:/^Edit:/})).toBeFocused();
    expect(await second.locator('#main-content').evaluate(node=>node.scrollTop)).toBe(initialScroll);
    await expect(history.getByLabel('Category')).toHaveValue('bottle');
  } finally { release(); await second.unroute('**/api/extensions/baby-care/csrf',hold); }
  await second.locator('.baby-care__actions').getByRole('button',{name:'Note',exact:true}).click();
  const draft=second.locator('.baby-care__capture'), notes=draft.getByLabel('Notes',{exact:true});
  await notes.fill('Synthetic unsaved caregiver draft'); await notes.focus();
  const draftScroll=await second.locator('#main-content').evaluate(node=>node.scrollTop);
  const form=await capture(first,'Nutrition','Bottle'); await form.getByLabel('Consumed volume (ml)').fill('75'); await form.getByLabel('Notes (optional)').fill('Synthetic shared poll update'); await save(form);
  await second.clock.fastForward(30000);
  await expect(history.locator('article').filter({hasText:'Synthetic shared poll update'})).toHaveCount(1);
  await expect(draft).toBeVisible(); await expect(notes).toHaveValue('Synthetic unsaved caregiver draft'); await expect(notes).toBeFocused();
  await expect(history.getByLabel('Category')).toHaveValue('bottle');
  expect(await second.locator('#main-content').evaluate(node=>node.scrollTop)).toBe(draftScroll);
  second.once('dialog',dialog=>dialog.accept()); await draft.getByRole('button',{name:'Cancel',exact:true}).click();
  const nutrition = await statisticsPanel(second, 'Nutrition');
  await second.getByRole('tabpanel', { name: 'Statistics', exact: true }).getByRole('button', { name: 'Week', exact: true }).click();
  const chartPoint = nutrition.locator('.baby-care__line-point').first(); await expect(chartPoint).toBeVisible();
  await chartPoint.focus(); await chartPoint.evaluate(node => { window.__uxChartPoint = node; });
  const pointText = await chartPoint.getAttribute('aria-label');
  const refreshed = second.waitForResponse(response => response.url().includes('/statistics?') && response.status() === 200);
  await second.clock.fastForward(30000); await refreshed;
  await expect(chartPoint).toBeFocused();
  expect(await chartPoint.evaluate(node => node === window.__uxChartPoint)).toBe(true);
  await expect(nutrition.locator('.baby-care__tooltip-value').first()).toHaveText(pointText.split(': ').at(-1));
  await second.evaluate(()=>{window.__uxTeardownSentinel=true;});
  await second.locator('.nav-sidebar').getByRole('link',{name:'Overview',exact:true}).click();
  await expect(second.locator('.baby-care')).toHaveCount(0);
  expect(await second.evaluate(()=>window.__uxTeardownSentinel),'navigation remains in the same SPA document').toBe(true);
  let afterUnmount=0; const count=request=>{if(new URL(request.url()).pathname.startsWith('/api/extensions/baby-care/')) afterUnmount++;};
  second.on('request',count); await second.clock.fastForward(60000); second.off('request',count);
  expect(afterUnmount,'module teardown stops polling').toBe(0);
});

test('sleep timeline preserves recorded, derived, active and unknown visual semantics', async ({ page }) => {
  const {token}=await (await admin.get(prefix+'/csrf')).json(), {children:[child]}=await (await admin.get(prefix+'/children')).json();
  for(const event of [
    {id:'00000000-0000-4000-8000-000000000401',childId:child.id,type:'sleep',startedAt:'2020-03-28T07:00:00.000Z',endedAt:'2020-03-28T08:00:00.000Z',details:{},notes:''},
    {id:'00000000-0000-4000-8000-000000000402',childId:child.id,type:'sleep',startedAt:'2020-03-28T09:00:00.000Z',endedAt:null,details:{},notes:''},
  ]) expect((await admin.post(prefix+'/events',{headers:{'x-baby-care-csrf':token},data:event})).status()).toBe(201);
  await useSession(page,admin);
  const region=await statisticsPanel(page,'Sleep'), timeline=region.locator('.baby-care__timeline');
  for(const kind of ['sleep','wake','ongoing']) await expect(timeline.locator(`.baby-care__timeline-${kind}`)).toBeVisible();
  const appearance=await timeline.evaluate(node=>{
    const css=kind=>getComputedStyle(node.querySelector('.baby-care__timeline-'+kind));
    return {background:getComputedStyle(node).backgroundImage,sleep:css('sleep').backgroundColor,wake:css('wake').backgroundColor,ongoing:css('ongoing').backgroundColor,ongoingBorder:css('ongoing').borderInlineEndStyle};
  });
  expect(appearance.background).toContain('repeating-linear-gradient');
  expect(appearance.sleep).toBe('rgb(145, 184, 223)'); expect(appearance.ongoing).toBe(appearance.sleep);
  expect(appearance.wake).toBe('rgb(242, 210, 140)'); expect(appearance.ongoingBorder).toBe('dashed');
  const legend=region.locator('.baby-care__legend');
  for(const text of ['Recorded sleep','Sleep in progress','Derived wake interval','Unknown period']) await expect(legend).toContainText(text);
  await region.locator('.baby-care__statistics-day details summary').click();
  await expect(region.locator('.baby-care__statistics-day li').filter({hasText:'Derived wake interval'})).toHaveCount(1);
});

test('a delayed pre-write refresh cannot replace a newer local write', async ({ page }) => {
  await useSession(page,admin); await tab(page,historyTabName);
  let release, entered, held=false;
  const gate=new Promise(resolve=>{release=resolve;}), ready=new Promise(resolve=>{entered=resolve;});
  const hold=async route=>{
    if(!held) { held=true; const stale=await route.fetch(); entered(); await gate; await route.fulfill({response:stale}); }
    else await route.continue();
  };
  await page.route('**/api/extensions/baby-care/events/latest?*',hold);
  try {
    await page.clock.fastForward(30000); await ready;
    const form=await capture(page,'Nutrition','Bottle');
    await form.getByLabel('Consumed volume (ml)').fill('85'); await form.getByLabel('Notes (optional)').fill('Synthetic newer local write'); await save(form);
    release();
    const card=await eventCard(page,'Synthetic newer local write'); await expect(card).toContainText('85 ml');
    await page.clock.fastForward(30000); await expect(card).toHaveCount(1); await expect(card).toContainText('85 ml');
  } finally { release(); await page.unroute('**/api/extensions/baby-care/events/latest?*',hold); }
});

test('child selection isolates active timers and history across profiles', async ({ page, browser }, testInfo) => {
  const referenceTime = Date.now(), sleepStart = new Date(referenceTime - 3 * 3600000).toISOString(), mealStart = new Date(referenceTime - 75 * 60000).toISOString();
  const mealDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(mealStart));
  const captures = [];
  async function attachShot(name, data, sourcePage) {
    const viewport = sourcePage.viewportSize();
    const [, locale, theme] = name.match(/-(de|en)-(dark|light)$/) ?? [];
    if (!locale || !theme) throw new Error(`Missing screenshot locale or theme: ${name}`);
    captures.push({ name, locale, theme, viewport, width: data.readUInt32BE(16), height: data.readUInt32BE(20), sha256: createHash('sha256').update(data).digest('hex'), data: data.toString('base64') });
    await testInfo.attach(name, { body: data, contentType: 'image/png' });
  }
  const { token } = await (await admin.get(prefix + '/csrf')).json();
  const secondName = 'Synthetic child two with a longer family name';
  const user = await admin.post('/api/v1/auth/users', { headers: { 'x-csrf-token': adminCsrf }, data: { username: 'test-child-extra', display_name: secondName, password, family_role: 'child' } });
  expect(user.status()).toBe(201);
  const second = (await (await admin.get(prefix + '/members')).json()).members.find(person => person.displayName === secondName);
  expect(second).toBeTruthy();
  // A Yuvomi-side shared reference makes removal deactivate rather than delete the account.
  const task = await admin.post('/api/v1/tasks', { headers: { 'x-csrf-token': adminCsrf }, data: { title: 'Synthetic linked member trace', assigned_to: second.id } });
  expect(task.status()).toBe(201);
  const created = await admin.post(prefix + '/children', { headers: { 'x-baby-care-csrf': token }, data: { yuvomiUserId: second.id } });
  expect(created.status()).toBe(201);
  const secondId = (await created.json()).child.id;
  for (const [id, childId, notes] of [[901, currentChildId, 'first child timer'], [902, secondId, 'second child timer']]) {
    const response = await admin.post(prefix + '/events', { headers: { 'x-baby-care-csrf': token }, data: { id: `00000000-0000-4000-8000-${String(id).padStart(12, '0')}`, childId, type: 'sleep', startedAt: sleepStart, endedAt: null, details: {}, notes } });
    expect(response.status()).toBe(201);
  }
  for (const [id, childId, ml] of [[903, currentChildId, 50], [904, secondId, 120]]) {
    const response = await admin.post(prefix + '/events', { headers: { 'x-baby-care-csrf': token }, data: { id: `00000000-0000-4000-8000-${String(id).padStart(12, '0')}`, childId, type: 'bottle', startedAt: mealStart, endedAt: null, details: { ml }, notes: '' } });
    expect(response.status()).toBe(201);
  }
  await useSession(page, admin, 'en', 'light', null, false, Date.now());
  const active = (target, panel, text) => target.getByRole('tabpanel', { name: panel, exact: true }).locator('.baby-care__event[data-active="true"]').filter({ hasText: text });
  const selector = page.getByLabel('Select child'); await expect(selector).toBeVisible();
  await selector.selectOption(String(currentChildId));
  await expect(active(page, 'Overview', 'first child timer')).toBeVisible();
  await expect(active(page, 'Overview', 'second child timer')).toHaveCount(0);
  const statisticsResponse = page.waitForResponse(response => {
    const url = new URL(response.url());
    return url.pathname === prefix + '/statistics' && url.searchParams.get('childId') === String(secondId) && response.status() === 200;
  });
  await selector.selectOption(String(secondId));
  const overviewData = await (await statisticsResponse).json();
  expect(Math.abs(Date.parse(overviewData.asOf) - await page.evaluate(() => Date.now()))).toBeLessThan(10000);
  const elapsedMinutes = Math.floor((Date.parse(overviewData.asOf) - Date.parse(mealStart)) / 60000);
  expect(overviewData.latestMealAt).toBe(mealStart);
  expect(elapsedMinutes).toBeGreaterThanOrEqual(75); expect(elapsedMinutes).toBeLessThan(80);
  await expect(page.getByRole('tabpanel', { name: 'Overview', exact: true }).locator('.baby-care__metric').filter({ hasText: 'Last meal ago' })).toContainText(`1 hr ${elapsedMinutes - 60} min`);
  await expect(active(page, 'Overview', 'second child timer')).toBeVisible();
  await expect(active(page, 'Overview', 'second child timer')).toContainText('Elapsed: 3 hr');
  await expect(active(page, 'Overview', 'first child timer')).toHaveCount(0);
  await selector.focus(); await page.keyboard.press('ArrowUp');
  await expect(selector).toHaveValue(String(currentChildId));
  await page.keyboard.press('ArrowDown'); await expect(selector).toHaveValue(String(secondId));
  await expect(selector).toBeFocused();
  await expect(active(page, 'Overview', 'second child timer')).toBeVisible();
  expect(await selector.evaluate(node => getComputedStyle(node).outlineStyle)).not.toBe('none');
  await expect(selector).toHaveAttribute('title', secondName);
  for (const width of [320, 390, 768, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    const box = await selector.boundingBox(); expect(box.width).toBeGreaterThanOrEqual(44); expect(box.height).toBeGreaterThanOrEqual(44);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    await attachShot(`child-switch-${width}-en-light`, await page.screenshot({ animations: 'disabled' }), page);
  }
  await page.locator('.baby-care__actions').getByRole('button', { name: 'Bottle', exact: true }).click();
  const dialog = page.locator('.baby-care__capture'); await expect(dialog).toContainText(second.displayName);
  await expect(dialog.getByRole('button', { name: '120', exact: true })).toBeVisible();
  await expect(dialog.getByRole('button', { name: '50', exact: true })).toHaveCount(0);
  await dialog.getByRole('button', { name: '120', exact: true }).click();
  await expect(dialog.getByLabel('Consumed volume (ml)')).toHaveValue('120'); await expect(dialog).toBeVisible();
  await dialog.getByLabel('Consumed volume (ml)').fill('42');
  page.once('dialog', prompt => prompt.dismiss());
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel('Consumed volume (ml)')).toHaveValue('42');
  page.once('dialog', prompt => prompt.accept());
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await selector.selectOption(String(currentChildId));
  await expect(active(page, 'Overview', 'first child timer')).toBeVisible();
  await page.locator('.baby-care__actions').getByRole('button', { name: 'Bottle', exact: true }).click();
  await expect(dialog.getByRole('button', { name: '50', exact: true })).toBeVisible();
  await expect(dialog.getByRole('button', { name: '120', exact: true })).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await page.setViewportSize({ width: 390, height: 900 });
  const stats = await tab(page, 'Statistics'); await stats.getByRole('button', { name: 'Nutrition', exact: true }).click();
  await stats.locator('.baby-care__period-picker summary').click();
  await stats.locator('.baby-care__period-picker input[type="date"]').fill(mealDay);
  await stats.locator('.baby-care__period-picker summary').click();
  await expect(stats).toContainText('50 ml');
  await stats.getByRole('button', { name: 'Week', exact: true }).click();
  const childPoint = stats.locator('.baby-care__line-chart').first().locator('.baby-care__line-point').first();
  await expect(childPoint).toBeVisible(); await childPoint.focus();
  await expect(stats.locator('.baby-care__chart-tooltip').first()).toContainText('50 ml');
  await attachShot('child-first-statistics-390-en-light', await page.screenshot({ animations: 'disabled' }), page);
  await selector.selectOption(String(secondId));
  await expect(stats).toContainText('120 ml'); await expect(stats).not.toContainText('50 ml');
  await expect(stats.locator('.baby-care__chart-tooltip').first()).toBeHidden();
  await attachShot('child-second-statistics-390-en-light', await page.screenshot({ animations: 'disabled' }), page);
  const germanContext = await browser.newContext({ locale: 'de-DE', timezoneId: 'Europe/Berlin' });
  try {
    const german = await germanContext.newPage(); await useSession(german, admin, 'de', 'dark', null, false, Date.now());
    const picker = german.getByLabel('Kind auswählen'); await picker.selectOption(String(secondId));
    await expect(active(german, 'Übersicht', 'second child timer')).toBeVisible();
    for (const width of [320, 390, 768, 1280]) {
      await german.setViewportSize({ width, height: 900 });
      await attachShot(`child-switch-${width}-de-dark`, await german.screenshot({ animations: 'disabled' }), german);
    }
    await german.setViewportSize({ width: 390, height: 900 });
    await german.locator('.baby-care__actions').getByRole('button', { name: 'Fläschchen', exact: true }).click();
    await attachShot('child-capture-390-de-dark', await german.locator('.baby-care__capture').screenshot({ animations: 'disabled' }), german);
    await german.locator('.baby-care__capture').getByRole('button', { name: 'Abbrechen' }).click();
    await german.goto('/settings/modules/ext/baby-care');
    const germanSettings = german.locator('.baby-care-settings'); await expect(germanSettings).toContainText(secondName);
    await attachShot('child-settings-390-de-dark', await germanSettings.screenshot({ animations: 'disabled' }), german);
  } finally { await germanContext.close(); }
  const deactivated = await admin.delete('/api/v1/auth/users/' + second.id, { headers: { 'x-csrf-token': adminCsrf } });
  expect(deactivated.status()).toBe(200);
  expect((await deactivated.json()).outcome).toBe('deactivated');
  await page.reload(); await selector.selectOption(String(secondId));
  await expect(active(page, 'Overview', 'second child timer')).toBeVisible();
  await expect(page.locator('.baby-care__actions').getByRole('button', { name: 'Bottle', exact: true })).toBeDisabled();
  await page.setViewportSize({ width: 390, height: 900 });
  await attachShot('child-inactive-390-en-light', await page.screenshot({ animations: 'disabled' }), page);
  await page.goto('/settings/modules/ext/baby-care');
  const settings = page.locator('.baby-care-settings'); await expect(settings).toBeVisible();
  await expect(settings).toContainText(secondName);
  const deleteLabel = `Remove all child data: ${secondName} (Inactive or removed)`;
  const deleteButton = settings.getByRole('button', { name: deleteLabel, exact: true });
  const deleteBox = await deleteButton.boundingBox(); expect(deleteBox.width).toBeGreaterThanOrEqual(44); expect(deleteBox.height).toBeGreaterThanOrEqual(44);
  await expect(deleteButton).toHaveAttribute('title', deleteLabel);
  await attachShot('child-settings-multiple-inactive-390-en-light', await settings.screenshot({ animations: 'disabled' }), page);
  // A member with no Yuvomi-side shared traces is deleted, not deactivated.
  const untraced = await admin.post('/api/v1/auth/users', { headers: { 'x-csrf-token': adminCsrf }, data: { username: 'test-child-deleted', display_name: 'Synthetic member', password, family_role: 'child' } });
  expect(untraced.status()).toBe(201);
  const untracedBody = await untraced.json(), untracedId = untracedBody.user?.id ?? untracedBody.data?.id ?? untracedBody.id;
  const deletedMember = (await (await admin.get(prefix + '/members')).json()).members.find(person => person.id === untracedId);
  expect(deletedMember).toBeTruthy();
  const linked = await admin.post(prefix + '/children', { headers: { 'x-baby-care-csrf': token }, data: { yuvomiUserId: deletedMember.id } });
  expect(linked.status()).toBe(201); const deletedChildId = (await linked.json()).child.id;
  const recorded = await admin.post(prefix + '/events', { headers: { 'x-baby-care-csrf': token }, data: { id: '00000000-0000-4000-8000-000000000905', childId: deletedChildId, type: 'bottle', startedAt: '2020-03-28T07:00:00Z', endedAt: null, details: { ml: 35 }, notes: 'deleted member synthetic' } });
  expect(recorded.status()).toBe(201);
  await page.goto('/m/baby-care'); await page.setViewportSize({ width: 320, height: 900 });
  const duplicateOptions = page.getByLabel('Select child').locator('option').filter({ hasText: 'Synthetic member' });
  await expect(duplicateOptions).toHaveCount(2);
  expect(new Set(await duplicateOptions.allTextContents()).size).toBe(2);
  await attachShot('child-duplicate-names-320-en-light', await page.screenshot({ animations: 'disabled' }), page);
  const removed = await admin.delete('/api/v1/auth/users/' + deletedMember.id, { headers: { 'x-csrf-token': adminCsrf } });
  expect(removed.status()).toBe(200); expect((await removed.json()).outcome).toBe('deleted');
  const removedProfile = (await (await admin.get(prefix + '/children')).json()).children.find(item => item.id === deletedChildId);
  expect(removedProfile.member).toBeNull(); expect(removedProfile.historicalName).toBeNull();
  const saved = await admin.get(`${prefix}/events/latest?childId=${deletedChildId}`);
  expect(saved.status()).toBe(200); expect((await saved.json()).events[0].notes).toBe('deleted member synthetic');
  expect((await admin.post(prefix + '/events', { headers: { 'x-baby-care-csrf': token }, data: { id: '00000000-0000-4000-8000-000000000906', childId: deletedChildId, type: 'bottle', startedAt: '2020-03-28T08:00:00Z', endedAt: null, details: { ml: 1 }, notes: '' } })).status()).toBe(409);
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto('/settings/modules/ext/baby-care'); await expect(settings).toContainText(`#${deletedChildId}`);
  await attachShot('child-settings-removed-390-en-light', await settings.screenshot({ animations: 'disabled' }), page);
  for (const id of [currentChildId, secondId, deletedChildId]) expect((await admin.delete(prefix + '/children', { headers: { 'x-baby-care-csrf': token }, data: { childId: id } })).status()).toBe(200);
  await page.goto('/m/baby-care');
  await expect(page.getByText('No child is linked yet.', { exact: false })).toBeVisible();
  await expect(page.locator('.baby-care__capture-zone')).toBeHidden();
  await attachShot('child-empty-390-en-light', await page.screenshot({ animations: 'disabled' }), page);
  const one = await admin.post(prefix + '/children', { headers: { 'x-baby-care-csrf': token }, data: { yuvomiUserId: memberId } });
  expect(one.status()).toBe(201);
  const onlyChildId = (await one.json()).child.id;
  await page.reload(); await expect(page.getByRole('tab', { name: 'Overview', exact: true })).toBeVisible();
  await expect(page.getByLabel('Select child')).toBeHidden();
  await expect(page.getByLabel('Select child')).toHaveValue(String(onlyChildId));
  await attachShot('child-single-390-en-light', await page.screenshot({ animations: 'disabled' }), page);
  const contact = await browser.newPage({ viewport: { width: 1200, height: 900 } });
  try {
    const html = captures.map(item => `<figure><img alt="" src="data:image/png;base64,${item.data}"><figcaption>${item.name}</figcaption></figure>`).join('');
    await contact.setContent(`<style>body{font:14px sans-serif}main{display:grid;grid-template-columns:repeat(4,1fr);gap:8px}figure{margin:0}img{width:100%;height:220px;object-fit:contain;object-position:top}figcaption{overflow-wrap:anywhere}</style><main>${html}</main>`);
    await testInfo.attach('child-contact-sheet', { body: await contact.screenshot({ fullPage: true, animations: 'disabled' }), contentType: 'image/png' });
  } finally { await contact.close(); }
  await testInfo.attach('child-screenshot-manifest', { body: JSON.stringify({ candidate: process.env.BABY_CARE_VISUAL_CANDIDATE ?? null, referenceTime: new Date(referenceTime).toISOString(), sleepStart, mealStart, timeBasis: 'Host clock and running Playwright browser clocks; synthetic events relative to referenceTime.', captures: captures.map(({ data, ...item }) => item), note: 'Synthetic data only; owner review pending.' }, null, 2), contentType: 'application/json' });
});

test('quantity suggestion selection tracks edited values and resize', async ({ page }) => {
  const {token} = await (await admin.get(prefix + '/csrf')).json();
  const startedAt = new Date(Date.now() - 1000).toISOString();
  const headers = { 'x-baby-care-csrf':token };
  for (const [index,type,details] of [
    [1,'bottle',{ml:120}], [2,'bottle',{ml:90}], [3,'bottle',{ml:0}], [4,'bottle',{ml:180}],
    [5,'complementary_food',{food:'Synthetic quantity meal',grams:30}], [6,'complementary_food',{food:'Synthetic quantity meal',grams:60}], [7,'complementary_food',{food:'Synthetic quantity meal',grams:0}], [8,'complementary_food',{food:'Synthetic quantity meal',grams:80}],
  ]) {
    const response=await admin.post(prefix+'/events',{headers,data:{id:`00000000-0000-4000-8000-${String(700+index).padStart(12,'0')}`,childId:currentChildId,type,startedAt,endedAt:null,details,notes:`synthetic quantity ${index}`}});
    expect(response.status()).toBe(201);
  }
  await useSession(page,admin,'en','light',null,false,Date.now());
  const history=await tab(page,historyTabName);
  for (const [note,field,expected] of [['synthetic quantity 1','Consumed volume (ml)','120'],['synthetic quantity 5','Amount eaten (g, optional)','30']]) {
    const card=history.locator('article').filter({hasText:note}); await expect(card).toHaveCount(1);
    await eventAction(card,'Edit');
    const dialog=page.locator('.baby-care__capture'), input=dialog.getByLabel(field), group=input.locator('..').locator('..').locator('.baby-care__suggestions');
    await expect(input).toHaveValue(expected);
    const selected=group.getByRole('button',{name:expected,exact:true}); await expect(selected).toBeVisible(); await expect(selected).toHaveAttribute('aria-pressed','true');
    const other=group.locator('button:visible').filter({hasNotText:new RegExp(`^${expected}$`)}).first();
    await expect(other).toHaveAttribute('aria-pressed','false');
    const style=async node=>node.evaluate(el=>({border:getComputedStyle(el).borderColor,background:getComputedStyle(el).backgroundColor}));
    expect(await style(selected)).not.toEqual(await style(other));
    const value=(await other.textContent()).trim(); await input.fill(value); await expect(other).toHaveAttribute('aria-pressed','true'); await expect(selected).toHaveAttribute('aria-pressed','false');
    await input.fill('7'); await expect(group.locator('[aria-pressed="true"]')).toHaveCount(0);
    await input.fill(''); await expect(group.locator('[aria-pressed="true"]')).toHaveCount(0);
    await input.fill('0'); await expect(group.getByRole('button',{name:'0',exact:true})).toHaveAttribute('aria-pressed','true');
    const refreshed=page.waitForResponse(response=>response.url().includes('/suggestions?') && response.status()===200);
    await page.clock.fastForward(30000); await refreshed; await expect(input).toHaveValue('0'); await expect(group.getByRole('button',{name:'0',exact:true})).toHaveAttribute('aria-pressed','true');
    await page.setViewportSize({width:320,height:900}); await expect(input).toHaveValue('0');
    await page.setViewportSize({width:1280,height:900}); await expect(input).toHaveValue('0');
    page.once('dialog',prompt=>prompt.accept()); await dialog.getByRole('button',{name:'Cancel',exact:true}).click();
    await eventAction(card,'Edit'); await expect(input).toHaveValue(expected); await expect(selected).toHaveAttribute('aria-pressed','true');
    await dialog.getByRole('button',{name:'Cancel',exact:true}).click();
  }
});
