import { t } from '/i18n.js';

const label = key => t('extensions.baby-care.' + key);
const prefix = '/api/extensions/baby-care';

export async function render(container, { section } = {}) {
  if (section !== 'household') return;
  const stylesheet = document.createElement('link'); stylesheet.rel = 'stylesheet'; stylesheet.href = new URL('./style.css', import.meta.url).href;
  const panel = document.createElement('section'); panel.className = 'baby-care-settings';
  const heading = document.createElement('h3'); heading.textContent = label('childSettings');
  const description = document.createElement('p'); description.textContent = label('settingsDescription');
  const timeZone = document.createElement('p'); timeZone.textContent = `${label('timeZone')}: ${Intl.DateTimeFormat().resolvedOptions().timeZone}`;
  const status = document.createElement('p'); status.setAttribute('role', 'status'); status.textContent = label('loading');
  const list = document.createElement('div'); list.className = 'baby-care-settings__profiles';
  const memberLabel = document.createElement('label'); memberLabel.className = 'baby-care-settings__member'; memberLabel.textContent = label('chooseMember');
  const memberSelect = document.createElement('select'); memberSelect.className = 'form-input'; memberLabel.append(memberSelect);
  const add = document.createElement('button'); add.type = 'button'; add.className = 'btn btn--primary'; add.textContent = label('linkChild');
  memberLabel.hidden = true; add.hidden = true;
  panel.append(heading, description, timeZone, status, list, memberLabel, add); container.replaceChildren(stylesheet, panel);
  let actor = null;
  async function request(path, options = {}) {
    const response = await fetch(prefix + path, { credentials: 'same-origin', cache: 'no-store', ...options });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw Error(response.status === 401 || response.status === 403 ? 'denied' : 'unavailable');
    return body;
  }
  async function load() {
    try {
      const csrf = await request('/csrf');
      if (actor !== null && actor !== csrf.userId) throw Error('sessionChanged');
      actor = csrf.userId;
      if (!csrf.admin || csrf.access !== 'write') throw Error('denied');
      const [{ children }, { members }] = await Promise.all([request('/children'), request('/members')]);
      const linked = new Set(children.map(child => child.yuvomiUserId));
      const available = members.filter(member => !linked.has(member.id));
      list.replaceChildren();
      const title = document.createElement('h4'); title.textContent = label('childProfiles'); list.append(title);
      for (const child of children) {
        const row = document.createElement('div'); row.className = 'baby-care-settings__profile';
        const avatar = child.member?.avatarData;
        if (typeof avatar === 'string' && (/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/i.test(avatar) || new RegExp(`^/api/v1/people/${child.yuvomiUserId}/avatar\\?v=[0-9a-f]{32}$`).test(avatar))) {
          const image = document.createElement('img'); image.className = 'baby-care-settings__avatar'; image.src = avatar; image.alt = ''; row.append(image);
        }
        const name = document.createElement('span'); name.textContent = child.member?.displayName ?? `${child.historicalName ?? `#${child.id}`} (${label('inactiveProfile')})`;
        name.className = 'baby-care-settings__profile-name';
        const remove = document.createElement('button'); remove.type = 'button'; remove.className = 'btn btn--secondary baby-care-settings__delete';
        remove.setAttribute('aria-label', `${label('removeChild')}: ${name.textContent}`); remove.title = `${label('removeChild')}: ${name.textContent}`;
        if (globalThis.window?.lucide?.createIcons) { const icon = document.createElement('i'); icon.setAttribute('data-lucide', 'trash-2'); icon.setAttribute('aria-hidden', 'true'); remove.append(icon); }
        else remove.textContent = '🗑';
        remove.addEventListener('click', async () => {
          if (!window.confirm(`${label('confirmRemoveProfile')} ${name.textContent}`)) return;
          remove.disabled = true;
          try { await mutate('DELETE', { childId: child.id }); await load(); }
          catch (error) { status.textContent = label(error.message); remove.disabled = false; }
        });
        row.append(name, remove); list.append(row);
      }
      globalThis.window?.lucide?.createIcons?.({ el: list });
      memberSelect.replaceChildren(...available.map(member => { const option = document.createElement('option'); option.value = String(member.id); option.textContent = member.displayName; return option; }));
      memberLabel.hidden = !available.length; add.hidden = !available.length;
      status.textContent = available.length ? '' : label('noAvailableMembers');
    } catch (error) { list.replaceChildren(); memberLabel.hidden = true; add.hidden = true; status.textContent = label(error.message); }
  }
  async function mutate(method, body) {
    const csrf = await request('/csrf');
    if (csrf.userId !== actor) throw Error('sessionChanged');
    if (!csrf.admin || csrf.access !== 'write') throw Error('denied');
    await request('/children', { method, headers: { 'content-type': 'application/json', 'x-baby-care-csrf': csrf.token }, body: JSON.stringify(body) });
  }
  add.addEventListener('click', async () => {
    add.disabled = true;
    try { await mutate('POST', { yuvomiUserId: Number(memberSelect.value) }); await load(); }
    catch (error) { status.textContent = label(error.message); }
    finally { add.disabled = false; }
  });
  await load();
}
