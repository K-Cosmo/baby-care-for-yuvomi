import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { createApp } from '../src/server.js';

// A small DOM fixture exercises the module's actual event handlers without a browser dependency.
class NodeFixture {
  constructor(tag = '#text', text = '') { this.tag = tag; this.children = []; this.attributes = {}; this.listeners = {}; this.dataset = {}; this.hidden = false; this.value = ''; this.nodeValue = text; }
  set textContent(value) { this.children = value == null || value === '' ? [] : [new NodeFixture('#text', String(value))]; }
  get textContent() { return this.tag === '#text' ? this.nodeValue : this.children.map(node => node.textContent).join(''); }
  get firstChild() { return this.children[0]; }
  append(...nodes) { for (const node of nodes) { node.parent = this; this.children.push(node); if (this.tag === 'select' && this.children.length === 1) this.value = node.value; } }
  replaceChildren(...nodes) { this.children = []; this.append(...nodes); }
  setAttribute(name, value) { this.attributes[name] = String(value); }
  getAttribute(name) { return this.attributes[name]; }
  addEventListener(name, callback) { (this.listeners[name] ??= []).push(callback); }
  async fire(name, event = {}) { for (const callback of this.listeners[name] ?? []) await callback({ preventDefault() {}, stopPropagation() {}, ...event }); }
  click() { void this.fire('click'); }
  dispatchEvent(event) { void this.fire(event.type, event); return true; }
  focus() { globalThis.document.activeElement = this; } scrollIntoView() {} reset() {} showModal() { this.open = true; } close() { this.open = false; }
  contains(node) { return all(this).includes(node); }
  hasChildNodes() { return this.children.length > 0; }
  closest(selector) { let node = this; while (node) { if (selector === '[data-event-id]' && node.dataset.eventId) return node; node = node.parent; } return null; }
  querySelectorAll(selector) { return all(this).filter(node => selector === 'button' ? node.tag === 'button' : selector === '[data-started-at]' ? node.dataset.startedAt : selector === '[data-write-action]' && Object.hasOwn(node.dataset, 'writeAction')); }
}
function all(node) { return [node, ...node.children.flatMap(all)]; }

test('weekly line charts retain exact values and distinguish missing and zero days', async () => {
  const originalDocument = globalThis.document, originalWindow = globalThis.window, originalFetch = globalThis.fetch;
  const controller = new AbortController();
  const sourceUrl = new URL('../../modules/baby-care/index.js', import.meta.url);
  let source = await readFile(sourceUrl, 'utf8');
  source = source.replace("import { getFormatLocale, getLocale, t } from '/i18n.js';", "const getFormatLocale = () => 'de-DE'; const getLocale = () => 'en'; const t = key => key.split('.').at(-1);")
    .replace("'./time.js'", JSON.stringify(new URL('./time.js', sourceUrl).href))
    .replace("'./summary.js'", JSON.stringify(new URL('./summary.js', sourceUrl).href));
  globalThis.document = { createElement: tag => new NodeFixture(tag), createElementNS: (_, tag) => new NodeFixture(tag), createTextNode: text => new NodeFixture('#text', text), addEventListener() {} };
  globalThis.window = { addEventListener() {}, removeEventListener() {}, confirm: () => true, location: { href: 'https://test.example/baby', pathname: '/baby' } };
  globalThis.fetch = async path => {
    if (path.endsWith('/csrf')) return Response.json({ userId: 1, token: 'test', access: 'write', admin: true });
    if (path.endsWith('/children')) return Response.json({ children: [{ id: 1, yuvomiUserId: 101, member: { id: 101, displayName: 'Synthetic child' } }] });
    if (path.includes('/statistics?')) {
      const bounds = new URL(path, 'https://test.example').searchParams.getAll('boundary');
      return Response.json({ asOf: new Date(Date.parse(bounds.at(-1)) - 1).toISOString(), activeSleep: false, latestMealAt: new Date(Date.parse(bounds.at(-1)) - 1 - 75 * 60000).toISOString(), latestDiaperAt: null, lastSleepEndAt: null,
        exactAmounts: { bottleMl: String((bounds.length - 1) * bounds.length * 5), foodGrams: bounds.length === 8 ? '0.0007' : '0.0001', days: bounds.slice(1).map((_, i) => ({ bottleMl: String((i + 1) * 10), foodGrams: '0.0001' })) },
        days: bounds.slice(1).map((to, i) => ({ from: bounds[i], to, breastfeeding: { count: 4, sides: { left: 1, right: 1, both: 1, unknown: 1 }, unknownDuration: 0, completedMs: 0, ongoingMs: 0 }, bottle: { count: 1, ml: (i + 1) * 10 }, complementaryFood: { count: 1, grams: 0.0001, unknownAmount: 0 }, diapers: { total: i + 2, wet: i + 1, stool: 0, both: 1 }, sleep: { completedCount: 1, completedMs: (i === 6 ? 275 : i) * 60000, ongoingMs: 0, timeline: { complete: true, segments: [] } } })) });
    }
    return Response.json({ events: [], next: null, sleepNeighbors: [] });
  };
  try {
    const { render } = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));
    const root = new NodeFixture('root'); await render(root, { signal: controller.signal });
    const find = predicate => all(root).find(predicate);
    const panel = view => find(node => node.id === `baby-panel-${view}`);
    await new Promise(resolve => setImmediate(resolve));
    assert.match(panel('overview').textContent, /1 hr 15 min/);
    await find(node => node.id === 'baby-tab-statistics').fire('click');
    const nextPeriod = all(panel('statistics')).find(node => node.getAttribute('aria-label') === 'nextPeriod');
    assert.equal(nextPeriod.disabled, true, 'the current period has no future navigation');
    const statisticsDate = all(panel('statistics')).find(node => node.type === 'date');
    statisticsDate.value = '2020-03-28'; await statisticsDate.fire('change');
    await all(panel('statistics')).find(node => node.tag === 'button' && node.textContent === 'week').fire('click');
    await new Promise(resolve => setImmediate(resolve));
    const periodLabel = all(panel('statistics')).find(node => node.className === 'baby-care__period-label');
    const fullRange = all(periodLabel).find(node => node.className === 'baby-care__period-full').textContent;
    const compactRange = all(periodLabel).find(node => node.className === 'baby-care__period-compact').textContent;
    const periodSummary = all(panel('statistics')).find(node => node.tag === 'summary' && node.getAttribute('title') === 'statisticsDate');
    assert.match(fullRange, /2020/); assert.match(compactRange, /2020/); assert.equal(periodSummary.getAttribute('aria-label'), `statisticsDate: ${fullRange}`);
    statisticsDate.value = '2021-01-01'; await statisticsDate.fire('change');
    const crossedYear = all(periodLabel).find(node => node.className === 'baby-care__period-compact').textContent;
    assert.match(crossedYear, /2020/); assert.match(crossedYear, /2021/);
    assert.match(periodSummary.getAttribute('aria-label'), /2020.*2021/);
    statisticsDate.value = '2020-03-28'; await statisticsDate.fire('change');
    await new Promise(resolve => setImmediate(resolve));
    let chart = all(panel('statistics')).find(node => node.className === 'baby-care__week-comparison');
    assert.ok(chart); assert.match(chart.textContent, /70\sml/);
    assert.equal(all(chart).filter(node => node.tag === 'li').length, 7);
    assert.equal(all(chart).find(node => node.tag === 'svg').getAttribute('aria-hidden'), 'true');
    assert.equal(all(chart).filter(node => node.className === 'baby-care__line-point').length, 7);
    assert.equal(all(chart).filter(node => node.tag === 'line' && node.getAttribute('class') === 'baby-care__line-color').length, 6);
    assert.equal(all(chart).filter(node => node.className === 'baby-care__line-marker').length, 7);
    assert.equal(all(chart).filter(node => node.tag === 'line' && node.getAttribute('class') === 'baby-care__line-guide').length, 4);
    const weekdays = all(chart).filter(node => node.className === 'baby-care__weekday');
    assert.deepEqual(weekdays.map(node => all(node).find(child => child.className === 'baby-care__weekday--normal').textContent), ['Mon','Tue','Wed','Thu','Fri','Sat','Sun']);
    assert.deepEqual(weekdays.map(node => all(node).find(child => child.className === 'baby-care__weekday--compact').textContent), ['Mo','Tu','We','Th','Fr','Sa','Su']);
    const [point, nextPoint] = all(chart).filter(node => node.className === 'baby-care__line-point');
    assert.match(point.getAttribute('aria-label'), /Monday.*10\sml/, 'full weekday, date and exact value remain accessible');
    const tooltip = all(chart).find(node => node.className === 'baby-care__chart-tooltip');
    assert.equal(tooltip.hidden, true);
    await point.fire('focus'); assert.match(tooltip.textContent, /10\sml/); assert.equal(tooltip.hidden, false);
    await point.fire('click', { detail: 0 }); assert.match(tooltip.textContent, /10\sml/);
    await nextPoint.fire('focus'); assert.match(tooltip.textContent, /20\sml/);
    const plot = all(chart).find(node => node.className === 'baby-care__line-chart');
    plot.getBoundingClientRect = () => ({ left: 0, width: 700 });
    await plot.fire('pointermove', { clientX: 50, pointerType: 'mouse', movementX: 0, movementY: 0 });
    assert.match(tooltip.textContent, /20\sml/, 'a stationary pointer must not override keyboard selection');
    await plot.fire('click', { clientX: 150, detail: 1 }); assert.match(tooltip.textContent, /20\sml/);
    await plot.fire('pointermove', { clientX: 50, pointerType: 'mouse', movementX: 1 }); assert.match(tooltip.textContent, /10\sml/);
    await plot.fire('pointerleave'); assert.equal(tooltip.hidden, true);
    assert.equal(all(chart).filter(node => node.className === 'baby-care__line-targets').length, 0);
    const ring = all(panel('statistics')).find(node => node.className === 'baby-care__side-counts');
    assert.ok(all(ring).some(node => node.className === 'baby-care__side-ring'));
    assert.equal(all(ring).find(node => node.className === 'baby-care__side-ring').getAttribute('aria-label'), 'sideAssignments: 28');
    assert.match(ring.textContent, /left: 14 · 50%.*right: 14 · 50%.*unknown: 7/);
    const foodChart = all(panel('statistics')).filter(node => node.className === 'baby-care__week-comparison')[1];
    assert.match(foodChart.textContent, /0\.0001\sg/);
    assert.ok(all(foodChart).some(node => node.tag === 'details'), 'exact values use a native disclosure');
    assert.equal(nextPeriod.disabled, false);
    assert.match(all(panel('statistics')).find(node => node.className === 'baby-care__statistics-summary').textContent, /0\.0007\sg/);
    await all(panel('statistics')).find(node => node.tag === 'button' && node.textContent === 'diapers').fire('click');
    await new Promise(resolve => setImmediate(resolve));
    chart = all(panel('statistics')).filter(node => node.className === 'baby-care__week-comparison').at(-1);
    assert.ok(chart); assert.match(chart.textContent, /total: 2.*wet: 1.*stool: 0.*both: 1/);
    assert.equal(all(chart).filter(node => node.className === 'baby-care__line-point').length, 7);
    assert.equal(all(chart).filter(node => node.tag === 'li').length, 7);
    await all(panel('statistics')).find(node => node.tag === 'button' && node.textContent === 'sleep').fire('click');
    await new Promise(resolve => setImmediate(resolve));
    chart = all(panel('statistics')).filter(node => node.className === 'baby-care__week-comparison').find(node => node.textContent.includes('weeklySleep'));
    assert.ok(chart); assert.match(chart.textContent, /4 hr 35 min/);
    assert.equal(all(chart).find(node => node.className === 'baby-care__axis-number').textContent, '6');
    assert.match(all(chart).find(node => node.className === 'baby-care__line-point').getAttribute('aria-label'), /0 min/, 'explicit zero remains an interactive data point');
    assert.equal(all(chart).filter(node => node.tag === 'li').length, 7);
    const now = new Date(), pad = value => String(value).padStart(2, '0');
    statisticsDate.value = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
    await statisticsDate.fire('change'); await new Promise(resolve => setImmediate(resolve));
    assert.equal(nextPeriod.disabled, true);
    const daysAhead = (7 - (now.getDay() || 7));
    const currentChart = all(panel('statistics')).filter(node => node.className === 'baby-care__week-comparison').find(node => node.textContent.includes('weeklySleep'));
    assert.equal(all(currentChart).filter(node => node.tag === 'li' && node.textContent.includes('futureDay')).length, daysAhead);
    assert.equal(all(currentChart).filter(node => node.className === 'baby-care__line-point').length, 7 - daysAhead);
    await all(panel('statistics')).find(node => node.getAttribute('aria-label') === 'previousPeriod').fire('click');
    const thisWeek = all(panel('statistics')).find(node => node.className === 'btn btn--secondary baby-care__period-current');
    assert.equal(thisWeek.disabled, false); await thisWeek.fire('click'); assert.equal(thisWeek.disabled, true);
    assert.equal(nextPeriod.disabled, true);
  } finally { controller.abort(); globalThis.document = originalDocument; globalThis.window = originalWindow; globalThis.fetch = originalFetch; }
});

