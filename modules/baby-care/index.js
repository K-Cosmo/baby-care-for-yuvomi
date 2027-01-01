import { getFormatLocale, getLocale, t } from '/i18n.js';
import { localInput, localDay, fromLocal, boundaries, sameLocal, periodBoundaries, formatDuration, timelineTicks, hasOffsetTransition } from './time.js';
import { orderedEvents, lineSegments, formatFoodAmount, chartScale, breastSides } from './summary.js';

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
  const childSelector = el('select', null, { className: 'form-input baby-care__profile-select' });
  childSelector.setAttribute('aria-label', label('selectChild')); childSelector.hidden = true;
  const childControl = el('label', null, { className: 'baby-care__profile-control', hidden: true });
  const childAvatar = el('span', null, { className: 'baby-care__profile-avatar' }); childAvatar.setAttribute('aria-hidden', 'true');
  const childChevron = el('span', '⌄', { className: 'baby-care__profile-chevron' }); childChevron.setAttribute('aria-hidden', 'true');
  childControl.append(childAvatar, childSelector, childChevron); toolbar.append(childControl);
  const body = el('div', null, { className: 'app-page__body baby-care' });
  const status = el('p', label('loading'), { className: 'baby-care__status' }); status.setAttribute('role', 'status');
  const retry = el('button', label('retry'), { type: 'button', hidden: true });
  const nav = el('div', null, { className: 'baby-care__tabs', tabIndex: -1 }); nav.setAttribute('role', 'tablist'); nav.setAttribute('aria-label', label('sections'));
  const views = ['overview', 'nutrition', 'sleep', 'diapers', 'history', 'statistics'];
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
  const contextBar = el('div', null, { className: 'baby-care__context' });
  contextBar.append(status, retry);
  const quickRegion = el('section', null, { className: 'baby-care__section baby-care__capture-zone', hidden: true });
  const quick = el('div', null, { className: 'baby-care__actions' });
  quickRegion.append(el('h2', label('quickCapture')), quick);
  const capture = el('dialog', null, { className: 'baby-care__capture', hidden: true });
  capture.setAttribute('aria-labelledby', 'baby-care-dialog-title');
  const formHeading = el('h2', label('newEvent'), { tabIndex: -1, id: 'baby-care-dialog-title' });
  const form = el('form', null, { className: 'baby-care__form' });
  const fields = el('fieldset', null, { className: 'baby-care__fields' });
  const formActions = el('div', null, { className: 'baby-care__form-actions' });
  const formStatus = el('p', null, { className: 'baby-care__form-status' }); formStatus.setAttribute('role', 'status');
  const closeDialog = el('button', null, { type: 'button', className: 'btn btn--secondary baby-care__icon-button', title: label('close') });
  closeDialog.setAttribute('aria-label', label('close'));
  if (window.lucide?.createIcons) { const icon = el('i'); icon.setAttribute('data-lucide', 'x'); icon.setAttribute('aria-hidden', 'true'); closeDialog.append(icon); } else closeDialog.textContent = '×';
  const dialogHeader = el('div', null, { className: 'baby-care__dialog-header' }); dialogHeader.append(formHeading, closeDialog);
  capture.append(dialogHeader, form);
  body.append(contextBar, noChild, quickRegion, nav, capture, ...views.map(name => panels[name]));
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
  const suggestionGroups = {};
  const field = (key, input, suggestion) => {
    const node = el('label', label(key), { className: `baby-care__field baby-care__field--${key}` }); node.append(input);
    if (!suggestion) { fields.append(node); return node; }
    const wrapper = el('div', null, { className: 'baby-care__suggestion-field' });
    const group = el('div', null, { className: 'baby-care__suggestions', hidden: true });
    suggestionGroups[suggestion] = { group, input, wrapper }; wrapper.append(node, group); fields.append(wrapper); return wrapper;
  };
  fields.append(type); const modeField = field('breastfeedingMode', breastfeedingMode);
  const startField = field('start', started); const endField = field('endOptional', ended);
  const side = segmented('side', ['left', 'right', 'both', 'unknown'], 'unknown');
  const mlField = field('volume', ml, 'bottleMl'), milkField = field('milk', milk);
  const foodField = field('foodName', food, 'foodNames'), gramsField = field('foodGrams', grams, 'foodGrams');
  const legacyNotice = el('p', label('legacyQuantity'), { id: 'baby-care-legacy-quantity', className: 'baby-care__field-hint', hidden: true });
  fields.append(legacyNotice);
  const diaper = segmented('diaperKind', ['wet', 'stool', 'both'], 'wet');
  const sideField = side.group, diaperField = diaper.group;
  const notesField = field('notesOptional', notes);
  const save = el('button', label('save'), { type: 'submit', className: 'btn btn--primary' });
  const cancel = el('button', label('cancel'), { type: 'button' }); formActions.append(cancel, save); form.append(fields, formStatus, formActions);
  let child = null, children = [], access = 'read', admin = false, token = '', actorId = null, editing = null, draftId = crypto.randomUUID(), draftChildId = null, openedAt = null;
  const canWrite = () => !!child?.member && access === 'write' && !authorizationBlocked;
  let switchingChild = false, captureOpen = false, writing = false, authorizationBlocked = false, initialDraft = '', dialogInvoker = null, remoteNotice = false, dayEvents = [], next = null, historyPages = 1, todayPartial = false, todayEvents = [], todayCursor = null, todayPages = 10, todayVisible = 10, todayKey = '', todayRequest = 0, loading = false, refreshPending = false, historyRequest = 0, dataRevision = 0;
  const showFields = () => {
    modeField.hidden = type.value !== 'breastfeeding';
    endField.hidden = type.value !== 'sleep' && !(type.value === 'breastfeeding' && breastfeedingMode.value === 'knownEnd');
    ended.required = type.value === 'breastfeeding' && breastfeedingMode.value === 'knownEnd';
    startField.firstChild.nodeValue = label(['sleep', 'breastfeeding'].includes(type.value) ? 'startTime' : 'eventTime');
    endField.firstChild.nodeValue = label(type.value === 'breastfeeding' ? 'endTime' : 'endOptional');
    save.textContent = label(!editing && (type.value === 'sleep' && !ended.value || type.value === 'breastfeeding' && breastfeedingMode.value === 'liveTimer') ? 'startTimer' : 'save');
    sideField.hidden = type.value !== 'breastfeeding'; mlField.hidden = milkField.hidden = type.value !== 'bottle'; diaperField.hidden = type.value !== 'diaper';
    foodField.hidden = gramsField.hidden = type.value !== 'complementary_food'; food.required = type.value === 'complementary_food';
    ml.required = type.value === 'bottle'; notes.required = type.value === 'note';
    notesField.firstChild.nodeValue = label(type.value === 'note' ? 'notes' : 'notesOptional');
  };
  const draftValue = () => JSON.stringify([type.value, breastfeedingMode.value, started.value, ended.value, side.value, ml.value, milk.value, food.value, grams.value, diaper.value, notes.value]);
  const dirty = () => captureOpen && draftValue() !== initialDraft;
  let unloadArmed = false;
  const warnUnload = event => { event.preventDefault(); event.returnValue = ''; };
  function syncUnloadGuard() {
    const needed = dirty();
    if (needed && !unloadArmed) { window.addEventListener('beforeunload', warnUnload); unloadArmed = true; }
    else if (!needed && unloadArmed) { window.removeEventListener('beforeunload', warnUnload); unloadArmed = false; }
  }
  const reset = () => { closeFoodList(); form.reset(); syncAmountSelection(); editing = null; draftId = crypto.randomUUID(); captureOpen = false; syncUnloadGuard(); if (capture.open) capture.close(); capture.hidden = true; formStatus.textContent = ''; const previous = dialogInvoker; dialogInvoker = null; if (previous?.isConnected) previous.focus(); else tabs[selectedView]?.focus(); };
  const requestClose = () => { if (writing || (dirty() && !window.confirm(label('confirmDiscard')))) return false; reset(); return true; };
  const message = error => label(({ conflict: 'conflict', overlap: 'overlap', active_timer: 'activeTimerConflict', stale_revision: 'staleRevision', invalid_time: 'invalidTime', future_time: 'futureTime', end_before_start: 'endBeforeStart', invalid_input: 'invalidInput', session_changed: 'sessionChanged', denied: 'denied', inactive_child: 'inactiveChild', upstream_unavailable: 'memberUnavailable' })[error] || 'unavailable');
  function setWriting(value) {
    writing = value; childSelector.disabled = value; fields.disabled = value; save.disabled = value || !canWrite(); cancel.disabled = value; closeDialog.disabled = value;
    for (const node of body.querySelectorAll('[data-write-action]')) node.disabled = value || !canWrite();
  }
  function openCapture(kind, event = null, kindValue = null, invoker = document.activeElement) {
    if (writing || !canWrite()) return;
    if (captureOpen && !requestClose()) return;
    dialogInvoker = invoker;
    form.reset(); editing = event; draftChildId = child.id; type.value = kind; captureOpen = true; capture.hidden = false;
    openedAt = new Date();
    started.value = event ? localInput(new Date(event.startedAt)) : localInput(openedAt);
    ended.value = event?.endedAt ? localInput(new Date(event.endedAt)) : '';
    side.value = event?.details.side || 'unknown'; ml.value = event?.details.ml ?? ''; milk.value = event?.details.milkType || 'unknown'; food.value = event?.details.food ?? ''; grams.value = event?.details.grams ?? ''; diaper.value = event?.details.kind || kindValue || 'wet'; notes.value = event?.notes || '';
    syncAmountSelection();
    ml.step = event?.type === 'bottle' && !Number.isInteger(event.details.ml) ? 'any' : '1';
    grams.step = event?.type === 'complementary_food' && event.details.grams !== undefined && !Number.isInteger(event.details.grams) ? 'any' : '1';
    legacyNotice.hidden = ml.step !== 'any' && grams.step !== 'any';
    ml.setAttribute('aria-describedby', ml.step === 'any' ? legacyNotice.id : '');
    grams.setAttribute('aria-describedby', grams.step === 'any' ? legacyNotice.id : '');
    breastfeedingMode.value = event?.details.durationUnknown ? 'unknownDuration' : event?.endedAt ? 'knownEnd' : 'liveTimer';
    formHeading.textContent = `${event ? `${label('edit')}: ${label(kind)}` : label(kind)} · ${child.member.displayName}`;
    formStatus.textContent = ''; showFields(); initialDraft = draftValue(); capture.showModal(); updateAmountButtons(); formHeading.focus({ preventScroll: true });
  }
  async function request(path, options = {}) {
    if ((!options.method || options.method === 'GET') && /^\/(events|statistics|suggestions)(?:[/?]|$)/.test(path)) {
      if (!child) throw Error('unavailable');
      path += `${path.includes('?') ? '&' : '?'}childId=${encodeURIComponent(child.id)}`;
    }
    const response = await fetch(prefix + path, { credentials: 'same-origin', cache: 'no-store', signal, ...options });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw Error([401, 403].includes(response.status) ? 'denied' : result.error || 'unavailable');
    return result;
  }
  const foodGroup = suggestionGroups.foodNames.group;
  foodGroup.className = 'baby-care__food-options'; foodGroup.id = 'baby-care-food-options';
  foodGroup.setAttribute('role', 'listbox'); foodGroup.setAttribute('popover', 'manual');
  food.setAttribute('role', 'combobox'); food.setAttribute('aria-autocomplete', 'list'); food.setAttribute('aria-controls', foodGroup.id); food.setAttribute('aria-expanded', 'false');
  const foodToggle = el('button', '⌄', { type: 'button', className: 'baby-care__food-toggle', title: label('foodSuggestions') });
  foodToggle.setAttribute('aria-label', label('foodSuggestions')); foodToggle.hidden = true; foodField.append(foodToggle);
  let foodValues = [], foodOpen = false, foodIndex = -1;
  function closeFoodList() {
    foodOpen = false; foodIndex = -1; food.setAttribute('aria-expanded', 'false'); food.removeAttribute?.('aria-activedescendant');
    if (foodGroup.matches?.(':popover-open')) foodGroup.hidePopover(); foodGroup.hidden = true;
  }
  function positionFoodList() {
    if (!foodOpen || !food.getBoundingClientRect) return;
    const box = food.getBoundingClientRect(), viewport = window.visualViewport;
    const topEdge = viewport?.offsetTop ?? 0, bottomEdge = topEdge + (viewport?.height ?? window.innerHeight);
    const below = bottomEdge - box.bottom, above = box.top - topEdge, height = Math.max(0, Math.min(220, Math.max(below, above) - 8));
    const top = below >= Math.min(160, above) ? box.bottom : Math.max(topEdge, box.top - height);
    foodGroup.setAttribute('style', `left:${Math.max(0, box.left)}px;top:${top}px;width:${box.width}px;max-height:${height}px`);
  }
  function renderFoodList(filter = true) {
    const query = filter ? food.value.trim().replace(/\s+/gu, ' ').toLowerCase() : '';
    const matches = foodValues.filter(value => value.toLowerCase().includes(query));
    if (!matches.length) { closeFoodList(); return; }
    foodIndex = Math.min(foodIndex, matches.length - 1);
    foodGroup.replaceChildren(...matches.map((value, index) => {
      const option = el('div', value, { id: `baby-care-food-option-${index}`, className: 'baby-care__food-option' });
      option.setAttribute('role', 'option'); option.setAttribute('aria-selected', String(index === foodIndex));
      option.addEventListener('pointerdown', event => event.preventDefault(), { signal });
      option.addEventListener('click', () => { food.value = value; food.dispatchEvent(new Event('input', { bubbles: true })); closeFoodList(); food.focus(); }, { signal });
      return option;
    }));
    foodGroup.hidden = false; foodOpen = true; food.setAttribute('aria-expanded', 'true');
    if (foodIndex >= 0) food.setAttribute('aria-activedescendant', `baby-care-food-option-${foodIndex}`); else food.removeAttribute?.('aria-activedescendant');
    if (foodGroup.showPopover && !foodGroup.matches(':popover-open')) foodGroup.showPopover();
    positionFoodList();
    if (foodIndex >= 0) foodGroup.children[foodIndex].scrollIntoView?.({ block: 'nearest' });
  }
  food.addEventListener('focus', () => renderFoodList(false), { signal });
  food.addEventListener('blur', event => { if (!foodField.contains(event.relatedTarget) && !foodGroup.contains(event.relatedTarget)) closeFoodList(); }, { signal });
  food.addEventListener('input', () => { foodIndex = -1; renderFoodList(); }, { signal });
  food.addEventListener('keydown', event => {
    if (event.key === 'Escape' && foodOpen) { event.preventDefault(); event.stopPropagation(); closeFoodList(); return; }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); if (!foodOpen) renderFoodList(false); const n = foodGroup.children.length; if (n) { foodIndex = foodIndex < 0 ? (event.key === 'ArrowDown' ? 0 : n - 1) : (foodIndex + (event.key === 'ArrowDown' ? 1 : -1) + n) % n; renderFoodList(); } }
    else if (event.key === 'Enter' && foodOpen && foodIndex >= 0) { event.preventDefault(); foodGroup.children[foodIndex].click(); }
  }, { signal });
  foodToggle.addEventListener('click', () => { if (foodOpen) closeFoodList(); else { food.focus(); renderFoodList(false); } }, { signal });
  document.addEventListener('pointerdown', event => { if (foodOpen && !foodField.contains(event.target) && !foodGroup.contains(event.target)) closeFoodList(); }, { signal });
  capture.addEventListener('scroll', positionFoodList, { signal });
  window.addEventListener('resize', positionFoodList, { signal }); window.visualViewport?.addEventListener('resize', positionFoodList, { signal });
  window.visualViewport?.addEventListener('scroll', positionFoodList, { signal });
  function syncAmountSelection() {
    for (const key of ['bottleMl', 'foodGrams']) {
      const { group, input } = suggestionGroups[key];
      for (const button of group.children) button.setAttribute('aria-pressed', String(!group.hidden && !button.hidden && input.value !== '' && input.value === button.textContent));
    }
  }
  for (const key of ['bottleMl', 'foodGrams']) {
    const { input } = suggestionGroups[key];
    input.addEventListener('input', syncAmountSelection, { signal });
  }
  function updateAmountButtons() {
    for (const key of ['bottleMl', 'foodGrams']) {
      const { group, wrapper } = suggestionGroups[key], available = wrapper.clientWidth;
      if (!available || !group.children.length) continue;
      const buttons = [...group.children];
      group.hidden = false;
      for (const button of buttons) button.hidden = false;
      const gap = Number.parseFloat(getComputedStyle(group).columnGap) || 0;
      const widths = buttons.map(button => button.getBoundingClientRect().width);
      const limit = available <= 176 ? 2 : available <= 304 ? 3 : 5;
      let used = 0, full = false;
      for (const [index, button] of buttons.entries()) {
        const next = used + (index ? gap : 0) + widths[index];
        full ||= index >= limit || next > available;
        button.hidden = full;
        if (!button.hidden) used = next;
      }
      group.hidden = buttons.every(button => button.hidden);
    }
    syncAmountSelection();
  }
  const amountObserver = typeof ResizeObserver === 'function' ? new ResizeObserver(updateAmountButtons) : null;
  for (const key of ['bottleMl', 'foodGrams']) amountObserver?.observe(suggestionGroups[key].wrapper);
  signal?.addEventListener('abort', () => amountObserver?.disconnect(), { once: true });
  function showSuggestions(values) {
    for (const [key, { group, input }] of Object.entries(suggestionGroups)) {
      const entries = Array.isArray(values?.[key]) ? values[key] : [];
      const signature = JSON.stringify(entries); if (group.dataset.key === signature) continue;
      if (key === 'foodNames') { group.dataset.key = signature; foodValues = entries; foodToggle.hidden = !entries.length; if (foodOpen) renderFoodList(); continue; }
      group.dataset.key = signature; group.hidden = !entries.length;
      group.replaceChildren(...entries.map(value => {
        const button = el('button', String(value), { type: 'button', className: 'btn btn--secondary baby-care__suggestion' });
        button.setAttribute('aria-pressed', 'false');
        button.addEventListener('click', () => { input.value = String(value); input.dispatchEvent(new Event('input', { bubbles: true })); input.focus(); }, { signal });
        return button;
      }));
    }
    updateAmountButtons();
    syncAmountSelection();
  }
  async function refreshToken() {
    let csrf;
    try { csrf = await request('/csrf'); } catch (error) { if (error.message === 'denied') authorizationBlocked = true; throw error; }
    authorizationBlocked = false;
    const changed = actorId !== null && actorId !== csrf.userId;
    if (changed) reset();
    actorId = csrf.userId; token = csrf.token; access = csrf.access; admin = csrf.admin;
    return changed;
  }
  async function write(path, method, data) {
    const previousActor = actorId; await refreshToken();
    if (previousActor !== null && actorId !== previousActor) throw Error('session_changed');
    const result = await request(path, { method, headers: { 'content-type': 'application/json', 'x-baby-care-csrf': token }, body: JSON.stringify(data) });
    dataRevision++; historyRequest++; todayRequest++; statisticsRequest++;
    return result;
  }
  const formatNumber = value => new Intl.NumberFormat(getFormatLocale()).format(value);
  const durationText = milliseconds => formatDuration(milliseconds, getLocale());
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
    if (duration !== null) details.append(el('strong', durationText(duration * 60000), { className: 'baby-care__event-amount' }));
    else if (event.details.durationUnknown) details.append(el('span', label('durationUnknownLabel'), { className: 'baby-care__event-secondary' }));
    container.append(details, el('time', time, { className: 'baby-care__event-secondary', dateTime: event.startedAt }));
    if (event.notes) container.append(el('p', event.notes, { className: 'baby-care__event-note' }));
  }
  function card(event, active = false, editable = true) {
    const node = el('article', null, { className: `baby-care__event baby-care__${event.type}` }); node.dataset.eventId = event.id;
    const content = el('div', null, { className: 'baby-care__event-content' });
    const actions = el('div', null, { className: 'baby-care__event-actions' });
    eventInfo(content, event); node.append(content, actions);
    if (active) {
      node.dataset.active = 'true';
      const elapsed = el('p', null, { className: 'baby-care__elapsed' }); elapsed.dataset.startedAt = event.startedAt; content.append(elapsed);
      if (canWrite()) { const stop = el('button', label('stop'), { type: 'button', className: 'btn btn--primary' }); stop.addEventListener('click', async () => {
        if (writing) return;
        setWriting(true);
        try { const { id, childId, type, startedAt, details, notes } = event; await write('/events/' + id, 'PATCH', { revision: event.revision, event: { id, childId, type, startedAt, endedAt: new Date().toISOString(), details, notes } }); await refresh(); }
        catch (error) { status.textContent = message(error.message); }
        finally { setWriting(false); }
      }, { signal }); stop.dataset.writeAction = ''; stop.disabled = writing; actions.append(stop); }
    }
    if (editable && canWrite()) {
      const iconButton = (key, iconName, fallback, className = 'btn btn--secondary baby-care__icon-button') => {
        const button = el('button', null, { type: 'button', className, title: label(key) });
        button.setAttribute('aria-label', `${label(key)}: ${event.type === 'complementary_food' ? event.details.food : label(event.type)}`);
        if (window.lucide?.createIcons) { const icon = el('i'); icon.setAttribute('data-lucide', iconName); icon.setAttribute('aria-hidden', 'true'); button.append(icon); }
        else button.textContent = fallback;
        button.dataset.writeAction = ''; button.disabled = writing; return button;
      };
      const change = iconButton('edit', 'pencil', '✎');
      change.addEventListener('click', () => openCapture(event.type, event, null, change), { signal }); actions.append(change);
      if (!active) {
        const remove = iconButton('delete', 'trash-2', '🗑', 'btn btn--danger-outline baby-care__icon-button');
        remove.addEventListener('click', async () => {
          if (writing || !window.confirm(label('confirmDelete'))) return;
          setWriting(true);
          try { await write('/events/' + event.id, 'DELETE', { childId: event.childId, revision: event.revision }); if (editing?.id === event.id) reset(); await refresh(); }
          catch (error) { status.textContent = message(error.message); }
          finally { setWriting(false); }
        }, { signal }); actions.append(remove);
      }
    }
    return node;
  }
  const section = (panel, title) => { const node = el('section', null, { className: 'baby-care__section' }); node.append(el('h2', label(title))); panel.append(node); return node; };
  const current = el('div'); const currentSection = section(panels.overview, 'current'); currentSection.hidden = true; currentSection.append(current);
  const overviewWake = el('div'); currentSection.append(overviewWake);
  const overviewStatistics = el('div', null, { className: 'baby-care__statistics' });
  section(panels.overview, 'todayOverview').append(overviewStatistics);
  const recent = el('div'); const recentMore = el('button', label('moreToday'), { type: 'button', hidden: true });
  section(panels.overview, 'todayEntries').append(recent, recentMore);
  const categoryNodes = {};
  for (const [view, kinds] of [['nutrition', ['breastfeeding', 'bottle', 'complementary_food']], ['sleep', ['sleep']], ['diapers', ['diaper']]]) {
    const active = el('div'), last = el('div'), history = el('div');
    const activeSection = view === 'sleep' ? section(panels[view], 'current') : null;
    if (activeSection) activeSection.append(active);
    categoryNodes[view] = { kinds, active, activeSection, last, history };
  }
  const statisticsNodes = {}, compactNodes = {};
  let statisticsMode = 'day', statisticsDate = localDay(new Date()), statisticsRequest = 0, selectedStatistics = 'nutrition';
  const controls = el('div', null, { className: 'baby-care__statistics-controls' });
  const dayButton = el('button', label('day'), { type: 'button' }), weekButton = el('button', label('week'), { type: 'button' });
  const previous = el('button', '‹', { type: 'button', title: label('previousPeriod') }), nextPeriod = el('button', '›', { type: 'button', title: label('nextPeriod') });
  previous.setAttribute('aria-label', label('previousPeriod')); nextPeriod.setAttribute('aria-label', label('nextPeriod'));
  const periodLabel = el('strong', null, { className: 'baby-care__period-label' });
  const periodFull = el('span', null, { className: 'baby-care__period-full' });
  const periodCompact = el('span', null, { className: 'baby-care__period-compact' });
  periodLabel.append(periodFull, periodCompact);
  const dateInput = el('input', null, { type: 'date', value: statisticsDate, max: localDay(new Date()) });
  const statisticsDateLabel = el('label', label('statisticsDate')); statisticsDateLabel.append(dateInput);
  const datePicker = el('details', null, { className: 'baby-care__period-picker' });
  const pickerSummary = el('summary', null); const calendarIcon = el('i'); calendarIcon.setAttribute('data-lucide', 'calendar-days'); calendarIcon.setAttribute('aria-hidden', 'true');
  pickerSummary.append(calendarIcon, periodLabel); pickerSummary.setAttribute('title', label('statisticsDate')); datePicker.append(pickerSummary, statisticsDateLabel);
  const modeControls = el('div', null, { className: 'baby-care__period-mode' }); modeControls.append(dayButton, weekButton);
  const periodControls = el('div', null, { className: 'baby-care__period-navigation' }); periodControls.append(previous, datePicker, nextPeriod);
  const currentPeriodButton = el('button', null, { type: 'button', className: 'btn btn--secondary baby-care__period-current' });
  currentPeriodButton.addEventListener('click', () => { statisticsDate = localDay(new Date()); loadStatistics(); }, { signal });
  controls.append(modeControls, periodControls, currentPeriodButton);
  const statisticsCategories = el('div', null, { className: 'baby-care__statistics-controls' });
  panels.statistics.append(controls, statisticsCategories);
  const changePeriod = amount => {
    const [y, m, d] = statisticsDate.split('-').map(Number);
    const next = new Date(y, m - 1, d + amount * (statisticsMode === 'week' ? 7 : 1));
    const today = localDay(new Date()); statisticsDate = localDay(next) > today ? today : localDay(next); loadStatistics();
  };
  previous.addEventListener('click', () => changePeriod(-1), { signal });
  nextPeriod.addEventListener('click', () => changePeriod(1), { signal });
  dayButton.addEventListener('click', () => { statisticsMode = 'day'; loadStatistics(); }, { signal });
  weekButton.addEventListener('click', () => { statisticsMode = 'week'; loadStatistics(); }, { signal });
  dateInput.addEventListener('change', () => { const today = localDay(new Date()); statisticsDate = dateInput.value && dateInput.value <= today ? dateInput.value : today; loadStatistics(); }, { signal });
  for (const view of ['nutrition', 'sleep', 'diapers']) {
    const button = el('button', label(view), { type: 'button' });
    button.setAttribute('aria-pressed', String(view === selectedStatistics)); statisticsCategories.append(button);
    const region = section(panels.statistics, view); region.hidden = view !== selectedStatistics;
    const output = el('div', null, { className: 'baby-care__statistics', role: 'status' }); region.append(output);
    statisticsNodes[view] = { output, region, category: button };
    button.addEventListener('click', () => { selectedStatistics = view; for (const [name, node] of Object.entries(statisticsNodes)) { node.region.hidden = name !== view; node.category.setAttribute('aria-pressed', String(name === view)); } loadStatistics(); }, { signal });
    compactNodes[view] = el('div', null, { className: 'baby-care__statistics', role: 'status' });
    section(panels[view], 'today').append(compactNodes[view]);
  }
  for (const [view, node] of Object.entries(categoryNodes)) {
    node.lastSection = section(panels[view], 'lastRecorded'); node.lastSection.append(node.last);
    node.historyStatus = el('p'); section(panels[view], 'todayHistory').append(node.historyStatus, node.history);
  }
  const sleepWake = el('div'); categoryNodes.sleep.activeSection.append(sleepWake);
  let latestEvents = [];
  function statisticsBoundaries() {
    return periodBoundaries(statisticsDate, statisticsMode);
  }
  function renderStatistics(view, result, compact = false) {
    const output = view === 'overview' ? overviewStatistics : compact ? compactNodes[view] : statisticsNodes[view].output;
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
      const ago = instant => instant ? durationText(Date.parse(result.asOf) - Date.parse(instant)) : label('notRecorded');
      const day = result.days[0], sleep = day.sleep, recentSleep = latestEvents.find(event => event.type === 'sleep');
      const start = recentSleep && Date.parse(recentSleep.startedAt), end = recentSleep?.endedAt && Date.parse(recentSleep.endedAt), from = Date.parse(day.from), to = Date.parse(day.to);
      const recordedSleep = sleep.completedCount > 0 || sleep.completedMs > 0 || sleep.ongoingMs > 0 || !!(recentSleep && ((start >= from && start < to) || (start < from && (!end || end > from))));
      const wakeSegments = sleep.timeline.complete ? sleep.timeline.segments.filter(segment => segment.kind === 'wake') : [];
      const wakeMs = wakeSegments.reduce((sum, segment) => sum + Date.parse(segment.to) - Date.parse(segment.from), 0);
      const duration = durationText;
      const cards = el('div', null, { className: 'baby-care__metrics' });
      cards.append(metric(label('lastMealAgo'), ago(result.latestMealAt), 'milk', 'nutrition'), metric(label('diaperTotalToday'), day.diapers.total ? formatNumber(day.diapers.total) : label('notRecorded'), 'baby', 'diapers', false, !day.diapers.total), metric(label('sleepTotalToday'), recordedSleep ? duration(sleep.completedMs + sleep.ongoingMs) : label('notRecorded'), 'moon', 'sleep', false, !recordedSleep), metric(label('wakeTotalToday'), !sleep.timeline.complete ? label('partialToday') : wakeSegments.length ? duration(wakeMs) : label('notRecorded'), 'sun', 'sleep', false, !wakeSegments.length));
      output.append(cards); window.lucide?.createIcons?.({ el: output });
      return;
    }
    const totals = (field, key) => result.days.reduce((sum, day) => sum + day[field][key], 0);
    const exactQuantity = (kind, fallback) => result.exactAmounts?.[kind] ?? fallback;
    const minutes = durationText;
    const weeklyChart = (title, rows, kinds, describe, unit, count, valueText, summaryText = '') => {
      const region = el('section', null, { className: 'baby-care__week-comparison' });
      region.append(el('h3', `${title} · ${unit}`));
      const today = localDay(new Date());
      const values = result.days.map((day, index) => {
        if (localDay(new Date(day.from)) > today || !count(day)) return null;
        if (view === 'nutrition' && title === label('weeklyFood') && day.complementaryFood.unknownAmount) return null;
        return rows[index].reduce((sum, value) => sum + value, 0);
      });
      const scale = chartScale(values, { integer: view === 'diapers', hours: view === 'sleep' });
      const maximum = scale.maximum;
      const chart = el('div', null, { className: 'baby-care__line-chart' });
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('viewBox', '0 0 700 180'); svg.setAttribute('preserveAspectRatio', 'none'); svg.setAttribute('aria-hidden', 'true');
      const x = index => 50 + 100 * index, y = value => 150 - (maximum ? 120 * value / maximum : 0);
      for (const coordinates of [{ x1: 25, y1: 30, x2: 25, y2: 150 }, { x1: 25, y1: 150, x2: 675, y2: 150 }]) {
        const axisLine = document.createElementNS('http://www.w3.org/2000/svg', 'line'); axisLine.setAttribute('class', 'baby-care__line-axis');
        for (const [key, value] of Object.entries(coordinates)) axisLine.setAttribute(key, value);
        svg.append(axisLine);
      }
      for (const tick of scale.ticks.slice(1)) {
        const guide = document.createElementNS('http://www.w3.org/2000/svg', 'line');
        guide.setAttribute('class', 'baby-care__line-guide');
        for (const [key, value] of Object.entries({ x1: 25, y1: y(tick), x2: 675, y2: y(tick) })) guide.setAttribute(key, value);
        svg.append(guide);
      }
      for (const [from, to] of lineSegments(values)) {
        for (const layer of ['outline', 'color']) {
          const line = document.createElementNS('http://www.w3.org/2000/svg', 'line'); line.setAttribute('class', `baby-care__line-${layer}`);
          for (const [key, value] of Object.entries({ x1: x(from), y1: y(values[from]), x2: x(to), y2: y(values[to]) })) line.setAttribute(key, value);
          svg.append(line);
        }
      }
      chart.append(svg);
      const tooltip = el('div', null, { className: 'baby-care__chart-tooltip', hidden: true });
      tooltip.setAttribute('role', 'tooltip'); chart.append(tooltip);
      const cursor = el('span', null, { className: 'baby-care__line-cursor', hidden: true }); cursor.setAttribute('aria-hidden', 'true'); chart.append(cursor);
      const dateFormat = new Intl.DateTimeFormat(getLocale(), { dateStyle: 'medium' });
      const weekdayFull = new Intl.DateTimeFormat(getLocale(), { weekday: 'long' });
      const fullDate = day => `${weekdayFull.format(new Date(day.from))}, ${dateFormat.format(new Date(day.from))}`;
      const shortWeekday = new Intl.DateTimeFormat(getLocale(), { weekday: 'short' });
      const selectDay = index => {
        if (values[index] === null) return;
        const day = result.days[index], date = new Date(day.from);
        const exact = view === 'diapers' ? `${formatNumber(day.diapers.total)} ${label('diapers')}` : valueText ? valueText(day, index) : describe(day, index);
        tooltip.replaceChildren(el('span', `${shortWeekday.format(date)}, ${dateFormat.format(date)}`, { className: 'baby-care__tooltip-date' }), el('strong', exact, { className: 'baby-care__tooltip-value' }));
        tooltip.hidden = false; cursor.hidden = false;
        if (typeof chart.getBoundingClientRect === 'function') {
          const box = chart.getBoundingClientRect(), left = box.width * x(index) / 700, top = box.height * y(values[index]) / 180;
          const preferred = top >= tooltip.offsetHeight + 10 ? top - tooltip.offsetHeight - 10 : top + 10;
          tooltip.setAttribute('style', `left:clamp(0px, ${Math.max(0, left - tooltip.offsetWidth / 2)}px, max(0px, calc(100% - min(100%, 12rem))));top:${Math.max(0, Math.min(box.height - tooltip.offsetHeight, preferred))}px`);
        }
        cursor.setAttribute('style', `left:${x(index) / 7}%`);
        for (const point of chart.querySelectorAll('button')) point.setAttribute('aria-pressed', String(Number(point.getAttribute('data-day-index')) === index));
        for (const marker of chart.querySelectorAll('.baby-care__line-marker')) marker.setAttribute('data-selected', String(Number(marker.getAttribute('data-day-index')) === index));
      };
      const hideTooltip = () => { tooltip.hidden = true; cursor.hidden = true; for (const point of chart.querySelectorAll('button')) point.setAttribute('aria-pressed', 'false'); for (const marker of chart.querySelectorAll('.baby-care__line-marker')) marker.setAttribute('data-selected', 'false'); };
      const selectAtPointer = event => {
        const bounds = chart.getBoundingClientRect();
        if (!bounds.width) return;
        const index = Math.max(0, Math.min(6, Math.round(((event.clientX - bounds.left) / bounds.width * 700 - 50) / 100)));
        if (values[index] === null) hideTooltip(); else selectDay(index);
      };
      chart.addEventListener('pointermove', event => { if (event.pointerType === 'mouse' && (event.movementX || event.movementY)) selectAtPointer(event); }, { signal });
      chart.addEventListener('pointerleave', hideTooltip, { signal });
      chart.addEventListener('click', event => { if (event.detail) selectAtPointer(event); }, { signal });
      for (const [index, day] of result.days.entries()) {
        if (values[index] === null) continue;
        const text = `${fullDate(day)}: ${describe(day, index)}`;
        const marker = el('span', null, { className: 'baby-care__line-marker' });
        marker.setAttribute('aria-hidden', 'true'); marker.setAttribute('data-day-index', String(index));
        marker.setAttribute('style', `left:${x(index) / 7}%;top:${y(values[index]) / 1.8}%`); chart.append(marker);
        const point = el('button', null, { type: 'button', className: 'baby-care__line-point', title: text });
        point.setAttribute('aria-label', text); point.setAttribute('data-day-index', String(index));
        point.setAttribute('aria-pressed', 'false');
        point.setAttribute('style', `left:clamp(1.375rem, ${x(index) / 7}%, calc(100% - 1.375rem));top:clamp(1.375rem, ${y(values[index]) / 1.8}%, calc(100% - 1.375rem))`);
        point.addEventListener('focus', () => selectDay(index), { signal });
        point.addEventListener('blur', hideTooltip, { signal });
        point.addEventListener('click', event => { if (!event.detail) selectDay(index); }, { signal });
        chart.append(point);
      }
      const labels = el('div', null, { className: 'baby-care__line-labels' });
      const german = getLocale().toLowerCase().startsWith('de');
      const normalDays = german ? ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'] : ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
      const compactDays = german ? normalDays : ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
      for (const day of result.days) {
        const date = new Date(day.from), index = date.getDay(), future = localDay(date) > today;
        const labelNode = el('span', null, { className: 'baby-care__weekday' });
        labelNode.setAttribute('aria-label', weekdayFull.format(date));
        if (future) labelNode.setAttribute('data-future', 'true');
        for (const [variant, value] of [['normal', normalDays[index]], ['compact', compactDays[index]]]) {
          const text = el('span', `${value}${future ? '*' : ''}`, { className: `baby-care__weekday--${variant}` });
          text.setAttribute('aria-hidden', 'true'); labelNode.append(text);
        }
        labels.append(labelNode);
      }
      const axis = el('div', null, { className: 'baby-care__chart-scale' });
      const axisFormat = new Intl.NumberFormat(getLocale(), { maximumSignificantDigits: 12, notation: maximum < 0.000001 || maximum >= 10000 ? 'scientific' : 'standard' });
      for (const tick of [...scale.ticks].reverse()) axis.append(el('span', axisFormat.format(tick), { className: 'baby-care__axis-number' }));
      const graph = el('div', null, { className: 'baby-care__line-graph' }); graph.setAttribute('role', 'region'); graph.setAttribute('aria-label', title); graph.append(chart, labels);
      const plot = el('div', null, { className: `baby-care__chart-plot baby-care__chart-plot--${kinds[0]}` }); plot.append(axis, graph);
      region.append(plot);
      const list = el('ul');
      for (const [index, day] of result.days.entries()) {
        const future = localDay(new Date(day.from)) > today;
        list.append(el('li', `${dateFormat.format(new Date(day.from))}: ${future ? label('futureDay') : count(day) ? describe(day, index) : label('notRecorded')}`));
      }
      const disclosure = el('details'); disclosure.append(el('summary', label('exactValues')), list);
      const recordedDays = result.days.filter(day => localDay(new Date(day.from)) <= today && count(day) > 0).length;
      region.append(el('p', recordedDays && summaryText ? summaryText : label('notRecorded')));
      if (result.days.some(day => localDay(new Date(day.from)) > today)) region.append(el('p', `* ${label('futureDay')}`));
      region.append(disclosure); output.append(region);
    };
    if (view === 'nutrition') {
      const summary = el('div', null, { className: 'baby-care__statistics-summary' });
      const cards = el('div', null, { className: 'baby-care__metrics' });
      const bottleCount = totals('bottle', 'count'), breastCount = totals('breastfeeding', 'count'), foodCount = totals('complementaryFood', 'count');
      const knownBreast = breastCount > totals('breastfeeding', 'unknownDuration');
      const knownFood = foodCount > totals('complementaryFood', 'unknownAmount');
      cards.append(metric(label('bottleVolume'), bottleCount ? bottleAmount(exactQuantity('bottleMl', totals('bottle', 'ml'))) : label('notRecorded'), 'milk', 'nutrition', true), metric(label('knownBreastfeeding'), knownBreast ? minutes(totals('breastfeeding', 'completedMs')) : breastCount ? label('durationUnknownLabel') : label('notRecorded'), 'heart', 'nutrition', true), metric(label('foodKnownTotal'), knownFood ? foodAmount(exactQuantity('foodGrams', totals('complementaryFood', 'grams'))) : foodCount ? label('foodAmountUnknown') : label('notRecorded'), 'utensils', 'nutrition', true), metric(label('foodMealCount'), foodCount ? formatNumber(foodCount) : label('notRecorded'), 'utensils', 'nutrition'));
      const unknownDuration = totals('breastfeeding', 'unknownDuration'), ongoing = totals('breastfeeding', 'ongoingMs'), unknownAmount = totals('complementaryFood', 'unknownAmount');
      if (ongoing) cards.children[1].append(el('p', `${label('ongoingDuration')}: ${minutes(ongoing)}`));
      if (unknownDuration) cards.children[1].append(el('p', `${label('durationUnknownLabel')}: ${formatNumber(unknownDuration)}`));
      if (unknownAmount) cards.children[2].append(el('p', `${label('foodUnknownCount')}: ${formatNumber(unknownAmount)}`));
      summary.append(cards);
      const sideEvents = totals('breastfeeding', 'count');
      if (sideEvents) {
        const sides = el('section', null, { className: 'baby-care__side-counts' }); sides.append(el('h3', label('breastSide')));
        const { left, right, total: sideTotal, unknown } = breastSides(result.days);
        const counts = [left, right];
        const legend = el('ul');
        if (sideTotal) {
          let angle = 0; const segments = counts.map((count, index) => { const start = angle; angle += 100 * count / sideTotal; return `var(--bc-side-${index}) ${start}% ${angle}%`; });
          const ring = el('div', null, { className: 'baby-care__side-ring' }); ring.setAttribute('style', `background:conic-gradient(${segments.join(',')})`); ring.setAttribute('role', 'img'); ring.setAttribute('aria-label', `${label('sideAssignments')}: ${formatNumber(sideTotal)}`); ring.append(el('strong', formatNumber(sideTotal), { className: 'baby-care__side-total' })); sides.append(ring);
        }
        for (const [index, side] of ['left', 'right'].entries()) {
          const percent = sideTotal ? ` · ${new Intl.NumberFormat(getLocale(), { style: 'percent', maximumFractionDigits: 1 }).format(counts[index] / sideTotal)}` : '';
          const item = el('li', `${label(side)}: ${formatNumber(counts[index])}${percent}`); item.className = `baby-care__side-legend--${index}`; legend.append(item);
        }
        const unknownItem = el('li', `${label('unknown')}: ${formatNumber(unknown)}`); unknownItem.className = 'baby-care__side-legend--3'; legend.append(unknownItem);
        sides.append(legend);
        summary.append(sides);
      }
      output.append(summary);
      if (result.days.length > 1) {
        weeklyChart(label('weeklyBottle'), result.days.map(day => [day.bottle.ml]), ['nutrition'], (day, index) => bottleAmount(result.exactAmounts?.days?.[index]?.bottleMl ?? day.bottle.ml), 'ml', day => day.bottle.count, (day, index) => bottleAmount(result.exactAmounts?.days?.[index]?.bottleMl ?? day.bottle.ml), `${label('bottleVolume')}: ${bottleAmount(exactQuantity('bottleMl', totals('bottle', 'ml')))}`);
        weeklyChart(label('weeklyFood'), result.days.map(day => [day.complementaryFood.grams]), ['nutrition'], (day, index) => `${foodAmount(result.exactAmounts?.days?.[index]?.foodGrams ?? day.complementaryFood.grams)} · ${label('foodUnknownCount')}: ${formatNumber(day.complementaryFood.unknownAmount)}`, 'g', day => day.complementaryFood.count, (day, index) => day.complementaryFood.count > day.complementaryFood.unknownAmount ? foodAmount(result.exactAmounts?.days?.[index]?.foodGrams ?? day.complementaryFood.grams) : label('foodAmountUnknown'), `${label('foodKnownTotal')}: ${knownFood ? foodAmount(exactQuantity('foodGrams', totals('complementaryFood', 'grams'))) : label('foodAmountUnknown')}${unknownAmount ? ` · ${label('foodUnknownCount')}: ${formatNumber(unknownAmount)}` : ''}`);
      }
    } else if (view === 'diapers') {
      const summary = el('div', null, { className: 'baby-care__statistics-summary' });
      const cards = el('div', null, { className: 'baby-care__metrics' });
      cards.append(metric(label('total'), totals('diapers', 'total') ? formatNumber(totals('diapers', 'total')) : label('notRecorded'), 'baby', 'diapers'));
      if (totals('diapers', 'total')) for (const kind of ['wet', 'stool', 'both']) cards.append(metric(label(kind), formatNumber(totals('diapers', kind)), 'baby', 'diapers'));
      summary.append(cards); output.append(summary);
      if (result.days.length > 1) weeklyChart(label('weeklyDiapers'), result.days.map(day => ['wet', 'stool', 'both'].map(kind => day.diapers[kind])), ['wet', 'stool', 'both'], day => `${label('total')}: ${formatNumber(day.diapers.total)} · ${['wet', 'stool', 'both'].map(kind => `${label(kind)}: ${formatNumber(day.diapers[kind])}`).join(' · ')}`, label('total'), day => day.diapers.total, undefined, `${label('total')}: ${formatNumber(totals('diapers', 'total'))}`);
    } else {
      const cards = el('div', null, { className: 'baby-care__metrics' });
      const hasSleep = result.days.some(day => day.sleep.completedCount || day.sleep.completedMs || day.sleep.timeline.segments.some(segment => segment.kind === 'sleep'));
      cards.append(metric(label('completedSleep'), hasSleep ? minutes(totals('sleep', 'completedMs')) : label('notRecorded'), 'moon', 'sleep'));
      if (totals('sleep', 'ongoingMs')) cards.append(metric(label('ongoingDuration'), minutes(totals('sleep', 'ongoingMs')), 'moon', 'sleep'));
      output.append(cards);
      if (result.days.length > 1) weeklyChart(label('weeklySleep'), result.days.map(day => [day.sleep.completedMs / 3600000]), ['sleep'], day => minutes(day.sleep.completedMs), label('hoursUnit'), day => day.sleep.completedCount || day.sleep.completedMs || day.sleep.timeline.segments.some(segment => segment.kind === 'sleep'), undefined, `${label('completedSleep')}: ${minutes(totals('sleep', 'completedMs'))}`);
      for (const day of compact ? [] : result.days) {
        const group = el('section', null, { className: 'baby-care__statistics-day' });
        const dateText = new Intl.DateTimeFormat(getLocale(), { dateStyle: 'medium' }).format(new Date(day.from));
        group.append(el('h3', dateText));
        if (localDay(new Date(day.from)) > localDay(new Date())) { group.append(el('p', label('futureDay'))); output.append(group); continue; }
        const hasCompletedSleep = day.sleep.completedCount || day.sleep.completedMs || day.sleep.timeline.segments.some(segment => segment.kind === 'sleep');
        if (result.days.length > 1 || !(hasCompletedSleep || day.sleep.ongoingMs)) group.append(el('p', hasCompletedSleep || day.sleep.ongoingMs ? `${label('completedSleep')}: ${hasCompletedSleep ? minutes(day.sleep.completedMs) : label('notRecorded')}${day.sleep.ongoingMs ? ` · ${label('ongoingDuration')}: ${minutes(day.sleep.ongoingMs)}` : ''}` : label('notRecorded')));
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
          const disclosure = el('details'); disclosure.append(el('summary', label('exactValues')), list);
          group.append(timeline, axis, legend, disclosure);
        }
        output.append(group);
      }
    }
    window.lucide?.createIcons?.({ el: output });
  }
  async function loadStatistics() {
    const id = ++statisticsRequest, selected = selectedView, compact = ['nutrition', 'sleep', 'diapers'].includes(selected), view = selected === 'statistics' ? selectedStatistics : selected;
    if (!child || view === 'history' || signal?.aborted) return;
    const output = view === 'overview' ? overviewStatistics : compact ? compactNodes[view] : statisticsNodes[view].output;
    if (!output.hasChildNodes()) output.replaceChildren(el('p', label('loading')));
    const today = localDay(new Date());
    dateInput.max = today; dateInput.value = statisticsDate;
    dayButton.setAttribute('aria-pressed', String(statisticsMode === 'day'));
    weekButton.setAttribute('aria-pressed', String(statisticsMode === 'week'));
    const period = statisticsBoundaries(), currentPeriod = periodBoundaries(today, statisticsMode);
    nextPeriod.disabled = period[0] >= currentPeriod[0];
    currentPeriodButton.textContent = label(statisticsMode === 'week' ? 'thisWeek' : 'goToday');
    currentPeriodButton.disabled = nextPeriod.disabled;
    const formatter = new Intl.DateTimeFormat(getLocale(), { dateStyle: 'medium' });
    const start = new Date(period[0]), end = new Date(Date.parse(period.at(-1)) - 1);
    const fullPeriod = statisticsMode === 'week' ? `${formatter.format(start)} – ${formatter.format(end)}` : formatter.format(start);
    periodFull.textContent = fullPeriod;
    periodCompact.textContent = statisticsMode === 'week' ? new Intl.DateTimeFormat(getLocale(), { year: 'numeric', month: 'short', day: 'numeric' }).formatRange(start, end) : fullPeriod;
    pickerSummary.setAttribute('aria-label', `${label('statisticsDate')}: ${fullPeriod}`);
    try {
      const boundariesForRequest = compact || view === 'overview' ? boundaries(localDay(new Date())) : statisticsBoundaries();
      const selection = JSON.stringify([view, compact, boundariesForRequest]);
      if (output.dataset.selectionKey !== selection) {
        output.dataset.selectionKey = selection; output.dataset.statisticsKey = '';
        output.replaceChildren(el('p', label('loading')));
      }
      const query = new URLSearchParams(); for (const boundary of boundariesForRequest) query.append('boundary', boundary);
      const result = await request('/statistics?' + query);
      if (id !== statisticsRequest || selectedView !== selected || (selected === 'statistics' && selectedStatistics !== view) || signal?.aborted) return;
      if (!Array.isArray(result.days) || result.days.length !== boundariesForRequest.length - 1) throw Error('unavailable');
      const key = JSON.stringify([view, compact, localDay(new Date()), view === 'overview' ? latestEvents.find(event => event.type === 'sleep') : null, { ...result, asOf: view === 'overview' && result.latestMealAt ? Math.floor(Date.parse(result.asOf) / 60000) : 0 }]);
      if (output.dataset.statisticsKey !== key) { renderStatistics(view, result, compact); output.dataset.statisticsKey = key; }
    } catch (error) {
      if (id === statisticsRequest && selectedView === selected && (selected !== 'statistics' || selectedStatistics === view) && !signal?.aborted) { output.dataset.statisticsKey = ''; output.replaceChildren(el('p', message(error.message))); }
    }
  }
  onTabChanged = () => { loadStatistics(); };
  const date = el('input', null, { type: 'date', value: localDay(new Date()) });
  const dateLabel = el('label', label('day')); dateLabel.append(date);
  const filter = select(['all', ...types]); const filterLabel = el('label', label('filter')); filterLabel.append(filter);
  const historyArea = section(panels.history, 'history');
  historyArea.append(dateLabel, filterLabel);
  const history = el('div'), more = el('button', label('more'), { type: 'button', hidden: true }); historyArea.append(history, more);
  function action(kind, kindValue = null) {
    const icon = { breastfeeding: 'heart', bottle: 'milk', complementary_food: 'utensils', sleep: 'moon', diaper: 'baby', note: 'file-text' }[kind];
    const text = kindValue ? `${label(kind)}: ${label(kindValue)}` : label(kind);
    const button = el('button', null, { type: 'button' });
    const glyph = el('i', null, { className: 'baby-care__icon' }); glyph.setAttribute('data-lucide', icon); glyph.setAttribute('aria-hidden', 'true'); button.append(glyph, document.createTextNode(text));
    button.dataset.writeAction = ''; button.disabled = writing || !canWrite(); button.addEventListener('click', () => openCapture(kind, null, kindValue), { signal }); return button;
  }
  let quickKey = '';
  function renderActions() {
    const key = `${child?.id}:${canWrite()}`; if (quickKey === key) return; quickKey = key;
    quick.replaceChildren(...types.map(kind => action(kind)));
    window.lucide?.createIcons?.({ el: body });
  }
  function updateElapsed() {
    for (const node of body.querySelectorAll('[data-started-at]')) {
      const minutes = Math.max(0, Math.floor((Date.now() - Date.parse(node.dataset.startedAt)) / 60000));
      const text = `${label('elapsed')}: ${durationText(minutes * 60000)}`;
      if (node.textContent !== text) node.textContent = text;
    }
    for (const node of body.querySelectorAll('[data-wake-start]')) {
      const text = `${label('awakeSince')}: ${durationText(Math.max(0, Date.now() - Date.parse(node.dataset.wakeStart)))}`;
      if (node.textContent !== text) node.textContent = text;
    }
  }
  function replaceRecords(target, nodes) {
    const focusedCard = document.activeElement?.closest?.('[data-event-id]');
    const focused = focusedCard && target.contains?.(focusedCard) ? document.activeElement : null;
    const replacement = focused && nodes.find(node => node.dataset?.eventId === focusedCard.dataset.eventId);
    const action = focused?.getAttribute('aria-label') || focused?.textContent;
    if (focused && !replacement) { remoteNotice = true; status.textContent = label('eventUnavailable'); nav.focus?.(); }
    target.replaceChildren(...nodes);
    window.lucide?.createIcons?.({ el: target });
    if (replacement && action) [...replacement.querySelectorAll('button')].find(button => (button.getAttribute('aria-label') || button.textContent) === action)?.focus();
    return true;
  }
  const renderedLists = new WeakMap();
  function renderEvents(target, events, emptyKey, active = false) {
    const key = JSON.stringify([access, canWrite(), writing, emptyKey, events]);
    if (renderedLists.get(target) === key) return;
    if (replaceRecords(target, events.length ? events.map(event => card(event, active)) : emptyKey ? [el('p', label(emptyKey))] : [])) renderedLists.set(target, key);
  }
  function renderHistory() {
    const visible = dayEvents.filter(event => filter.value === 'all' || event.type === filter.value);
    renderEvents(history, visible, next && filter.value !== 'all' ? 'noMatchesLoaded' : 'empty');
    more.hidden = !next;
  }
  function wakeCard(start, end = null) {
    const node = el('article', null, { className: 'baby-care__event baby-care__wake' });
    const content = el('div', null, { className: 'baby-care__event-content' });
    const heading = el('h3', `☀ ${label('wakePhase')}`, { className: 'baby-care__event-title' });
    const format = new Intl.DateTimeFormat(getLocale(), { timeStyle: 'short' });
    if (end) content.append(heading, el('strong', durationText(Date.parse(end) - Date.parse(start)), { className: 'baby-care__event-amount' }), el('p', `${format.format(new Date(start))} – ${format.format(new Date(end))} · ${label('calculated')}`));
    else {
      const elapsed = el('strong', null, { className: 'baby-care__event-amount' }); elapsed.dataset.wakeStart = start;
      content.append(heading, elapsed, el('p', `${label('sinceTime')} ${format.format(new Date(start))} · ${label('calculated')}`));
    }
    node.append(content); return node;
  }
  function renderSleepTimeline(events, result, partial) {
    const timeline = result?.days?.[0]?.sleep?.timeline;
    const target = categoryNodes.sleep.history;
    const segments = !partial && timeline?.complete ? timeline.segments.filter(segment => segment.kind === 'wake') : [];
    const sleeps = events.filter(event => event.type === 'sleep');
    const key = JSON.stringify([sleeps, segments, access, canWrite(), writing]);
    if (renderedLists.get(target) !== key) {
      const entries = [...sleeps.map(event => ({ at: event.startedAt, node: card(event) })), ...segments.map(segment => ({ at: segment.from, node: wakeCard(segment.from, segment.to) }))].sort((a, b) => b.at.localeCompare(a.at));
      replaceRecords(target, entries.length ? entries.map(entry => entry.node) : [el('p', label('noCategoryEntries'))]); renderedLists.set(target, key);
    }
    const start = !result?.activeSleep && timeline?.complete && result.lastSleepEndAt && Date.parse(result.lastSleepEndAt) <= Date.parse(result.asOf) ? result.lastSleepEndAt : '';
    for (const target of [overviewWake, sleepWake]) if (target.dataset.start !== start) { target.dataset.start = start; target.replaceChildren(...(start ? [wakeCard(start)] : [])); }
    categoryNodes.sleep.active.hidden = !!start;
    if (start) currentSection.hidden = false;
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
  function renderRecent() {
    renderEvents(recent, todayEvents.slice(0, todayVisible), 'empty');
    recentMore.hidden = todayVisible >= todayEvents.length && !todayCursor;
  }
  async function loadToday() {
    const day = localDay(new Date());
    if (todayKey !== day) { todayKey = day; todayPages = 10; todayVisible = 10; todayEvents = []; todayCursor = null; }
    const requestId = ++todayRequest, previousVisible = new Set(todayEvents.slice(0, todayVisible).map(event => event.id));
    const [from, to] = boundaries(day); let cursor = null, events = [];
    const queryStats = new URLSearchParams(); queryStats.append('boundary', from); queryStats.append('boundary', to);
    const timelineRequest = request('/statistics?' + queryStats).catch(() => null);
    for (let page = 0; page < todayPages; page++) {
      const query = new URLSearchParams({ from, to });
      if (cursor) { query.set('cursorAt', cursor.startedAt); query.set('cursorId', cursor.id); }
      const result = await request('/events?' + query); if (requestId !== todayRequest) return;
      events.push(...result.events); cursor = result.next;
      if (!cursor) break;
    }
    events = orderedEvents(events); todayPartial = !!cursor; todayCursor = cursor; todayEvents = events;
    for (let index = 0; index < events.length; index++) if (previousVisible.has(events[index].id)) todayVisible = Math.max(todayVisible, index + 1);
    const todayIds = new Set(events.map(event => event.id));
    for (const { kinds, history: target, historyStatus, last, lastSection } of Object.values(categoryNodes)) {
      const subset = events.filter(event => kinds.includes(event.type));
      historyStatus.textContent = todayPartial ? label('partialToday') : '';
      if (target !== categoryNodes.sleep.history) renderEvents(target, subset, 'noCategoryEntries');
      const earlier = latestEvents.filter(event => kinds.includes(event.type) && !todayIds.has(event.id));
      lastSection.hidden = !earlier.length;
      renderEvents(last, earlier, null);
    }
    const sleepStats = await timelineRequest; if (requestId !== todayRequest) return;
    if (!sleepStats?.days?.[0]?.sleep?.timeline?.complete && !todayPartial) categoryNodes.sleep.historyStatus.textContent = label('timelinePartial');
    renderRecent(); renderSleepTimeline(events, sleepStats, todayPartial);
  }
  recentMore.addEventListener('click', async () => {
    if (recentMore.disabled) return;
    recentMore.disabled = true; const previousVisible = todayVisible, previousPages = todayPages;
    try { todayVisible += 10; if (todayVisible > todayEvents.length && todayCursor) { todayPages++; await loadToday(); } else renderRecent(); }
    catch (error) { todayVisible = previousVisible; todayPages = previousPages; renderRecent(); status.textContent = message(error.message); }
    finally { recentMore.disabled = false; }
  }, { signal });
  function invalidateChildData() {
    switchingChild = true; dataRevision++; historyRequest++; todayRequest++; statisticsRequest++;
    showSuggestions(null);
    dayEvents = []; next = null; historyPages = 1; todayEvents = []; todayCursor = null; todayKey = ''; latestEvents = [];
    for (const panel of Object.values(panels)) panel.hidden = true;
  }
  async function refresh() {
    if (signal?.aborted) return;
    if (loading) { refreshPending = true; return; }
    loading = true;
    try {
      const readGeneration = dataRevision;
      const sessionChanged = await refreshToken(); const result = await request('/children');
      if (readGeneration !== dataRevision) { refreshPending = true; return; }
      children = result.children;
      if (!Array.isArray(children)) throw Error('unavailable');
      const priorId = sessionChanged ? null : child?.id;
      const previousChild = child;
      child = children.find(item => item.id === priorId) ?? (captureOpen && priorId ? { ...previousChild, member: null } : null) ?? children.find(item => item.member) ?? children[0] ?? null;
      if (captureOpen && priorId && !children.some(item => item.id === priorId)) children = [...children, child];
      if (priorId && child?.id !== priorId) invalidateChildData();
      const names = children.map(item => item.member?.displayName);
      const options = children.map(item => ({ id: item.id, name: item.member ? `${item.member.displayName}${names.filter(name => name === item.member.displayName).length > 1 ? ` #${item.id}` : ''}` : `${item.historicalName ?? label('inactiveChild')} #${item.id} (${label('inactiveProfile')})` }));
      const optionsKey = JSON.stringify(options);
      if (childSelector.dataset.optionsKey !== optionsKey) { childSelector.replaceChildren(...options.map(item => el('option', item.name, { value: String(item.id) }))); childSelector.dataset.optionsKey = optionsKey; }
      childSelector.hidden = children.length < 2; childControl.hidden = children.length < 2; childSelector.value = child ? String(child.id) : '';
      childSelector.title = options.find(item => item.id === child?.id)?.name ?? '';
      const avatar = child?.member?.avatarData;
      const safeAvatar = typeof avatar === 'string' && (/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/i.test(avatar) || new RegExp(`^/api/v1/people/${child.yuvomiUserId}/avatar\\?v=[0-9a-f]{32}$`).test(avatar));
      const avatarKey = safeAvatar ? avatar : (child?.member?.displayName ?? child?.historicalName ?? '?').trim().slice(0, 1).toLocaleUpperCase();
      if (childAvatar.dataset.key !== avatarKey) {
        childAvatar.dataset.key = avatarKey;
        if (safeAvatar) {
          const image = el('img', null, { alt: '' });
          const fallback = (child?.member?.displayName ?? child?.historicalName ?? '?').trim().slice(0, 1).toLocaleUpperCase();
          image.addEventListener('error', () => { if (childAvatar.dataset.key === avatarKey) childAvatar.textContent = fallback; }, { signal });
          image.src = avatar; childAvatar.replaceChildren(image);
        }
        else childAvatar.textContent = avatarKey;
      }
      noChild.hidden = !!child; nav.hidden = !child; quickRegion.hidden = !child;
      if (!child) noChild.textContent = label(admin && access === 'write' ? 'noChild' : 'noChildRead');
      if (!child && captureOpen) reset();
      if (captureOpen) { save.disabled = !canWrite() || writing; if (!canWrite()) formStatus.textContent = label(child?.member ? 'denied' : 'inactiveChild'); }
      if (!child) { renderActions(); statisticsRequest++; for (const panel of Object.values(panels)) panel.hidden = true; status.textContent = sessionChanged ? label('sessionChanged') : ''; retry.hidden = true; return; }
      // Restore the selected panel after an unavailable or no-child state.
      if (!switchingChild) for (const key of views) panels[key].hidden = tabs[key].getAttribute('aria-selected') !== 'true';
      const readRevision = dataRevision;
      const suggestionRequest = request('/suggestions').catch(() => null);
      const [active, recentEvents] = await Promise.all([request('/events/active'), request('/events/latest')]);
      if (readRevision !== dataRevision) { refreshPending = true; return; }
      const suggestions = await suggestionRequest;
      if (readRevision !== dataRevision) { refreshPending = true; return; }
      showSuggestions(suggestions);
      currentSection.hidden = !active.events.length; renderEvents(current, active.events, null, true);
      const sleeps = active.events.filter(e => e.type === 'sleep');
      renderEvents(categoryNodes.sleep.active, sleeps, 'nothingActive', true);
      latestEvents = recentEvents.events;
      renderActions(); await Promise.all([loadHistory(), loadToday(), loadStatistics()]); if (readRevision !== dataRevision) { refreshPending = true; return; } switchingChild = false; for (const key of views) panels[key].hidden = tabs[key].getAttribute('aria-selected') !== 'true'; updateElapsed(); status.textContent = sessionChanged ? label('sessionChanged') : !child.member ? label('inactiveChild') : remoteNotice ? label('eventUnavailable') : ''; remoteNotice = false; retry.hidden = true;
    } catch (error) {
      if (!signal?.aborted) { if (authorizationBlocked) renderActions(); statisticsRequest++; status.textContent = message(error.message); retry.hidden = false; nav.hidden = true; noChild.hidden = true; quickRegion.hidden = true; if (captureOpen) { save.disabled = error.message === 'denied' || writing; formStatus.textContent = message(error.message); } for (const panel of Object.values(panels)) panel.hidden = true; }
    } finally {
      loading = false;
      if (refreshPending && !signal?.aborted) { refreshPending = false; queueMicrotask(refresh); }
    }
  }
  retry.addEventListener('click', refresh, { signal });
  childSelector.addEventListener('change', () => {
    const chosen = children.find(item => String(item.id) === childSelector.value);
    if (!chosen || writing || (captureOpen && !requestClose())) { childSelector.value = child ? String(child.id) : ''; return; }
    if (chosen.id === child?.id) return;
    child = chosen; invalidateChildData();
    renderActions(); refresh();
  }, { signal });
  breastfeedingMode.addEventListener('change', showFields, { signal });
  ended.addEventListener('input', showFields, { signal });
  form.addEventListener('input', syncUnloadGuard, { signal });
  form.addEventListener('change', syncUnloadGuard, { signal });
  cancel.addEventListener('click', requestClose, { signal });
  closeDialog.addEventListener('click', requestClose, { signal });
  capture.addEventListener('cancel', event => { event.preventDefault(); requestClose(); }, { signal });
  form.addEventListener('submit', async event => {
    event.preventDefault(); if (writing || !canWrite()) return; setWriting(true); formStatus.textContent = '';
    try {
      if (draftChildId !== child.id) throw Error('conflict');
      const validQuantity = (input, key) => input.value === '' || Number.isInteger(Number(input.value)) || (editing?.details?.[key] === Number(input.value));
      if ((type.value === 'bottle' && !validQuantity(ml, 'ml')) || (type.value === 'complementary_food' && !validQuantity(grams, 'grams'))) throw Error('invalid_input');
      const details = type.value === 'breastfeeding' ? { side: side.value, ...(breastfeedingMode.value === 'unknownDuration' ? { durationUnknown: true } : {}) } : type.value === 'bottle' ? { ml: Number(ml.value), ...(milk.value !== 'unknown' ? { milkType: milk.value } : {}) } : type.value === 'complementary_food' ? { food: food.value, ...(grams.value === '' ? {} : { grams: Number(grams.value) }) } : type.value === 'diaper' ? { kind: diaper.value } : {};
      const startTime = editing && sameLocal(started.value, editing.startedAt) ? editing.startedAt : !editing && sameLocal(started.value, openedAt) ? openedAt.toISOString() : fromLocal(started.value);
      const endTime = !endField.hidden && ended.value ? editing?.endedAt && sameLocal(ended.value, editing.endedAt) ? editing.endedAt : fromLocal(ended.value) : null;
      if (Date.parse(startTime) > Date.now() || (endTime && Date.parse(endTime) > Date.now())) throw Error('future_time');
      if (endTime && Date.parse(endTime) < Date.parse(startTime)) throw Error('end_before_start');
      const data = { id: editing?.id || draftId, childId: child.id, type: type.value, startedAt: startTime, endedAt: endTime, details, notes: notes.value };
      if (editing) await write('/events/' + editing.id, 'PATCH', { revision: editing.revision, event: data }); else await write('/events', 'POST', data);
      reset(); status.textContent = ''; await refresh();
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
  signal?.addEventListener('abort', () => { if (unloadArmed) window.removeEventListener('beforeunload', warnUnload); unloadArmed = false; clearInterval(poll); clearInterval(clock); }, { once: true });
  await refresh();
}
