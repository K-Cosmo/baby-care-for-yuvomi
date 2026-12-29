import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { identity } from './auth.js';
import { openStore } from './store.js';

const PREFIX = '/api/extensions/baby-care';
const CSRF_COOKIE = 'babycare.csrf';

export function createApp({ yuvomiUrl, fetchImpl = fetch, dataPath, allowedOrigin }) {
  const upstream = new URL(yuvomiUrl);
  if (!['http:', 'https:'].includes(upstream.protocol) || upstream.username ||
      upstream.password || upstream.pathname !== '/' || upstream.search || upstream.hash) {
    throw new Error('YUVOMI_INTERNAL_URL must be an HTTP(S) origin without credentials');
  }
  let origin;
  if (allowedOrigin) {
    const parsed = new URL(allowedOrigin);
    if (!['http:', 'https:'].includes(parsed.protocol) || parsed.origin !== allowedOrigin) throw new Error('ALLOWED_ORIGIN must be an HTTP(S) origin');
    origin = parsed.origin;
  }
  const store = dataPath ? openStore(dataPath) : null;
  const secret = randomBytes(32);
  const rates = new Map();
  function withinRate(peer) {
    const now = Date.now();
    let entry = rates.get(peer);
    if (!entry || now >= entry.expires) {
      if (rates.size >= 1024) {
        for (const [key, value] of rates) if (now >= value.expires) rates.delete(key);
        if (rates.size >= 1024 && !rates.has(peer)) return false;
      }
      entry = { count: 0, expires: now + 60000 };
      rates.set(peer, entry);
    }
    return ++entry.count <= 300;
  }
  const tokenFor = cookie => createHmac('sha256', secret).update(cookie).digest('hex');
  const cookies = header => (header ?? '').split(';').map(part => part.trim()).filter(part => part.startsWith(CSRF_COOKIE + '=')).map(part => part.slice(CSRF_COOKIE.length + 1));
  const send = (res, code, body) => {
    res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
    res.end(JSON.stringify(body));
  };
  const readJson = req => new Promise((resolve, reject) => {
    let size = 0, finished = false;
    const chunks = [];
    req.on('data', chunk => {
      if (finished) return;
      size += chunk.length;
      if (size > 16384) { finished = true; reject(Object.assign(new Error('too_large'), { code: 'too_large' })); return; }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (finished) return;
      try { resolve(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)))); }
      catch { reject(Object.assign(new Error('invalid_input'), { code: 'invalid_input' })); }
    });
    req.on('error', reject);
  });
  const server = createServer({ maxHeaderSize: 8192 }, async (req, res) => {
    let url;
    try {
      if (!req.url?.startsWith('/') || req.url.startsWith('//')) throw Error('invalid request target');
      url = new URL(req.url, 'http://localhost');
    } catch { return send(res, 400, { error: 'invalid_input' }); }
    const path = url.pathname;
    if (!path.startsWith(PREFIX + '/')) return send(res, 404, { error: 'not_found' });
    if (path === PREFIX + '/health') {
      if (req.method !== 'GET') { res.setHeader('Allow', 'GET'); return send(res, 405, { status: 'method_not_allowed' }); }
      return send(res, 200, { status: 'ok' });
    }
    if (!withinRate(req.socket?.remoteAddress ?? 'unknown')) return send(res, 429, { error: 'rate_limited' });
    const eventMatch = path.match(/^\/api\/extensions\/baby-care\/events\/([0-9a-f-]{36})$/);
    const known = [PREFIX + '/status', PREFIX + '/csrf', PREFIX + '/child', PREFIX + '/events', PREFIX + '/events/active', PREFIX + '/events/latest', PREFIX + '/statistics'].includes(path) || eventMatch;
    if (!known) return send(res, 404, { status: 'not_found' });
    if (path === PREFIX + '/status' && req.method !== 'GET') { res.setHeader('Allow', 'GET'); return send(res, 405, { status: 'method_not_allowed' }); }
    const actor = await identity(req.headers.cookie, upstream, fetchImpl);
    if (actor.status !== 200) return send(res, actor.status, { status: actor.status === 502 ? 'unavailable' : 'denied' });
    if (path === PREFIX + '/status' && req.method === 'GET') return send(res, 200, { status: 'ready' });
    if (!store || !origin) return send(res, 503, { error: 'unavailable' });
    if (path === PREFIX + '/csrf' && req.method === 'GET') {
      const token = tokenFor(actor.cookie);
      res.setHeader('Set-Cookie', `${CSRF_COOKIE}=${token}; Path=${PREFIX}; HttpOnly; SameSite=Strict${origin.startsWith('https:') ? '; Secure' : ''}`);
      return send(res, 200, { token, access: actor.level, admin: actor.admin, userId: actor.userId });
    }
    const mutation = ['POST', 'PATCH', 'DELETE'].includes(req.method);
    if (mutation) {
      if (actor.level !== 'write') return send(res, 403, { error: 'forbidden' });
      const values = cookies(req.headers.cookie);
      const token = req.headers['x-baby-care-csrf'];
      const expected = tokenFor(actor.cookie);
      if (req.headers.origin !== origin || values.length !== 1 || typeof token !== 'string' || !/^[0-9a-f]{64}$/.test(token) || values[0] !== token || !timingSafeEqual(Buffer.from(token), Buffer.from(expected))) return send(res, 403, { error: 'forbidden' });
      if (req.headers['content-type']?.split(';')[0].trim() !== 'application/json') return send(res, 400, { error: 'invalid_input' });
    }
    try {
      if (path === PREFIX + '/statistics' && req.method === 'GET') {
        if ([...url.searchParams.keys()].some(key => key !== 'boundary')) return send(res, 400, { error: 'invalid_input' });
        const boundaries = url.searchParams.getAll('boundary');
        if (boundaries.length < 2 || boundaries.length > 8) return send(res, 400, { error: 'invalid_input' });
        return send(res, 200, store.statistics(boundaries));
      }
      let body;
      if (mutation) {
        body = await readJson(req);
        if (!body || typeof body !== 'object' || Array.isArray(body)) return send(res, 400, { error: 'invalid_input' });
      }
      if (path === PREFIX + '/child') {
        if (req.method === 'GET') return send(res, 200, { child: store.child() });
        if (!actor.admin) return send(res, 403, { error: 'forbidden' });
        if (req.method === 'POST') return send(res, 201, { child: store.createChild() });
        if (req.method === 'DELETE') { if (!Number.isSafeInteger(body.childId) || body.childId < 1) return send(res, 400, { error: 'invalid_input' }); store.removeChild(body.childId); return send(res, 200, { status: 'deleted' }); }
      }
      if (path === PREFIX + '/events/active' && req.method === 'GET') {
        const child = store.child(); return send(res, 200, { events: child ? store.active(child.id) : [] });
      }
      if (path === PREFIX + '/events/latest' && req.method === 'GET') {
        const child = store.child(); return send(res, 200, { events: child ? store.latest(child.id) : [] });
      }
      if (path === PREFIX + '/events') {
        if (req.method === 'POST') return send(res, 201, { event: store.create(body, actor.userId) });
        if (req.method === 'GET') {
          const child = store.child();
          const cursor = url.searchParams.has('cursorAt') ? { startedAt: url.searchParams.get('cursorAt'), id: url.searchParams.get('cursorId') } : null;
          const events = child ? store.history(child.id, url.searchParams.get('from'), url.searchParams.get('to'), cursor) : [];
          const more = events.length > 100; if (more) events.pop();
          const last = events.at(-1);
          const sleepNeighbors = child ? store.sleepNeighbors(child.id, url.searchParams.get('from'), url.searchParams.get('to')) : [];
          return send(res, 200, { events, next: more ? { startedAt: last.startedAt, id: last.id } : null, sleepNeighbors });
        }
      }
      if (eventMatch && req.method === 'PATCH') return send(res, 200, { event: store.update(eventMatch[1], body.revision, body.event) });
      if (eventMatch && req.method === 'DELETE') { store.remove(eventMatch[1], body.revision); return send(res, 200, { status: 'deleted' }); }
      return send(res, 405, { error: 'method_not_allowed' });
    } catch (error) {
      const status = { invalid_input: 400, not_found: 404, conflict: 409, stale_revision: 409, active_timer: 409, overlap: 409, too_large: 413 }[error.code] ?? 500;
      return send(res, status, { error: status === 500 ? 'internal_error' : error.code });
    }
  });
  server.headersTimeout = 10000;
  server.requestTimeout = 15000;
  server.on('close', () => store?.close());
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const server = createApp({ yuvomiUrl: process.env.YUVOMI_INTERNAL_URL, dataPath: process.env.DATA_PATH, allowedOrigin: process.env.ALLOWED_ORIGIN });
  const port = Number(process.env.PORT || 8080);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid PORT');
  server.listen(port, process.env.HOST || '127.0.0.1');
}