test('category statistics precede events and duplicate latest entries are suppressed', async () => {
  const originalDocument = globalThis.document, originalWindow = globalThis.window, originalFetch = globalThis.fetch;
  const controller = new AbortController();
  const sourceUrl = new URL('../../modules/baby-care/index.js', import.meta.url);
  let source = await readFile(sourceUrl, 'utf8');
  source = source.replace("import { getFormatLocale, getLocale, t } from '/i18n.js';", "const getFormatLocale = () => 'en'; const getLocale = () => 'en'; const t = key => key.split('.').at(-1);")
    .replace("'./time.js'", JSON.stringify(new URL('./time.js', sourceUrl).href))
    .replace("'./summary.js'", JSON.stringify(new URL('./summary.js', sourceUrl).href));
  globalThis.document = { createElement: tag => new NodeFixture(tag), createElementNS: (_, tag) => new NodeFixture(tag), createTextNode: text => new NodeFixture('#text', text), addEventListener() {} };
  const iconRenders = [];
  globalThis.window = { lucide: { createIcons({ el }) { iconRenders.push(el); } }, addEventListener() {}, removeEventListener() {}, confirm: () => true, location: { href: 'https://test.example/baby', pathname: '/baby' } };
  const today = { id: 'a', revision: 1, type: 'diaper', startedAt: new Date().toISOString(), endedAt: null, details: { kind: 'wet' }, notes: '' };
  const earlier = { id: 'b', revision: 1, type: 'bottle', startedAt: new Date(Date.now() - 172800000).toISOString(), endedAt: null, details: { ml: 50 }, notes: '' };
  globalThis.fetch = async path => {
    if (path.endsWith('/csrf')) return Response.json({ userId: 1, token: 'test', access: 'write', admin: true });
    if (path.endsWith('/children')) return Response.json({ children: [{ id: 1, yuvomiUserId: 101, member: { id: 101, displayName: 'Synthetic child' } }] });
    if (path.includes('/events/latest?')) return Response.json({ events: [today, earlier] });
    if (path.includes('/events?')) return Response.json({ events: [today], next: null, sleepNeighbors: [] });
    return Response.json({ events: [], next: null, sleepNeighbors: [] });
  };
  try {
    const { render } = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));
    const root = new NodeFixture('root'); await render(root, { signal: controller.signal });
    const panel = name => all(root).find(node => node.id === `baby-panel-${name}`);
    const section = (view, title) => panel(view).children.find(node => node.children[0]?.textContent === title);
    assert.equal(section('diapers', 'lastRecorded').hidden, true);
    assert.equal(section('nutrition', 'lastRecorded').hidden, false);
    assert.match(section('nutrition', 'lastRecorded').textContent, /50\sml/);
    const history = section('diapers', 'todayHistory');
    assert.ok(all(history).some(node => node.tag === 'button' && node.getAttribute('aria-label')?.startsWith('edit:')));
    assert.ok(all(history).some(node => node.tag === 'button' && node.getAttribute('aria-label')?.startsWith('delete:')));
    const historyPanel = panel('history'), filter = all(historyPanel).find(node => node.tag === 'select');
    filter.value = 'bottle'; await filter.fire('change');
    const historyList = all(historyPanel).find(node => node.tag === 'div' && node.textContent === 'empty');
    const rendersBefore = iconRenders.filter(target => target === historyList).length;
    filter.value = 'diaper'; await filter.fire('change');
    assert.equal(iconRenders.filter(target => target === historyList).length, rendersBefore + 1, 'filter rendering initializes icons immediately');
    const card = all(historyPanel).find(node => node.tag === 'article');
    await all(root).find(node => node.tag === 'button' && node.textContent === 'retry').fire('click');
    assert.equal(all(historyPanel).find(node => node.tag === 'article'), card, 'unchanged records retain their DOM');
  } finally { controller.abort(); globalThis.document = originalDocument; globalThis.window = originalWindow; globalThis.fetch = originalFetch; }
});

