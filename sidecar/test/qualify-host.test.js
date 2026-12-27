import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import * as pathModule from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { runInNewContext } from 'node:vm';

const source = readFileSync(new URL('../../deploy/qualify-host.sh', import.meta.url), 'utf8');
const bash = (script) => spawnSync('bash', ['-c', script], { encoding: 'utf8' });
const shellFunction = (name) => {
  const match = source.match(new RegExp(`^${name}\\(\\) \\{[\\s\\S]*?^\\}\\s*$`, 'm'));
  assert.ok(match, `${name} is present`);
  return match[0];
};

test('host resource names normalize mixed case without changing the temp directory', () => {
  const match = source.match(/^run_id=.*\n[\s\S]*?^image_tag=.*$/m);
  assert.ok(match);
  const result = bash(`evidence_dir=/tmp/baby-care-qualification.7DQM44Sh\n${match[0]}\nprintf '%s\\n' "$evidence_dir" "$network" "$api_name" "$browser_name" "$sidecar_name" "$image_tag"`);
  assert.equal(result.status, 0);
  assert.deepEqual(result.stdout.trim().split('\n'), [
    '/tmp/baby-care-qualification.7DQM44Sh', 'bcq-net-7dqm44sh', 'bcq-api-7dqm44sh',
    'bcq-web-7dqm44sh', 'bcq-sidecar-7dqm44sh', 'localhost/bcq-sidecar-7dqm44sh:dev',
  ]);
});

test('image preflight accepts only a definite absence', () => {
  const fn = shellFunction('require_absent_image');
  for (const [status, expected] of [[0, 1], [1, 0], [125, 1]]) {
    const result = bash(`${fn}\npodman() { return ${status}; }\nrequire_absent_image example`);
    assert.equal(result.status, expected, `podman exit ${status}`);
  }
});

test('failed-build cleanup removes only an existing attempted image and reports errors', () => {
  const fn = shellFunction('cleanup_image');
  for (const [exists, remove, expected, output] of [
    [0, 0, 0, 'removed'], [1, 0, 0, ''], [125, 0, 1, ''], [0, 125, 125, 'removed'],
  ]) {
    const result = bash(`${fn}\npodman() { if [[ $2 == exists ]]; then return ${exists}; fi; printf removed; return ${remove}; }\ncleanup_image localhost/bcq-sidecar-7dqm44sh:dev`);
    assert.equal(result.status, expected, `exists ${exists}, remove ${remove}`);
    assert.equal(result.stdout, output);
  }
});

test('a failed build runs cleanup for the attempted unique image', () => {
  const fn = shellFunction('cleanup_image');
  const build = source.match(/^image_attempted=1\npodman build .*$/m);
  const cleanup = source.match(/^  if \[\[ \$image_attempted == 1 \]\]; then .*cleanup_image .*$/m);
  assert.ok(build);
  assert.ok(cleanup);
  const result = bash(`set -e\nexec 3>&1\n${fn}\nimage_attempted=0\nimage_tag=localhost/bcq-sidecar-7dqm44sh:dev\n` +
    `podman() { printf '%s\\n' "$*" >&3; [[ $1 != build ]]; }\n` +
    `finish() { clean_ok=1;\n${cleanup[0]}\n}\ntrap finish EXIT\n${build[0]}`);
  assert.notEqual(result.status, 0);
  assert.match(result.stdout, /image exists localhost\/bcq-sidecar-7dqm44sh:dev/);
  assert.match(result.stdout, /image rm localhost\/bcq-sidecar-7dqm44sh:dev/);
});

test('container cleanup refuses unknown IDs and accepts an already removed container', () => {
  const fn = shellFunction('cleanup_container');
  const id = 'a'.repeat(64);
  for (const [cid, status, expected, removed] of [
    ['', 0, 1, ''], ['invalid', 0, 1, ''], [id, 1, 0, ''],
    [id, 125, 1, ''], [id, 0, 0, 'removed'],
  ]) {
    const result = bash(`${fn}\npodman() { if [[ $1 == container ]]; then return ${status}; fi; printf removed >&3; }\nexec 3>&1\ncleanup_container '${cid}'`);
    assert.equal(result.status, expected);
    assert.equal(result.stdout, removed);
  }
});

test('network cleanup accepts absence but reports inspection and removal errors', () => {
  const fn = shellFunction('cleanup_network');
  for (const [exists, remove, success] of [[0, 0, true], [1, 0, true], [125, 0, false], [0, 125, false]]) {
    const result = bash(`${fn}\npodman() { if [[ $2 == exists ]]; then return ${exists}; fi; return ${remove}; }\ncleanup_network synthetic`);
    assert.equal(result.status === 0, success, `exists ${exists}, removal ${remove}`);
  }
});

