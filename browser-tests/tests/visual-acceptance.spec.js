import { test, expect } from '@playwright/test';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { contrastRatio, relativeLuminance } from '../color-contrast.js';
import { visualEvents } from '../fixtures/visual-data.js';

// Synthetic fixture expectations are independently calculated in visual-fixture.test.js.
const expected = { bottle: [342,394,360,498,450,502,454], food: [51,65,79,null,48,121,85], diapers: [5,6,7,8,9,5,6], sleep: [215,270,300,305,270,280,295] };
const reference = '2027-01-04T09:00:00.000Z';
const baseURL = 'http://127.0.0.1:13002';
const digest = value => createHash('sha256').update(value).digest('hex');
const names = {
  de: { tabs: ['Übersicht','Ernährung','Schlaf','Windeln','Tagesverlauf','Statistik'], actions: ['Stillen','Fläschchen','Beikost','Windel','Schlaf','Notiz'], day: 'Tag', week: 'Woche', date: 'Datum für Statistik', prev: 'Vorheriger Zeitraum', next: 'Nächster Zeitraum', more: 'Weitere zehn Einträge anzeigen', filter: 'Kategorie', cancel: 'Abbrechen', start: 'Starten', edit: 'Bearbeiten:', remove: 'Löschen:' },
  en: { tabs: ['Overview','Nutrition','Sleep','Diapers','Day history','Statistics'], actions: ['Breastfeeding','Bottle','Complementary food','Diaper','Sleep','Note'], day: 'Day', week: 'Week', date: 'Statistics date', prev: 'Previous period', next: 'Next period', more: 'Show ten more entries', filter: 'Category', cancel: 'Cancel', start: 'Start', edit: 'Edit:', remove: 'Delete:' },
};