test('overview shows truthful metrics and reveals today in batches without losing entries on refresh', async () => {
  const originalDocument = globalThis.document, originalWindow = globalThis.window, originalFetch = globalThis.fetch;
  const controller = new AbortController(); const sourceUrl = new URL('../../modules/baby-care/index.js', import.meta.url);
  let source = await readFile(sourceUrl, 'utf8');
  source = source.replace("import { getFormatLocale, getLocale, t } from '/i18n.js';", "const getFormatLocale = () => 'en'; const getLocale = () => 'en'; const t = key => key.split('.').at(-1);")
    .replace("'./time.js'", JSON.stringify(new URL('./time.js', sourceUrl).href))
    .replace("'./summary.js'", JSON.stringify(new URL('./summary.js', sourceUrl).href));
  globalThis.document = { createElement: tag => new NodeFixture(tag), createElementNS: (_, tag) => new NodeFixture(tag), createTextNode: text => new NodeFixture('#text', text), addEventListener() {} };
  globalThis.window = { addEventListener() {}, removeEventListener() {}, confirm: () => true, location: { href: 'https://test.example/baby', pathname: '/baby' } };
  const now = Date.now(); let events = Array.from({ length: 105 }, (_, index) => ({ id: `e${String(index).padStart(3, '0')}`, type: 'note', childId: 1, startedAt: new Date(now - index * 1000).toISOString(), endedAt: null, details: {}, notes: `entry ${index}`, revision: 1 }));
  let hasIntervals = false;
  globalThis.fetch = async path => {
    if (path.endsWith('/csrf')) return Response.json({ userId: 1, token: 'test', access: 'write', admin: true });
    if (path.endsWith('/children')) return Response.json({ children: [{ id: 1, yuvomiUserId: 101, member: { id: 101, displayName: 'Synthetic child' } }] });
    if (path.includes('/statistics?')) return Response.json({ asOf: new Date(now).toISOString(), latestMealAt: null, days: [{ from: new Date(now - 3600000).toISOString(), to: new Date(now + 3600000).toISOString(), diapers: { total: hasIntervals ? 2 : 0 }, sleep: { completedMs: hasIntervals ? 1200000 : 0, ongoingMs: 0, timeline: { complete: true, segments: hasIntervals ? [{ kind: 'wake', from: new Date(now - 600000).toISOString(), to: new Date(now - 300000).toISOString() }] : [] } } }] });
    if (path.includes('/events?')) { const u = new URL(path, 'https://test.example'); const start = u.searchParams.has('cursorId') ? events.findIndex(e => e.id === u.searchParams.get('cursorId')) + 1 : 0; const page = events.slice(start, start + 100); return Response.json({ events: page, next: start + 100 < events.length ? { startedAt: page.at(-1).startedAt, id: page.at(-1).id } : null, sleepNeighbors: [] }); }
    return Response.json({ events: [], next: null, sleepNeighbors: [] });
  };
  try {
    const { render } = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));
    const root = new NodeFixture('root'); await render(root, { signal: controller.signal });
    const find = predicate => all(root).find(predicate); const overview = find(node => node.id === 'baby-panel-overview');
    const section = name => overview.children.find(node => node.children[0]?.textContent === name);
    assert.equal(section('current').hidden, true); assert.equal(section('lastRecorded'), undefined);
    assert.match(section('todayOverview').textContent, /lastMealAgo: notRecorded.*diaperTotalToday: notRecorded.*sleepTotalToday: notRecorded.*wakeTotalToday: notRecorded/);
    const today = section('todayEntries'); const count = () => all(today).filter(node => node.tag === 'article').length;
    const more = all(today).find(node => node.tag === 'button' && node.textContent === 'moreToday');
    assert.equal(count(), 10); assert.equal(more.hidden, false);
    await more.fire('click'); assert.equal(count(), 20);
    events.unshift({ ...events[0], id: 'new', notes: 'new entry', startedAt: new Date(now + 1).toISOString() });
    hasIntervals = true; await find(node => node.tag === 'button' && node.textContent === 'retry').fire('click');
    assert.equal(count(), 21); assert.match(today.textContent, /entry 19/);
    assert.match(section('todayOverview').textContent, /diaperTotalToday: 2.*sleepTotalToday: 20 min.*wakeTotalToday: 5 min/);
    for (let i = 0; i < 9; i++) await more.fire('click');
    assert.equal(count(), 106); assert.equal(more.hidden, true);
    const ids = all(today).filter(node => node.tag === 'article').map(node => node.dataset.eventId);
    assert.equal(new Set(ids).size, ids.length);
  } finally { controller.abort(); globalThis.document = originalDocument; globalThis.window = originalWindow; globalThis.fetch = originalFetch; }
});

test('statistics discard responses after a tab change and show errors instead of zeros', async () => {
  const originalDocument = globalThis.document, originalWindow = globalThis.window, originalFetch = globalThis.fetch;
  const controller = new AbortController();
  const sourceUrl = new URL('../../modules/baby-care/index.js', import.meta.url);
  let source = await readFile(sourceUrl, 'utf8');
  source = source.replace("import { getFormatLocale, getLocale, t } from '/i18n.js';", "const getFormatLocale = () => 'en'; const getLocale = () => 'en'; const t = key => key.split('.').at(-1);")
    .replace("'./time.js'", JSON.stringify(new URL('./time.js', sourceUrl).href))
    .replace("'./summary.js'", JSON.stringify(new URL('./summary.js', sourceUrl).href));
  globalThis.document = { createElement: tag => new NodeFixture(tag), createElementNS: (_, tag) => new NodeFixture(tag), createTextNode: text => new NodeFixture('#text', text), addEventListener() {} };
  globalThis.window = { addEventListener() {}, removeEventListener() {}, confirm: () => true, location: { href: 'https://test.example/baby', pathname: '/baby' } };
  let delay = false, release, fail = false;
  globalThis.fetch = async path => {
    if (path.endsWith('/csrf')) return Response.json({ userId: 1, token: 'test', access: 'write', admin: true });
    if (path.endsWith('/children')) return Response.json({ children: [{ id: 1, yuvomiUserId: 101, member: { id: 101, displayName: 'Synthetic child' } }] });
    if (path.includes('/statistics?')) {
      if (fail) return Response.json({ error: 'unavailable' }, { status: 503 });
      const bounds = new URL(path, 'https://test.example').searchParams.getAll('boundary');
      const response = value => Response.json({ asOf: new Date().toISOString(), activeSleep: false, latestMealAt: null, latestDiaperAt: null, lastSleepEndAt: null,
        days: bounds.slice(1).map((to, i) => ({ from: bounds[i], to, breastfeeding: { count: value, sides: { left: 0, right: 0, both: 0, unknown: 0 }, unknownDuration: 0, completedMs: 0, ongoingMs: 0 }, bottle: { count: 0, ml: 0 }, complementaryFood: { count: 0, grams: 0, unknownAmount: 0 }, diapers: { total: 0, wet: 0, stool: 0, both: 0 }, sleep: { completedMs: 0, ongoingMs: 0, timeline: { complete: true, segments: [] } } })) });
      if (delay) return new Promise(resolve => { release = () => resolve(response(999)); });
      return response(2);
    }
    return Response.json({ events: [], next: null, sleepNeighbors: [] });
  };
  try {
    const { render } = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));
    const root = new NodeFixture('root'); await render(root, { signal: controller.signal });
    const find = predicate => all(root).find(predicate);
    const body = find(node => node.className === 'app-page__body baby-care');
    const actionRegion = body.children.find(node => all(node).some(item => item.className === 'baby-care__actions'));
    const navigation = body.children.find(node => node.className === 'baby-care__tabs');
    assert.ok(body.children.indexOf(actionRegion) < body.children.indexOf(navigation));
    assert.equal(navigation.children.length, 6);
    assert.equal(all(actionRegion).find(node => node.className === 'baby-care__actions').children.length, 6);
    assert.doesNotMatch(body.textContent, /childSettings|timeZone/);
    for (const name of ['nutrition', 'sleep', 'diapers']) {
      const panel = find(node => node.id === `baby-panel-${name}`);
      const headings = panel.children.map(node => node.children[0]?.textContent);
      assert.ok(headings.indexOf('today') < headings.indexOf('todayHistory'));
    }
    const overviewHeadings = find(node => node.id === 'baby-panel-overview').children.map(node => node.children[0]?.textContent);
    assert.ok(overviewHeadings.indexOf('todayOverview') < overviewHeadings.indexOf('todayEntries'));
    const output = view => all(find(node => node.id === `baby-panel-${view}`)).find(node => node.className === 'baby-care__statistics');
    delay = true; await find(node => node.id === 'baby-tab-nutrition').fire('click');
    assert.ok(release);
    delay = false; await find(node => node.id === 'baby-tab-diapers').fire('click');
    await new Promise(resolve => setImmediate(resolve));
    assert.match(output('diapers').textContent, /total: notRecorded/);
    release(); await new Promise(resolve => setImmediate(resolve));
    assert.doesNotMatch(output('nutrition').textContent, /999/);
    fail = true; await find(node => node.id === 'baby-tab-nutrition').fire('click');
    await new Promise(resolve => setImmediate(resolve));
    assert.match(output('nutrition').textContent, /unavailable/);
    assert.doesNotMatch(output('nutrition').textContent, /breastfeeding: 0/);
  } finally { controller.abort(); globalThis.document = originalDocument; globalThis.window = originalWindow; globalThis.fetch = originalFetch; }
});

