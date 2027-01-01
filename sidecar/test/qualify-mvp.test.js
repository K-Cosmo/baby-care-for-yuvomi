import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('../../deploy/qualify-mvp.sh', import.meta.url));
test('browser preflight rejects a missing lock and install before invoking Podman', () => {
  const dir = mkdtempSync(join(process.cwd(), '.mvp-preflight-'));
  try {
    const bin = join(dir, 'bin'); mkdirSync(bin);
    for (const name of ['git', 'node', 'podman', 'caddy', 'curl', 'ss', 'awk', 'grep', 'cp', 'chmod', 'mktemp', 'mkdir', 'find', 'cat', 'rm', 'rmdir', 'sleep', 'mkfifo']) {
      const content = name === 'git' ? '#!/bin/bash\nprintf "%s\\n" "$MVP_TEST_ROOT"\n' : name === 'podman' ? '#!/bin/bash\nprintf invoked > "$MVP_TEST_ROOT/podman-invoked"\nexit 1\n' : '#!/bin/bash\nexit 0\n';
      writeFileSync(join(bin, name), content, { mode: 0o700 });
    }
    for (const mode of ['--browser-tests', '--browser-failures', '--browser-login', '--browser-child', '--browser-navigation', '--visual-acceptance']) {
      const result = spawnSync('/bin/bash', [script, mode], { cwd: dir, env: { ...process.env, PATH: bin, MVP_TEST_ROOT: dir }, encoding: 'utf8' });
      assert.equal(result.status, 1, result.stderr);
      assert.match(result.stderr, /lockfile and local installation are required/);
      assert.equal(existsSync(join(dir, 'podman-invoked')), false);
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('Yuvomi restart uses only the saved container and acknowledges only after readiness', () => {
  const source = readFileSync(script, 'utf8');
  const match = source.match(/^restart_yuvomi\(\) \{[\s\S]*?^\}\s*$/m);
  assert.ok(match, 'restart function exists');
  const dir = mkdtempSync(join(process.cwd(), '.mvp-restart-'));
  try {
    const token = 'a'.repeat(32), cid = 'b'.repeat(64);
    const run = (requested, options = {}) => spawnSync('/bin/bash', ['-c', `
set -e
dir=$1; cid=$2
${match[0]}
podman() { printf '%s\\n' "$*" >> "$dir/calls"; return "$PODMAN_STATUS"; }
wait_http() { printf 'wait %s\\n' "$1" >> "$dir/calls"; return "$READY_STATUS"; }
restart_yuvomi "$3"
`, '--', dir, cid, requested], { env: { ...process.env, PODMAN_STATUS: '0', READY_STATUS: '0', ...options }, encoding: 'utf8' });
    let result = run('invalid');
    assert.notEqual(result.status, 0);
    assert.equal(existsSync(join(dir, 'calls')), false);
    result = run(token, { PODMAN_STATUS: '1' });
    assert.notEqual(result.status, 0);
    assert.equal(existsSync(join(dir, 'yuvomi-ready')), false);
    result = run(token, { READY_STATUS: '1' });
    assert.notEqual(result.status, 0);
    assert.equal(existsSync(join(dir, 'yuvomi-ready')), false);
    result = run(token);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(readFileSync(join(dir, 'yuvomi-ready'), 'utf8').trim(), token);
    const calls = readFileSync(join(dir, 'calls'), 'utf8');
    assert.match(calls, new RegExp(`restart --time 10 ${cid}`));
    assert.match(calls, /wait http:\/\/127\.0\.0\.1:13000\/readyz/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('failed Chromium preflight stops before Podman or test resources', () => {
  const dir = mkdtempSync(join(process.cwd(), '.mvp-preflight-'));
  try {
    const bin = join(dir, 'bin'); mkdirSync(bin);
    mkdirSync(join(dir, 'browser-tests', 'node_modules', '@playwright', 'test'), { recursive: true });
    writeFileSync(join(dir, 'browser-tests', 'node_modules', '@playwright', 'test', 'cli.js'), '');
    writeFileSync(join(dir, 'browser-tests', 'package-lock.json'), '{}');
    for (const name of ['git', 'node', 'podman', 'caddy', 'curl', 'ss', 'awk', 'grep', 'cp', 'chmod', 'mktemp', 'mkdir', 'find', 'cat', 'rm', 'rmdir', 'sleep', 'mkfifo']) {
      let content = '#!/bin/bash\nexit 0\n';
      if (name === 'git') content = '#!/bin/bash\nprintf "%s\\n" "$MVP_TEST_ROOT"\n';
      if (name === 'node') content = '#!/bin/bash\nif [[ $1 == --version ]]; then printf "v24.24.0\\n"; else printf "libasound.so.2 missing\\n" >&2; exit 1; fi\n';
      if (name === 'podman') content = '#!/bin/bash\nprintf invoked > "$MVP_TEST_ROOT/podman-invoked"\nexit 1\n';
      writeFileSync(join(bin, name), content, { mode: 0o700 });
    }
    const result = spawnSync('/bin/bash', [script, '--browser-tests'], { cwd: dir, env: { ...process.env, PATH: bin, MVP_TEST_ROOT: dir }, encoding: 'utf8' });
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, /libasound\.so\.2 missing/);
    assert.match(result.stderr, /host test environment was not created/);
    assert.equal(existsSync(join(dir, 'podman-invoked')), false);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('documented host command preserves combined qualification output and failure status', () => {
  const guide = readFileSync(new URL('../../deploy/mvp-acceptance.md', import.meta.url), 'utf8');
  const block = [...guide.matchAll(/```sh\n([\s\S]*?)```/g)].map(match => match[1]).find(text => text.includes('stat-0001-evidence'));
  assert.ok(block, 'evidence command exists in the acceptance guide');
  const dir = mkdtempSync(join(process.cwd(), '.mvp-evidence-'));
  try {
    const bin = join(dir, 'bin'); mkdirSync(bin);
    writeFileSync(join(bin, 'bash'), `#!/bin/sh
printf 'Chromium preflight: PASS\nCandidate before: synthetic\n# tests 3\n# pass 3\nPlaywright: 2 passed\nCandidate after: synthetic\nCleanup: PASS\n'
printf 'synthetic diagnostic\n' >&2
exit "$STAT_FAKE_EXIT"
`, { mode: 0o700 });
    for (const status of [0, 7]) {
      const result = spawnSync('/bin/bash', ['-c', block], { cwd: dir, env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, STAT_FAKE_EXIT: String(status) }, encoding: 'utf8' });
      assert.equal(result.status, status, result.stderr);
      const match = result.stdout.match(/^Qualification log: (.+)$/m);
      assert.ok(match, result.stdout);
      const log = readFileSync(match[1], 'utf8');
      for (const expected of ['Chromium preflight: PASS', 'Candidate before: synthetic', '# tests 3', '# pass 3', 'Playwright: 2 passed', 'Candidate after: synthetic', 'Cleanup: PASS', 'synthetic diagnostic', `Qualification exit: ${status}`]) assert.ok(log.includes(expected), expected);
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
