const SESSION_NAMES = ['yuvomi.sid', 'oikos.sid'];
const PERMISSION = 'ext:baby-care';

export function sessionCookie(header = '') {
  const cookies = new Map();
  for (const part of header.split(';')) {
    const separator = part.indexOf('=');
    if (separator < 1) continue;
    const name = part.slice(0, separator).trim();
    if (!cookies.has(name)) cookies.set(name, part.slice(separator + 1).trim());
  }
  // Reject mixed display and human credentials rather than infer identity.
  if (cookies.has('yuvomi.display')) return null;
  for (const name of SESSION_NAMES) {
    if (cookies.get(name)) return name + '=' + cookies.get(name);
  }
  return null;
}

export async function authorize(header, yuvomiUrl, fetchImpl = fetch) {
  const cookie = sessionCookie(header);
  if (!cookie) return 401;
  try {
    const response = await fetchImpl(new URL('/api/v1/auth/me', yuvomiUrl), {
      headers: { cookie, accept: 'application/json' },
      redirect: 'manual',
      signal: AbortSignal.timeout(5000),
    });
    if (response.status === 401 || response.status === 403) return response.status;
    if (!response.ok) return 502;
    const { user, permissions } = await response.json();
    if (!user || !Number.isSafeInteger(user.id) || user.id <= 0) return 502;
    if (user.access_scope !== 'family' || user.deactivated_at) return 403;
    const level = permissions?.modules?.[PERMISSION];
    return level === 'read' || level === 'write' ? 200 : 403;
  } catch {
    return 502;
  }
}
