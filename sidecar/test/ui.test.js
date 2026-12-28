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

test('tab navigation and failed saves preserve drafts; explicit capture switches and in-flight writes are controlled', async () => {
  const originalDocument = globalThis.document, originalWindow = globalThis.window, originalFetch = globalThis.fetch;
  const controller = new AbortController();
  const sourceUrl = new URL('../../modules/baby-care/index.js', import.meta.url);
  let source = await readFile(sourceUrl, 'utf8');
  source = source.replace("import { getFormatLocale, t } from '/i18n.js';", "const getFormatLocale = () => 'en'; const t = key => key.split('.').at(-1);")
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
  source = source.replace("import { getFormatLocale, t } from '/i18n.js';", "const getFormatLocale = () => 'en'; const t = key => key.split('.').at(-1);")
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
    const date = find(node => node.tag === 'input' && node.type === 'date'); date.value = '2020-03-29'; await date.fire('change');
    const panel = find(node => node.id === 'baby-panel-history');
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
  source = source.replace("import { getFormatLocale, t } from '/i18n.js';", "const getFormatLocale = () => 'en'; const t = key => key.split('.').at(-1);")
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
