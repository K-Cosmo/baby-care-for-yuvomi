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
  append(...nodes) { for (const node of nodes) { this.children.push(node); if (this.tag === 'select' && this.children.length === 1) this.value = node.value; } }
  replaceChildren(...nodes) { this.children = []; this.append(...nodes); }
  setAttribute(name, value) { this.attributes[name] = String(value); }
  getAttribute(name) { return this.attributes[name]; }
  addEventListener(name, callback) { (this.listeners[name] ??= []).push(callback); }
  async fire(name, event = {}) { for (const callback of this.listeners[name] ?? []) await callback({ preventDefault() {}, ...event }); }
  focus() {} scrollIntoView() {} reset() {}
  querySelectorAll(selector) { return all(this).filter(node => selector === '[data-started-at]' ? node.dataset.startedAt : selector === '[data-write-action]' && Object.hasOwn(node.dataset, 'writeAction')); }
}
function all(node) { return [node, ...node.children.flatMap(all)]; }

test('weekly charts retain exact text values and separate stacked diaper categories', async () => {
  const originalDocument = globalThis.document, originalWindow = globalThis.window, originalFetch = globalThis.fetch;
  const controller = new AbortController();
  const sourceUrl = new URL('../../modules/baby-care/index.js', import.meta.url);
  let source = await readFile(sourceUrl, 'utf8');
  source = source.replace("import { getFormatLocale, getLocale, t } from '/i18n.js';", "const getFormatLocale = () => 'de-DE'; const getLocale = () => 'en'; const t = key => key.split('.').at(-1);")
    .replace("'./time.js'", JSON.stringify(new URL('./time.js', sourceUrl).href))
    .replace("'./summary.js'", JSON.stringify(new URL('./summary.js', sourceUrl).href));
  globalThis.document = { createElement: tag => new NodeFixture(tag), createTextNode: text => new NodeFixture('#text', text), addEventListener() {} };
  globalThis.window = { addEventListener() {}, confirm: () => true, location: { href: 'https://test.example/baby', pathname: '/baby' } };
  globalThis.fetch = async path => {
    if (path.endsWith('/csrf')) return Response.json({ userId: 1, token: 'test', access: 'write', admin: true });
    if (path.endsWith('/child')) return Response.json({ child: { id: 1 } });
    if (path.includes('/statistics?')) {
      const bounds = new URL(path, 'https://test.example').searchParams.getAll('boundary');
      return Response.json({ asOf: '2020-03-28T12:00:00Z', activeSleep: false, latestMealAt: '2020-03-28T10:45:00Z', latestDiaperAt: null, lastSleepEndAt: null,
        exactAmounts: { bottleMl: String((bounds.length - 1) * bounds.length * 5), foodGrams: bounds.length === 8 ? '0.0007' : '0.0001', days: bounds.slice(1).map((_, i) => ({ bottleMl: String((i + 1) * 10), foodGrams: '0.0001' })) },
        days: bounds.slice(1).map((to, i) => ({ from: bounds[i], to, breastfeeding: { count: 0, sides: { left: 0, right: 0, both: 0, unknown: 0 }, unknownDuration: 0, completedMs: 0, ongoingMs: 0 }, bottle: { count: 1, ml: (i + 1) * 10 }, complementaryFood: { count: 1, grams: 0.0001, unknownAmount: 0 }, diapers: { total: i + 2, wet: i + 1, stool: 0, both: 1 }, sleep: { completedMs: i * 60000, ongoingMs: 0, timeline: { complete: true, segments: [] } } })) });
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
    await find(node => node.id === 'baby-tab-nutrition').fire('click');
    await all(panel('nutrition')).find(node => node.tag === 'button' && node.textContent === 'week').fire('click');
    await new Promise(resolve => setImmediate(resolve));
    let chart = all(panel('nutrition')).find(node => node.className === 'baby-care__week-comparison');
    assert.ok(chart); assert.match(chart.textContent, /70\sml/);
    assert.equal(all(chart).filter(node => node.tag === 'li').length, 7);
    assert.equal(all(chart).find(node => node.className === 'baby-care__week-chart').getAttribute('aria-hidden'), 'true');
    const foodChart = all(panel('nutrition')).filter(node => node.className === 'baby-care__week-comparison')[1];
    assert.match(foodChart.textContent, /0\.0001\sg/);
    assert.match(all(panel('nutrition')).find(node => node.className === 'baby-care__statistics-summary').textContent, /0\.0007\sg/);
    await find(node => node.id === 'baby-tab-diapers').fire('click');
    await new Promise(resolve => setImmediate(resolve));
    chart = all(panel('diapers')).find(node => node.className === 'baby-care__week-comparison');
    assert.ok(chart); assert.match(chart.textContent, /total: 2.*wet: 1.*stool: 0.*both: 1/);
    assert.equal(all(chart).filter(node => node.className === 'baby-care__week-bar baby-care__week-bar--both').length, 7);
    assert.equal(all(chart).filter(node => node.tag === 'li').length, 7);
    await find(node => node.id === 'baby-tab-sleep').fire('click');
    await new Promise(resolve => setImmediate(resolve));
    chart = all(panel('sleep')).find(node => node.className === 'baby-care__week-comparison');
    assert.ok(chart); assert.match(chart.textContent, /6 minutes/);
    assert.equal(all(chart).filter(node => node.tag === 'li').length, 7);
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
  globalThis.document = { createElement: tag => new NodeFixture(tag), createTextNode: text => new NodeFixture('#text', text), addEventListener() {} };
  globalThis.window = { addEventListener() {}, confirm: () => true, location: { href: 'https://test.example/baby', pathname: '/baby' } };
  const today = { id: 'a', revision: 1, type: 'diaper', startedAt: new Date().toISOString(), endedAt: null, details: { kind: 'wet' }, notes: '' };
  const earlier = { id: 'b', revision: 1, type: 'bottle', startedAt: new Date(Date.now() - 172800000).toISOString(), endedAt: null, details: { ml: 50 }, notes: '' };
  globalThis.fetch = async path => {
    if (path.endsWith('/csrf')) return Response.json({ userId: 1, token: 'test', access: 'write', admin: true });
    if (path.endsWith('/child')) return Response.json({ child: { id: 1 } });
    if (path.endsWith('/events/latest')) return Response.json({ events: [today, earlier] });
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
    assert.ok(all(history).some(node => node.tag === 'button' && node.textContent === 'edit'));
    assert.ok(all(history).some(node => node.tag === 'button' && node.textContent === 'delete'));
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
  globalThis.document = { createElement: tag => new NodeFixture(tag), createTextNode: text => new NodeFixture('#text', text), addEventListener() {} };
  globalThis.window = { addEventListener() {}, confirm: () => true, location: { href: 'https://test.example/baby', pathname: '/baby' } };
  let delay = false, release, fail = false;
  globalThis.fetch = async path => {
    if (path.endsWith('/csrf')) return Response.json({ userId: 1, token: 'test', access: 'write', admin: true });
    if (path.endsWith('/child')) return Response.json({ child: { id: 1 } });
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
    for (const name of ['nutrition', 'sleep', 'diapers']) {
      const panel = find(node => node.id === `baby-panel-${name}`);
      const headings = panel.children.map(node => node.children[0]?.textContent);
      assert.ok(headings.indexOf('quickCapture') < headings.indexOf('statistics'));
      assert.ok(headings.indexOf('statistics') < headings.indexOf('todayHistory'));
    }
    const overviewHeadings = find(node => node.id === 'baby-panel-overview').children.map(node => node.children[0]?.textContent);
    assert.ok(overviewHeadings.indexOf('statistics') < overviewHeadings.indexOf('recentEvents'));
    const output = view => all(find(node => node.id === `baby-panel-${view}`)).find(node => node.className === 'baby-care__statistics');
    delay = true; await find(node => node.id === 'baby-tab-nutrition').fire('click');
    assert.ok(release);
    delay = false; await find(node => node.id === 'baby-tab-diapers').fire('click');
    await new Promise(resolve => setImmediate(resolve));
    assert.match(output('diapers').textContent, /total: 0/);
    release(); await new Promise(resolve => setImmediate(resolve));
    assert.doesNotMatch(output('nutrition').textContent, /999/);
    fail = true; await find(node => node.id === 'baby-tab-nutrition').fire('click');
    await new Promise(resolve => setImmediate(resolve));
    assert.match(output('nutrition').textContent, /unavailable/);
    assert.doesNotMatch(output('nutrition').textContent, /breastfeeding: 0/);
  } finally { controller.abort(); globalThis.document = originalDocument; globalThis.window = originalWindow; globalThis.fetch = originalFetch; }
});

test('tab navigation and failed saves preserve drafts; explicit capture switches and in-flight writes are controlled', async () => {
  const originalDocument = globalThis.document, originalWindow = globalThis.window, originalFetch = globalThis.fetch;
  const controller = new AbortController();
  const sourceUrl = new URL('../../modules/baby-care/index.js', import.meta.url);
  let source = await readFile(sourceUrl, 'utf8');
  source = source.replace("import { getFormatLocale, getLocale, t } from '/i18n.js';", "const getFormatLocale = () => 'en'; const getLocale = () => 'en'; const t = key => key.split('.').at(-1);")
    .replace("'./time.js'", JSON.stringify(new URL('./time.js', sourceUrl).href))
    .replace("'./summary.js'", JSON.stringify(new URL('./summary.js', sourceUrl).href));
  globalThis.document = { createElement: tag => new NodeFixture(tag), createTextNode: text => new NodeFixture('#text', text), addEventListener() {} };
  globalThis.window = { addEventListener() {}, confirm: () => true, location: { href: 'https://test.example/baby', pathname: '/baby' } };
  let posted, hold = false, release, postCount = 0;
  const entries = Array.from({ length: 105 }, (_, index) => ({ id: `00000000-0000-4000-8000-${String(105 - index).padStart(12, '0')}`, type: 'diaper', childId: 1, startedAt: '2026-03-29T10:00:00.000Z', endedAt: null, details: { kind: 'wet' }, notes: '', revision: 1 }));
  globalThis.fetch = async (path, options = {}) => {
    if (options.method === 'POST') { posted = JSON.parse(options.body); postCount++; if (hold) await new Promise(resolve => { release = resolve; }); return Response.json({ error: 'unavailable' }, { status: 503 }); }
    if (path.endsWith('/csrf')) return Response.json({ userId: 1, token: 'test', access: 'write', admin: true });
    if (path.endsWith('/child')) return Response.json({ child: { id: 1 } });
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
    const capture = find(node => node.className === 'baby-care__capture');
    const note = all(capture).find(node => node.tag === 'textarea'); note.value = 'draft';
    const mode = all(capture).find(node => node.tag === 'select' && node.children.some(option => option.value === 'unknownDuration'));
    const timeFields = all(capture).filter(node => node.type === 'datetime-local');
    assert.ok(timeFields.every(node => node.step === '60'));
    mode.value = 'knownEnd'; await mode.fire('change'); assert.equal(timeFields[1].required, true);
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
    await quick.children[1].fire('click');
    assert.equal(note.value, '');
    assert.match(capture.textContent, /bottle/);
    note.value = 'bottle draft';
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
    assert.equal(all(capture).find(node => node.className === 'baby-care__fields').disabled, false);
    const historyPanel = find(node => node.id === 'baby-panel-history');
    const more = all(historyPanel).find(node => node.tag === 'button' && node.textContent === 'more');
    await more.fire('click');
    assert.equal(all(historyPanel).filter(node => node.tag === 'article').length, 105);
    await find(node => node.tag === 'button' && node.textContent === 'retry').fire('click');
    assert.equal(all(historyPanel).filter(node => node.tag === 'article').length, 105);
    assert.equal(note.value, 'bottle draft');
    await all(capture).find(node => node.tag === 'button' && node.textContent === 'cancel').fire('click');
    assert.equal(capture.hidden, true);
    await quick.children[0].fire('click');
    assert.equal(note.value, '');
  } finally {
    controller.abort(); globalThis.document = originalDocument; globalThis.window = originalWindow; globalThis.fetch = originalFetch;
  }
});

test('all breastfeeding modes edit through the real API without self-conflict or timestamp loss', async () => {
  const originalDocument = globalThis.document, originalWindow = globalThis.window, originalFetch = globalThis.fetch;
  const controller = new AbortController();
  const app = createApp({ yuvomiUrl: 'http://example.test', dataPath: ':memory:', allowedOrigin: 'https://test.example',
    fetchImpl: async () => Response.json({ user: { id: 1, access_scope: 'family' }, permissions: { admin: true, modules: { 'ext:baby-care': 'write' } } }) });
  const sourceUrl = new URL('../../modules/baby-care/index.js', import.meta.url);
  let source = await readFile(sourceUrl, 'utf8');
  source = source.replace("import { getFormatLocale, getLocale, t } from '/i18n.js';", "const getFormatLocale = () => 'en'; const getLocale = () => 'en'; const t = key => key.split('.').at(-1);")
    .replace("'./time.js'", JSON.stringify(new URL('./time.js', sourceUrl).href))
    .replace("'./summary.js'", JSON.stringify(new URL('./summary.js', sourceUrl).href));
  globalThis.document = { createElement: tag => new NodeFixture(tag), createTextNode: text => new NodeFixture('#text', text), addEventListener() {} };
  globalThis.window = { addEventListener() {}, confirm: () => true, location: { href: 'https://test.example/baby', pathname: '/baby' } };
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
      await all(card).find(node => node.tag === 'button' && node.textContent === 'edit').fire('click');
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
  globalThis.document = { createElement: tag => new NodeFixture(tag), createTextNode: text => new NodeFixture('#text', text), addEventListener() {} };
  globalThis.window = { addEventListener() {}, confirm: () => true, location: { href: 'https://test.example/baby', pathname: '/baby' } };
  const event = { id: '00000000-0000-4000-8000-000000000001', childId: 1, type: 'breastfeeding', startedAt: '2020-03-29T10:00:00.123Z', endedAt: null, details: { side: 'left' }, notes: 'original', revision: 1 };
  globalThis.fetch = async path => {
    if (path.endsWith('/csrf')) return Response.json({ userId: 1, token: 'test', access: 'write', admin: true });
    if (path.endsWith('/child')) return Response.json({ child: { id: 1 } });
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
    const edit = all(active).find(node => node.tag === 'button' && node.textContent === 'edit');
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
  globalThis.document = { createElement: tag => new NodeFixture(tag), createTextNode: text => new NodeFixture('#text', text), addEventListener() {} };
  globalThis.window = { addEventListener() {}, confirm: () => true, location: { href: 'https://test.example/baby', pathname: '/baby' } };
  const event = { id: '00000000-0000-4000-8000-000000000001', childId: 1, type: 'complementary_food', startedAt: '2020-03-29T10:00:00.000Z', endedAt: null, details: { food: 'Pear', grams: 0.0001 }, notes: '', revision: 1 };
  let patch;
  globalThis.fetch = async (path, options = {}) => {
    if (path.endsWith('/csrf')) return Response.json({ userId: 1, token: 'test', access: 'write', admin: true });
    if (path.endsWith('/child')) return Response.json({ child: { id: 1 } });
    if (options.method === 'PATCH') { patch = JSON.parse(options.body); return Response.json({ event }); }
    if (path.endsWith('/events/active')) return Response.json({ events: [] });
    return Response.json({ events: [event], next: null, sleepNeighbors: [] });
  };
  try {
    const { render } = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));
    const root = new NodeFixture('root'); await render(root, { signal: controller.signal });
    const history = all(root).find(node => node.id === 'baby-panel-history');
    const card = all(history).find(node => node.className === 'baby-care__event baby-care__complementary_food');
    await all(card).find(node => node.tag === 'button' && node.textContent === 'edit').fire('click');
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

test('household settings loads its module-local stylesheet and preserves authorization state', async () => {
  const originalDocument = globalThis.document, originalFetch = globalThis.fetch;
  const sourceUrl = new URL('../../modules/baby-care/settings.js', import.meta.url);
  let source = await readFile(sourceUrl, 'utf8');
  source = source.replace("import { t } from '/i18n.js';", "const t = key => key.split('.').at(-1);")
    .replace('import.meta.url', JSON.stringify(sourceUrl.href));
  globalThis.document = { createElement: tag => new NodeFixture(tag) };
  globalThis.fetch = async path => path.endsWith('/csrf')
    ? Response.json({ userId: 1, token: 'test', access: 'write', admin: true })
    : Response.json({ child: { id: 1 } });
  try {
    const { render } = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));
    const root = new NodeFixture('root'); await render(root, { section: 'household' });
    const sheet = all(root).find(node => node.tag === 'link');
    assert.equal(sheet.rel, 'stylesheet');
    assert.equal(sheet.href, new URL('./style.css', sourceUrl).href);
    const panel = all(root).find(node => node.className === 'baby-care-settings');
    assert.ok(panel);
    assert.equal(all(panel).find(node => node.tag === 'button').className, 'btn btn--danger-outline');
  } finally { globalThis.document = originalDocument; globalThis.fetch = originalFetch; }
});
