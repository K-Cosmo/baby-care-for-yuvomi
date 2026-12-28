import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, mkdtempSync, mkdirSync, writeFileSync, rmSync, readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const script = fileURLToPath(new URL('../../deploy/prepare-playwright-review.sh', import.meta.url));
const packagePath = fileURLToPath(new URL('../../browser-tests/package.json', import.meta.url));
const lockPath = fileURLToPath(new URL('../../browser-tests/package-lock.json', import.meta.url));

test('review preparation rejects unpinned versions before touching package or lock', () => {
  const originalPackage = readFileSync(packagePath);
  const originalLock = existsSync(lockPath) ? readFileSync(lockPath) : null;
  for (const version of ['latest', '^1.2.3', '1.2.3-beta', '1.2', '../1.2.3']) {
    const result = spawnSync('/bin/bash', [script, '--version', version], { encoding: 'utf8' });
    assert.equal(result.status, 2, result.stderr);
    assert.match(result.stderr, /MAJOR\.MINOR\.PATCH/);
  }
  assert.deepEqual(readFileSync(packagePath), originalPackage);
  assert.deepEqual(existsSync(lockPath) ? readFileSync(lockPath) : null, originalLock);
});

test('discovery and script-disabled review do not adopt packages and reject altered archives', () => {
  const dir = mkdtempSync(join(process.cwd(), '.playwright-review-'));
  try {
    mkdirSync(join(dir, 'browser-tests'));
    const projectPackage = join(dir, 'browser-tests', 'package.json');
    const original = JSON.stringify({ name: 'synthetic', version: '0.0.0', private: true, devDependencies: {} });
    writeFileSync(projectPackage, original);
    const fakeNode = join(dir, 'node-wrapper');
    writeFileSync(fakeNode, `#!/bin/bash\nif [[ $1 == --version ]]; then printf 'v24.24.0\\n'; else exec '${process.execPath.replaceAll("'", "'\\''")}' "$@"; fi\n`, { mode: 0o700 });
    const fakeNpm = join(dir, 'fake-npm.cjs');
    writeFileSync(fakeNpm, `
const fs = require('node:fs');
const crypto = require('node:crypto');
const path = require('node:path');
const args = process.argv.slice(2), cmd = args[0];
fs.appendFileSync(process.env.MVP_FAKE_EVENTS, JSON.stringify(args) + '\\n');
const integrity = 'sha512-' + crypto.createHash('sha512').update('synthetic archive').digest('base64');
if (cmd === 'view' && args.includes('dist-tags.latest')) console.log(JSON.stringify('9.9.9'));
else if (cmd === 'view') console.log(JSON.stringify({name:'@playwright/test',version:'9.9.9',engines:{node:process.env.MVP_FAKE_INCOMPATIBLE ? '>=99' : '>=18'},dist:{integrity},time:{'9.9.9':'2020-01-01T00:00:00Z'}}));
else if (cmd === 'install') {
  if (!args.includes('--package-lock-only') || !args.includes('--ignore-scripts') || !args.includes('--engine-strict')) process.exit(2);
  const dir=args[args.indexOf('--prefix')+1], pkg=JSON.parse(fs.readFileSync(path.join(dir,'package.json')));
  fs.writeFileSync(path.join(dir,'package-lock.json'), JSON.stringify({packages:{'':pkg,'node_modules/@playwright/test':{version:'9.9.9',resolved:'https://registry.npmjs.org/@playwright/test/-/test-9.9.9.tgz',integrity}}}));
} else if (cmd === 'pack') {
  if (!args.includes('--ignore-scripts')) process.exit(2);
  const dir=args[args.indexOf('--pack-destination')+1], filename='test-9.9.9.tgz';
  fs.writeFileSync(path.join(dir,filename), process.env.MVP_FAKE_TAMPER ? 'altered archive' : 'synthetic archive');
  console.log(JSON.stringify([{filename,integrity}]));
} else if (cmd === 'audit') {
  if (!args.includes('--package-lock-only') || !args.includes('--ignore-scripts')) process.exit(2);
  if (process.env.MVP_FAKE_AUDIT_ERROR) { console.log(JSON.stringify({error:{code:'EAUDIT'}})); process.exitCode=1; }
  else console.log(JSON.stringify({metadata:{vulnerabilities:{total:0}}}));
} else process.exit(2);
`);
    const localScript = join(dir, 'prepare.sh');
    const edited = readFileSync(script, 'utf8')
      .replace('cd "$(git rev-parse --show-toplevel)"', 'cd "$MVP_TEST_DIR"')
      .replace('TASK_NODE=/opt/nodejs/node-v24.24.0-linux-x64/bin/node', `TASK_NODE='${fakeNode.replaceAll("'", "'\\''")}'`)
      .replace('TASK_NPM=/opt/nodejs/node-v24.24.0-linux-x64/lib/node_modules/npm/bin/npm-cli.js', `TASK_NPM='${fakeNpm.replaceAll("'", "'\\''")}'`)
      .replace("const semver = require('/opt/nodejs/node-v24.24.0-linux-x64/lib/node_modules/npm/node_modules/semver');", "const semver = { satisfies: (version, range) => version === '24.24.0' && range === '>=18' };");
    writeFileSync(localScript, edited, { mode: 0o700 });
    const events = join(dir, 'commands.jsonl');
    const run = (args, extra = {}) => spawnSync('/bin/bash', [localScript, ...args], { cwd: dir, env: { ...process.env, MVP_TEST_DIR: dir, MVP_FAKE_EVENTS: events, ...extra }, encoding: 'utf8' });
    const discover = run(['--discover']);
    assert.equal(discover.status, 0, discover.stderr);
    assert.match(discover.stdout, /Registry latest stable tag: 9\.9\.9/);
    assert.equal(readFileSync(projectPackage, 'utf8'), original);
    assert.equal(readdirSync(join(dir, 'browser-tests', '.cache')).some(name => name.startsWith('review-')), false);
    const review = run(['--version', '9.9.9']);
    assert.equal(review.status, 0, review.stderr);
    const reviewDir = review.stdout.trim();
    assert.equal(JSON.parse(readFileSync(join(reviewDir, 'package.json'))).devDependencies['@playwright/test'], '9.9.9');
    assert.equal(readFileSync(join(reviewDir, 'advisories-status.txt'), 'utf8').trim(), 'available');
    assert.equal(existsSync(join(reviewDir, 'node_modules')), false);
    assert.equal(readFileSync(projectPackage, 'utf8'), original);
    assert.equal(existsSync(join(dir, 'browser-tests', 'package-lock.json')), false);
    const inconclusive = run(['--version', '9.9.9'], { MVP_FAKE_AUDIT_ERROR: '1' });
    assert.equal(inconclusive.status, 0, inconclusive.stderr);
    assert.equal(readFileSync(join(inconclusive.stdout.trim(), 'advisories-status.txt'), 'utf8').trim(), 'inconclusive');
    const incompatible = run(['--version', '9.9.9'], { MVP_FAKE_INCOMPATIBLE: '1' });
    assert.notEqual(incompatible.status, 0);
    assert.match(incompatible.stderr, /compatibility is missing or not satisfied/);
    const tampered = run(['--version', '9.9.9'], { MVP_FAKE_TAMPER: '1' });
    assert.notEqual(tampered.status, 0);
    assert.match(tampered.stderr, /integrity mismatch/);
    assert.equal(readFileSync(projectPackage, 'utf8'), original);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