test('dirty-dialog dismissal and capture switches require confirmation; failed and pending saves preserve inputs', async () => {
  const originalDocument = globalThis.document, originalWindow = globalThis.window, originalFetch = globalThis.fetch;
  const controller = new AbortController();
  const sourceUrl = new URL('../../modules/baby-care/index.js', import.meta.url);
  let source = await readFile(sourceUrl, 'utf8');
  source = source.replace("import { getFormatLocale, getLocale, t } from '/i18n.js';", "const getFormatLocale = () => 'en'; const getLocale = () => 'en'; const t = key => key.split('.').at(-1);")
    .replace("'./time.js'", JSON.stringify(new URL('./time.js', sourceUrl).href))
    .replace("'./summary.js'", JSON.stringify(new URL('./summary.js', sourceUrl).href));
  globalThis.document = { createElement: tag => new NodeFixture(tag), createElementNS: (_, tag) => new NodeFixture(tag), createTextNode: text => new NodeFixture('#text', text), addEventListener() {} };
  let confirmCount = 0, allowDiscard = true, unloadHandler = null;
  globalThis.window = { addEventListener(type, handler) { if (type === 'beforeunload') unloadHandler = handler; }, removeEventListener(type, handler) { if (type === 'beforeunload' && unloadHandler === handler) unloadHandler = null; }, confirm: () => { confirmCount++; return allowDiscard; }, location: { href: 'https://test.example/baby', pathname: '/baby' } };
  let posted, hold = false, release, postCount = 0, failWrite = true;
  const entries = Array.from({ length: 105 }, (_, index) => ({ id: `00000000-0000-4000-8000-${String(105 - index).padStart(12, '0')}`, type: 'diaper', childId: 1, startedAt: '2026-03-29T10:00:00.000Z', endedAt: null, details: { kind: 'wet' }, notes: '', revision: 1 }));
  globalThis.fetch = async (path, options = {}) => {
    if (options.method === 'POST') { posted = JSON.parse(options.body); postCount++; if (hold) await new Promise(resolve => { release = resolve; }); return failWrite ? Response.json({ error: 'unavailable' }, { status: 503 }) : Response.json({ event: posted }, { status: 201 }); }
    if (path.endsWith('/csrf')) return Response.json({ userId: 1, token: 'test', access: 'write', admin: true });
    if (path.endsWith('/children')) return Response.json({ children: [{ id: 1, yuvomiUserId: 101, member: { id: 101, displayName: 'Synthetic child' } }] });
    if (path.includes('/events?')) {
      const later = new URL(path, 'https://test.example').searchParams.has('cursorAt');
      return Response.json({ events: later ? entries.slice(100) : entries.slice(0, 100), next: later ? null : { startedAt: entries[99].startedAt, id: entries[99].id }, sleepNeighbors: [] });
    }
    return Response.json({ events: [], next: null, sleepNeighbors: [] });
  };
  try {
    const { render } = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));
    const root = new NodeFixture('root'); await render(root, { signal: controller.signal });
    const find = predicate => all(root).find(predicate);
    const quick = find(node => node.className === 'baby-care__actions');
    assert.match(quick.children[0].className, /btn--secondary/);
    await quick.children[0].fire('click');
    await quick.children[1].fire('click');
    assert.equal(confirmCount, 0, 'unchanged draft switches without a prompt');
    await quick.children[0].fire('click');
    assert.equal(confirmCount, 0);
    const capture = find(node => node.className === 'baby-care__capture');
    const note = all(capture).find(node => node.tag === 'textarea');
    const draftForm = all(capture).find(node => node.tag === 'form');
    assert.equal(unloadHandler, null, 'clean form has no beforeunload listener');
    note.value = 'draft'; await draftForm.fire('input'); assert.equal(typeof unloadHandler, 'function');
    note.value = ''; await draftForm.fire('input'); assert.equal(unloadHandler, null, 'reverted form removes beforeunload listener');
    note.value = 'draft'; await draftForm.fire('input'); assert.equal(typeof unloadHandler, 'function');
    const mode = all(capture).find(node => node.tag === 'select' && node.children.some(option => option.value === 'unknownDuration'));
    const timeFields = all(capture).filter(node => node.type === 'datetime-local');
    assert.ok(timeFields.every(node => node.step === '60'));
    const primary = all(capture).find(node => node.tag === 'button' && node.type === 'submit');
    assert.equal(primary.textContent, 'startTimer');
    mode.value = 'knownEnd'; await mode.fire('change'); assert.equal(timeFields[1].required, true);
    assert.equal(primary.textContent, 'save');
    mode.value = 'unknownDuration'; await mode.fire('change');
    assert.equal(timeFields[1].required, false);
    await find(node => node.id === 'baby-tab-sleep').fire('click');
    assert.equal(capture.hidden, false);
    assert.equal(note.value, 'draft');
    await all(capture).find(node => node.tag === 'form').fire('submit');
    assert.equal(posted.details.durationUnknown, true);
    assert.equal(posted.endedAt, null);
    const firstDraftId = posted.id;
    assert.equal(note.value, 'draft');
    assert.equal(capture.hidden, false);
    assert.match(capture.textContent, /unavailable/);
    allowDiscard = false;
    await quick.children[1].fire('click');
    assert.equal(note.value, 'draft', 'declining a switch preserves the draft');
    await all(capture).find(node => node.tag === 'button' && node.textContent === 'cancel').fire('click');
    await capture.fire('cancel');
    await all(capture).find(node => node.tag === 'button' && node.getAttribute('aria-label') === 'close').fire('click');
    assert.equal(note.value, 'draft'); assert.equal(confirmCount, 4);
    allowDiscard = true;
    await quick.children[1].fire('click');
    assert.equal(unloadHandler, null, 'discard removes beforeunload listener');
    assert.equal(note.value, '');
    assert.match(capture.textContent, /bottle/);
    note.value = 'bottle draft'; await draftForm.fire('input'); assert.equal(typeof unloadHandler, 'function');
    hold = true;
    const form = all(capture).find(node => node.tag === 'form');
    const pending = form.fire('submit');
    for (let i = 0; i < 10 && !release; i++) await new Promise(resolve => setImmediate(resolve));
    assert.ok(release);
    assert.notEqual(posted.id, firstDraftId);
    assert.equal(quick.children[0].disabled, true);
    assert.equal(all(capture).find(node => node.className === 'baby-care__fields').disabled, true);
    await quick.children[0].fire('click');
    await all(capture).find(node => node.tag === 'button' && node.textContent === 'cancel').fire('click');
    await form.fire('submit');
    assert.equal(postCount, 2);
    assert.equal(note.value, 'bottle draft');
    assert.match(capture.textContent, /bottle/);
    release(); await pending;
    assert.equal(note.value, 'bottle draft');
    assert.equal(quick.children[0].disabled, false);
    assert.equal(typeof unloadHandler, 'function', 'failed save retains beforeunload guard');
    assert.equal(all(capture).find(node => node.className === 'baby-care__fields').disabled, false);
    const historyPanel = find(node => node.id === 'baby-panel-history');
    const more = all(historyPanel).find(node => node.tag === 'button' && node.textContent === 'more');
    await more.fire('click');
    assert.equal(all(historyPanel).filter(node => node.tag === 'article').length, 105);
    await all(root).find(node => node.tag === 'button' && node.textContent === 'retry').fire('click');
    assert.equal(all(historyPanel).filter(node => node.tag === 'article').length, 105);
    assert.equal(note.value, 'bottle draft');
    hold = false; failWrite = false;
    await form.fire('submit');
    assert.equal(capture.hidden, true, 'retry after a failed save succeeds');
    assert.equal(unloadHandler, null, 'successful save removes beforeunload listener');
    await quick.children[4].fire('click');
    timeFields[0].value = '2000-01-01T10:00'; timeFields[1].value = '2099-01-01T11:00';
    const savedCount = postCount;
    await form.fire('submit');
    assert.match(capture.textContent, /futureTime/); assert.equal(postCount, savedCount);
    timeFields[1].value = '2000-01-01T09:00';
    await form.fire('submit');
    assert.match(capture.textContent, /endBeforeStart/); assert.equal(postCount, savedCount);
    timeFields[1].value = '2000-01-01T11:00';
    await form.fire('submit'); assert.equal(postCount, savedCount + 1);
    await quick.children[0].fire('click');
    assert.equal(note.value, '');
    note.value = 'draft before disposal'; await draftForm.fire('input'); assert.equal(typeof unloadHandler, 'function');
    controller.abort(); assert.equal(unloadHandler, null, 'module disposal removes beforeunload listener');
  } finally {
    controller.abort(); globalThis.document = originalDocument; globalThis.window = originalWindow; globalThis.fetch = originalFetch;
  }
});

test('all breastfeeding modes edit through the real API without self-conflict or timestamp loss', async () => {
  const originalDocument = globalThis.document, originalWindow = globalThis.window, originalFetch = globalThis.fetch;
  const controller = new AbortController();
  const app = createApp({ yuvomiUrl: 'http://example.test', dataPath: ':memory:', allowedOrigin: 'https://test.example',
    fetchImpl: async url => url.pathname === '/api/v1/family/members' ? Response.json({ data: [{ id: 101, display_name: 'Synthetic child' }] }) : Response.json({ user: { id: 1, access_scope: 'family' }, permissions: { admin: true, modules: { 'ext:baby-care': 'write' } } }) });
  const sourceUrl = new URL('../../modules/baby-care/index.js', import.meta.url);
  let source = await readFile(sourceUrl, 'utf8');
  source = source.replace("import { getFormatLocale, getLocale, t } from '/i18n.js';", "const getFormatLocale = () => 'en'; const getLocale = () => 'en'; const t = key => key.split('.').at(-1);")
    .replace("'./time.js'", JSON.stringify(new URL('./time.js', sourceUrl).href))
    .replace("'./summary.js'", JSON.stringify(new URL('./summary.js', sourceUrl).href));
  globalThis.document = { createElement: tag => new NodeFixture(tag), createElementNS: (_, tag) => new NodeFixture(tag), createTextNode: text => new NodeFixture('#text', text), addEventListener() {} };
  globalThis.window = { addEventListener() {}, removeEventListener() {}, confirm: () => true, location: { href: 'https://test.example/baby', pathname: '/baby' } };
  let csrfCookie = '', lastPatch;
  globalThis.fetch = async (path, options = {}) => {
    const request = Readable.from(options.body === undefined ? [] : [Buffer.from(options.body)]);
    Object.assign(request, { method: options.method || 'GET', url: path, headers: { cookie: `yuvomi.sid=synthetic${csrfCookie ? '; ' + csrfCookie : ''}`, origin: 'https://test.example', ...options.headers } });
    if (options.method === 'PATCH') lastPatch = JSON.parse(options.body);
    const headers = {};
    const response = { setHeader: (k, v) => { headers[k.toLowerCase()] = v; }, writeHead: (code, h) => { response.code = code; Object.assign(headers, h); }, end: text => { response.body = text; } };
    await app.listeners('request')[0](request, response);
    if (headers['set-cookie']) csrfCookie = headers['set-cookie'].split(';')[0];
    return new Response(response.body, { status: response.code, headers: { 'content-type': 'application/json' } });
  };
  try {
    const csrf = await (await fetch('/api/extensions/baby-care/csrf')).json();
    const created = await fetch('/api/extensions/baby-care/children', { method: 'POST', headers: { 'content-type': 'application/json', 'x-baby-care-csrf': csrf.token }, body: JSON.stringify({ yuvomiUserId: 101 }) });
    assert.equal(created.status, 201);
    const base = { childId: 1, type: 'breastfeeding', details: { side: 'left' }, notes: '' };
    const fixtures = [
      { ...base, id: '00000000-0000-4000-8000-000000000011', startedAt: '2020-03-29T09:00:12.123Z', endedAt: '2020-03-29T09:30:45.456Z', notes: 'finished original' },
      { ...base, id: '00000000-0000-4000-8000-000000000012', startedAt: '2020-03-29T10:00:23.234Z', endedAt: null, details: { side: 'right', durationUnknown: true }, notes: 'unknown original' },
      { ...base, id: '00000000-0000-4000-8000-000000000013', startedAt: '2020-03-29T11:00:34.345Z', endedAt: null, notes: 'active original' },
    ];
    for (const event of fixtures) {
      const response = await fetch('/api/extensions/baby-care/events', { method: 'POST', headers: { 'content-type': 'application/json', 'x-baby-care-csrf': csrf.token }, body: JSON.stringify(event) });
      assert.equal(response.status, 201);
    }
    const { render } = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));
    const root = new NodeFixture('root'); await render(root, { signal: controller.signal });
    const find = predicate => all(root).find(predicate);
    const panel = find(node => node.id === 'baby-panel-history');
    const date = all(panel).find(node => node.tag === 'input' && node.type === 'date'); date.value = '2020-03-29'; await date.fire('change');
    for (let i = 0; i < 10 && !all(panel).some(node => node.tag === 'article' && node.textContent.includes('finished original')); i++) await new Promise(resolve => setImmediate(resolve));
    for (const [index, fixture] of fixtures.entries()) {
      const card = all(panel).find(node => node.tag === 'article' && node.textContent.includes(fixture.notes));
      assert.ok(card, fixture.notes);
      await all(card).find(node => node.tag === 'button' && node.getAttribute('aria-label')?.startsWith('edit:')).fire('click');
      const capture = find(node => node.className === 'baby-care__capture');
      const mode = all(capture).find(node => node.tag === 'select' && node.children.some(option => option.value === 'unknownDuration'));
      assert.equal(mode.value, ['knownEnd', 'unknownDuration', 'liveTimer'][index]);
      all(capture).find(node => node.tag === 'textarea').value = `corrected ${index}`;
      await all(capture).find(node => node.tag === 'form').fire('submit');
      assert.equal(lastPatch.revision, 1);
      assert.equal(lastPatch.event.id, fixture.id);
      assert.equal(lastPatch.event.startedAt, fixture.startedAt);
      assert.equal(lastPatch.event.endedAt, fixture.endedAt);
      assert.deepEqual(lastPatch.event.details, fixture.details);
      assert.equal(capture.hidden, true, 'real backend accepted the correction');
    }
  } finally {
    controller.abort(); app.emit('close'); globalThis.document = originalDocument; globalThis.window = originalWindow; globalThis.fetch = originalFetch;
  }
});

