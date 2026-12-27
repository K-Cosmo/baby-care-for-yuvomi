import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';
import { authorize } from './auth.js';

const PREFIX = '/api/extensions/baby-care';

export function createApp({ yuvomiUrl, fetchImpl = fetch }) {
  const upstream = new URL(yuvomiUrl);
  if (!['http:', 'https:'].includes(upstream.protocol) || upstream.username ||
      upstream.password || upstream.pathname !== '/' || upstream.search || upstream.hash) {
    throw new Error('YUVOMI_INTERNAL_URL must be an HTTP(S) origin without credentials');
  }

  return createServer(async (req, res) => {
    function send(code, status) {
      res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store',
        'x-content-type-options': 'nosniff' });
      res.end(JSON.stringify({ status }));
    }
    const path = req.url?.split('?')[0];
    if (path !== PREFIX + '/health' && path !== PREFIX + '/status') return send(404, 'not_found');
    if (req.method !== 'GET') {
      res.setHeader('Allow', 'GET');
      return send(405, 'method_not_allowed');
    }
    if (path === PREFIX + '/health') return send(200, 'ok');
    const code = await authorize(req.headers.cookie, upstream, fetchImpl);
    return send(code, code === 200 ? 'ready' : code === 502 ? 'unavailable' : 'denied');
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const server = createApp({ yuvomiUrl: process.env.YUVOMI_INTERNAL_URL });
  const port = Number(process.env.PORT || 8080);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid PORT');
  server.listen(port, process.env.HOST || '127.0.0.1');
}
