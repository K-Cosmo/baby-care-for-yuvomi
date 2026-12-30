// Test-only preload: deliberately unavailable to the regular sidecar entrypoint.
import { lstatSync, realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { mock } from 'node:test';

const path = process.env.DATA_PATH || '';
const dir = path.replace(/\/baby-care\.sqlite$/, '');
if (!/^\/tmp\/baby-care-qualification\.[A-Za-z0-9]{8}\/data\/baby-care\.sqlite$/.test(path) ||
    process.env.HOST !== '127.0.0.1' || process.env.PORT !== '13001' ||
    process.env.YUVOMI_INTERNAL_URL !== 'http://127.0.0.1:13000' ||
    process.env.ALLOWED_ORIGIN !== 'http://127.0.0.1:13002' ||
    process.argv[1] !== resolve('sidecar/src/server.js') || realpathSync(dir) !== dir) throw Error('Visual clock requires the isolated test sidecar');
const stat = lstatSync(dir);
if (!stat.isDirectory() || stat.uid !== process.getuid() || (stat.mode & 0o077) !== 0) throw Error('Invalid visual test data directory');
mock.timers.enable({ apis: ['Date'], now: Date.parse('2027-01-04T09:00:00.000Z') });
