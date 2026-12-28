import { request, expect } from '@playwright/test';
import { mkdir, writeFile, rm, lstat, realpath } from 'node:fs/promises';
import { dirname, basename } from 'node:path';

// The orchestrator supplies a new, empty instance on this fixed loopback origin.
export default async function globalSetup() {
  const control = process.env.BABY_CARE_CONTROL_FIFO || '';
  const dir = dirname(control);
  if (!/^\/tmp\/baby-care-qualification\.[A-Za-z0-9]{8}\/control$/.test(control) || basename(control) !== 'control' || await realpath(dir) !== dir) throw new Error('Run browser tests through deploy/qualify-mvp.sh --browser-tests');
  const root = await lstat(dir), fifo = await lstat(control);
  if (!root.isDirectory() || root.uid !== process.getuid() || (root.mode & 0o022) !== 0 || !fifo.isFIFO() || fifo.uid !== process.getuid()) throw new Error('Invalid isolated test control channel');
  const baseURL = 'http://127.0.0.1:13002';
  const api = await request.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL } });
  const password = 'Synthetic-MVP-only-729!';
  const stateDir = new URL('./.auth/', import.meta.url);
  try {
    const setup = await api.post('/api/v1/auth/setup', { data: { username: 'test-admin', display_name: 'Synthetic admin', password, language: 'en', timezone: 'Europe/Berlin' } });
    expect(setup.status()).toBe(201);
    const login = await api.post('/api/v1/auth/login', { data: { username: 'test-admin', password } });
    expect(login.status()).toBe(200);
    const { csrfToken } = await login.json();
    expect(csrfToken).toBeTruthy();
    const versionResponse = await api.get('/api/v1/version');
    expect(versionResponse.status()).toBe(200);
    const version = await versionResponse.json();
    expect(version.version ?? version.data?.version).toBe('2.102.0');
    const created = await api.post('/api/v1/auth/users', { headers: { 'x-csrf-token': csrfToken }, data: { username: 'test-member', display_name: 'Synthetic member', password, family_role: 'parent' } });
    expect(created.status()).toBe(201);
    const result = await created.json();
    const memberId = result.user?.id ?? result.data?.id ?? result.id;
    expect(Number.isSafeInteger(memberId)).toBe(true);
    await mkdir(stateDir, { recursive: true, mode: 0o700 });
    await writeFile(new URL('fixture.json', stateDir), JSON.stringify({ memberId }), { mode: 0o600 });
  } finally { await api.dispose(); }
  return async () => { await rm(stateDir, { recursive: true, force: true }); };
}
