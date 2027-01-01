// Read-only rendering diagnosis against the existing isolated manual preview.
import { chromium } from 'playwright';
import { expect } from '@playwright/test';
import { createHash } from 'node:crypto';
import { readFile, readdir, realpath, mkdir } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { contrastRatio, opaqueSrgb, relativeLuminance } from './color-contrast.js';

const origin = 'http://127.0.0.1:13002';
const paths = [];
for (const pid of await readdir('/proc')) {
  if (!/^\d+$/.test(pid)) continue;
  try {
    const args = (await readFile(`/proc/${pid}/cmdline`)).toString().split('\0');
    if (!/(^|\/)node$/.test(args[0]) || args[1] !== 'sidecar/src/server.js') continue;
    const vars = (await readFile(`/proc/${pid}/environ`)).toString().split('\0');
    const path = vars.find(value => value.startsWith('DATA_PATH='))?.slice(10);
    if (path && /^\/tmp\/baby-care-qualification\.[A-Za-z0-9]{8}\/data\/baby-care\.sqlite$/.test(path) && await realpath(path) === path) paths.push(path);
  } catch (error) { if (!['ENOENT', 'EACCES', 'EPERM', 'ESRCH'].includes(error.code)) throw error; }
}
assert.equal(paths.length, 1, 'Expected one isolated preview sidecar; no other endpoint is contacted');
const hash = data => createHash('sha256').update(data).digest('hex');
const expected = Object.fromEntries(await Promise.all(['index.js', 'style.css', 'summary.js', 'time.js'].map(async name => [name, hash(await readFile(`modules/baby-care/${name}`))])));
const browser = await chromium.launch({ headless: true, chromiumSandbox: true });
const context = await browser.newContext({ baseURL: origin, viewport: { width: 1280, height: 900 }, locale: 'de-DE', timezoneId: 'Europe/Berlin', hasTouch: true });
const page = await context.newPage();
const consoleErrors = [], responses = [], assetTasks = [], checks = [];
page.on('pageerror', error => consoleErrors.push(error.message));
page.on('console', message => { if (message.type() === 'error') consoleErrors.push(message.text()); });
page.on('response', response => {
  const match = new URL(response.url()).pathname.match(/^\/api\/v1\/modules\/assets\/baby-care\/(index\.js|style\.css|summary\.js|time\.js)$/);
  if (match) assetTasks.push((async () => {
    try { const body = await response.body(); responses.push({ name: match[1], status: response.status(), sha256: hash(body), cacheControl: response.headers()['cache-control'] ?? null, fromServiceWorker: response.fromServiceWorker() }); }
    catch (error) { responses.push({ name: match[1], status: response.status(), error: error.message }); }
  })());
});
await page.addInitScript(() => {
  if (!localStorage.getItem('yuvomi-locale')) localStorage.setItem('yuvomi-locale', 'de');
  if (!localStorage.getItem('yuvomi-theme')) localStorage.setItem('yuvomi-theme', 'dark');
  window.__babyCareCsp = [];
  document.addEventListener('securitypolicyviolation', event => window.__babyCareCsp.push({ directive: event.violatedDirective, blocked: event.blockedURI }));
});
try {
  const login = await context.request.post('/api/v1/auth/login', { data: { username: 'test-admin', password: 'Synthetic-MVP-only-729!' } });
  assert.equal(login.status(), 200, 'Synthetic login failed');
  const outputDir = 'browser-tests/.cache/ux-0002/diagnostics'; await mkdir(outputDir, { recursive: true });
  for (const [locale, theme, width] of [['de', 'dark', 390], ['en', 'light', 1280]]) {
    await page.setViewportSize({ width, height: 900 });
    if (page.url() !== 'about:blank') await page.evaluate(([language, theme]) => { localStorage.setItem('yuvomi-locale', language); localStorage.setItem('yuvomi-theme', theme); }, [locale, theme]);
    await page.goto('/m/baby-care');
    const names = locale === 'de' ? { tab: 'Statistik', week: 'Woche', previous: 'Vorheriger Zeitraum', categories: ['Ernährung', 'Schlaf', 'Windeln'], history: 'Tagesverlauf', filter: 'Kategorie', edit: 'Bearbeiten:', remove: 'Löschen:' } : { tab: 'Statistics', week: 'Week', previous: 'Previous period', categories: ['Nutrition', 'Sleep', 'Diapers'], history: 'Day history', filter: 'Category', edit: 'Edit:', remove: 'Delete:' };
    await page.getByRole('tab', { name: names.tab, exact: true }).click();
    const panel = page.getByRole('tabpanel', { name: names.tab, exact: true });
    await panel.getByRole('button', { name: names.week, exact: true }).click();
    await panel.getByRole('button', { name: names.previous, exact: true }).click();
    await expect(panel.locator('.baby-care__period-label')).not.toBeEmpty();
    await expect(panel.locator('.baby-care__period-picker input')).toBeHidden();
    for (const [categoryIndex, category] of names.categories.entries()) {
      await panel.getByRole('button', { name: category, exact: true }).click();
      const region = panel.locator('.baby-care__section:visible').filter({ has: page.getByRole('heading', { name: category, exact: true }) });
      const charts = region.locator('.baby-care__line-chart');
      await expect(charts).toHaveCount(categoryIndex === 0 ? 2 : 1);
      const chartData = await charts.evaluateAll(nodes => nodes.map(node => {
        const box = node.getBoundingClientRect(), svg = node.querySelector('svg'), svgBox = svg?.getBoundingClientRect(), style = getComputedStyle(node);
        return { width: box.width, height: box.height, display: style.display, visibility: style.visibility, svgNamespace: svg?.namespaceURI, svgWidth: svgBox?.width, svgHeight: svgBox?.height, lines: [...node.querySelectorAll('.baby-care__line-color')].map(line => ({ stroke: getComputedStyle(line).stroke, width: getComputedStyle(line).strokeWidth })), points: [...node.parentElement.querySelectorAll('.baby-care__line-point')].map(point => ({ label: point.getAttribute('aria-label'), width: point.getBoundingClientRect().width, height: point.getBoundingClientRect().height, display: getComputedStyle(point).display })) };
      }));
      checks.push({ locale, theme, width, category, charts: chartData });
      for (const chart of chartData) {
        assert.ok(chart.width > 0 && chart.height > 0 && chart.svgWidth > 0 && chart.svgHeight > 0, `${category}: missing visible canvas`);
        assert.equal(chart.svgNamespace, 'http://www.w3.org/2000/svg');
        assert.ok(chart.lines.length && chart.lines.every(line => line.stroke !== 'none' && parseFloat(line.width) > 0), `${category}: missing visible lines`);
        assert.ok(chart.points.length && chart.points.every(point => point.width > 0 && point.height > 0 && point.label), `${category}: missing accessible points`);
      }
      if (categoryIndex === 0) {
        assert.equal(chartData[0].points.length, 7, 'Bottle data must cover all seven days');
        assert.equal(chartData[1].points.length, 6, 'The day with an unknown food amount must be a gap');
        assert.equal(chartData[1].lines.length, 4, 'Lines must not cross the unknown food day');
      }
      if (categoryIndex === 1) {
        const axisNumber = region.locator('.baby-care__week-comparison .baby-care__axis-number').first();
        await expect(axisNumber).toBeVisible();
        const geometry = await axisNumber.evaluate(node => {
          const box = node.getBoundingClientRect(), axis = node.closest('.baby-care__chart-scale').getBoundingClientRect();
          const range = document.createRange(); range.selectNodeContents(node);
          return { left: box.left, right: box.right, axisLeft: axis.left, axisRight: axis.right, lines: range.getClientRects().length };
        });
        checks.push({ locale, theme, width, axisNumber: geometry });
        assert.ok(geometry.lines === 1 && geometry.left >= geometry.axisLeft - 1 && geometry.right <= geometry.axisRight + 1, 'Sleep axis number wraps or overflows');
      }
      for (const chart of await charts.all()) {
        await expect(chart.locator('.baby-care__line-axis')).toHaveCount(2);
        const readout = chart.locator('.baby-care__chart-tooltip');
        const traceInteraction = locale === 'de' && theme === 'dark' && width === 390 && categoryIndex === 1;
        if (traceInteraction) await chart.evaluate(node => {
          node.__uxEvents = [];
          for (const type of ['focus', 'mouseenter', 'pointermove', 'pointerdown', 'pointerup', 'click']) node.parentElement.addEventListener(type, event => {
            const target = event.target.closest?.('.baby-care__line-point');
            if (target) node.__uxEvents.push({ type, label: target.getAttribute('aria-label'), x: Number.isFinite(event.clientX) ? event.clientX : null, y: Number.isFinite(event.clientY) ? event.clientY : null, movementX: Number.isFinite(event.movementX) ? event.movementX : null, movementY: Number.isFinite(event.movementY) ? event.movementY : null, pointer: event.pointerType ?? null, detail: event.detail, trusted: event.isTrusted });
          }, true);
          node.parentElement.addEventListener('scroll', () => node.__uxEvents.push({ type: 'scroll', left: node.parentElement.scrollLeft }), { passive: true });
        });
        const record = async stage => {
          if (!traceInteraction) return;
          const sample = await chart.evaluate((node, stage) => {
            const graph = node.parentElement, rect = item => { const r = item.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height }; };
            const points = [...node.parentElement.querySelectorAll('.baby-care__line-point')];
            return { stage, graph: { ...rect(graph), scrollLeft: graph.scrollLeft, scrollWidth: graph.scrollWidth, clientWidth: graph.clientWidth }, chart: rect(node), active: document.activeElement?.getAttribute('aria-label') ?? null, readout: node.closest('.baby-care__week-comparison')?.querySelector('.baby-care__chart-tooltip')?.textContent ?? null,
              points: points.map(point => { const box = rect(point), hit = document.elementFromPoint((box.left + box.right) / 2, (box.top + box.bottom) / 2); return { label: point.getAttribute('aria-label'), ...box, centerHit: hit?.closest?.('.baby-care__line-point')?.getAttribute('aria-label') ?? hit?.tagName ?? null }; }), events: node.__uxEvents.slice(-30) };
          }, stage);
          checks.push({ interaction: sample });
        };
        for (const [index, point] of (await chart.locator('..').locator('.baby-care__line-point').all()).entries()) {
          const label = await point.getAttribute('aria-label');
          assert.equal(await point.evaluate(node => node.tabIndex), 0, 'Chart point must be keyboard reachable');
          const size = await point.boundingBox(); assert.ok(size.width >= 44 && size.height >= 44, 'Chart target is smaller than 44 × 44 CSS pixels');
          if (index === 0) await record('before focus');
          await point.focus(); await expect(point).toBeFocused();
          if (index === 0) await record('after focus');
          await page.keyboard.press('Enter'); if (index === 0) await record('after Enter');
          await expect(readout, `${category}: keyboard Enter must select ${label}`).toHaveText(label);
          const box = await chart.boundingBox(), day = Number(await point.getAttribute('data-day-index'));
          await page.mouse.move(box.x + box.width * (50 + 100 * day) / 700, box.y + box.height / 2); if (index === 0) await record('after hover');
          await expect(readout, `${category}: hover must select ${label}`).toHaveText(label);
          await page.touchscreen.tap(box.x + box.width * (50 + 100 * day) / 700, box.y + box.height / 2); if (index === 0) await record('after tap');
          await expect(readout, `${category}: tap must select ${label}`).toHaveText(label);
        }
        const graph = chart.locator('..');
        await expect(graph.locator('.baby-care__line-labels > .baby-care__weekday')).toHaveCount(7);
        const positions = await graph.locator('.baby-care__line-labels > .baby-care__weekday').evaluateAll(nodes => nodes.map(node => ({ left: node.getBoundingClientRect().left, right: node.getBoundingClientRect().right })));
        assert.ok(positions.every((box, index) => box.right > box.left && (!index || box.left >= positions[index - 1].right - 1)), 'Overlapping weekday labels');
      }
      if (categoryIndex === 0) {
        const ring = region.locator('.baby-care__side-ring'); await expect(ring).toBeVisible();
        const ringData = await ring.evaluate(node => ({ width: node.getBoundingClientRect().width, height: node.getBoundingClientRect().height, background: getComputedStyle(node).backgroundImage }));
        checks.push({ locale, theme, width, ring: ringData }); assert.ok(ringData.width > 0 && ringData.height > 0 && ringData.background.includes('conic-gradient'), 'Missing rendered side distribution');
      }
      await page.screenshot({ path: `${outputDir}/${locale}-${theme}-${width}-${categoryIndex}.png`, fullPage: true });
    }
    const next = panel.getByRole('button', { name: locale === 'de' ? 'Nächster Zeitraum' : 'Next period', exact: true });
    await next.click(); await expect(next).toBeDisabled();
    const remaining = await page.evaluate(() => 7 - (new Date().getDay() || 7));
    const weekdayLabels = panel.locator('.baby-care__section:visible .baby-care__line-labels > .baby-care__weekday');
    await expect(weekdayLabels.filter({ hasText: '*' })).toHaveCount(remaining);
    await expect(panel.locator('.baby-care__section:visible .baby-care__line-point')).toHaveCount(0);
    await page.getByRole('tab', { name: names.history, exact: true }).click();
    const history = page.getByRole('tabpanel', { name: names.history, exact: true });
    const yesterday = await page.evaluate(() => { const date = new Date(); date.setDate(date.getDate() - 7); const pad = n => String(n).padStart(2, '0'); return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`; });
    await history.locator('input[type=date]').fill(yesterday);
    await history.getByLabel(names.filter).selectOption('bottle');
    const readIcons = () => history.locator('article').evaluateAll((cards, labels) => cards.map(card => [...card.querySelectorAll('button')].filter(button => [labels.edit, labels.remove].some(label => button.getAttribute('aria-label')?.startsWith(label))).map(button => ({ svg: !!button.querySelector('svg'), visible: !!button.getBoundingClientRect().width }))), names);
    await expect.poll(async () => { const cards = await readIcons(); return cards.length > 0 && cards.every(card => card.length === 2 && card.every(icon => icon.svg && icon.visible)); }, { timeout: 5000 }).toBe(true);
    const icons = await readIcons();
    assert.ok(icons.length && icons.every(card => card.length === 2 && card.every(icon => icon.svg && icon.visible)), 'Event icons missing immediately after filtering');
    checks.push({ locale, theme, width, filteredCards: icons.length });
    await page.locator('.baby-care__actions').getByRole('button', { name: names.categories[1], exact: true }).click();
    const dialog = page.locator('.baby-care__capture');
    const start = dialog.getByRole('button', { name: locale === 'de' ? 'Starten' : 'Start', exact: true });
    await expect(start).toBeVisible();
    const normal = await start.evaluate(node => ({ background: getComputedStyle(node).backgroundColor, color: getComputedStyle(node).color }));
    await start.hover();
    await start.evaluate(async node => {
      const transitions = node.getAnimations().filter(animation => animation instanceof CSSTransition && animation.transitionProperty === 'background-color');
      await Promise.all(transitions.map(animation => animation.finished.catch(() => {})));
    });
    const hovered = await start.evaluate(node => ({ background: getComputedStyle(node).backgroundColor, color: getComputedStyle(node).color }));
    const primary = { normal, hovered }; checks.push({ locale, theme, width, primary });
    const normalRgb = opaqueSrgb(normal.background), hoverRgb = opaqueSrgb(hovered.background);
    assert.ok(normalRgb.some((value, index) => Math.abs(value - hoverRgb[index]) > 1 / 255), 'Primary hover must be distinguishable');
    primary.normal.luminance = relativeLuminance(normal.background);
    primary.hovered.luminance = relativeLuminance(hovered.background);
    assert.ok(primary.hovered.luminance < primary.normal.luminance, 'Primary hover must be darker');
    primary.normal.contrast = contrastRatio(normal.color, normal.background);
    primary.hovered.contrast = contrastRatio(hovered.color, hovered.background);
    assert.ok(primary.normal.contrast >= 4.5, 'Primary button text contrast below 4.5:1');
    assert.ok(primary.hovered.contrast >= 4.5, 'Primary button hover text contrast below 4.5:1');
    await dialog.getByRole('button', { name: locale === 'de' ? 'Abbrechen' : 'Cancel', exact: true }).click();
    assert.deepEqual(await page.evaluate(() => window.__babyCareCsp), [], `${locale}: Browser reported CSP violations`);
  }
  await Promise.all(assetTasks);
  for (const [name, sha256] of Object.entries(expected)) {
    const actual = responses.filter(item => item.name === name); assert.ok(actual.length, `No browser asset response: ${name}`);
    assert.ok(actual.some(item => item.status === 200 && item.sha256 === sha256), `No matching asset body: ${name}`);
    assert.ok(actual.every(item => item.status === 304 || item.status === 200 && item.sha256 === sha256), `Asset does not match local candidate: ${name}`);
  }
  const csp = await page.evaluate(() => window.__babyCareCsp);
  assert.deepEqual(csp, [], 'Browser reported CSP violations'); assert.deepEqual(consoleErrors, [], 'Browser reported errors');
  console.log(JSON.stringify({ result: 'PASS', expected, responses, checks, csp, consoleErrors }, null, 2));
} catch (error) {
  await Promise.allSettled(assetTasks);
  await mkdir('browser-tests/.cache/ux-0002/diagnostics', { recursive: true });
  await page.screenshot({ path: 'browser-tests/.cache/ux-0002/diagnostics/failure.png', fullPage: true }).catch(() => {});
  const csp = await page.evaluate(() => window.__babyCareCsp ?? []).catch(() => []);
  const dom = await page.evaluate(() => ({
    stylesheets: [...document.querySelectorAll('link[rel="stylesheet"]')].map(node => new URL(node.href).pathname),
    extensionStyles: [...document.querySelectorAll('style[data-page-style]')].map(node => node.getAttribute('data-page-style')),
    charts: [...document.querySelectorAll('.baby-care__line-chart')].map(node => ({ width: node.getBoundingClientRect().width, height: node.getBoundingClientRect().height, display: getComputedStyle(node).display, svg: !!node.querySelector('svg'), points: node.parentElement.querySelectorAll('.baby-care__line-point').length })),
    rings: [...document.querySelectorAll('.baby-care__side-ring')].map(node => ({ width: node.getBoundingClientRect().width, height: node.getBoundingClientRect().height, background: getComputedStyle(node).backgroundImage })),
  })).catch(() => null);
  console.error(JSON.stringify({ result: error.code === 'unmeasurable_color' ? 'INCONCLUSIVE' : 'FAIL', error: error.message, expected, responses, checks, dom, csp, consoleErrors }, null, 2));
  process.exitCode = 1;
} finally { await context.close(); await browser.close(); }