test('breastfeeding edit can be opened from an existing capture and from an active card', async () => {
  const originalDocument = globalThis.document, originalWindow = globalThis.window, originalFetch = globalThis.fetch;
  const controller = new AbortController();
  const sourceUrl = new URL('../../modules/baby-care/index.js', import.meta.url);
  let source = await readFile(sourceUrl, 'utf8');
  source = source.replace("import { getFormatLocale, getLocale, t } from '/i18n.js';", "const getFormatLocale = () => 'en'; const getLocale = () => 'en'; const t = key => key.split('.').at(-1);")
    .replace("'./time.js'", JSON.stringify(new URL('./time.js', sourceUrl).href))
    .replace("'./summary.js'", JSON.stringify(new URL('./summary.js', sourceUrl).href));
  globalThis.document = { createElement: tag => new NodeFixture(tag), createElementNS: (_, tag) => new NodeFixture(tag), createTextNode: text => new NodeFixture('#text', text), addEventListener() {} };
  globalThis.window = { addEventListener() {}, removeEventListener() {}, confirm: () => true, location: { href: 'https://test.example/baby', pathname: '/baby' } };
  const event = { id: '00000000-0000-4000-8000-000000000001', childId: 1, type: 'breastfeeding', startedAt: '2020-03-29T10:00:00.123Z', endedAt: null, details: { side: 'left' }, notes: 'original', revision: 1 };
  globalThis.fetch = async path => {
    if (path.endsWith('/csrf')) return Response.json({ userId: 1, token: 'test', access: 'write', admin: true });
    if (path.endsWith('/children')) return Response.json({ children: [{ id: 1, yuvomiUserId: 101, member: { id: 101, displayName: 'Synthetic child' } }] });
    return Response.json({ events: [event], next: null, sleepNeighbors: [] });
  };
  try {
    const { render } = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));
    const root = new NodeFixture('root'); await render(root, { signal: controller.signal });
    const find = predicate => all(root).find(predicate);
    const quick = find(node => node.className === 'baby-care__actions');
    await quick.children[1].fire('click');
    const current = find(node => node.id === 'baby-panel-overview');
    const active = all(current).find(node => node.className === 'baby-care__event baby-care__breastfeeding');
    const edit = all(active).find(node => node.tag === 'button' && node.getAttribute('aria-label')?.startsWith('edit:'));
    assert.ok(edit, 'active breastfeeding must have an edit control');
    await edit.fire('click');
    const capture = find(node => node.className === 'baby-care__capture');
    assert.match(capture.textContent, /edit: breastfeeding/);
    assert.equal(all(capture).find(node => node.tag === 'textarea').value, 'original');
    await quick.children[0].fire('click');
    assert.equal(all(capture).find(node => node.tag === 'textarea').value, '');
    assert.ok(all(current).some(node => node === active), 'switching a draft leaves the active timer card intact');
  } finally {
    controller.abort(); globalThis.document = originalDocument; globalThis.window = originalWindow; globalThis.fetch = originalFetch;
  }
});

test('legacy fractional food edits preserve the value and reject a changed fraction', async () => {
  const originalDocument = globalThis.document, originalWindow = globalThis.window, originalFetch = globalThis.fetch;
  const controller = new AbortController();
  const sourceUrl = new URL('../../modules/baby-care/index.js', import.meta.url);
  let source = await readFile(sourceUrl, 'utf8');
  source = source.replace("import { getFormatLocale, getLocale, t } from '/i18n.js';", "const getFormatLocale = () => 'en'; const getLocale = () => 'en'; const t = key => key.split('.').at(-1);")
    .replace("'./time.js'", JSON.stringify(new URL('./time.js', sourceUrl).href))
    .replace("'./summary.js'", JSON.stringify(new URL('./summary.js', sourceUrl).href));
  globalThis.document = { createElement: tag => new NodeFixture(tag), createElementNS: (_, tag) => new NodeFixture(tag), createTextNode: text => new NodeFixture('#text', text), addEventListener() {} };
  globalThis.window = { addEventListener() {}, removeEventListener() {}, confirm: () => true, location: { href: 'https://test.example/baby', pathname: '/baby' } };
  const event = { id: '00000000-0000-4000-8000-000000000001', childId: 1, type: 'complementary_food', startedAt: '2020-03-29T10:00:00.000Z', endedAt: null, details: { food: 'Pear', grams: 0.0001 }, notes: '', revision: 1 };
  let patch;
  globalThis.fetch = async (path, options = {}) => {
    if (path.endsWith('/csrf')) return Response.json({ userId: 1, token: 'test', access: 'write', admin: true });
    if (path.endsWith('/children')) return Response.json({ children: [{ id: 1, yuvomiUserId: 101, member: { id: 101, displayName: 'Synthetic child' } }] });
    if (options.method === 'PATCH') { patch = JSON.parse(options.body); return Response.json({ event }); }
    if (path.includes('/events/active?')) return Response.json({ events: [] });
    return Response.json({ events: [event], next: null, sleepNeighbors: [] });
  };
  try {
    const { render } = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));
    const root = new NodeFixture('root'); await render(root, { signal: controller.signal });
    const history = all(root).find(node => node.id === 'baby-panel-history');
    const card = all(history).find(node => node.className === 'baby-care__event baby-care__complementary_food');
    await all(card).find(node => node.tag === 'button' && node.getAttribute('aria-label')?.startsWith('edit:')).fire('click');
    const capture = all(root).find(node => node.className === 'baby-care__capture');
    const amount = all(capture).find(node => node.className === 'baby-care__field baby-care__field--foodGrams').children[1];
    const hint = all(capture).find(node => node.id === 'baby-care-legacy-quantity');
    assert.equal(amount.step, 'any'); assert.equal(hint.hidden, false);
    assert.equal(Number(amount.value), 0.0001);
    amount.value = '0.0002'; await all(capture).find(node => node.tag === 'form').fire('submit');
    assert.equal(patch, undefined);
    amount.value = '0.0001'; await all(capture).find(node => node.tag === 'form').fire('submit');
    assert.equal(patch.event.details.grams, 0.0001);
  } finally { controller.abort(); globalThis.document = originalDocument; globalThis.window = originalWindow; globalThis.fetch = originalFetch; }
});