test('isolated visual acceptance with deterministic synthetic data', async ({ browser }) => {
  test.setTimeout(600000);
  const output = resolve(process.env.BABY_CARE_VISUAL_OUTPUT || '');
  const prefix = resolve('browser-tests/.cache/ux-0002/visual-');
  if (!output.startsWith(prefix) || !/visual-[A-Za-z0-9]{8}$/.test(output)) throw Error('Run using the isolated visual acceptance host script');
  const candidate = process.env.BABY_CARE_VISUAL_CANDIDATE || '';
  if (!/^[a-f0-9]{64}$/.test(candidate)) throw Error('Missing candidate identity');
  await mkdir(output, { recursive: true, mode: 0o700 });
  const assets = Object.fromEntries(await Promise.all(['index.js','style.css','summary.js','time.js','locales/de.json','locales/en.json'].map(async name => [name, digest(await readFile(`modules/baby-care/${name}`))])));
  const fixtureHashes = Object.fromEntries(await Promise.all(['browser-tests/fixtures/preview-week.js','browser-tests/fixtures/visual-data.js','browser-tests/seed-visual.js','browser-tests/visual-clock.js'].map(async name => [name,digest(await readFile(name))])));
  const captures = [], checks = [], issues = [], responses = [], errors = [], geometryFailures = [];
  const quantityOnly = process.env.BABY_CARE_UX4_QUANTITY_ONLY === '1';
  const ux4Only = process.env.BABY_CARE_UX4_VISUAL === '1';
  const ux3Only = process.env.BABY_CARE_UX3_VISUAL === '1' || ux4Only;
  const periodOnly = process.env.BABY_CARE_UX3_PERIOD_ONLY === '1';
  const checkGeometry = (condition, detail) => { if (!condition) geometryFailures.push(detail); };
  let sequence = 0;
  const take = async (page, config, view, state) => {
    if (quantityOnly && !view.startsWith('quantity-')) return;
    if (periodOnly && view !== 'period' && !(view === 'statistics' && state === 'calendar')) return;
    if (ux4Only) {
      const keep = view === 'child-selector' && state === 'closed' || view === 'capture' ||
        view === 'dialog-2' && state === 'suggestions' || view === 'dialog-3' && ['meal-open','meal-filtered','suggestions','no-suggestions'].includes(state) ||
        view === 'sleep' && ['entries','current-awake'].includes(state) || view === 'statistics-nutrition' && state === 'side-ring' ||
        view === 'statistics-sleep' && state === 'timeline' || /^statistics-(bottle|food|sleep|diapers)$/.test(view) && state.startsWith('tooltip-');
      if (!keep) return;
    }
    if (ux3Only && !ux4Only && !view.startsWith('statistics-') && view !== 'statistics' && view !== 'child-selector' && view !== 'period') return;
    const name = `${String(++sequence).padStart(3,'0')}-${config.locale}-${config.theme}-${config.width}-${view}-${state}.png`;
    const data = periodOnly ? await page.locator('.baby-care__statistics-controls').first().screenshot({ path: join(output, name), animations: 'disabled' }) : await page.screenshot({ path: join(output, name), animations: 'disabled', fullPage: false });
    captures.push({ name, view, state, locale: config.locale, theme: config.theme, viewport: { width: config.width, height: 900 }, width: data.readUInt32BE(16), height: data.readUInt32BE(20), sha256: digest(data) });
  };
  for (const config of [{locale:'de',theme:'light',width:1280,full:true},{locale:'de',theme:'dark',width:390,full:true},{locale:'en',theme:'light',width:320},{locale:'en',theme:'dark',width:768}]) {
    const n = names[config.locale];
    const context = await browser.newContext({ baseURL, locale: config.locale === 'de' ? 'de-DE' : 'en-US', timezoneId:'Europe/Berlin', viewport:{width:config.width,height:900}, hasTouch:true });
    try {
      const login = await context.request.post('/api/v1/auth/login', { data: {username:'test-admin',password:'Synthetic-MVP-only-729!'} });
      expect(login.status()).toBe(200);
      if (ux3Only) {
        const csrf = (await login.json()).csrfToken;
        const sidecar = await context.request.get('/api/extensions/baby-care/csrf'); expect(sidecar.status()).toBe(200);
        const token = (await sidecar.json()).token;
        for (let i = 0; i < 2; i++) {
          const user = await context.request.post('/api/v1/auth/users', { headers: { origin: baseURL, 'x-csrf-token': csrf }, data: { username: `ux3-${config.width}-${i}`, display_name: 'Synthetic child with a very long identical name', password: 'Synthetic-MVP-only-729!', family_role: 'child' } });
          expect(user.status()).toBe(201);
          const body = await user.json(), id = body.user?.id ?? body.data?.id ?? body.id;
          const linked = await context.request.post('/api/extensions/baby-care/children', { headers: { origin: baseURL, 'x-baby-care-csrf': token }, data: { yuvomiUserId: id } });
          expect(linked.status()).toBe(201);
        }
      }
      const page = await context.newPage();
      await page.clock.setFixedTime(new Date(reference));
      await page.addInitScript(({ locale, theme }) => {
        localStorage.setItem('yuvomi-locale',locale); localStorage.setItem('yuvomi-theme',theme);
        window.__visualCsp = []; document.addEventListener('securitypolicyviolation', e => window.__visualCsp.push(e.violatedDirective));
      }, config);
      page.on('pageerror', e => errors.push(e.message));
      page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
      const tasks = [], sidecarTimes = [];
      page.on('response', response => {
        const path = new URL(response.url()).pathname;
        const match = path.match(/^\/api\/v1\/modules\/assets\/baby-care\/(index\.js|style\.css|summary\.js|time\.js|locales\/(?:de|en)\.json)$/);
        if (match) tasks.push((async () => { const status=response.status(), body=status===200?await response.body():null; responses.push({url:response.url(),method:response.request().method(),name:match[1],status,sha256:body===null?null:digest(body),bytes:body?.length??null,contentLength:response.headers()['content-length']??null,cacheControl:response.headers()['cache-control']??null,etag:response.headers()['etag']??null,lastModified:response.headers()['last-modified']??null,serviceWorker:response.fromServiceWorker()}); })());
        if (path === '/api/extensions/baby-care/statistics' && response.status() === 200) tasks.push((async () => { sidecarTimes.push((await response.json()).asOf); })());
      });
      await page.goto('/m/baby-care');
      await expect(page.getByRole('tab', {name:n.tabs[0],exact:true})).toBeVisible();
      if (ux3Only) {
        const selector = page.getByLabel(config.locale === 'de' ? 'Kind auswählen' : 'Select child');
        await expect(selector).toBeVisible();
        const names = await selector.locator('option').allTextContents();
        expect(names.filter(name => name.includes('Synthetic child with a very long identical name')).length).toBeGreaterThanOrEqual(2);
        await take(page, config, 'child-selector', 'closed');
        await selector.focus(); await expect(selector).toBeFocused(); await take(page, config, 'child-selector', 'focused');
      }
      expect(await page.evaluate(() => new Date().toISOString())).toBe(reference);
      expect(await page.evaluate(() => new Promise(resolve => { const timer = setInterval(() => { clearInterval(timer); resolve(new Date().toISOString()); }, 0); }))).toBe(reference);
      const changeTab = async index => { await page.getByRole('tab',{name:n.tabs[index],exact:true}).click(); const panel = page.getByRole('tabpanel',{name:n.tabs[index],exact:true}); await expect(panel).toBeVisible(); return panel; };
      if (quantityOnly) {
        const fixture = visualEvents(1);
        const nutrition = await changeTab(1);
        for (const [type, field, amount] of [['bottle','volume','90'],['complementary_food','foodGrams','35']]) {
          const entry = fixture.find(event => event.type === type && String(event.details[type === 'bottle' ? 'ml' : 'grams']) === amount && event.startedAt.startsWith('2027-01-04'));
          expect(entry).toBeTruthy();
          const card = nutrition.locator(`.baby-care__event[data-event-id="${entry.id}"]`); await expect(card).toHaveCount(1);
          await card.getByRole('button',{name:new RegExp(`^${n.edit}`)}).click();
          const dialog=page.locator('.baby-care__capture'), input=dialog.locator(`.baby-care__field--${field} input`), group=input.locator('..').locator('..').locator('.baby-care__suggestions');
          const selected=group.getByRole('button',{name:amount,exact:true}); await expect(input).toHaveValue(amount); await expect(selected).toBeVisible(); await expect(selected).toHaveAttribute('aria-pressed','true');
          const other=group.locator('button:visible').filter({hasNotText:new RegExp(`^${amount}$`)}).first(); await expect(other).toHaveAttribute('aria-pressed','false');
          const style=button=>button.evaluate(node=>({border:getComputedStyle(node).borderColor,background:getComputedStyle(node).backgroundColor}));
          expect(await style(selected)).not.toEqual(await style(other));
          await take(page,config,`quantity-${type.replaceAll('_','-')}`,'edit-selected');
          const next=(await other.textContent()).trim(); await input.fill(next); await expect(input).toHaveValue(next); await expect(other).toHaveAttribute('aria-pressed','true'); await expect(selected).toHaveAttribute('aria-pressed','false');
          await take(page,config,`quantity-${type.replaceAll('_','-')}`,'manual-change');
          const discard=page.waitForEvent('dialog').then(prompt=>prompt.accept()); await dialog.getByRole('button',{name:n.cancel,exact:true}).click(); await discard;
          await expect(dialog).toBeHidden();
          checks.push(`${config.locale}/${config.theme}/${config.width}: ${type} edit selection, manual change and visual state`);
        }
        expect(await page.evaluate(()=>window.__visualCsp)).toEqual([]); await Promise.all(tasks);
        expect(sidecarTimes.length).toBeGreaterThan(0); expect(sidecarTimes.every(time=>time===reference)).toBe(true);
        continue;
      }
      let panel = await changeTab(0);
      await expect(panel.locator('article').first()).toBeVisible();
      const actions=page.locator('.baby-care__actions button');
      if (ux4Only) {
        const zone = page.locator('.baby-care__capture-zone');
        const surface = await zone.evaluate(node => ({ background:getComputedStyle(node).backgroundColor, border:getComputedStyle(node).borderStyle }));
        expect(surface.background).toBe('rgba(0, 0, 0, 0)'); expect(surface.border).toBe('none');
        const card = zone.locator('.baby-care__actions'); await expect(card).toBeVisible();
        expect(await card.evaluate(node => getComputedStyle(node).backgroundColor)).not.toBe('rgba(0, 0, 0, 0)');
        await expect(zone.locator('h2')).not.toBeHidden(); await expect(card.locator('h2')).toHaveCount(0);
        const selector = page.getByLabel(config.locale === 'de' ? 'Kind auswählen' : 'Select child');
        await expect(page.locator('.baby-care__profile-avatar')).toBeVisible(); await expect(page.locator('.baby-care__profile-chevron')).toBeVisible();
        await expect(selector).toBeVisible(); await take(page,config,'capture','actions');
      }
      const contextInfo = `${config.width}×900 ${config.locale}/${config.theme}`;
      await expect(actions, `${contextInfo}: six capture actions`).toHaveCount(6);
      const actionBoxes=await actions.evaluateAll(nodes=>nodes.map(node=>{
        const r=node.getBoundingClientRect(), style=getComputedStyle(node), grid=getComputedStyle(node.parentElement);
        const parts=[];
        for(const child of node.childNodes) {
          if(child.nodeType===Node.TEXT_NODE && child.textContent.trim()) { const range=document.createRange(); range.selectNodeContents(child); for(const rect of range.getClientRects()) parts.push({kind:'text',left:rect.left,right:rect.right,top:rect.top,bottom:rect.bottom}); }
          if(child.nodeType===Node.ELEMENT_NODE) { const rect=child.getBoundingClientRect(); parts.push({kind:'icon',left:rect.left,right:rect.right,top:rect.top,bottom:rect.bottom}); }
        }
        return {name:node.textContent.trim(),width:r.width,height:r.height,left:r.left,right:r.right,top:r.top,bottom:r.bottom,scrollWidth:node.scrollWidth,clientWidth:node.clientWidth,scrollHeight:node.scrollHeight,clientHeight:node.clientHeight,parts,style:{display:style.display,padding:style.padding,gap:style.gap,fontSize:style.fontSize,boxSizing:style.boxSizing,gridColumns:grid.gridTemplateColumns}};
      }));
      for (const box of actionBoxes) {
        const detail=`${contextInfo}: capture button ${JSON.stringify(box)}`;
        checkGeometry(box.width>=44, `${detail}: width below 44 CSS px`);
        checkGeometry(box.height>=44, `${detail}: height below 44 CSS px`);
        checkGeometry(box.scrollWidth<=box.clientWidth, `${detail}: horizontal content overflow`);
        checkGeometry(box.scrollHeight<=box.clientHeight, `${detail}: vertical content overflow`);
        for(const part of box.parts) checkGeometry(part.left>=box.left && part.right<=box.right && part.top>=box.top && part.bottom<=box.bottom, `${detail}: ${part.kind} outside button bounds`);
      }
      for(let i=0;i<actionBoxes.length;i++) for(let j=i+1;j<actionBoxes.length;j++) {
        const a=actionBoxes[i], b=actionBoxes[j];
        checkGeometry(Math.min(a.right,b.right)<=Math.max(a.left,b.left) || Math.min(a.bottom,b.bottom)<=Math.max(a.top,b.top), `${contextInfo}: overlapping capture buttons ${JSON.stringify({a,b})}`);
      }
      await take(page,config,'overview','top');
      if (config.full) {
        const more = panel.getByRole('button',{name:n.more,exact:true});
        await expect(more).toBeVisible(); await more.click();
        await expect(panel.locator('article').filter({hasText:'Synthetic note'})).toHaveCount(12);
        await panel.locator('article').filter({hasText:'Synthetic note'}).last().scrollIntoViewIfNeeded(); await take(page,config,'overview','pagination');
        for (const [index,view] of [[1,'nutrition'],[2,'sleep'],[3,'diapers'],[4,'history']]) {
          panel = await changeTab(index); await take(page,config,view,'top');
          const card = panel.locator('article').first(); if (await card.count()) { await card.scrollIntoViewIfNeeded(); await take(page,config,view,'entries'); }
        }
        panel = await changeTab(4);
        await panel.getByLabel(n.filter).selectOption('bottle');
        const cards = panel.locator('article'); await expect(cards).not.toHaveCount(0);
        for (const card of await cards.all()) for (const action of [n.edit,n.remove]) {
          const button = card.getByRole('button',{name:new RegExp(`^${action}`)}); await expect(button).toBeVisible(); await expect(button.locator('svg')).toBeVisible();
        }
        checks.push(`${config.locale}/${config.width}: action icons immediately after filter`);
        await take(page,config,'history','filter');
      }
      panel = await changeTab(5);
      for (const [index,category] of [[0,'nutrition'],[1,'sleep'],[2,'diapers']]) {
        await panel.getByRole('button',{name:n.tabs[index+1],exact:true}).click();
        await panel.getByRole('button',{name:n.day,exact:true}).click();
        const region = panel.locator('.baby-care__section:visible').filter({has:page.getByRole('heading',{name:n.tabs[index+1],exact:true})});
        await expect(region.locator('.baby-care__metrics')).toBeVisible();
        await take(page,config,`statistics-${category}`,'day');
        if (index===1) {
          const timeline=region.locator('.baby-care__timeline'); await expect(timeline).toBeVisible();
          await expect(timeline.locator('.baby-care__timeline-ongoing')).toBeVisible();
          await expect(timeline.locator('.baby-care__timeline-sleep')).not.toHaveCount(0);
          await expect(region.locator('.baby-care__legend span').filter({hasText:config.locale==='de'?'Unbekannt':'Unknown'})).not.toHaveCount(0);
          await timeline.scrollIntoViewIfNeeded(); await take(page,config,'statistics-sleep','timeline');
        }
      }
      await take(page,config,'period','day');
      await panel.getByRole('button',{name:n.week,exact:true}).click();
      await panel.getByRole('button',{name:n.prev,exact:true}).click();
      await expect(panel.locator('.baby-care__period-label')).toContainText('2026');
      await expect(panel.locator('.baby-care__period-label')).toContainText('2027');
      const periodNavigation = panel.locator('.baby-care__period-navigation');
      const periodSummary = periodNavigation.locator('summary');
      const accessibleDate = await periodSummary.getAttribute('aria-label');
      expect(accessibleDate).toContain('2026'); expect(accessibleDate).toContain('2027');
      for (const width of [320, 390]) {
        await page.setViewportSize({ width, height: 900 });
        const geometry = await periodNavigation.evaluate(node => {
          const box = element => { const r = element.getBoundingClientRect(); return { left:r.left, right:r.right, top:r.top, bottom:r.bottom, width:r.width, height:r.height }; };
          const [previous, picker, next] = node.children, summary = picker.querySelector('summary');
          const main = document.querySelector('#main-content');
          const overflow = document.documentElement.scrollWidth > document.documentElement.clientWidth ? [...document.querySelectorAll('body *')].flatMap(element => {
            const rect = element.getBoundingClientRect(), style = getComputedStyle(element);
            if (!rect.width || !rect.height || style.visibility === 'hidden' || (rect.right <= innerWidth + 1 && rect.left >= -1)) return [];
            const parent = element.parentElement, parentStyle = parent && getComputedStyle(parent);
            return [{ tag:element.tagName, id:element.id, className:typeof element.className === 'string' ? element.className : element.className.baseVal, box:box(element), scrollWidth:element.scrollWidth, clientWidth:element.clientWidth, position:style.position, overflowX:style.overflowX, transform:style.transform, parent:parent ? (typeof parent.className === 'string' ? parent.className : parent.className.baseVal) : null, parentOverflowX:parentStyle?.overflowX }];
          }).sort((a,b) => b.box.right - a.box.right).slice(0,30) : [];
          return { navigation:box(node), previous:box(previous), summary:box(summary), next:box(next), summaryScroll:summary.scrollWidth, summaryClient:summary.clientWidth, documentScroll:document.documentElement.scrollWidth, documentClient:document.documentElement.clientWidth, main:main ? {box:box(main), scrollWidth:main.scrollWidth, clientWidth:main.clientWidth, overflowX:getComputedStyle(main).overflowX} : null, overflow };
        });
        const { previous, summary, next, navigation } = geometry;
        expect(previous.width, JSON.stringify(geometry)).toBeGreaterThanOrEqual(44); expect(previous.height).toBeGreaterThanOrEqual(44);
        expect(next.width).toBeGreaterThanOrEqual(44); expect(next.height).toBeGreaterThanOrEqual(44);
        expect(previous.right).toBeLessThanOrEqual(summary.left + 1); expect(summary.right).toBeLessThanOrEqual(next.left + 1);
        expect(previous.top).toBeLessThan(summary.bottom); expect(previous.bottom).toBeGreaterThan(summary.top);
        expect(next.top).toBeLessThan(summary.bottom); expect(next.bottom).toBeGreaterThan(summary.top);
        expect(summary.left).toBeGreaterThanOrEqual(navigation.left); expect(summary.right).toBeLessThanOrEqual(navigation.right);
        expect(geometry.summaryScroll).toBeLessThanOrEqual(geometry.summaryClient);
        expect(geometry.main.scrollWidth).toBeLessThanOrEqual(geometry.main.clientWidth);
        // Yuvomi repositions its animated navigation indicator asynchronously after viewport changes.
        await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth), { message: `${config.locale}/${config.theme}/${width}: ${JSON.stringify(geometry)}` }).toBeLessThanOrEqual(geometry.documentClient);
        const previousButton = panel.getByRole('button', { name:n.prev, exact:true });
        await previousButton.focus(); await page.keyboard.press('Tab'); await expect(periodSummary).toBeFocused();
        await page.keyboard.press('Shift+Tab'); await expect(previousButton).toBeFocused();
        expect(await previousButton.evaluate(node => getComputedStyle(node).outlineStyle)).not.toBe('none');
      }
      await page.setViewportSize({ width:config.width, height:900 });
      await take(page,config,'period','week');
      for (const [index,category] of [[0,'nutrition'],[1,'sleep'],[2,'diapers']]) {
        await panel.getByRole('button',{name:n.tabs[index+1],exact:true}).click();
        const region = panel.locator('.baby-care__section:visible').filter({has:page.getByRole('heading',{name:n.tabs[index+1],exact:true})});
        const charts = region.locator('.baby-care__line-chart'); await expect(charts).toHaveCount(index===0?2:1);
        await take(page,config,`statistics-${category}`,'week');
        for (const [chartIndex,chart] of (await charts.all()).entries()) {
          await chart.scrollIntoViewIfNeeded();
          const stats = await chart.evaluate(node => ({box:node.getBoundingClientRect().toJSON(),ns:node.querySelector('svg')?.namespaceURI,lines:node.querySelectorAll('.baby-care__line-color').length,axis:node.querySelectorAll('.baby-care__line-axis').length}));
          expect(stats.box.width).toBeGreaterThan(0); expect(stats.box.height).toBeGreaterThan(0); expect(stats.ns).toBe('http://www.w3.org/2000/svg'); expect(stats.lines).toBeGreaterThan(0); expect(stats.axis).toBe(2);
          const series = index===0 ? (chartIndex===0?'bottle':'food') : category;
          const points = chart.locator('..').locator('.baby-care__line-point');
          await expect(points).toHaveCount(expected[series].filter(v=>v!==null).length);
          const markers=chart.locator('.baby-care__line-marker'); await expect(markers).toHaveCount(expected[series].filter(v=>v!==null).length);
          for (const marker of await markers.all()) await expect(marker).toBeVisible();
          const labels = await points.evaluateAll(nodes => nodes.map(node=>node.getAttribute('aria-label')));
          let j=0; for (const [day,value] of expected[series].entries()) if (value!==null) {
            const label=labels[j++]; expect(label).toContain(String(day<4?28+day:day-3));
            if (series==='bottle'||series==='food') expect(label).toMatch(new RegExp(`${value}\\s*${series==='bottle'?'ml':'g'}`));
            if (series==='diapers') expect(label).toContain(String(value));
            if (series==='sleep') {
              const fmt = unit => new Intl.NumberFormat(config.locale, {style:'unit',unit,unitDisplay:'short'});
              const duration = [Math.floor(value / 60) ? fmt('hour').format(Math.floor(value / 60)) : '', value % 60 ? fmt('minute').format(value % 60) : ''].filter(Boolean).join(' ');
              expect(label).toContain(duration);
            }
          }
          const graph=chart.locator('..'), readout=chart.locator('.baby-care__chart-tooltip');
          const exactValue = day => {
            const value=expected[series][day];
            if(series==='sleep') { const fmt=unit=>new Intl.NumberFormat(config.locale,{style:'unit',unit,unitDisplay:'short'}); return [Math.floor(value/60)?fmt('hour').format(Math.floor(value/60)):'',value%60?fmt('minute').format(value%60):''].filter(Boolean).join(' '); }
            if(series==='diapers') return `${value} ${config.locale==='de'?'Windeln':'Diapers'}`;
            return `${value}\u00a0${series==='bottle'?'ml':'g'}`;
          };
          const assertPoint = async day => { await expect(readout.locator('.baby-care__tooltip-value')).toHaveText(exactValue(day)); await expect(readout.locator('.baby-care__tooltip-date')).not.toBeEmpty(); };
          await expect(graph.locator('.baby-care__line-labels > .baby-care__weekday')).toHaveCount(7);
          // Pointer behavior is tested before any focus, keyboard or touch action on this chart.
          const beforePointer = await chart.boundingBox();
          await page.mouse.move(Math.max(0, beforePointer.x - 5), beforePointer.y + beforePointer.height / 2);
          await expect(readout).toBeHidden();
          for (const day of [0, 1]) {
            const marker = markers.nth(day), position = await marker.boundingBox();
            await page.mouse.move(position.x + position.width / 2, position.y + position.height / 2);
            await expect(readout).toBeVisible();
            await expect(readout.locator('.baby-care__tooltip-date')).toHaveCount(1);
            await expect(readout.locator('.baby-care__tooltip-value')).toHaveCount(1);
            await assertPoint(day);
            const contrast = await readout.evaluate(node => ({ background:getComputedStyle(node).backgroundColor, date:getComputedStyle(node.querySelector('.baby-care__tooltip-date')).color, value:getComputedStyle(node.querySelector('.baby-care__tooltip-value')).color }));
            expect(contrastRatio(contrast.date,contrast.background)).toBeGreaterThanOrEqual(4.5); expect(contrastRatio(contrast.value,contrast.background)).toBeGreaterThanOrEqual(4.5);
            const date = new Date(Date.UTC(2026, 11, 28 + day, 12));
            const dateText = new Intl.DateTimeFormat(config.locale, { dateStyle:'medium', timeZone:'Europe/Berlin' }).format(date);
            await expect(readout).toContainText(dateText);
            const value = expected[series][day];
            if (series === 'sleep') {
              const fmt = unit => new Intl.NumberFormat(config.locale, {style:'unit',unit,unitDisplay:'short'});
              const duration = [Math.floor(value / 60) ? fmt('hour').format(Math.floor(value / 60)) : '', value % 60 ? fmt('minute').format(value % 60) : ''].filter(Boolean).join(' ');
              await expect(readout).toContainText(duration);
            } else if (series === 'diapers') await expect(readout.locator('.baby-care__tooltip-value')).toHaveText(`${value} ${config.locale === 'de' ? 'Windeln' : 'Diapers'}`);
            else await expect(readout).toHaveText(new RegExp(`${value}\\s*${series === 'bottle' ? 'ml' : 'g'}`));
            const outer = await chart.boundingBox(), inner = await readout.boundingBox();
            expect(inner.x).toBeGreaterThanOrEqual(outer.x - 1); expect(inner.x + inner.width).toBeLessThanOrEqual(outer.x + outer.width + 1);
            expect(inner.y).toBeGreaterThanOrEqual(outer.y - 1); expect(inner.y + inner.height).toBeLessThanOrEqual(outer.y + outer.height + 1);
          }
          const afterPointer = await chart.boundingBox();
          expect(afterPointer).toEqual(beforePointer);
          await page.mouse.move(Math.max(0, afterPointer.x - 5), afterPointer.y + afterPointer.height / 2);
          await expect(readout).toBeHidden();
          const point=points.first(); await point.focus(); await page.keyboard.press('Enter'); await assertPoint(0); const box=await chart.boundingBox(); await page.mouse.move(box.x + box.width / 14, box.y + box.height / 2); await assertPoint(0); await page.touchscreen.tap(box.x + box.width / 14, box.y + box.height / 2); await assertPoint(0);
          if (ux3Only) {
            await expect(chart.locator('.baby-care__line-targets, .baby-care__chart-readout')).toHaveCount(0);
            for (const [edge, target] of [['first', points.first()], ['last', points.last()]]) {
              await target.focus(); await assertPoint(Number(await target.getAttribute('data-day-index')));
              const outer = await chart.boundingBox(), inner = await readout.boundingBox();
              expect(inner.x).toBeGreaterThanOrEqual(outer.x - 1); expect(inner.x + inner.width).toBeLessThanOrEqual(outer.x + outer.width + 1);
              expect(inner.y).toBeGreaterThanOrEqual(outer.y - 1); expect(inner.y + inner.height).toBeLessThanOrEqual(outer.y + outer.height + 1);
              await take(page,config,`statistics-${series}`,`tooltip-${edge}`);
            }
          }
          for (const width of [320,390,768,1280]) {
            await page.setViewportSize({width,height:900});
            if (ux3Only) {
              await chart.scrollIntoViewIfNeeded();
              for (const target of [points.first(), points.last()]) {
                const day = Number(await target.getAttribute('data-day-index'));
                const area = await chart.boundingBox();
                const x = area.x + area.width * (50 + 100 * day) / 700, y = area.y + area.height / 2;
                // Move from another day: after keyboard focus, a stationary pointer must not select a different point.
                await page.mouse.move(area.x + area.width / 2, y);
                await page.mouse.move(x, y); await assertPoint(day);
                await page.touchscreen.tap(x, y); await assertPoint(day);
                const tip = await readout.boundingBox();
                expect(tip.x).toBeGreaterThanOrEqual(area.x - 1); expect(tip.x + tip.width).toBeLessThanOrEqual(area.x + area.width + 1);
                expect(tip.y).toBeGreaterThanOrEqual(area.y - 1); expect(tip.y + tip.height).toBeLessThanOrEqual(area.y + area.height + 1);
              }
            }
            const geometryContext = `${width}×900 ${config.locale}/${config.theme}`;
            const targetBoxes=await points.evaluateAll(nodes => nodes.map(node => { const r=node.getBoundingClientRect(); return {name:node.getAttribute('aria-label'),left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:r.width,height:r.height,scrollWidth:node.scrollWidth,clientWidth:node.clientWidth}; }));
            for(const target of targetBoxes) {
              const detail=`${geometryContext}: ${series} chart target ${JSON.stringify(target)}`;
              checkGeometry(target.width>=44, `${detail}: width below 44 CSS px`);
              checkGeometry(target.height>=44, `${detail}: height below 44 CSS px`);
              checkGeometry(target.scrollWidth<=target.clientWidth, `${detail}: horizontal content overflow`);
            }
            const geometry = await graph.evaluate(node => ({client:node.clientWidth,total:node.scrollWidth,left:node.getBoundingClientRect().left,labels:[...node.querySelectorAll('.baby-care__line-labels > .baby-care__weekday')].map(label => { const r=label.getBoundingClientRect(), shown=[...label.children].find(child=>getComputedStyle(child).display!=='none'), text=shown?.getBoundingClientRect(); return {name:shown?.textContent,variant:shown?.className,left:r.left,right:r.right,textLeft:text?.left,textRight:text?.right,scrollWidth:label.scrollWidth,clientWidth:label.clientWidth}; }), markers:[...node.querySelectorAll('.baby-care__line-marker')].map(marker=>{const r=marker.getBoundingClientRect();return {index:Number(marker.getAttribute('data-day-index')),center:(r.left+r.right)/2};}), axis:(()=>{const axis=node.parentElement.querySelector('.baby-care__chart-scale'), r=axis.getBoundingClientRect();return {left:r.left,right:r.right,scrollWidth:axis.scrollWidth,clientWidth:axis.clientWidth};})()}));
            checkGeometry(geometry.total<=geometry.client, `${geometryContext}: ${series} plot overflow ${JSON.stringify(geometry)}`);
            checkGeometry(geometry.axis.scrollWidth<=geometry.axis.clientWidth && geometry.axis.right<=geometry.left, `${geometryContext}: ${series} y-axis overflow or overlap ${JSON.stringify(geometry.axis)}`);
            const compact=geometry.labels[0]?.variant==='baby-care__weekday--compact';
            const expectedWeekdays=config.locale==='de'?['Mo','Di','Mi','Do','Fr','Sa','So']:compact?['Mo','Tu','We','Th','Fr','Sa','Su']:['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];
            for(const [index,item] of geometry.labels.entries()) {
              const detail=`${geometryContext}: ${series} weekday label ${JSON.stringify(item)}`;
              checkGeometry(item.name===expectedWeekdays[index], `${detail}: wrong localized weekday`);
              checkGeometry(item.scrollWidth<=item.clientWidth && item.textLeft>=item.left && item.textRight<=item.right, `${detail}: horizontal content overflow`);
              checkGeometry(item.right>item.left, `${detail}: no positive width`);
              if(index) checkGeometry(item.left>=geometry.labels[index-1].right, `${detail}: overlaps ${JSON.stringify(geometry.labels[index-1])}`);
            }
            for(const marker of geometry.markers) { const label=geometry.labels[marker.index]; checkGeometry(!!label && Math.abs(marker.center-(label.left+label.right)/2)<=1, `${geometryContext}: ${series} point and weekday misaligned ${JSON.stringify({marker,label})}`); }
          }
          await page.setViewportSize({width:config.width,height:900});
          const plotBox=await chart.boundingBox();
          await chart.hover({position:{x:plotBox.width/14,y:plotBox.height/2}}); await assertPoint(0);
          await chart.tap({position:{x:plotBox.width/14,y:plotBox.height/2}}); await assertPoint(0);
          const axisTicks = await chart.locator('..').locator('..').locator('.baby-care__axis-number').count();
          expect(axisTicks).toBeGreaterThanOrEqual(2);
          await expect(chart.locator('.baby-care__line-guide')).toHaveCount(Math.max(0, axisTicks - 1));
          const alignment = await chart.evaluate(node => {
            const plot = node.parentElement.parentElement;
            const center = element => { const r = element.getBoundingClientRect(); return (r.top + r.bottom) / 2; };
            const ticks = [...plot.querySelectorAll('.baby-care__axis-number')].map(center).sort((a,b) => a-b);
            const lines = [...node.querySelectorAll('.baby-care__line-axis, .baby-care__line-guide')].filter(line => line.getAttribute('y1') === line.getAttribute('y2')).map(center).sort((a,b) => a-b);
            return { ticks, lines };
          });
          expect(alignment.lines).toHaveLength(alignment.ticks.length);
          alignment.lines.forEach((value, i) => expect(Math.abs(value - alignment.ticks[i]), `axis line ${i} alignment`).toBeLessThanOrEqual(1));
          await take(page,config,`chart-${series}`,'full');
          const card=chart.locator('..').locator('..').locator('..'); await card.locator('details summary').click(); await expect(card.locator('details li')).toHaveCount(7);
          checks.push(`${config.locale}/${config.width}: ${series} chart, axis, points, interaction, seven exact values`);
        }
        if(index===0) {
          const ring=region.locator('.baby-care__side-ring'); await expect(ring).toBeVisible();
          expect(await ring.evaluate(node=>getComputedStyle(node).backgroundImage)).toContain('conic-gradient');
          await expect(ring).toContainText('36'); await expect(ring).toHaveAttribute('aria-label', /36/);
          const legend=region.locator('.baby-care__side-counts li'); await expect(legend).toHaveCount(3);
          await expect(legend.nth(0)).toContainText('18'); await expect(legend.nth(1)).toContainText('18');
          await expect(region.locator('.baby-care__side-counts')).toContainText('8');
          const colors=await legend.evaluateAll(nodes=>nodes.map(node=>getComputedStyle(node,'::before').backgroundColor)); expect(new Set(colors).size).toBe(3);
          await ring.scrollIntoViewIfNeeded(); await take(page,config,'statistics-nutrition','side-ring');
        }
      }
      if (ux3Only) {
        const currentWeek = panel.getByRole('button', { name: config.locale === 'de' ? 'Diese Woche' : 'This week', exact: true });
        await expect(currentWeek).toBeEnabled(); await currentWeek.click();
        await expect(currentWeek).toBeDisabled();
        await panel.getByRole('button', { name: n.day, exact: true }).click();
        await panel.getByRole('button', { name: n.prev, exact: true }).click();
        const currentDay = panel.getByRole('button', { name: config.locale === 'de' ? 'Heute' : 'Today', exact: true });
        await expect(currentDay).toBeEnabled(); await currentDay.click(); await expect(currentDay).toBeDisabled();
        await panel.getByRole('button', { name: n.week, exact: true }).click();
      }
      await panel.locator('.baby-care__period-picker summary').click(); await expect(panel.getByLabel(n.date, { exact: true })).toBeVisible(); await take(page,config,'statistics','calendar');
      await panel.getByLabel(n.date, { exact: true }).fill('2027-01-04'); await expect(panel.getByRole('button',{name:n.next,exact:true})).toBeDisabled();
      await expect(panel.locator('.baby-care__section:visible .baby-care__line-labels > .baby-care__weekday').filter({hasText:'*'})).toHaveCount(6);
      await expect(panel.locator('.baby-care__section:visible .baby-care__line-point')).toHaveCount(1);
      if(config.full) {
        for(const [index,action] of n.actions.entries()) {
          await page.locator('.baby-care__actions').getByRole('button',{name:action,exact:true}).click();
          const dialog=page.locator('.baby-care__capture'); await expect(dialog).toBeVisible();
          if(index===4) await expect(dialog.getByRole('button',{name:n.start,exact:true})).toBeVisible();
          if (ux4Only && (index === 1 || index === 2)) {
            const groups = dialog.locator('.baby-care__suggestions:visible');
            await expect(groups).toHaveCount(1);
            let choice;
            if (index === 2) {
              const food = dialog.getByRole('combobox'); await food.focus();
              const list = dialog.getByRole('listbox'); await expect(list).toBeVisible();
              await take(page,config,`dialog-${index+1}`,'meal-open');
              const before = await dialog.boundingBox(); await food.fill('Pe');
              await expect(list.getByRole('option', {name:'Pear', exact:true})).toBeVisible();
              await expect(list.getByRole('option', {name:'Carrot', exact:true})).toHaveCount(0);
              await take(page,config,`dialog-${index+1}`,'meal-filtered');
              const after = await dialog.boundingBox(); expect(after.height).toBe(before.height);
              const bounds = await list.boundingBox(); expect(bounds.x).toBeGreaterThanOrEqual(0); expect(bounds.x+bounds.width).toBeLessThanOrEqual(config.width);
              await food.press('ArrowDown'); await food.press('Enter'); choice = 'Pear';
              await expect(food).toHaveValue(choice); await expect(list).toBeHidden(); await expect(dialog).toBeVisible();
            }
            for (const width of [320,390,768,1280]) {
              await page.setViewportSize({width,height:900});
              const geometry = await groups.first().evaluate(node => {
                const box=node.getBoundingClientRect(), buttons=[...node.querySelectorAll('button')].filter(button=>getComputedStyle(button).display!=='none').map(button=>{ const r=button.getBoundingClientRect(); return {width:r.width,height:r.height,top:r.top,right:r.right,scroll:button.scrollWidth,client:button.clientWidth}; });
                return {width:box.width,right:box.right,scroll:node.scrollWidth,client:node.clientWidth,buttons};
              });
              expect(geometry.scroll).toBeLessThanOrEqual(geometry.client);
              expect(geometry.buttons.length).toBeGreaterThan(0);
              if (geometry.width <= 304) expect(geometry.buttons.length).toBeLessThanOrEqual(3);
              for (const button of geometry.buttons) { expect(button.width).toBeGreaterThanOrEqual(44); expect(button.height).toBeGreaterThanOrEqual(44); expect(button.scroll).toBeLessThanOrEqual(button.client); expect(button.right).toBeLessThanOrEqual(geometry.right+1); expect(Math.abs(button.top-geometry.buttons[0].top)).toBeLessThanOrEqual(1); }
              if (width === 320 || width === 1280) await take(page,{...config,width},`dialog-${index+1}`,'suggestions');
            }
            await page.setViewportSize({width:config.width,height:900});
            const first = groups.first().locator('button:visible').first(); const amount = (await first.textContent()).trim();
            const input = index === 1 ? dialog.locator('.baby-care__field--volume input') : dialog.locator('.baby-care__field--foodGrams input');
            await first.click(); await expect(input).toHaveValue(amount); await expect(dialog).toBeVisible();
            if (index === 2) await expect(dialog.getByRole('combobox')).toHaveValue(choice);
            await take(page,config,`dialog-${index+1}`,'suggestions');
            const discard = page.waitForEvent('dialog').then(confirmation => confirmation.accept());
            await dialog.getByRole('button',{name:n.cancel,exact:true}).click(); await discard; await expect(dialog).toBeHidden();
            continue;
          }
          await take(page,config,`dialog-${index+1}`,'open');
          await dialog.getByRole('button',{name:n.cancel,exact:true}).click(); await expect(dialog).toBeHidden();
        }
        await page.locator('.baby-care__actions').getByRole('button',{name:n.actions[0],exact:true}).click();
        let dialog=page.locator('.baby-care__capture');
        await expect(dialog.getByRole('button',{name:n.start,exact:true})).toBeVisible();
        await dialog.locator('select').first().selectOption('knownEnd');
        await take(page,config,'dialog-breastfeeding','completed');
        const discard = page.waitForEvent('dialog').then(async confirmation => { expect(confirmation.type()).toBe('confirm'); await confirmation.accept(); });
        await dialog.getByRole('button',{name:n.cancel,exact:true}).click();
        await discard;
        await page.locator('.baby-care__actions').getByRole('button',{name:n.actions[4],exact:true}).click();
        dialog=page.locator('.baby-care__capture');
        const primary=dialog.getByRole('button',{name:n.start,exact:true});
        const colors=() => primary.evaluate(node=>({background:getComputedStyle(node).backgroundColor,color:getComputedStyle(node).color}));
        const normal=await colors(); await primary.hover();
        await primary.evaluate(async node=>{await Promise.all(node.getAnimations().filter(a=>a instanceof CSSTransition && a.transitionProperty==='background-color').map(a=>a.finished.catch(()=>{})));});
        const hover=await colors(); expect(contrastRatio(normal.color,normal.background)).toBeGreaterThanOrEqual(4.5); expect(contrastRatio(hover.color,hover.background)).toBeGreaterThanOrEqual(4.5);
        expect(relativeLuminance(hover.background)).toBeLessThan(relativeLuminance(normal.background));
        await take(page,config,'dialog-sleep','primary-hover');
        await dialog.getByRole('button',{name:n.cancel,exact:true}).focus(); await page.keyboard.press('Tab'); await expect(primary).toBeFocused();
        const outline=await primary.evaluate(node=>getComputedStyle(node).outlineStyle); expect(outline).not.toBe('none');
        await take(page,config,'dialog-sleep','primary-focus');
        checks.push(`${config.locale}/${config.width}: primary normal and hover contrast; keyboard focus`);
        await dialog.locator('input[type="datetime-local"]').nth(1).fill('2027-01-05T10:00');
        await dialog.locator('button[type="submit"]').click();
        await expect(dialog.locator('.baby-care__form-status')).toContainText(config.locale==='de'?'Zukunft':'future');
        await take(page,config,'dialog-sleep','future-validation');
        const cancelInvalid=page.waitForEvent('dialog').then(async confirmation=>{expect(confirmation.type()).toBe('confirm'); await confirmation.accept();});
        await dialog.getByRole('button',{name:n.cancel,exact:true}).click();
        await cancelInvalid;
        panel=await changeTab(4);
        await panel.getByLabel(n.filter).selectOption('all');
        const note=panel.locator('article').filter({hasText:'Synthetic note 12'});
        await expect(note).toHaveCount(1);
        await note.getByRole('button',{name:new RegExp(`^${n.edit}`)}).click();
        dialog=page.locator('.baby-care__capture'); await expect(dialog).toBeVisible(); await take(page,config,'dialog','edit');
        await dialog.getByRole('button',{name:n.cancel,exact:true}).click();
        const deletion = page.waitForEvent('dialog').then(async confirmation => { expect(confirmation.type()).toBe('confirm'); await confirmation.dismiss(); });
        await note.getByRole('button',{name:new RegExp(`^${n.remove}`)}).click();
        await deletion;
        await expect(note).toBeVisible(); checks.push(`${config.locale}/${config.width}: edit opened; delete confirmation dismissed without deletion`);
      }
      if (ux4Only && config.width === 320) {
        const selector = page.getByLabel('Select child', { exact:true });
        const original = await selector.inputValue(), empty = await selector.locator('option').last().getAttribute('value');
        expect(empty).not.toBe(original); await selector.selectOption(empty);
        const action = page.locator('.baby-care__actions').getByRole('button', {name:'Complementary food', exact:true});
        await expect(action).toBeEnabled(); await action.click();
        const dialog = page.locator('.baby-care__capture'), food = dialog.getByRole('combobox');
        await food.focus(); await expect(dialog.getByRole('listbox')).toBeHidden();
        await expect(dialog.locator('.baby-care__suggestions:visible')).toHaveCount(0);
        await take(page,config,'dialog-3','no-suggestions');
        await dialog.getByRole('button',{name:'Cancel',exact:true}).click(); await selector.selectOption(original);
      }
      if (ux4Only && config.width === 768) {
        const selected = await page.getByLabel('Select child', { exact:true }).inputValue();
        const api = '/api/extensions/baby-care';
        const csrf = await context.request.get(`${api}/csrf`); expect(csrf.status()).toBe(200);
        const token = (await csrf.json()).token;
        const active = await context.request.get(`${api}/events/active?childId=${selected}`); expect(active.status()).toBe(200);
        const original = (await active.json()).events.find(event => event.type === 'sleep'); expect(original).toBeTruthy();
        const event = { id:original.id, childId:original.childId, type:original.type, startedAt:original.startedAt, endedAt:'2027-01-04T08:45:00.000Z', details:original.details, notes:original.notes };
        const headers = { origin:baseURL, 'x-baby-care-csrf':token };
        const stopped = await context.request.patch(`${api}/events/${original.id}`, { headers, data:{revision:original.revision,event} }); expect(stopped.status()).toBe(200);
        try {
          await page.reload();
          let selectedPanel = await changeTab(2);
          const wake = selectedPanel.locator('.baby-care__wake').filter({ hasText:'Awake for' }); await expect(wake).toBeVisible();
          await wake.scrollIntoViewIfNeeded(); await take(page,config,'sleep','current-awake');
          selectedPanel = await changeTab(0); await expect(selectedPanel.locator('.baby-care__wake').filter({hasText:'Awake for'})).toBeVisible();
        } finally {
          const revision = (await stopped.json()).event.revision;
          const restored = await context.request.patch(`${api}/events/${original.id}`, { headers, data:{revision,event:{...event,endedAt:null}} });
          expect(restored.status()).toBe(200);
        }
      }
      expect(await page.evaluate(()=>window.__visualCsp)).toEqual([]);
      await Promise.all(tasks);
      expect(sidecarTimes.length).toBeGreaterThan(0);
      expect(sidecarTimes.every(time => time === reference)).toBe(true);
      expect(await page.evaluate(() => new Date().toISOString())).toBe(reference);
      checks.push(`${config.locale}/${config.width}: browser Date and sidecar statistics asOf match; browser interval fires`);
    } finally { await context.close(); }
  }
  expect(geometryFailures, `Responsive geometry failures:\n${geometryFailures.join('\n')}`).toEqual([]);
  expect(errors).toEqual([]);
  if (quantityOnly) expect(captures).toHaveLength(16);
  for(const [name,hash] of Object.entries(assets)) {
    const observed=responses.filter(item=>item.name===name);
    expect(observed.some(item=>item.status===200 && item.sha256===hash && !item.serviceWorker),`missing expected ${name}: ${JSON.stringify(observed)}`).toBe(true);
    for(const item of observed) expect(item.method==='GET' && !item.serviceWorker && (item.status===304 || item.status===200 && item.sha256===hash),`unexpected asset response ${JSON.stringify(item)}`).toBe(true);
  }
  // Contact sheets are produced by the same reviewed Chromium, with no image library.
  const sheetPage = await browser.newPage({ viewport: { width: 1200, height: 900 } });
  try {
    const screenshotCount = captures.length;
    for (let offset=0; offset<screenshotCount; offset+=12) {
      const entries = captures.slice(offset,Math.min(offset+12,screenshotCount));
      const cells = await Promise.all(entries.map(async entry => `<figure><img src="data:image/png;base64,${(await readFile(join(output,entry.name))).toString('base64')}"><figcaption>${entry.name}</figcaption></figure>`));
      await sheetPage.setContent(`<style>body{margin:0;background:#fff;color:#111;font:12px sans-serif}main{display:grid;grid-template-columns:repeat(4,1fr)}figure{margin:8px;min-width:0}img{width:100%;height:245px;object-fit:contain;object-position:top;background:#ddd}figcaption{overflow-wrap:anywhere}</style><main>${cells.join('')}</main>`);
      const name=`contact-${String(offset/12+1).padStart(2,'0')}.png`, data=await sheetPage.screenshot({path:join(output,name),fullPage:true,animations:'disabled'});
      captures.push({name,view:'contact-sheet',state:`screenshots ${offset+1}–${offset+entries.length}`,locale:'mixed',theme:'mixed',viewport:{width:1200,height:900},width:data.readUInt32BE(16),height:data.readUInt32BE(20),sha256:digest(data)});
    }
  } finally { await sheetPage.close(); }
  const summary={ result:'PASS',candidate,reference,timezone:'Europe/Berlin',fixture:'163 synthetic events; 28 Dec 2026–4 Jan 2027',fixtureHashes,expectedDailySeries:expected,assets,responses,checks,captures,issues,notChecked:[ux3Only ? 'Full regression results are recorded in the separate host log; verify the exact candidate.' : 'Full regression remains pending owner visual acceptance.','SPA back and Yuvomi shell navigation draft protection remain unsupported.','Browser zoom at 200% is deferred by owner decision.','Native browser delete confirmation is tested but cannot be captured in page screenshots.','Polling preservation, exact timeline colors and primary-button disabled state are not newly proven by this run.','Full vertical composition in the Yuvomi scroll container requires visual review of multiple captures.'] };
  await writeFile(join(output,'manifest.json'),JSON.stringify(summary,null,2)+'\n');
});
