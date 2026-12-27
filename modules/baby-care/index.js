import { t } from '/i18n.js';

const label = (key) => t('extensions.baby-care.' + key);

export async function render(container, { signal } = {}) {
  const toolbar = document.createElement('div');
  toolbar.className = 'page-toolbar page-toolbar--narrow';
  const heading = document.createElement('h1');
  heading.className = 'page-toolbar__title';
  heading.textContent = label('title');
  toolbar.append(heading);
  const body = document.createElement('div');
  body.className = 'app-page__body';
  const status = document.createElement('p');
  status.setAttribute('role', 'status');
  const retry = document.createElement('button');
  retry.type = 'button';
  retry.textContent = label('retry');
  body.append(status, retry);
  container.replaceChildren(toolbar, body);

  async function check() {
    if (signal?.aborted) return;
    retry.disabled = true;
    status.textContent = label('loading');
    try {
      const response = await fetch('/api/extensions/baby-care/status', {
        credentials: 'same-origin', cache: 'no-store', signal,
      });
      const result = response.ok ? await response.json() : null;
      if (signal?.aborted) return;
      status.textContent = label(response.ok && result?.status === 'ready'
        ? 'ready' : [401, 403].includes(response.status) ? 'denied' : 'unavailable');
    } catch {
      if (!signal?.aborted) status.textContent = label('unavailable');
    } finally {
      if (!signal?.aborted) retry.disabled = false;
    }
  }

  retry.addEventListener('click', check, { signal });
  await check();
}