test('permission loss blocks a draft and identity change clears it', async () => {
  const originalDocument = globalThis.document, originalWindow = globalThis.window, originalFetch = globalThis.fetch;
  const controller = new AbortController();
  const sourceUrl = new URL('../../modules/baby-care/index.js', import.meta.url);
  let source = await readFile(sourceUrl, 'utf8');
  source = source.replace("import { getFormatLocale, getLocale, t } from '/i18n.js';", "const getFormatLocale = () => 'en'; const getLocale = () => 'en'; const t = key => key.split('.').at(-1);")
    .replace("'./time.js'", JSON.stringify(new URL('./time.js', sourceUrl).href))
    .replace("'./summary.js'", JSON.stringify(new URL('./summary.js', sourceUrl).href));
  globalThis.document = { createElement: tag => new NodeFixture(tag), createElementNS: (_, tag) => new NodeFixture(tag), createTextNode: text => new NodeFixture('#text', text), addEventListener() {} };
  let unloadHandler = null;
  globalThis.window = { addEventListener(type, handler) { if (type === 'beforeunload') unloadHandler = handler; }, removeEventListener(type, handler) { if (type === 'beforeunload' && unloadHandler === handler) unloadHandler = null; }, confirm: () => true, location: { href: 'https://test.example/baby', pathname: '/baby' } };
  let actor = 1, access = 'write', rejected = false, writes = 0;
  globalThis.fetch = async (path, options = {}) => {
    if (path.endsWith('/csrf')) return rejected ? Response.json({}, { status: 403 }) : Response.json({ userId: actor, token: 'test', access, admin: true });
    if (path.endsWith('/children')) return Response.json({ children: [{ id: 1, yuvomiUserId: 101, member: { id: 101, displayName: 'Synthetic child' } }] });
    if (options.method === 'POST') writes++;
    return Response.json({ events: [], next: null, sleepNeighbors: [] });
  };
  try {
    const { render } = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));
    const root = new NodeFixture('root'); await render(root, { signal: controller.signal });
    const find = predicate => all(root).find(predicate);
    await find(node => node.className === 'baby-care__actions').children[0].fire('click');
    const capture = find(node => node.className === 'baby-care__capture');
    const note = all(capture).find(node => node.tag === 'textarea'); note.value = 'private synthetic draft';
    const form = all(capture).find(node => node.tag === 'form'); await form.fire('input'); assert.equal(typeof unloadHandler, 'function');
    const save = all(capture).find(node => node.tag === 'button' && node.type === 'submit');
    access = 'read'; await find(node => node.tag === 'button' && node.textContent === 'retry').fire('click');
    assert.equal(save.disabled, true); assert.equal(note.value, 'private synthetic draft');
    await form.fire('submit'); assert.equal(writes, 0);
    access = 'write'; rejected = true; await find(node => node.tag === 'button' && node.textContent === 'retry').fire('click');
    assert.equal(save.disabled, true); assert.equal(note.value, 'private synthetic draft');
    await form.fire('submit'); assert.equal(writes, 0);
    rejected = false; actor = 2; await find(node => node.tag === 'button' && node.textContent === 'retry').fire('click');
    assert.equal(capture.hidden, true, 'a different actor cannot see the previous draft');
    assert.equal(capture.open, false); assert.equal(unloadHandler, null); assert.equal(writes, 0);
  } finally { controller.abort(); globalThis.document = originalDocument; globalThis.window = originalWindow; globalThis.fetch = originalFetch; }
});

test('event action keeps its focused card during refresh and reports a removed entry', async () => {
  const originalDocument = globalThis.document, originalWindow = globalThis.window, originalFetch = globalThis.fetch;
  const controller = new AbortController();
  const sourceUrl = new URL('../../modules/baby-care/index.js', import.meta.url);
  let source = await readFile(sourceUrl, 'utf8');
  source = source.replace("import { getFormatLocale, getLocale, t } from '/i18n.js';", "const getFormatLocale = () => 'en'; const getLocale = () => 'en'; const t = key => key.split('.').at(-1);")
    .replace("'./time.js'", JSON.stringify(new URL('./time.js', sourceUrl).href))
    .replace("'./summary.js'", JSON.stringify(new URL('./summary.js', sourceUrl).href));
  globalThis.document = { createElement: tag => new NodeFixture(tag), createElementNS: (_, tag) => new NodeFixture(tag), createTextNode: text => new NodeFixture('#text', text), addEventListener() {} };
  globalThis.window = { addEventListener() {}, removeEventListener() {}, confirm: () => true, location: { href: 'https://test.example/baby', pathname: '/baby' } };
  let present = true;
  const event = { id: '00000000-0000-4000-8000-000000000001', childId: 1, type: 'bottle', startedAt: new Date().toISOString(), endedAt: null, details: { ml: 10 }, notes: '', revision: 1 };
  globalThis.fetch = async path => {
    if (path.endsWith('/csrf')) return Response.json({ userId: 1, token: 'test', access: 'write', admin: true });
    if (path.endsWith('/children')) return Response.json({ children: [{ id: 1, yuvomiUserId: 101, member: { id: 101, displayName: 'Synthetic child' } }] });
    return Response.json({ events: present ? [event] : [], next: null, sleepNeighbors: [] });
  };
  try {
    const { render } = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));
    const root = new NodeFixture('root'); await render(root, { signal: controller.signal });
    const find = predicate => all(root).find(predicate);
    const history = find(node => node.id === 'baby-panel-history');
    const eventCard = all(history).find(node => node.className === 'baby-care__event baby-care__bottle');
    const edit = all(eventCard).find(node => node.tag === 'button' && node.getAttribute('aria-label')?.startsWith('edit:'));
    assert.ok(edit); edit.focus(); assert.equal(document.activeElement, edit);
    await find(node => node.tag === 'button' && node.textContent === 'retry').fire('click');
    assert.ok(all(history).includes(eventCard), 'poll retains the focused card'); assert.equal(document.activeElement, edit);
    event.details = { ml: 20 }; event.revision = 2;
    await find(node => node.tag === 'button' && node.textContent === 'retry').fire('click');
    const updatedCard = all(history).find(node => node.className === 'baby-care__event baby-care__bottle');
    assert.notEqual(updatedCard, eventCard); assert.match(updatedCard.textContent, /20\sml/);
    assert.equal(document.activeElement.getAttribute('aria-label'), 'edit: bottle', 'focus follows the updated action');
    present = false; await find(node => node.tag === 'button' && node.textContent === 'retry').fire('click');
    assert.ok(!all(history).includes(updatedCard));
    assert.match(find(node => node.className === 'baby-care__status').textContent, /eventUnavailable/);
  } finally { controller.abort(); globalThis.document = originalDocument; globalThis.window = originalWindow; globalThis.fetch = originalFetch; }
});

test('household settings loads its module-local stylesheet and preserves authorization state', async () => {
  const originalDocument = globalThis.document, originalFetch = globalThis.fetch;
  const sourceUrl = new URL('../../modules/baby-care/settings.js', import.meta.url);
  let source = await readFile(sourceUrl, 'utf8');
  source = source.replace("import { t } from '/i18n.js';", "const t = key => key.split('.').at(-1);")
    .replace('import.meta.url', JSON.stringify(sourceUrl.href));
  globalThis.document = { createElement: tag => new NodeFixture(tag) };
  globalThis.fetch = async path => path.endsWith('/csrf')
    ? Response.json({ userId: 1, token: 'test', access: 'write', admin: true })
    : path.endsWith('/children') ? Response.json({ children: [{ id: 1, yuvomiUserId: 101, member: { id: 101, displayName: 'Synthetic child', avatarData: 'data:image/png;base64,AAAA' } }, { id: 2, yuvomiUserId: 102, member: { id: 102, displayName: 'Second child', avatarData: 'https://example.invalid/avatar.png' } }] }) : Response.json({ members: [{ id: 101, displayName: 'Synthetic child' }, { id: 102, displayName: 'Second child' }] });
  try {
    const { render } = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));
    const root = new NodeFixture('root'); await render(root, { section: 'household' });
    const sheet = all(root).find(node => node.tag === 'link');
    assert.equal(sheet.rel, 'stylesheet');
    assert.equal(sheet.href, new URL('./style.css', sourceUrl).href);
    const panel = all(root).find(node => node.className === 'baby-care-settings');
    assert.ok(panel);
    const remove = all(panel).find(node => node.tag === 'button' && node.getAttribute('aria-label')?.startsWith('removeChild:'));
    assert.ok(remove); assert.equal(remove.className, 'btn btn--secondary baby-care-settings__delete');
    const avatars = all(panel).filter(node => node.tag === 'img'); assert.equal(avatars.length, 1);
    assert.equal(avatars[0].src, 'data:image/png;base64,AAAA'); assert.equal(avatars[0].alt, '');
  } finally { globalThis.document = originalDocument; globalThis.fetch = originalFetch; }
});

