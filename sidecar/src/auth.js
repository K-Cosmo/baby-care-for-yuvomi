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

export async function identity(header, yuvomiUrl, fetchImpl = fetch) {
  const cookie = sessionCookie(header);
  if (!cookie) return { status: 401 };
  try {
    const response = await fetchImpl(new URL('/api/v1/auth/me', yuvomiUrl), {
      headers: { cookie, accept: 'application/json' },
      redirect: 'manual',
      signal: AbortSignal.timeout(5000),
    });
    if (response.status === 401 || response.status === 403) return { status: response.status };
    if (!response.ok) return { status: 502 };
    const { user, permissions } = await response.json();
    if (!user || !Number.isSafeInteger(user.id) || user.id <= 0) return { status: 502 };
    if (user.access_scope !== 'family' || user.deactivated_at) return { status: 403 };
    const level = permissions?.modules?.[PERMISSION];
    if (level !== 'read' && level !== 'write') return { status: 403 };
    return { status: 200, userId: user.id, level, admin: permissions?.admin === true, cookie };
  } catch {
    return { status: 502 };
  }
}

export async function authorize(header, yuvomiUrl, fetchImpl = fetch) {
  return (await identity(header, yuvomiUrl, fetchImpl)).status;
}

async function people(cookie, yuvomiUrl, fetchImpl, path) {
  try {
    const response = await fetchImpl(new URL(path, yuvomiUrl), {
      headers: { cookie, accept: 'application/json' }, redirect: 'manual', signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) return null;
    const { data } = await response.json();
    if (!Array.isArray(data)) return null;
    const ids = new Set();
    for (const member of data) {
      if (!member || !Number.isSafeInteger(member.id) || member.id < 1 || typeof member.display_name !== 'string' || !member.display_name.trim() || ids.has(member.id)) return null;
      ids.add(member.id);
    }
    return data.map(({ id, display_name, avatar_color, avatar_data }) => ({ id, displayName: display_name, avatarColor: avatar_color, avatarData: avatar_data }));
  } catch { return null; }
}

export const familyMembers = (cookie, url, fetchImpl = fetch) => people(cookie, url, fetchImpl, '/api/v1/family/members');
export const historicalUsers = (cookie, url, fetchImpl = fetch) => people(cookie, url, fetchImpl, '/api/v1/auth/users');
