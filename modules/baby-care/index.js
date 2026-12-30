import { getFormatLocale, getLocale, t } from '/i18n.js';
import { localInput, localDay, fromLocal, boundaries, sameLocal, periodBoundaries, elapsedParts, timelineTicks, hasOffsetTransition } from './time.js';
import { orderedEvents, barPercentages, formatFoodAmount } from './summary.js';

const prefix = '/api/extensions/baby-care';
const label = key => t('extensions.baby-care.' + key);
function el(tag, text, props = {}) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  Object.assign(node, props);
  if (tag === 'button' && !props.className) node.className = 'btn btn--secondary';
  return node;
}

export async function render(container, { signal } = {}) {
  const toolbar = el('div', null, { className: 'page-toolbar page-toolbar--narrow' });
  toolbar.append(el('h1', label('title'), { className: 'page-toolbar__title' }));
  const body = el('div', null, { className: 'app-page__body baby-care' });
  const status = el('p', label('loading'), { className: 'baby-care__status' }); status.setAttribute('role', 'status');
  const retry = el('button', label('retry'), { type: 'button', hidden: true });
  const nav = el('div', null, { className: 'baby-care__tabs' }); nav.setAttribute('role', 'tablist'); nav.setAttribute('aria-label', label('sections'));
  const views = ['overview', 'nutrition', 'sleep', 'diapers', 'history'];
  const panels = {}, tabs = {};
  let selectedView = 'overview', onTabChanged = () => {};
  for (const name of views) {
    const button = el('button', label(name), { type: 'button', id: `baby-tab-${name}` });
    const panel = el('section', null, { id: `baby-panel-${name}`, className: 'baby-care__panel', hidden: name !== 'overview' });
    button.setAttribute('role', 'tab'); button.setAttribute('aria-controls', panel.id);
    panel.setAttribute('role', 'tabpanel'); panel.setAttribute('aria-labelledby', button.id);
    nav.append(button); tabs[name] = button; panels[name] = panel;
  }
  function selectTab(name, focus = false) {
    selectedView = name;
    for (const key of views) { const selected = key === name; panels[key].hidden = !selected; tabs[key].setAttribute('aria-selected', String(selected)); tabs[key].tabIndex = selected ? 0 : -1; }
    if (focus) tabs[name].focus();
    onTabChanged();
  }
  for (const [index, name] of views.entries()) {
    tabs[name].addEventListener('click', () => selectTab(name), { signal });
    tabs[name].addEventListener('keydown', event => {
      let next = index;
      if (event.key === 'ArrowRight') next = (index + 1) % views.length;
      else if (event.key === 'ArrowLeft') next = (index + views.length - 1) % views.length;
      else if (event.key === 'Home') next = 0;
      else if (event.key === 'End') next = views.length - 1;
      else return;
      event.preventDefault(); selectTab(views[next], true);
    }, { signal });
  }
  selectTab('overview');
  const noChild = el('p', label('noChild'), { className: 'baby-care__notice', hidden: true });
  const settingsLink = el('a', label('childSettings'), { href: '/settings/modules/ext/baby-care', className: 'btn btn--secondary', hidden: true });
  const contextBar = el('div', null, { className: 'baby-care__context' });
  contextBar.append(status, retry, settingsLink);
  const capture = el('section', null, { className: 'baby-care__capture', hidden: true });
  const formHeading = el('h2', label('newEvent'), { tabIndex: -1 });
  const form = el('form', null, { className: 'baby-care__form' });
  const fields = el('fieldset', null, { className: 'baby-care__fields' });
  const formActions = el('div', null, { className: 'baby-care__form-actions' });
  const formStatus = el('p', null, { className: 'baby-care__form-status' }); formStatus.setAttribute('role', 'status');
  capture.append(formHeading, form);
  body.append(contextBar, noChild, nav, capture, ...views.map(name => panels[name]));
  container.replaceChildren(toolbar, body);

  const types = ['breastfeeding', 'bottle', 'complementary_food', 'diaper', 'sleep', 'note'];
  const select = options => { const node = el('select'); for (const key of options) node.append(el('option', label(key), { value: key })); return node; };
  const segmented = (key, options, initial) => {
    const group = el('fieldset', null, { className: 'baby-care__segments' });
    group.append(el('legend', label(key)));
    const rail = el('div', null, { className: `segmented baby-care__segments--${options.length}` });
    const inputs = options.map(option => {
      const input = el('input', null, { type: 'radio', name: `baby-care-${key}`, value: option, checked: option === initial });
      const choice = el('label', null, { className: 'segmented__item' });
      choice.append(input, document.createTextNode(label(option))); rail.append(choice); return input;
    });
    group.append(rail); fields.append(group);
    return { group, get value() { return inputs.find(input => input.checked)?.value ?? initial; }, set value(value) { for (const input of inputs) input.checked = input.value === value; } };
  };
  const type = el('input', null, { type: 'hidden' });
  const breastfeedingMode = select(['liveTimer', 'knownEnd', 'unknownDuration']);
  const milk = select(['unknown', 'breastmilk', 'formula', 'mixed', 'other']);
  const started = el('input', null, { type: 'datetime-local', step: '60', required: true });
  const ended = el('input', null, { type: 'datetime-local', step: '60' });
  const ml = el('input', null, { type: 'number', min: '0', max: '2000', step: '1', inputMode: 'numeric' });
  const food = el('input', null, { type: 'text', maxLength: 200 });
  const grams = el('input', null, { type: 'number', min: '0', max: '2000', step: '1', inputMode: 'numeric' });
  const notes = el('textarea', null, { maxLength: 2000, rows: 2 });
  const field = (key, input) => { const node = el('label', label(key), { className: `baby-care__field baby-care__field--${key}` }); node.append(input); fields.append(node); return node; };
  fields.append(type); const modeField = field('breastfeedingMode', breastfeedingMode);
  const startField = field('start', started); const endField = field('endOptional', ended);
  const side = segmented('side', ['left', 'right', 'both', 'unknown'], 'unknown');
  const mlField = field('volume', ml), milkField = field('milk', milk);
  const foodField = field('foodName', food), gramsField = field('foodGrams', grams);
  const legacyNotice = el('p', label('legacyQuantity'), { id: 'baby-care-legacy-quantity', className: 'baby-care__field-hint', hidden: true });
  fields.append(legacyNotice);
  const diaper = segmented('diaperKind', ['wet', 'stool', 'both'], 'wet');
  const sideField = side.group, diaperField = diaper.group;
  const notesField = field('notesOptional', notes);
  const save = el('button', label('save'), { type: 'submit', className: 'btn btn--primary' });
  const cancel = el('button', label('cancel'), { type: 'button' }); formActions.append(cancel, save); form.append(fields, formStatus, formActions);
  let child = null, access = 'read', admin = false, token = '', actorId = null, editing = null, draftId = crypto.randomUUID(), draftChildId = null, openedAt = null;
  let captureOpen = false, writing = false, dayEvents = [], next = null, historyPages = 1, todayPartial = false, loading = false, refreshPending = false, historyRequest = 0;
  const showFields = () => {
    modeField.hidden = type.value !== 'breastfeeding';
    endField.hidden = type.value !== 'sleep' && !(type.value === 'breastfeeding' && breastfeedingMode.value === 'knownEnd');
    ended.required = type.value === 'breastfeeding' && breastfeedingMode.value === 'knownEnd';
    startField.firstChild.nodeValue = label(['sleep', 'breastfeeding'].includes(type.value) ? 'startTime' : 'eventTime');
    endField.firstChild.nodeValue = label(type.value === 'breastfeeding' ? 'endTime' : 'endOptional');
    sideField.hidden = type.value !== 'breastfeeding'; mlField.hidden = milkField.hidden = type.value !== 'bottle'; diaperField.hidden = type.value !== 'diaper';
    foodField.hidden = gramsField.hidden = type.value !== 'complementary_food'; food.required = type.value === 'complementary_food';
    ml.required = type.value === 'bottle'; notes.required = type.value === 'note';
    notesField.firstChild.nodeValue = label(type.value === 'note' ? 'notes' : 'notesOptional');
  };
  const reset = () => { form.reset(); editing = null; draftId = crypto.randomUUID(); captureOpen = false; capture.hidden = true; formStatus.textContent = ''; };
  const message = error => label(({ conflict: 'conflict', overlap: 'overlap', active_timer: 'activeTimerConflict', stale_revision: 'staleRevision', invalid_time: 'invalidTime', invalid_input: 'invalidInput', session_changed: 'sessionChanged', denied: 'denied' })[error] || 'unavailable');
  function setWriting(value) {
    writing = value; fields.disabled = value; save.disabled = value; cancel.disabled = value;
    for (const node of body.querySelectorAll('[data-write-action]')) node.disabled = value || !child || access !== 'write';
  }
  function openCapture(kind, event = null, kindValue = null) {
    if (writing) return;
    if (captureOpen) reset();
    form.reset(); editing = event; draftChildId = child.id; type.value = kind; captureOpen = true; capture.hidden = false;
    openedAt = new Date();
    started.value = event ? localInput(new Date(event.startedAt)) : localInput(openedAt);
    ended.value = event?.endedAt ? localInput(new Date(event.endedAt)) : '';
    side.value = event?.details.side || 'unknown'; ml.value = event?.details.ml ?? ''; milk.value = event?.details.milkType || 'unknown'; food.value = event?.details.food ?? ''; grams.value = event?.details.grams ?? ''; diaper.value = event?.details.kind || kindValue || 'wet'; notes.value = event?.notes || '';
    ml.step = event?.type === 'bottle' && !Number.isInteger(event.details.ml) ? 'any' : '1';
    grams.step = event?.type === 'complementary_food' && event.details.grams !== undefined && !Number.isInteger(event.details.grams) ? 'any' : '1';
    legacyNotice.hidden = ml.step !== 'any' && grams.step !== 'any';
    ml.setAttribute('aria-describedby', ml.step === 'any' ? legacyNotice.id : '');
    grams.setAttribute('aria-describedby', grams.step === 'any' ? legacyNotice.id : '');
    breastfeedingMode.value = event?.details.durationUnknown ? 'unknownDuration' : event?.endedAt ? 'knownEnd' : 'liveTimer';
    formHeading.textContent = event ? `${label('edit')}: ${label(kind)}` : label(kind);
    formStatus.textContent = ''; showFields(); capture.scrollIntoView({ block: 'nearest' }); formHeading.focus({ preventScroll: true });
  }
  async function request(path, options = {}) {
    const response = await fetch(prefix + path, { credentials: 'same-origin', cache: 'no-store', signal, ...options });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw Error([401, 403].includes(response.status) ? 'denied' : result.error || 'unavailable');
    return result;
  }
  async function refreshToken() {
    const csrf = await request('/csrf');
    const changed = actorId !== null && actorId !== csrf.userId;
    if (changed) reset();
    actorId = csrf.userId; token = csrf.token; access = csrf.access; admin = csrf.admin;
    return changed;
  }
  async function write(path, method, data) {
    const previousActor = actorId; await refreshToken();
    if (previousActor !== null && actorId !== previousActor) throw Error('session_changed');
    return request(path, { method, headers: { 'content-type': 'application/json', 'x-baby-care-csrf': token }, body: JSON.stringify(data) });
  }
  const formatNumber = value => new Intl.NumberFormat(getFormatLocale()).format(value);
  const foodAmount = value => formatFoodAmount(value, getLocale(), label('foodAmountUnknown'));
  const bottleAmount = value => formatFoodAmount(value, getFormatLocale(), '', 'ml');
  function eventInfo(container, event) {
    const time = new Intl.DateTimeFormat(getLocale(), { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(event.startedAt));
    const duration = event.endedAt ? Math.max(0, Math.floor((Date.parse(event.endedAt) - Date.parse(event.startedAt)) / 60000)) : null;
    const heading = event.type === 'complementary_food' ? event.details.food : label(event.type);
    container.append(el('h3', heading, { className: 'baby-care__event-title' }));
    const details = el('div', null, { className: 'baby-care__event-details' });
    if (event.type === 'complementary_food') details.append(el('span', label(event.type), { className: 'baby-care__event-secondary' }));
    if (event.type === 'breastfeeding') details.append(el('span', label(event.details.side), { className: 'baby-care__event-secondary' }));
    if (event.type === 'diaper') details.append(el('span', label(event.details.kind), { className: 'baby-care__event-secondary' }));
    if (event.type === 'bottle') {
      details.append(el('strong', bottleAmount(event.details.ml), { className: 'baby-care__event-amount' }), el('span', label(event.details.milkType || 'unknown'), { className: 'baby-care__event-secondary' }));
    }
    if (event.type === 'complementary_food') details.append(el(event.details.grams === undefined ? 'span' : 'strong', foodAmount(event.details.grams), { className: event.details.grams === undefined ? 'baby-care__event-secondary' : 'baby-care__event-amount' }));
    if (duration !== null) details.append(el('strong', `${formatNumber(duration)} ${label('minutes')}`, { className: 'baby-care__event-amount' }));
    else if (event.details.durationUnknown) details.append(el('span', label('durationUnknownLabel'), { className: 'baby-care__event-secondary' }));
    container.append(details, el('time', time, { className: 'baby-care__event-secondary', dateTime: event.startedAt }));
    if (event.notes) container.append(el('p', event.notes, { className: 'baby-care__event-note' }));
  }
  function card(event, active = false, editable = true) {
    const node = el('article', null, { className: `baby-care__event baby-care__${event.type}` });
    const content = el('div', null, { className: 'baby-care__event-content' });
    const actions = el('div', null, { className: 'baby-care__event-actions' });
    eventInfo(content, event); node.append(content, actions);
    if (active) {
      node.dataset.active = 'true';
      const elapsed = el('p', null, { className: 'baby-care__elapsed' }); elapsed.dataset.startedAt = event.startedAt; content.append(elapsed);
      if (access === 'write') { const stop = el('button', label('stop'), { type: 'button', className: 'btn btn--primary' }); stop.addEventListener('click', async () => {
        if (writing) return;
        setWriting(true);
        try { const { id, childId, type, startedAt, details, notes } = event; await write('/events/' + id, 'PATCH', { revision: event.revision, event: { id, childId, type, startedAt, endedAt: new Date().toISOString(), details, notes } }); await refresh(); }
        catch (error) { status.textContent = message(error.message); }
        finally { setWriting(false); }
      }, { signal }); stop.dataset.writeAction = ''; stop.disabled = writing; actions.append(stop); }
    }
    if (editable && access === 'write') {
      const change = el('button', label('edit'), { type: 'button' }); change.addEventListener('click', () => openCapture(event.type, event), { signal });
      change.dataset.writeAction = ''; change.disabled = writing; actions.append(change);
      if (!active) { const remove = el('button', label('delete'), { type: 'button', className: 'btn btn--danger-outline' }); remove.addEventListener('click', async () => {
        if (writing) return;
        if (!window.confirm(label('confirmDelete'))) return;
        setWriting(true);
        try { await write('/events/' + event.id, 'DELETE', { revision: event.revision }); if (editing?.id === event.id) reset(); await refresh(); }
        catch (error) { status.textContent = message(error.message); }
        finally { setWriting(false); }
      }, { signal }); remove.dataset.writeAction = ''; remove.disabled = writing; actions.append(remove); }
    }
    return node;
  }
  const section = (panel, title) => { const node = el('section', null, { className: 'baby-care__section' }); node.append(el('h2', label(title))); panel.append(node); return node; };
  const current = el('div'); section(panels.overview, 'current').append(current);
  const quick = el('div', null, { className: 'baby-care__actions' }); section(panels.overview, 'quickCapture').append(quick);
  const overviewStatistics = el('div', null, { className: 'baby-care__statistics' });
  section(panels.overview, 'statistics').append(overviewStatistics);
  const latest = el('div', null, { className: 'baby-care__grid' }); section(panels.overview, 'lastRecorded').append(latest);
  const recent = el('div'); section(panels.overview, 'recentEvents').append(recent);
  const categoryNodes = {};
  for (const [view, kinds] of [['nutrition', ['breastfeeding', 'bottle', 'complementary_food']], ['sleep', ['sleep']], ['diapers', ['diaper']]]) {
    const actions = el('div', null, { className: 'baby-care__actions' });
    const active = el('div'), last = el('div'), history = el('div');
    section(panels[view], 'quickCapture').append(actions);
    if (view === 'sleep') section(panels[view], 'current').append(active);
    categoryNodes[view] = { kinds, actions, active, last, history };
  }
  const statisticsNodes = {};
  let statisticsMode = 'day', statisticsDate = localDay(new Date()), statisticsRequest = 0;
  for (const view of ['nutrition', 'sleep', 'diapers']) {
    const region = section(panels[view], 'statistics');
    const controls = el('div', null, { className: 'baby-care__statistics-controls' });
    const dayButton = el('button', label('day'), { type: 'button' }), weekButton = el('button', label('week'), { type: 'button' });
    const dateInput = el('input', null, { type: 'date', value: statisticsDate });
    const dateLabel = el('label', label('statisticsDate')); dateLabel.append(dateInput);
    const output = el('div', null, { className: 'baby-care__statistics', role: 'status' });
    controls.append(dayButton, weekButton, dateLabel); region.append(controls, el('p', `${label('timeZone')}: ${Intl.DateTimeFormat().resolvedOptions().timeZone}`), output);
    statisticsNodes[view] = { dayButton, weekButton, dateInput, output };
    dayButton.addEventListener('click', () => { statisticsMode = 'day'; loadStatistics(); }, { signal });
    weekButton.addEventListener('click', () => { statisticsMode = 'week'; loadStatistics(); }, { signal });
    dateInput.addEventListener('change', () => { statisticsDate = dateInput.value; loadStatistics(); }, { signal });
  }
  for (const [view, node] of Object.entries(categoryNodes)) {
    node.lastSection = section(panels[view], 'lastRecorded'); node.lastSection.append(node.last);
    node.historyStatus = el('p'); section(panels[view], 'todayHistory').append(node.historyStatus, node.history);
  }
  const wakes = el('div'); section(panels.sleep, 'wakePhases').append(wakes);
  let latestEvents = [];
  function statisticsBoundaries() {
    return periodBoundaries(statisticsDate, statisticsMode);
  }
  function renderStatistics(view, result) {
    const output = view === 'overview' ? overviewStatistics : statisticsNodes[view].output;
    output.replaceChildren();
    const metric = (title, value, icon, category, quantity = false, status = false) => {
      const card = el('article', null, { className: `baby-care__metric baby-care__metric--${category}` });
      const heading = el('h3', null, { className: 'baby-care__metric-label' });
      const glyph = el('i'); glyph.setAttribute('data-lucide', icon); glyph.setAttribute('aria-hidden', 'true');
      heading.append(glyph, el('span', `${title}: `));
      card.append(heading, el('strong', value, { className: `baby-care__metric-value${quantity ? ' baby-care__metric-value--quantity' : ''}${status ? ' baby-care__metric-value--status' : ''}` }));
      return card;
    };
    if (view === 'overview') {
      const ago = instant => instant ? elapsedParts(Date.parse(result.asOf) - Date.parse(instant)).map(([unit, value]) => new Intl.NumberFormat(getLocale(), { style: 'unit', unit, unitDisplay: 'short' }).format(value)).join(' ') : label('notRecorded');
      const cards = el('div', null, { className: 'baby-care__metrics' });
      cards.append(metric(label('sinceMealStart'), ago(result.latestMealAt), 'milk', 'nutrition'), metric(label('sinceDiaper'), ago(result.latestDiaperAt), 'baby', 'diapers'), metric(label('sleepStatus'), label(result.activeSleep ? 'ongoingSleep' : 'noActiveSleep'), 'moon', 'sleep', false, true), metric(label('sinceSleepEnd'), ago(result.lastSleepEndAt), 'sun', 'sleep'));
      output.append(cards); window.lucide?.createIcons?.({ el: output });
      return;
    }
    const totals = (field, key) => result.days.reduce((sum, day) => sum + day[field][key], 0);
    const exactQuantity = (kind, fallback) => result.exactAmounts?.[kind] ?? fallback;
    const minutes = value => `${formatNumber(Math.floor(value / 60000))} ${label('minutes')}`;
    const weeklyChart = (title, rows, kinds, describe) => {
      const region = el('section', null, { className: 'baby-care__week-comparison' });
      region.append(el('h3', title));
      const chart = el('div', null, { className: 'baby-care__week-chart' }); chart.setAttribute('aria-hidden', 'true');
      const percentages = barPercentages(rows);
      const weekday = new Intl.DateTimeFormat(getLocale(), { weekday: 'short' });
      for (const [index, day] of result.days.entries()) {
        const column = el('div', null, { className: 'baby-care__week-column' });
        const stack = el('div', null, { className: 'baby-care__week-stack' });
        for (const [series, height] of percentages[index].entries()) {
          const bar = el('span', null, { className: `baby-care__week-bar baby-care__week-bar--${kinds[series]}` });
          bar.setAttribute('style', `height:${height}%`); stack.append(bar);
        }
        column.append(stack, el('span', weekday.format(new Date(day.from)), { className: 'baby-care__week-label' })); chart.append(column);
      }
      region.append(chart);
      if (kinds.length > 1) {
        const legend = el('div', null, { className: 'baby-care__legend' });
        for (const kind of kinds) { const item = el('span'); const swatch = el('span', null, { className: `baby-care__legend-swatch baby-care__week-bar--${kind}` }); swatch.setAttribute('aria-hidden', 'true'); item.append(swatch, document.createTextNode(label(kind))); legend.append(item); }
        region.append(legend);
      }
      const list = el('ul');
      const format = new Intl.DateTimeFormat(getLocale(), { dateStyle: 'medium' });
      for (const [index, day] of result.days.entries()) list.append(el('li', `${format.format(new Date(day.from))}: ${describe(day, index)}`));
      region.append(list); output.append(region);
    };
    output.append(el('p', label('recordedOnly')));
    if (statisticsMode === 'week') {
      const format = new Intl.DateTimeFormat(getLocale(), { dateStyle: 'medium' });
      output.append(el('p', `${format.format(new Date(result.days[0].from))} – ${format.format(new Date(Date.parse(result.days.at(-1).to) - 1))}`));
    }
    if (view === 'nutrition') {
      const summary = el('div', null, { className: 'baby-care__statistics-summary' });
      const cards = el('div', null, { className: 'baby-care__metrics' });
      cards.append(metric(label('bottleVolume'), bottleAmount(exactQuantity('bottleMl', totals('bottle', 'ml'))), 'milk', 'nutrition', true), metric(label('knownBreastfeeding'), minutes(totals('breastfeeding', 'completedMs')), 'heart', 'nutrition', true), metric(label('foodKnownTotal'), foodAmount(exactQuantity('foodGrams', totals('complementaryFood', 'grams'))), 'utensils', 'nutrition', true), metric(label('foodMealCount'), formatNumber(totals('complementaryFood', 'count')), 'utensils', 'nutrition'));
      summary.append(cards, el('p', `${label('ongoingDuration')}: ${minutes(totals('breastfeeding', 'ongoingMs'))} · ${label('durationUnknownLabel')}: ${formatNumber(totals('breastfeeding', 'unknownDuration'))}`));
      summary.append(el('p', `${label('breastfeeding')}: ${formatNumber(totals('breastfeeding', 'count'))} · ${label('bottle')}: ${formatNumber(totals('bottle', 'count'))}`));
      summary.append(el('p', `${label('foodUnknownCount')}: ${formatNumber(totals('complementaryFood', 'unknownAmount'))}`));
      const sides = el('div', null, { className: 'baby-care__side-counts' });
      for (const side of ['left', 'right', 'both', 'unknown']) sides.append(el('span', `${label(side)}: ${formatNumber(result.days.reduce((sum, day) => sum + day.breastfeeding.sides[side], 0))}`));
      summary.append(sides); output.append(summary);
      if (statisticsMode === 'week') {
        weeklyChart(label('weeklyBottle'), result.days.map(day => [day.bottle.ml]), ['nutrition'], (day, index) => bottleAmount(result.exactAmounts?.days?.[index]?.bottleMl ?? day.bottle.ml));
        weeklyChart(label('weeklyFood'), result.days.map(day => [day.complementaryFood.grams]), ['nutrition'], (day, index) => `${foodAmount(result.exactAmounts?.days?.[index]?.foodGrams ?? day.complementaryFood.grams)} · ${label('foodUnknownCount')}: ${formatNumber(day.complementaryFood.unknownAmount)}`);
      }
    } else if (view === 'diapers') {
      const summary = el('div', null, { className: 'baby-care__statistics-summary' });
      const cards = el('div', null, { className: 'baby-care__metrics' });
      cards.append(metric(label('total'), formatNumber(totals('diapers', 'total')), 'baby', 'diapers'));
      for (const kind of ['wet', 'stool', 'both']) cards.append(metric(label(kind), formatNumber(totals('diapers', kind)), 'baby', 'diapers'));
      summary.append(cards); output.append(summary);
      if (statisticsMode === 'week') weeklyChart(label('weeklyDiapers'), result.days.map(day => ['wet', 'stool', 'both'].map(kind => day.diapers[kind])), ['wet', 'stool', 'both'], day => `${label('total')}: ${formatNumber(day.diapers.total)} · ${['wet', 'stool', 'both'].map(kind => `${label(kind)}: ${formatNumber(day.diapers[kind])}`).join(' · ')}`);
    } else {
      const cards = el('div', null, { className: 'baby-care__metrics' });
      cards.append(metric(label('completedSleep'), minutes(totals('sleep', 'completedMs')), 'moon', 'sleep'), metric(label('ongoingDuration'), minutes(totals('sleep', 'ongoingMs')), 'moon', 'sleep'));
      output.append(cards);
      if (statisticsMode === 'week') weeklyChart(label('weeklySleep'), result.days.map(day => [day.sleep.completedMs]), ['sleep'], day => minutes(day.sleep.completedMs));
      for (const day of result.days) {
        const group = el('section', null, { className: 'baby-care__statistics-day' });
        const dateText = new Intl.DateTimeFormat(getLocale(), { dateStyle: 'medium' }).format(new Date(day.from));
        group.append(el('h3', dateText));
        if (statisticsMode === 'week') group.append(el('p', `${label('completedSleep')}: ${minutes(day.sleep.completedMs)} · ${label('ongoingDuration')}: ${minutes(day.sleep.ongoingMs)}`));
        if (!day.sleep.timeline.complete) group.append(el('p', label('timelinePartial')));
        else {
          const timeline = el('div', null, { className: 'baby-care__timeline' }); timeline.setAttribute('aria-hidden', 'true');
          const list = el('ul');
          const transition = hasOffsetTransition(day.from, day.to);
          const format = new Intl.DateTimeFormat(getLocale(), { hour: '2-digit', minute: '2-digit', ...(transition ? { timeZoneName: 'shortOffset' } : {}) });
          for (const segment of day.sleep.timeline.segments) {
            const start = Date.parse(segment.from), end = Date.parse(segment.to), from = Date.parse(day.from), span = Date.parse(day.to) - from;
            const block = el('span', null, { className: `baby-care__timeline-${segment.kind}` });
            block.setAttribute('style', `left:${100 * (start - from) / span}%;width:${100 * (end - start) / span}%`); timeline.append(block);
            list.append(el('li', `${label(segment.kind === 'wake' ? 'derivedWake' : segment.kind === 'ongoing' ? 'ongoingSleep' : 'sleep')}: ${format.format(new Date(start))} – ${format.format(new Date(end))} · ${minutes(end - start)}`));
          }
          const axis = el('div', null, { className: `baby-care__timeline-axis${transition ? ' baby-care__timeline-axis--transition' : ''}` });
          const from = Date.parse(day.from), span = Date.parse(day.to) - from;
          const ticks = timelineTicks(day.from, day.to);
          for (const [index, instant] of ticks.entries()) {
            const position = index === 0 ? 'start' : index === ticks.length - 1 ? 'end' : index === Math.floor(ticks.length / 2) ? 'middle' : 'minor';
            const tick = el('span', format.format(new Date(instant)), { className: `baby-care__timeline-tick--${position}` });
            tick.setAttribute('style', position === 'end' ? 'right:0' : `left:${100 * (instant - from) / span}%`); axis.append(tick);
          }
          const legend = el('div', null, { className: 'baby-care__legend' });
          for (const [kind, text] of [['sleep', 'recordedSleep'], ['ongoing', 'ongoingSleep'], ['wake', 'derivedWake'], ['unknown', 'unknownPeriod']]) { const item = el('span'); const swatch = el('span', null, { className: `baby-care__legend-swatch baby-care__legend-swatch--${kind}` }); swatch.setAttribute('aria-hidden', 'true'); item.append(swatch, document.createTextNode(label(text))); legend.append(item); }
          group.append(timeline, axis, legend, el('p', label('timelineUnknown')), list);
        }
        output.append(group);
      }
    }
    window.lucide?.createIcons?.({ el: output });
  }
  async function loadStatistics() {
    const id = ++statisticsRequest, view = selectedView;
    if (!child || view === 'history' || signal?.aborted) return;
    const output = view === 'overview' ? overviewStatistics : statisticsNodes[view].output;
    output.replaceChildren(el('p', label('loading')));
    for (const node of Object.values(statisticsNodes)) {
      node.dayButton.setAttribute('aria-pressed', String(statisticsMode === 'day'));
      node.weekButton.setAttribute('aria-pressed', String(statisticsMode === 'week'));
      node.dateInput.value = statisticsDate;
    }
    try {
      const boundariesForRequest = statisticsBoundaries();
      const query = new URLSearchParams(); for (const boundary of boundariesForRequest) query.append('boundary', boundary);
      const result = await request('/statistics?' + query);
      if (id !== statisticsRequest || selectedView !== view || signal?.aborted) return;
      if (!Array.isArray(result.days) || result.days.length !== boundariesForRequest.length - 1) throw Error('unavailable');
      renderStatistics(view, result);
    } catch (error) {
      if (id === statisticsRequest && selectedView === view && !signal?.aborted) output.replaceChildren(el('p', message(error.message)));
    }
  }
  onTabChanged = () => { loadStatistics(); };
  const date = el('input', null, { type: 'date', value: localDay(new Date()) });
  const dateLabel = el('label', label('day')); dateLabel.append(date);
  const filter = select(['all', ...types]); const filterLabel = el('label', label('filter')); filterLabel.append(filter);
  const historyArea = section(panels.history, 'history');
  historyArea.append(el('p', `${label('timeZone')}: ${Intl.DateTimeFormat().resolvedOptions().timeZone}`), dateLabel, filterLabel);
  const history = el('div'), more = el('button', label('more'), { type: 'button', hidden: true }); historyArea.append(history, more);
  function action(kind, kindValue = null) {
    const icon = { breastfeeding: 'heart', bottle: 'milk', complementary_food: 'utensils', sleep: 'moon', diaper: 'baby', note: 'file-text' }[kind];
    const text = kindValue ? `${label(kind)}: ${label(kindValue)}` : label(kind);
    const button = el('button', null, { type: 'button' });
    const glyph = el('i', null, { className: 'baby-care__icon' }); glyph.setAttribute('data-lucide', icon); glyph.setAttribute('aria-hidden', 'true'); button.append(glyph, document.createTextNode(text));
    button.dataset.writeAction = ''; button.disabled = writing || !child || access !== 'write'; button.addEventListener('click', () => openCapture(kind, null, kindValue), { signal }); return button;
  }
  function renderActions() {
    quick.replaceChildren(...types.map(kind => action(kind)));
    categoryNodes.nutrition.actions.replaceChildren(action('breastfeeding'), action('bottle'), action('complementary_food'));
    categoryNodes.sleep.actions.replaceChildren(action('sleep'));
    categoryNodes.diapers.actions.replaceChildren(...['wet', 'stool', 'both'].map(kind => action('diaper', kind)));
    window.lucide?.createIcons?.({ el: body });
  }
  function updateElapsed() {
    for (const node of body.querySelectorAll('[data-started-at]')) {
      const minutes = Math.max(0, Math.floor((Date.now() - Date.parse(node.dataset.startedAt)) / 60000));
      node.textContent = `${label('elapsed')}: ${formatNumber(minutes)} ${label('minutes')}`;
    }
  }
  function renderHistory() {
    const visible = dayEvents.filter(event => filter.value === 'all' || event.type === filter.value);
    history.replaceChildren(...(visible.length ? visible.map(event => card(event)) : [el('p', label(next && filter.value !== 'all' ? 'noMatchesLoaded' : 'empty'))]));
    more.hidden = !next;
  }
  function renderWakes(events, neighbors, from, to, partial) {
    wakes.replaceChildren();
    if (partial) { wakes.append(el('p', label('partialToday'))); return; }
    const sleeps = [...new Map([...neighbors, ...events].filter(e => e.type === 'sleep').map(e => [e.id, e])).values()].sort((a, b) => a.startedAt.localeCompare(b.startedAt));
    let found = false;
    for (let i = 1; i < sleeps.length; i++) {
      const previous = sleeps[i - 1]; if (!previous.endedAt || previous.endedAt > sleeps[i].startedAt) continue;
      const start = Math.max(Date.parse(previous.endedAt), Date.parse(from)), end = Math.min(Date.parse(sleeps[i].startedAt), Date.parse(to));
      if (end <= start) continue;
      const format = new Intl.DateTimeFormat(getLocale(), { timeStyle: 'short' });
      wakes.append(el('p', `${format.format(new Date(start))} – ${format.format(new Date(end))} · ${formatNumber(Math.floor((end - start) / 60000))} ${label('minutes')}`)); found = true;
    }
    if (!found) wakes.append(el('p', label('unknownWakes')));
  }
  async function loadHistory(append = false) {
    if (append && !next) return;
    const requestId = ++historyRequest;
    const [from, to] = boundaries(date.value);
    let cursor = append ? next : null, events = append ? [...dayEvents] : [], pages = append ? historyPages : 0;
    const limit = append ? 1 : historyPages;
    for (let page = 0; page < limit; page++) {
      const query = new URLSearchParams({ from, to });
      if (cursor) { query.set('cursorAt', cursor.startedAt); query.set('cursorId', cursor.id); }
      const result = await request('/events?' + query);
      if (requestId !== historyRequest) return;
      events.push(...result.events); cursor = result.next; pages++;
      if (!cursor) break;
    }
    if (requestId !== historyRequest) return;
    dayEvents = orderedEvents(events);
    next = cursor; historyPages = pages; renderHistory();
  }
  async function loadToday() {
    const [from, to] = boundaries(localDay(new Date())); let cursor = null, neighbors = [], events = [];
    for (let page = 0; page < 10; page++) {
      const query = new URLSearchParams({ from, to });
      if (cursor) { query.set('cursorAt', cursor.startedAt); query.set('cursorId', cursor.id); }
      const result = await request('/events?' + query); events.push(...result.events); cursor = result.next; neighbors = result.sleepNeighbors;
      if (!cursor) break;
    }
    events = orderedEvents(events); todayPartial = !!cursor;
    const todayIds = new Set(events.map(event => event.id));
    for (const { kinds, history: target, historyStatus, last, lastSection } of Object.values(categoryNodes)) {
      const subset = events.filter(event => kinds.includes(event.type));
      historyStatus.textContent = todayPartial ? label('partialToday') : '';
      target.replaceChildren(...(subset.length ? subset.map(event => card(event)) : [el('p', label('noCategoryEntries'))]));
      const earlier = latestEvents.filter(event => kinds.includes(event.type) && !todayIds.has(event.id));
      lastSection.hidden = !earlier.length;
      last.replaceChildren(...earlier.map(event => card(event, false, false)));
    }
    recent.replaceChildren(...(events.length ? events.slice(0, 5).map(event => card(event, false, false)) : [el('p', label('empty'))]));
    renderWakes(events, neighbors, from, to, todayPartial);
  }
  async function refresh() {
    if (signal?.aborted) return;
    if (loading) { refreshPending = true; return; }
    loading = true;
    try {
      const sessionChanged = await refreshToken(); const result = await request('/child'); child = result.child;
      noChild.hidden = !!child; settingsLink.hidden = !admin || access !== 'write'; nav.hidden = !child; capture.hidden = !child || access !== 'write' || !captureOpen;
      if (!child) { statisticsRequest++; for (const panel of Object.values(panels)) panel.hidden = true; status.textContent = label(sessionChanged ? 'sessionChanged' : 'ready'); retry.hidden = true; return; }
      // Restore the selected panel after an unavailable or no-child state.
      for (const key of views) panels[key].hidden = tabs[key].getAttribute('aria-selected') !== 'true';
      const [active, recentEvents] = await Promise.all([request('/events/active'), request('/events/latest')]);
      current.replaceChildren(...(active.events.length ? active.events.map(e => card(e, true)) : [el('p', label('nothingActive'))]));
      const sleeps = active.events.filter(e => e.type === 'sleep');
      categoryNodes.sleep.active.replaceChildren(...(sleeps.length ? sleeps.map(e => card(e, true)) : [el('p', label('nothingActive'))]));
      latest.replaceChildren(...['breastfeeding', 'bottle', 'complementary_food', 'sleep', 'diaper'].map(kind => {
        const item = recentEvents.events.find(e => e.type === kind); const tile = el('article', null, { className: `baby-care__tile baby-care__${kind}` });
        if (item) eventInfo(tile, item); else tile.append(el('h3', label(kind)), el('p', label('notRecorded'))); return tile;
      }));
      latestEvents = recentEvents.events;
      renderActions(); await Promise.all([loadHistory(), loadToday(), loadStatistics()]); updateElapsed(); status.textContent = label(sessionChanged ? 'sessionChanged' : 'ready'); retry.hidden = true;
    } catch (error) {
      if (!signal?.aborted) { statisticsRequest++; status.textContent = message(error.message); retry.hidden = false; nav.hidden = true; capture.hidden = true; noChild.hidden = true; settingsLink.hidden = true; for (const panel of Object.values(panels)) panel.hidden = true; }
    } finally {
      loading = false;
      if (refreshPending && !signal?.aborted) { refreshPending = false; queueMicrotask(refresh); }
    }
  }
  retry.addEventListener('click', refresh, { signal });
  breastfeedingMode.addEventListener('change', showFields, { signal });
  cancel.addEventListener('click', () => { if (!writing) reset(); }, { signal });
  form.addEventListener('submit', async event => {
    event.preventDefault(); if (!child || writing) return; setWriting(true); formStatus.textContent = '';
    try {
      if (draftChildId !== child.id) throw Error('conflict');
      const validQuantity = (input, key) => input.value === '' || Number.isInteger(Number(input.value)) || (editing?.details?.[key] === Number(input.value));
      if ((type.value === 'bottle' && !validQuantity(ml, 'ml')) || (type.value === 'complementary_food' && !validQuantity(grams, 'grams'))) throw Error('invalid_input');
      const details = type.value === 'breastfeeding' ? { side: side.value, ...(breastfeedingMode.value === 'unknownDuration' ? { durationUnknown: true } : {}) } : type.value === 'bottle' ? { ml: Number(ml.value), ...(milk.value !== 'unknown' ? { milkType: milk.value } : {}) } : type.value === 'complementary_food' ? { food: food.value, ...(grams.value === '' ? {} : { grams: Number(grams.value) }) } : type.value === 'diaper' ? { kind: diaper.value } : {};
      const startTime = editing && sameLocal(started.value, editing.startedAt) ? editing.startedAt : !editing && sameLocal(started.value, openedAt) ? openedAt.toISOString() : fromLocal(started.value);
      const endTime = !endField.hidden && ended.value ? editing?.endedAt && sameLocal(ended.value, editing.endedAt) ? editing.endedAt : fromLocal(ended.value) : null;
      const data = { id: editing?.id || draftId, childId: child.id, type: type.value, startedAt: startTime, endedAt: endTime, details, notes: notes.value };
      if (editing) await write('/events/' + editing.id, 'PATCH', { revision: editing.revision, event: data }); else await write('/events', 'POST', data);
      reset(); status.textContent = label('saved'); await refresh();
    } catch (error) {
      if (!signal?.aborted) {
        if (error.message === 'session_changed') status.textContent = message(error.message);
        else formStatus.textContent = message(error.message);
      }
    } finally { setWriting(false); }
  }, { signal });
  date.addEventListener('change', () => { historyPages = 1; loadHistory().catch(error => { status.textContent = message(error.message); }); }, { signal });
  filter.addEventListener('change', renderHistory, { signal });
  more.addEventListener('click', async () => { more.disabled = true; try { await loadHistory(true); } catch (error) { status.textContent = message(error.message); } finally { more.disabled = false; } }, { signal });
  const poll = setInterval(refresh, 30000), clock = setInterval(updateElapsed, 1000);
  window.addEventListener('beforeunload', event => { if (captureOpen) { event.preventDefault(); event.returnValue = ''; } }, { signal });
  document.addEventListener('click', event => {
    if (!captureOpen || event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    const link = event.target.closest?.('a[href]');
    if (!link || link.target === '_blank' || new URL(link.href, window.location.href).pathname === window.location.pathname) return;
    if (!window.confirm(label('confirmLeaveDraft'))) { event.preventDefault(); event.stopImmediatePropagation(); }
  }, { capture: true, signal });
  signal?.addEventListener('abort', () => { clearInterval(poll); clearInterval(clock); }, { once: true });
  await refresh();
}