test('child switch keeps dirty drafts and discards delayed results from the previous profile', async () => {
  const originalDocument = globalThis.document, originalWindow = globalThis.window, originalFetch = globalThis.fetch;
  const controller = new AbortController();
  const sourceUrl = new URL('../../modules/baby-care/index.js', import.meta.url);
  let source = await readFile(sourceUrl, 'utf8');
  source = source.replace("import { getFormatLocale, getLocale, t } from '/i18n.js';", "const getFormatLocale = () => 'en'; const getLocale = () => 'en'; const t = key => key.split('.').at(-1);")
    .replace("'./time.js'", JSON.stringify(new URL('./time.js', sourceUrl).href))
    .replace("'./summary.js'", JSON.stringify(new URL('./summary.js', sourceUrl).href));
  globalThis.document = { createElement: tag => new NodeFixture(tag), createElementNS: (_, tag) => new NodeFixture(tag), createTextNode: text => new NodeFixture('#text', text), addEventListener() {} };
  globalThis.window = { addEventListener() {}, removeEventListener() {}, confirm: () => false, location: { href: 'https://test.example/baby', pathname: '/baby' } };
  const children = [{ id: 1, member: { id: 11, displayName: 'First' } }, { id: 2, member: { id: 12, displayName: 'Second' } }];
  const makeEvent = id => ({ id: `00000000-0000-4000-8000-${String(id).padStart(12, '0')}`, childId: id, type: 'bottle', startedAt: new Date().toISOString(), endedAt: null, details: { ml: id * 10 }, notes: `child ${id}`, revision: 1 });
  let hold = false, release, blocked = false;
  globalThis.fetch = async path => {
    if (path.endsWith('/csrf')) return Response.json({ userId: 1, token: 'test', access: 'write', admin: true });
    if (path.endsWith('/children')) return Response.json({ children });
    if (path.includes('/events/active?')) return Response.json({ events: [] });
    if (path.includes('/events/latest?')) return Response.json({ events: [makeEvent(Number(new URL(path, 'https://test.example').searchParams.get('childId')))] });
    if (path.includes('/events?')) {
      const id = Number(new URL(path, 'https://test.example').searchParams.get('childId'));
      if (hold && id === 1 && !blocked) { blocked = true; await new Promise(resolve => { release = resolve; }); }
      return Response.json({ events: [makeEvent(id)], next: null, sleepNeighbors: [] });
    }
    if (path.includes('/statistics?')) throw Error('unavailable');
    return Response.json({});
  };
  try {
    const { render } = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));
    const root = new NodeFixture('root'); await render(root, { signal: controller.signal });
    const find = predicate => all(root).find(predicate);
    const selector = find(node => node.tag === 'select' && node.getAttribute('aria-label') === 'selectChild');
    assert.equal(selector.hidden, false); assert.match(root.textContent, /child 1/);
    await find(node => node.tag === 'button' && node.textContent === 'bottle').fire('click');
    const capture = find(node => node.className === 'baby-care__capture');
    all(capture).find(node => node.tag === 'input' && node.type === 'number').value = '42';
    selector.value = '2'; await selector.fire('change');
    assert.equal(selector.value, '1'); assert.equal(capture.hidden, false);
    globalThis.window.confirm = () => true;
    await find(node => node.tag === 'button' && node.textContent === 'cancel').fire('click');
    hold = true;
    const refresh = find(node => node.tag === 'button' && node.textContent === 'retry').fire('click');
    for (let i = 0; i < 10 && !blocked; i++) await new Promise(resolve => setImmediate(resolve));
    assert.equal(blocked, true);
    selector.value = '2'; await selector.fire('change');
    release(); await refresh;
    for (let i = 0; i < 10 && !root.textContent.includes('child 2'); i++) await new Promise(resolve => setImmediate(resolve));
    assert.match(root.textContent, /child 2/); assert.doesNotMatch(root.textContent, /child 1/);
    children[1].member = null;
    await find(node => node.tag === 'button' && node.textContent === 'retry').fire('click');
    assert.equal(find(node => node.tag === 'button' && node.textContent === 'bottle').disabled, true);
    const childCards = all(root).filter(node => node.tag === 'article' && node.textContent.includes('child 2'));
    assert.ok(childCards.length); assert.ok(childCards.every(card => !all(card).some(node => node.tag === 'button' && node.getAttribute('aria-label')?.startsWith('edit:'))));
  } finally { release?.(); controller.abort(); globalThis.document = originalDocument; globalThis.window = originalWindow; globalThis.fetch = originalFetch; }
});

test('empty profile state hides capture and does not offer read-only users profile management', async () => {
  const originalDocument = globalThis.document, originalWindow = globalThis.window, originalFetch = globalThis.fetch;
  const sourceUrl = new URL('../../modules/baby-care/index.js', import.meta.url);
  let source = await readFile(sourceUrl, 'utf8');
  source = source.replace("import { getFormatLocale, getLocale, t } from '/i18n.js';", "const getFormatLocale = () => 'en'; const getLocale = () => 'en'; const t = key => key.split('.').at(-1);")
    .replace("'./time.js'", JSON.stringify(new URL('./time.js', sourceUrl).href))
    .replace("'./summary.js'", JSON.stringify(new URL('./summary.js', sourceUrl).href));
  globalThis.document = { createElement: tag => new NodeFixture(tag), createElementNS: (_, tag) => new NodeFixture(tag), createTextNode: text => new NodeFixture('#text', text), addEventListener() {} };
  globalThis.window = { addEventListener() {}, removeEventListener() {}, location: { href: 'https://test.example/baby', pathname: '/baby' } };
  globalThis.fetch = async path => path.endsWith('/csrf') ? Response.json({ userId: 1, token: 'test', access: 'read', admin: false }) : Response.json({ children: [] });
  const controller = new AbortController();
  try {
    const { render } = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));
    const root = new NodeFixture('root'); await render(root, { signal: controller.signal });
    const nodes = all(root), capture = nodes.find(node => node.className === 'baby-care__section baby-care__capture-zone');
    const notice = nodes.find(node => node.className === 'baby-care__notice');
    assert.equal(capture.hidden, true); assert.equal(notice.hidden, false); assert.equal(notice.textContent, 'noChildRead');
    assert.equal(nodes.find(node => node.className === 'baby-care__tabs').hidden, true);
  } finally { controller.abort(); globalThis.document = originalDocument; globalThis.window = originalWindow; globalThis.fetch = originalFetch; }
});

test('today sleep history combines derived intervals with recorded cards and current wake needs a known end', async () => {
  const originalDocument = globalThis.document, originalWindow = globalThis.window, originalFetch = globalThis.fetch;
  const sourceUrl = new URL('../../modules/baby-care/index.js', import.meta.url);
  let source = await readFile(sourceUrl, 'utf8');
  source = source.replace("import { getFormatLocale, getLocale, t } from '/i18n.js';", "const getFormatLocale = () => 'en'; const getLocale = () => 'en'; const t = key => key.split('.').at(-1);")
    .replace("'./time.js'", JSON.stringify(new URL('./time.js', sourceUrl).href))
    .replace("'./summary.js'", JSON.stringify(new URL('./summary.js', sourceUrl).href));
  globalThis.document = { createElement: tag => new NodeFixture(tag), createElementNS: (_, tag) => new NodeFixture(tag), createTextNode: text => new NodeFixture('#text', text), addEventListener() {} };
  globalThis.window = { addEventListener() {}, removeEventListener() {}, confirm: () => true, location: { href: 'https://test.example/baby', pathname: '/baby' } };
  const now = Date.now(), at = delta => new Date(now + delta * 60000).toISOString();
  const sleeps = [{ id: 'one', childId: 1, revision: 1, type: 'sleep', startedAt: at(-180), endedAt: at(-120), details: {}, notes: '' }, { id: 'two', childId: 1, revision: 1, type: 'sleep', startedAt: at(-60), endedAt: at(-30), details: {}, notes: '' }];
  let active = false, lastEnd = at(-30);
  globalThis.fetch = async path => {
    if (path.endsWith('/csrf')) return Response.json({ userId: 1, token: 'test', access: 'write', admin: true });
    if (path.endsWith('/children')) return Response.json({ children: [{ id: 1, yuvomiUserId: 101, member: { id: 101, displayName: 'Synthetic child' } }] });
    if (path.includes('/statistics?')) return Response.json({ asOf: at(0), lastSleepEndAt: lastEnd, activeSleep: active, latestMealAt: null, days: [{ from: at(-300), to: at(300), diapers: { total: 0 }, sleep: { completedCount: 2, completedMs: 5400000, ongoingMs: 0, timeline: { complete: true, segments: [{ kind: 'wake', from: at(-120), to: at(-60) }] } } }] });
    if (path.includes('/events/latest?') || path.includes('/events?')) return Response.json({ events: sleeps, next: null, sleepNeighbors: [] });
    return Response.json({ events: [] });
  };
  const controller = new AbortController();
  try {
    const { render } = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));
    const root = new NodeFixture('root'); await render(root, { signal: controller.signal });
    const sleep = all(root).find(node => node.id === 'baby-panel-sleep');
    const history = sleep.children.find(node => node.children[0]?.textContent === 'todayHistory');
    const cards = all(history).filter(node => node.tag === 'article');
    assert.deepEqual(cards.map(card => card.className), ['baby-care__event baby-care__sleep', 'baby-care__event baby-care__wake', 'baby-care__event baby-care__sleep']);
    assert.equal(all(cards[1]).filter(node => node.tag === 'button').length, 0);
    assert.match(cards[1].textContent, /wakePhase.*calculated/);
    assert.ok(all(root).some(node => node.dataset.wakeStart === lastEnd));
    const timerNotice = all(sleep).find(node => node.tag === 'p' && node.textContent === 'nothingActive');
    assert.equal(timerNotice.parent.hidden, true, 'known current wake hides only the empty-timer notice');
    active = true; await all(root).find(node => node.tag === 'button' && node.textContent === 'retry').fire('click');
    assert.equal(all(root).some(node => node.dataset.wakeStart), false);
    active = false; lastEnd = null; await all(root).find(node => node.tag === 'button' && node.textContent === 'retry').fire('click');
    assert.equal(all(root).some(node => node.dataset.wakeStart), false);
    assert.equal(all(sleep).find(node => node.tag === 'p' && node.textContent === 'nothingActive').parent.hidden, false);
  } finally { controller.abort(); globalThis.document = originalDocument; globalThis.window = originalWindow; globalThis.fetch = originalFetch; }
});

