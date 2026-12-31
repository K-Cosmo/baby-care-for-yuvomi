import { lstatSync, realpathSync } from 'node:fs';
import { mock } from 'node:test';
import { openStore } from '../sidecar/src/store.js';
import { visualEvents, referenceInstant } from './fixtures/visual-data.js';

const dir = process.argv[2] || '';
if (!/^\/tmp\/baby-care-qualification\.[A-Za-z0-9]{8}\/data$/.test(dir) || realpathSync(dir) !== dir) throw Error('Invalid isolated test directory');
const info = lstatSync(dir);
if (!info.isDirectory() || info.uid !== process.getuid() || (info.mode & 0o077) !== 0) throw Error('Invalid isolated test data ownership');
mock.timers.enable({ apis: ['Date'], now: Date.parse(referenceInstant) });
const store = openStore(`${dir}/baby-care.sqlite`, { now: () => Date.parse(referenceInstant) });
try {
  const child = store.createChild(1);
  if (!child) throw Error('Missing synthetic child');
  const events = visualEvents(child.id);
  for (const event of events) store.create(event, 1);
  console.log(`Visual fixture: ${events.length} deterministic synthetic events; ${referenceInstant}`);
} finally { store.close(); mock.timers.reset(); }