test('caddy cleanup accepts normal termination and rejects signal or wait errors', () => {
  const fn = shellFunction('cleanup_caddy_process');
  for (const [signal, waited, expected] of [[0, 0, true], [0, 143, true], [0, 127, false], [1, 0, false]]) {
    const result = bash(`${fn}\nkill() { [[ $1 == -0 ]] && return 0; return ${signal}; }\nwait() { return ${waited}; }\ncleanup_caddy_process 123`);
    assert.equal(result.status === 0, expected, `kill ${signal}, wait ${waited}`);
  }
});

test('temporary file cleanup identifies failed operations and preserves failure', () => {
  const fn = shellFunction('cleanup_temporary_files');
  const script = `${fn}\nevidence_dir=$1\ncleanup_module_copy() { return 13; }\nrm() { if [[ "$*" == *Caddyfile* ]]; then return 13; fi; }\ncleanup_temporary_files; rc=$?\nprintf '%s|%s|%s' "$rc" "$cleanup_files" "$cleanup_file_failures"`;
  const dir = mkdtempSync(join(process.cwd(), '.bcq-files-'));
  try {
    mkdirSync(join(dir, 'modules'));
    const result = spawnSync('bash', ['-c', script, 'test', dir], { encoding: 'utf8' });
    assert.equal(result.status, 0);
    assert.equal(result.stdout, '1|FAIL|modules:13 Caddyfile:13');
    assert.match(result.stderr, /modules \(exit 13\)/);
    assert.match(result.stderr, /Caddyfile \(exit 13\)/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('rootless module cleanup is confined to the validated temporary module copy', () => {
  const tmp = mkdtempSync(join(process.cwd(), '.bcq-unshare-test-'));
  try {
    const repo = fileURLToPath(new URL('../../', import.meta.url));
    const helper = fileURLToPath(new URL('../../deploy/cleanup-module-copy.sh', import.meta.url));
    const bin = join(tmp, 'bin'); mkdirSync(bin);
    writeFileSync(join(bin, 'podman'), '#!/bin/sh\n[ "$1" = unshare ] || exit 1\nshift\nexec "$@"\n', { mode: 0o755 });
    const root = join(tmp, 'baby-care-qualification.Ab12Cd34');
    const outside = join(tmp, 'outside'); mkdirSync(outside); writeFileSync(join(outside, 'keep'), 'synthetic');
    const run = (dir, cwd = repo) => spawnSync('bash', [helper, dir], {
      cwd, encoding: 'utf8', env: { ...process.env, PATH: `${bin}:${process.env.PATH}` },
    });
    assert.notEqual(run(tmp).status, 0, 'unrelated directory rejected');
    mkdirSync(root); writeFileSync(join(root, 'evidence.json'), '{}');
    symlinkSync(outside, join(root, 'modules'));
    assert.notEqual(run(root).status, 0, 'module root symlink rejected');
    rmSync(join(root, 'modules'));
    for (const cwd of [repo, join(repo, 'sidecar')]) {
      mkdirSync(join(root, 'modules'));
      symlinkSync(outside, join(root, 'modules', 'link'));
      const result = run(root, cwd);
      assert.equal(result.status, 0, `validated module copy removed from ${cwd === repo ? 'repository root' : 'sidecar'}: ${result.stderr.replaceAll(tmp, '<fixture>')}`);
      assert.equal(existsSync(join(outside, 'keep')), true, 'descendant symlink not followed');
      assert.equal(existsSync(join(root, 'evidence.json')), true, 'evidence preserved');
    }
    assert.equal(run(root).status, 0, 'missing module copy is idempotent');
    const alias = join(tmp, 'baby-care-qualification.Zz12Yy34'); symlinkSync(root, alias);
    assert.notEqual(run(alias).status, 0, 'root symlink rejected');
    mkdirSync(join(root, 'modules'));
    writeFileSync(join(bin, 'podman'), '#!/bin/sh\nexit 125\n');
    assert.notEqual(run(root).status, 0, 'unshare failure is not hidden');
    assert.equal(existsSync(join(root, 'modules')), true);
    assert.equal(existsSync(join(root, 'evidence.json')), true);
  } finally { rmSync(tmp, { recursive: true, force: true }); }
});

test('rootless cleanup rejects a nested mount without deleting anything', () => {
  const helper = readFileSync(new URL('../../deploy/cleanup-module-copy.sh', import.meta.url), 'utf8');
  const code = helper.match(/<<'NODE'\n([\s\S]*?)\nNODE/);
  assert.ok(code);
  const root = '/tmp/baby-care-qualification.Ab12Cd34';
  let removed = false;
  const fakeFs = {
    lstatSync: () => ({ isDirectory: () => true, isSymbolicLink: () => false, uid: 0, mode: 0o755 }),
    realpathSync: value => value,
    readFileSync: () => `1 0 0:1 / ${root}/modules/nested rw - tmpfs tmpfs rw\n`,
    rmSync: () => { removed = true; },
  };
  const processStub = { argv: ['node', '-', root], getuid: () => 0, exitCode: 0 };
  runInNewContext(code[1], { require: name => name === 'node:fs' ? fakeFs : pathModule, process: processStub, console: { error() {} } });
  assert.equal(processStub.exitCode, 1);
  assert.equal(removed, false);
});

test('temporary file cleanup removes a synthetic fixture and accepts absent files', () => {
  const fn = shellFunction('cleanup_temporary_files');
  const dir = mkdtempSync(join(process.cwd(), '.bcq-files-'));
  try {
    mkdirSync(join(dir, 'modules', 'baby-care'), { recursive: true });
    writeFileSync(join(dir, 'modules', 'baby-care', 'fixture.txt'), 'synthetic');
    writeFileSync(join(dir, 'Caddyfile'), 'synthetic');
    const result = spawnSync('bash', ['-c', `${fn}\nevidence_dir=$1\ncleanup_module_copy() { rm -rf -- "$evidence_dir/modules"; }\ncleanup_temporary_files && cleanup_temporary_files`, 'test', dir], { encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(existsSync(join(dir, 'modules')), false);
    assert.equal(existsSync(join(dir, 'Caddyfile')), false);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('qualification cleanup calls the scoped rootless helper and keeps evidence', () => {
  const tmp = mkdtempSync(join(process.cwd(), '.bcq-integration-'));
  try {
    const bin = join(tmp, 'bin'); mkdirSync(bin);
    writeFileSync(join(bin, 'podman'), '#!/bin/sh\n[ "$1" = unshare ] || exit 1\nshift\nexec "$@"\n', { mode: 0o755 });
    const dir = join(tmp, 'baby-care-qualification.Ab12Cd34');
    mkdirSync(join(dir, 'modules', 'baby-care'), { recursive: true });
    writeFileSync(join(dir, 'modules', 'baby-care', 'fixture.txt'), 'synthetic');
    writeFileSync(join(dir, 'evidence.json'), '{}');
    const repo = fileURLToPath(new URL('../../', import.meta.url)).replace(/\/$/, '');
    const script = `${shellFunction('cleanup_module_copy')}\n${shellFunction('cleanup_temporary_files')}\nroot=$1 evidence_dir=$2 module_cleanup_safe=1\ncleanup_temporary_files`;
    const result = spawnSync('bash', ['-c', script, 'test', repo, dir], {
      encoding: 'utf8', env: { ...process.env, PATH: `${bin}:${process.env.PATH}` },
    });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(existsSync(join(dir, 'modules')), false);
    assert.equal(existsSync(join(dir, 'evidence.json')), true);
  } finally { rmSync(tmp, { recursive: true, force: true }); }
});

test('module copy is retained when a Yuvomi container could still be running', () => {
  const fn = shellFunction('cleanup_temporary_files');
  const dir = mkdtempSync(join(process.cwd(), '.bcq-live-'));
  try {
    mkdirSync(join(dir, 'modules'));
    const script = `${fn}\nevidence_dir=$1 module_cleanup_safe=0\ncleanup_module_copy() { printf 'unexpected cleanup' >&3; }\nexec 3>&1\ncleanup_temporary_files`;
    const result = spawnSync('bash', ['-c', script, 'test', dir], { encoding: 'utf8' });
    assert.notEqual(result.status, 0);
    assert.doesNotMatch(result.stdout, /unexpected cleanup/);
    assert.equal(existsSync(join(dir, 'modules')), true);
    assert.match(result.stderr, /modules/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('transient health failures retry and permanent failures remain failures', () => {
  const fn = shellFunction('wait_health');
  const run = (transient) => bash(`${fn}\npodman() { printf true; }\nsleep() { :; }\ncurl() { ((++calls > ${transient})); }\ncalls=0\nwait_health http://example.test synthetic`);
  assert.equal(run(2).status, 0);
  const failed = run(60);
  assert.notEqual(failed.status, 0);
  assert.match(failed.stderr, /did not become ready/);
});

test('runtime health must execute and become healthy', () => {
  const fn = shellFunction('wait_runtime_health');
  const run = (failures, state) => bash(`${fn}\nsleep() { :; }\npodman() { if [[ $1 == healthcheck ]]; then ((++calls > ${failures})); elif [[ "$*" == *Health.Status* ]]; then printf ${state}; else printf true; fi; }\ncalls=0\nwait_runtime_health synthetic`);
  assert.equal(run(2, 'healthy').status, 0);
  assert.notEqual(run(10, 'healthy').status, 0);
  assert.notEqual(run(0, 'unhealthy').status, 0);
});

test('missing container identity reports failed cleanup without removing by name', () => {
  const dir = mkdtempSync(join(process.cwd(), '.bcq-missing-'));
  try {
    const script = `${shellFunction('read_cid')}\n${shellFunction('cleanup_container')}\n${shellFunction('cleanup_temporary_files')}\n${shellFunction('finish')}
evidence_dir=$1 evidence=$1/evidence.json stage=container
api_cid='' browser_cid='' sidecar_cid='' api_attempted=1 browser_attempted=0 sidecar_attempted=0
network_created=0 image_attempted=0 caddy_pid='' before='' after='' commit='' node_version='' podman_version=''
network=synthetic image_tag=synthetic preflight=PASS tests=PASS api=INCONCLUSIVE container=INCONCLUSIVE http=INCONCLUSIVE candidate=INCONCLUSIVE cleanup=INCONCLUSIVE
podman() { printf 'unexpected podman call' >&3; return 1; }
exec 3>&1
trap finish EXIT`;
    const result = spawnSync('bash', ['-c', script, 'simulation', dir], { encoding: 'utf8' });
    assert.notEqual(result.status, 0);
    assert.doesNotMatch(result.stdout, /unexpected podman call/);
    assert.equal(JSON.parse(readFileSync(join(dir, 'evidence.json'), 'utf8')).results.cleanup, 'FAIL');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('cleanup reports individual caddy, container and temporary-file failures', () => {
  for (const component of ['caddy', 'api', 'files']) {
    const dir = mkdtempSync(join(process.cwd(), '.bcq-cleanup-'));
    try {
      const script = `${shellFunction('read_cid')}\n${shellFunction('cleanup_container')}\n${shellFunction('cleanup_caddy_process')}\n${shellFunction('cleanup_temporary_files')}\n${shellFunction('finish')}
evidence_dir=$1 evidence=$1/evidence.json stage=manual
api_cid=${'a'.repeat(64)} browser_cid='' sidecar_cid='' api_attempted=1 browser_attempted=0 sidecar_attempted=0
network_created=0 image_attempted=0 caddy_pid=123 before='' after='' commit='' node_version='' podman_version=''
network=synthetic image_tag=synthetic preflight=PASS tests=PASS api=PASS container=PASS http=PASS candidate=INCONCLUSIVE cleanup=INCONCLUSIVE
kill() { [[ $1 == -0 ]] && return 0; [[ '${component}' != caddy ]]; }
wait() { return 0; }
podman() { [[ $1 == container ]] && return 0; [[ '${component}' != api ]]; }
rm() { [[ '${component}' != files ]]; }
trap finish EXIT`;
      const result = spawnSync('bash', ['-c', script, 'simulation', dir], { encoding: 'utf8' });
      assert.notEqual(result.status, 0, component);
      const evidence = JSON.parse(readFileSync(join(dir, 'evidence.json'), 'utf8'));
      assert.equal(evidence.results.cleanup, 'FAIL', component);
      assert.equal(evidence.cleanup_details[component], 'FAIL', component);
      if (component === 'files') {
        assert.deepEqual(evidence.cleanup_details.failed_file_operations.map(x => x.operation),
          ['Caddyfile', 'api.cid', 'web.cid', 'sidecar.cid', 'headers', 'body', 'caddy.log']);
        assert.ok(evidence.cleanup_details.failed_file_operations.every(x => x.exit_code === 1));
      }
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }
});

test('API to browser transition and cleanup succeed when Podman removes cidfiles', () => {
  const block = source.match(/^api_attempted=1\n[\s\S]*$/m);
  assert.ok(block);
  const functions = ['read_cid', 'cleanup_container', 'cleanup_image', 'cleanup_network', 'cleanup_caddy_process', 'cleanup_temporary_files', 'wait_health', 'wait_runtime_health', 'run_yuvomi', 'finish'].map(shellFunction).join('\n');
  const simulation = `set -Eeuo pipefail
exec 3>&1
${functions}
evidence_dir=$1
evidence="$evidence_dir/evidence.json"
network=bcq-test image_tag=localhost/bcq-test:dev api_name=bcq-api browser_name=bcq-web sidecar_name=bcq-sidecar yuvomi_id=synthetic
api_cid='' browser_cid='' sidecar_cid='' api_attempted=0 browser_attempted=0 sidecar_attempted=0
network_created=1 image_attempted=1 caddy_pid='' before=hash after='' commit=synthetic node_version=v24.24.0 podman_version=synthetic mode=$2
preflight=PASS tests=PASS api=INCONCLUSIVE container=INCONCLUSIVE http=INCONCLUSIVE candidate=INCONCLUSIVE cleanup=INCONCLUSIVE stage=container
candidate_hash() { printf hash; }
sleep() { :; }
node() { if [[ "$1" == sidecar/tools/smoke-yuvomi.js ]]; then return 0; fi; command node "$@"; }
caddy() { exec /bin/sleep 30; }
curl() {
  if [[ "$*" == *'-w '* ]]; then
    local method=GET header='' body=''
    while (($#)); do case "$1" in -X) method=$2; shift 2 ;; -D) header=$2; shift 2 ;; -o) body=$2; shift 2 ;; *) shift ;; esac; done
    printf 'Content-Type: application/json\\nCache-Control: no-store\\nX-Content-Type-Options: nosniff\\nAllow: GET\\n' > "$header"
    if [[ $method == POST ]]; then printf '{"status":"method_not_allowed"}' > "$body"; printf 405
    elif [[ "$body" == *body && ! -e "$evidence_dir/http-first" ]]; then touch "$evidence_dir/http-first"; printf '{"status":"ok"}' > "$body"; printf 200
    else printf '{"status":"denied"}' > "$body"; printf 401; fi
  fi
}
podman() {
  local cmd=$1; shift
  case "$cmd" in
    run) local cidfile='' name='' args="$*"; while (($#)); do case "$1" in --cidfile) cidfile=$2; shift 2 ;; --name) name=$2; shift 2 ;; *) shift ;; esac; done
      if [[ "$name" == bcq-sidecar && "$args" != *--health-cmd* ]]; then return 1; fi
      case "$name" in bcq-api) printf '%064d' 1 > "$cidfile" ;; bcq-web) printf '%064d' 2 > "$cidfile" ;; *) printf '%064d' 3 > "$cidfile" ;; esac ;;
    container) [[ ! -e "$evidence_dir/removed-$2" ]] ;;
    rm) local cid="\${!#}"; touch "$evidence_dir/removed-$cid"; if [[ "$cid" == *1 ]]; then rm -f "$evidence_dir/api.cid"; fi; printf 'removed %s\\n' "$cid" >&3 ;;
    inspect) if [[ "$*" == *Health.Status* ]]; then printf healthy; elif [[ "$*" == *ReadonlyRootfs* ]]; then printf true; else printf true; fi ;;
    exec) [[ "$*" != *'id -u'* ]] || printf 1000 ;;
    healthcheck) touch "$evidence_dir/runtime-health-ran" ;;
    network) return 0 ;;
    image) [[ $1 != exists ]] ;;
    *) return 1 ;;
  esac
}
trap finish EXIT
${block[0]}
`;
  // The fake service and Podman are shell functions: no container or socket is used.
  for (const mode of ['interactive', 'automated']) {
    const dir = mkdtempSync(join(process.cwd(), '.bcq-simulation-'));
    try {
      const result = spawnSync('bash', ['-c', simulation, 'simulation', dir, mode], { input: mode === 'interactive' ? '\n' : '', encoding: 'utf8', timeout: 10000 });
      assert.equal(result.status, 0, result.stderr + result.stdout);
      const evidence = JSON.parse(readFileSync(join(dir, 'evidence.json'), 'utf8'));
      assert.equal(evidence.results.target_api, 'PASS');
      assert.equal(evidence.results.container_hardening, 'PASS');
      assert.equal(evidence.results.proxy_http, 'PASS');
      assert.equal(evidence.results.cleanup, 'PASS');
      assert.equal(evidence.results.manual_browser_and_display, 'INCONCLUSIVE');
      assert.ok(readFileSync(join(dir, 'runtime-health-ran')));
      assert.equal((result.stdout.match(/removed /g) || []).length, 3);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }
});
