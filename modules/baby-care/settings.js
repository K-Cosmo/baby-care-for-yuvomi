import { t } from '/i18n.js';

const label = key => t('extensions.baby-care.' + key);
const prefix = '/api/extensions/baby-care';

export async function render(container, { section } = {}) {
  if (section !== 'household') return;
  // The module page stylesheet is not automatically loaded in Yuvomi settings sheets.
  const stylesheet = document.createElement('link'); stylesheet.rel = 'stylesheet'; stylesheet.href = new URL('./style.css', import.meta.url).href;
  const panel = document.createElement('section'); panel.className = 'baby-care-settings';
  const heading = document.createElement('h3'); heading.textContent = label('childSettings');
  const description = document.createElement('p'); description.textContent = label('settingsDescription');
  const status = document.createElement('p'); status.setAttribute('role', 'status'); status.textContent = label('loading');
  const button = document.createElement('button'); button.type = 'button'; button.hidden = true;
  const timeZone = document.createElement('p'); timeZone.textContent = `${label('timeZone')}: ${Intl.DateTimeFormat().resolvedOptions().timeZone}`;
  panel.append(heading, description, timeZone, status, button); container.replaceChildren(stylesheet, panel);
  let actor = null, child = null;
  async function request(path, options = {}) {
    const response = await fetch(prefix + path, { credentials: 'same-origin', cache: 'no-store', ...options });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw Error(response.status === 401 || response.status === 403 ? 'denied' : 'unavailable');
    return body;
  }
  async function load() {
    try {
      const csrf = await request('/csrf');
      if (actor !== null && actor !== csrf.userId) { button.hidden = true; status.textContent = label('sessionChanged'); return; }
      actor = csrf.userId;
      if (!csrf.admin || csrf.access !== 'write') { button.hidden = true; status.textContent = label('denied'); return; }
      child = (await request('/child')).child;
      button.textContent = label(child ? 'removeChild' : 'createChild'); button.hidden = false;
      button.className = child ? 'btn btn--danger-outline' : 'btn btn--primary';
      status.textContent = label(child ? 'childAvailable' : 'noChild');
    } catch (error) { button.hidden = true; status.textContent = label(error.message); }
  }
  button.addEventListener('click', async () => {
    if (child && !window.confirm(label('confirmRemoveChild'))) return;
    button.disabled = true;
    try {
      const csrf = await request('/csrf');
      if (csrf.userId !== actor) throw Error('sessionChanged');
      await request('/child', { method: child ? 'DELETE' : 'POST', headers: { 'content-type': 'application/json', 'x-baby-care-csrf': csrf.token }, body: JSON.stringify(child ? { childId: child.id } : {}) });
      await load();
    } catch (error) { status.textContent = label(error.message); }
    finally { button.disabled = false; }
  });
  await load();
}