test('suggestion choices change only their fields and are isolated after a child switch', async () => {
  const originalDocument = globalThis.document, originalWindow = globalThis.window, originalFetch = globalThis.fetch;
  const sourceUrl = new URL('../../modules/baby-care/index.js', import.meta.url);
  let source = await readFile(sourceUrl, 'utf8');
  source = source.replace("import { getFormatLocale, getLocale, t } from '/i18n.js';", "const getFormatLocale = () => 'en'; const getLocale = () => 'en'; const t = key => key.split('.').at(-1);")
    .replace("'./time.js'", JSON.stringify(new URL('./time.js', sourceUrl).href))
    .replace("'./summary.js'", JSON.stringify(new URL('./summary.js', sourceUrl).href));
  globalThis.document = { createElement: tag => new NodeFixture(tag), createElementNS: (_, tag) => new NodeFixture(tag), createTextNode: text => new NodeFixture('#text', text), addEventListener() {} };
  globalThis.window = { addEventListener() {}, removeEventListener() {}, confirm: () => true, location: { href: 'https://test.example/baby', pathname: '/baby' } };
  let writes = 0;
  globalThis.fetch = async (path, options = {}) => {
    if (options.method && options.method !== 'GET') writes++;
    if (path.endsWith('/csrf')) return Response.json({ userId: 1, token: 'test', access: 'write', admin: true });
    if (path.endsWith('/children')) return Response.json({ children: [{ id: 1, yuvomiUserId: 101, member: { displayName: 'First' } }, { id: 2, yuvomiUserId: 102, member: { displayName: 'Second' } }] });
    if (path.includes('/suggestions?')) return Response.json(path.includes('childId=1') ? { bottleMl: [120], foodNames: ['Pear'], foodGrams: [30] } : { bottleMl: [60], foodNames: ['Apple'], foodGrams: [0] });
    return Response.json({ events: [], next: null, sleepNeighbors: [] });
  };
  const controller = new AbortController();
  try {
    const { render } = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));
    const root = new NodeFixture('root'); await render(root, { signal: controller.signal });
    const action = text => all(root).find(node => node.tag === 'button' && node.textContent === text);
    await action('complementary_food').fire('click');
    const foodField = all(root).find(node => node.className === 'baby-care__field baby-care__field--foodName');
    const gramsField = all(root).find(node => node.className === 'baby-care__field baby-care__field--foodGrams');
    const food = all(foodField).find(node => node.tag === 'input'), grams = all(gramsField).find(node => node.tag === 'input');
    await food.fire('focus'); assert.equal(food.getAttribute('aria-expanded'), 'true');
    food.value = 'pe'; await food.fire('input'); assert.ok(all(root).find(node => node.getAttribute('role') === 'option' && node.textContent === 'Pear'));
    await food.fire('keydown', { key: 'ArrowDown' }); assert.equal(food.getAttribute('aria-activedescendant'), 'baby-care-food-option-0');
    await food.fire('keydown', { key: 'Escape' }); assert.equal(food.getAttribute('aria-expanded'), 'false'); assert.equal(food.value, 'pe');
    await food.fire('focus'); food.value = 'pe'; await food.fire('input');
    await all(root).find(node => node.getAttribute('role') === 'option' && node.textContent === 'Pear').fire('click'); assert.equal(food.value, 'Pear'); assert.equal(grams.value, '');
    assert.equal(food.getAttribute('aria-expanded'), 'false');
    await action('30').fire('click'); assert.equal(food.value, 'Pear'); assert.equal(grams.value, '30'); assert.equal(writes, 0);
    const selector = all(root).find(node => node.className === 'form-input baby-care__profile-select'); selector.value = '2'; await selector.fire('change');
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(all(root).some(node => node.tag === 'button' && node.textContent === 'Pear'), false);
    await food.fire('focus'); assert.ok(all(root).find(node => node.getAttribute('role') === 'option' && node.textContent === 'Apple')); assert.ok(action('0')); assert.equal(writes, 0);
  } finally { controller.abort(); globalThis.document = originalDocument; globalThis.window = originalWindow; globalThis.fetch = originalFetch; }
});

test('quantity suggestions reflect edited drafts, reset, refresh, resize and child selection', async () => {
  const saved = { document: globalThis.document, window: globalThis.window, fetch: globalThis.fetch, ResizeObserver: globalThis.ResizeObserver, getComputedStyle: globalThis.getComputedStyle };
  const sourceUrl = new URL('../../modules/baby-care/index.js', import.meta.url);
  let source = await readFile(sourceUrl, 'utf8');
  source = source.replace("import { getFormatLocale, getLocale, t } from '/i18n.js';", "const getFormatLocale = () => 'en'; const getLocale = () => 'en'; const t = key => key.split('.').at(-1);")
    .replace("'./time.js'", JSON.stringify(new URL('./time.js', sourceUrl).href))
    .replace("'./summary.js'", JSON.stringify(new URL('./summary.js', sourceUrl).href));
  let resize;
  globalThis.ResizeObserver = class { constructor(cb) { resize = cb; } observe() {} disconnect() {} };
  globalThis.getComputedStyle = () => ({ columnGap: '0px' });
  globalThis.document = { createElement: tag => {
    const node = new NodeFixture(tag);
    if (tag === 'input') Object.defineProperty(node, 'value', { get() { return this._value ?? ''; }, set(v) { this._value = String(v); } });
    node.getBoundingClientRect = () => ({ width: 44 });
    if (tag === 'form') node.reset = () => { for (const child of all(node)) if (child.tag === 'input') child.value = ''; };
    return node;
  }, createElementNS: (_, tag) => new NodeFixture(tag), createTextNode: text => new NodeFixture('#text', text), addEventListener() {} };
  globalThis.window = { addEventListener() {}, removeEventListener() {}, confirm: () => true, location: { href: 'https://test.example/baby', pathname: '/baby' } };
  const now = new Date().toISOString();
  const rows = [
    { id:'b', childId:1, revision:1, type:'bottle', startedAt:now, endedAt:null, details:{ml:120}, notes:'' },
    { id:'f', childId:1, revision:1, type:'complementary_food', startedAt:now, endedAt:null, details:{food:'Pear',grams:30}, notes:'' },
  ];
  let values = { bottleMl:[120,90,0,180], foodNames:['Pear'], foodGrams:[30,60,0,80] }, writes = 0;
  globalThis.fetch = async (path, options = {}) => {
    if (options.method && options.method !== 'GET') writes++;
    if (path.endsWith('/csrf')) return Response.json({ userId:1, token:'test', access:'write', admin:true });
    if (path.endsWith('/children')) return Response.json({ children:[{id:1,yuvomiUserId:101,member:{displayName:'One'}},{id:2,yuvomiUserId:102,member:{displayName:'Two'}}] });
    if (path.includes('/suggestions?')) return Response.json(path.includes('childId=2') ? {bottleMl:[77],foodNames:[],foodGrams:[5]} : values);
    if (path.includes('/events/active?')) return Response.json({events:[]});
    if (path.includes('/events/latest?') || path.includes('/events?')) return Response.json({events:path.includes('childId=2') ? [] : rows,next:null,sleepNeighbors:[]});
    return Response.json({});
  };
  const controller = new AbortController();
  try {
    const { render } = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));
    const root = new NodeFixture('root'); await render(root, { signal:controller.signal });
    const field = name => all(root).find(node => node.className === `baby-care__field baby-care__field--${name}`);
    const group = name => field(name).parent.children.find(node => node.className === 'baby-care__suggestions');
    const input = name => all(field(name)).find(node => node.tag === 'input');
    const edit = type => all(root).find(node => node.tag === 'button' && node.getAttribute('aria-label') === `edit: ${type}`);
    const assertSelection = (name, value, pressed) => {
      assert.equal(input(name).value,value);
      assert.deepEqual(group(name).children.map(button => [button.textContent,button.getAttribute('aria-pressed'),!!button.hidden]),pressed);
    };
    for (const [type,name,chosen,other,allValues] of [['bottle','volume','120','90',['120','90','0','180']],['Pear','foodGrams','30','60',['30','60','0','80']]]) {
      await edit(type).fire('click');
      assertSelection(name,chosen,allValues.map(v=>[v,String(v===chosen),false]));
      input(name).value=other; await input(name).fire('input'); assertSelection(name,other,allValues.map(v=>[v,String(v===other),false]));
      input(name).value='7'; await input(name).fire('input'); assertSelection(name,'7',allValues.map(v=>[v,'false',false]));
      input(name).value=''; await input(name).fire('input'); assertSelection(name,'',allValues.map(v=>[v,'false',false]));
      input(name).value='0'; await input(name).fire('input'); assertSelection(name,'0',allValues.map(v=>[v,String(v==='0'),false]));
      await all(root).find(node=>node.tag==='button' && node.textContent==='cancel').fire('click');
      const newAction = type === 'bottle' ? 'bottle' : 'complementary_food';
      await all(root).find(node=>node.tag==='button' && node.textContent===newAction).fire('click');
      assertSelection(name,'',allValues.map(v=>[v,'false',false]));
      await all(root).find(node=>node.tag==='button' && node.textContent==='cancel').fire('click');
      await edit(type).fire('click'); assertSelection(name,chosen,allValues.map(v=>[v,String(v===chosen),false]));
      input(name).value=other; await input(name).fire('input');
      values = type==='bottle' ? {...values,bottleMl:[90,120,0,180]} : {...values,foodGrams:[60,30,0,80]};
      await all(root).find(node=>node.tag==='button' && node.textContent==='retry').fire('click');
      assert.equal(input(name).value,other); assert.equal(group(name).children[0].getAttribute('aria-pressed'),'true');
      field(name).parent.clientWidth=44; resize();
      assert.equal(group(name).children[0].hidden,false); assert.equal(group(name).children[1].hidden,true);
      input(name).value=chosen; await input(name).fire('input');
      assert.ok(group(name).children.every(button=>button.getAttribute('aria-pressed')==='false'), 'hidden matching value is not marked selected');
      field(name).parent.clientWidth=400; resize(); assert.equal(group(name).children[1].getAttribute('aria-pressed'),'true');
      await all(root).find(node=>node.tag==='button' && node.textContent==='cancel').fire('click');
    }
    const selector=all(root).find(node=>node.className==='form-input baby-care__profile-select'); selector.value='2'; await selector.fire('change'); await new Promise(resolve=>setImmediate(resolve));
    assert.deepEqual(group('volume').children.map(button=>button.textContent),['77']); assert.deepEqual(group('foodGrams').children.map(button=>button.textContent),['5']);
    assert.equal(writes,0);
  } finally { controller.abort(); for (const [name,value] of Object.entries(saved)) { if (value === undefined) delete globalThis[name]; else globalThis[name]=value; } }
});
