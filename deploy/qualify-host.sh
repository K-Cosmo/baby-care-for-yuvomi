#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
export LC_ALL=C

# This script only runs against disposable resources on an authorized host.
root=$(git rev-parse --show-toplevel)
cd "$root"
evidence_dir=$(mktemp -d "${TMPDIR:-/tmp}/baby-care-qualification.XXXXXXXX")
readonly evidence_dir
evidence="$evidence_dir/evidence.json"
run_id=${evidence_dir##*.}
run_id=${run_id,,}
network="bcq-net-$run_id"
api_name="bcq-api-$run_id"
browser_name="bcq-web-$run_id"
sidecar_name="bcq-sidecar-$run_id"
image_tag="localhost/bcq-sidecar-$run_id:dev"
yuvomi_id=c7f876711a28dddb28525d4d9637419e39684c899797d75d3972d6cd75200b2d
yuvomi_digest=sha256:698c78a16162292212ee91895c246451cb3cb4241917a69aefe28092817d94d3
base_id=9564952982df837e05d23c77e319715650fafc77b1abce39a504b920fda46a44
base_ref='node:24-slim@sha256:c86ecead9e55a5210ac1727de38a4ca840bf03dcaf34dc9749addbf383b1920c'
stage=preflight
preflight=INCONCLUSIVE tests=INCONCLUSIVE api=INCONCLUSIVE container=INCONCLUSIVE http=INCONCLUSIVE
candidate=INCONCLUSIVE cleanup=INCONCLUSIVE
before='' after='' commit='' node_version='' podman_version=''
api_cid='' browser_cid='' sidecar_cid=''
api_attempted=0 browser_attempted=0 sidecar_attempted=0
network_created=0 image_attempted=0 caddy_pid=''

require_absent_image() {
  local result
  if podman image exists "$1"; then
    return 1
  else
    result=$?
    [[ $result == 1 ]]
  fi
}

cleanup_image() {
  local result
  if podman image exists "$1"; then
    podman image rm "$1"
  else
    result=$?
    [[ $result == 1 ]]
  fi
}

cleanup_network() {
  local result
  if podman network exists "$1"; then
    podman network rm "$1"
  else
    result=$?
    [[ $result == 1 ]]
  fi
}

read_cid() {
  local cid
  [[ -s "$1" ]] || return 1
  cid=$(cat "$1")
  [[ "$cid" =~ ^[0-9a-f]{64}$ ]] || return 1
  printf '%s' "$cid"
}

cleanup_container() {
  local cid=$1 result
  [[ "$cid" =~ ^[0-9a-f]{64}$ ]] || return 1
  if podman container exists "$cid"; then
    podman rm -f -v "$cid" >/dev/null
  else
    result=$?
    [[ $result == 1 ]]
  fi
}

cleanup_caddy_process() {
  local pid=$1 result=0
  if kill -0 "$pid" 2>/dev/null; then
    kill "$pid" 2>/dev/null || return 1
  fi
  wait "$pid" 2>/dev/null || result=$?
  [[ $result == 0 || $result == 130 || $result == 143 ]]
}

cleanup_module_copy() {
  "$root/deploy/cleanup-module-copy.sh" "$evidence_dir"
}

cleanup_temporary_files() {
  local file result
  cleanup_files=PASS
  cleanup_file_failures=''
  if [[ -e "$evidence_dir/modules" || -L "$evidence_dir/modules" ]]; then
    if [[ ${module_cleanup_safe:-1} == 1 ]] && cleanup_module_copy 2>/dev/null; then :; else
      result=$?
      cleanup_files=FAIL
      cleanup_file_failures="modules:$result"
      printf 'Temporary cleanup failed: modules (exit %s)\n' "$result" >&2
    fi
  fi
  for file in Caddyfile api.cid web.cid sidecar.cid headers body caddy.log; do
    if rm -f -- "$evidence_dir/$file" 2>/dev/null; then :; else
      result=$?
      cleanup_files=FAIL
      cleanup_file_failures="${cleanup_file_failures:+$cleanup_file_failures }$file:$result"
      printf 'Temporary cleanup failed: %s (exit %s)\n' "$file" "$result" >&2
    fi
  done
  [[ $cleanup_files == PASS ]]
}

# Hash exact candidate contents as well as index, modes and HEAD. Never print paths.
candidate_hash() {
  node --input-type=commonjs - <<'NODE'
const {execFileSync} = require('node:child_process');
const {createHash} = require('node:crypto');
const fs = require('node:fs');
const h = createHash('sha256');
for (const args of [['rev-parse','HEAD'],['diff','--binary','HEAD'],['diff','--cached','--binary']]) {
  h.update(execFileSync('git', args));
}
const files = execFileSync('git', ['ls-files','-co','--exclude-standard','-z']).toString('utf8').split('\0').filter(Boolean).sort();
for (const path of [...new Set(files)]) {
  h.update(Buffer.from(path)); h.update('\0');
  try {
    const st = fs.lstatSync(path); h.update(String(st.mode)); h.update('\0');
    if (st.isSymbolicLink()) h.update(fs.readlinkSync(path));
    else if (st.isFile()) h.update(fs.readFileSync(path));
    else throw new Error('unsupported candidate entry');
  } catch (e) { if (e.code === 'ENOENT') h.update('deleted'); else throw e; }
  h.update('\0');
}
process.stdout.write(h.digest('hex'));
NODE
}

finish() {
  local rc=$?
  trap - EXIT INT TERM
  set +e
  if [[ $rc -ne 0 ]]; then
    case "$stage" in
      preflight) preflight=FAIL ;; tests) tests=FAIL ;; api) api=FAIL ;;
      container) container=FAIL ;; http) http=FAIL ;; candidate) candidate=FAIL ;;
    esac
  fi
  local clean_ok=1
  cleanup_caddy=INCONCLUSIVE cleanup_api=INCONCLUSIVE cleanup_browser=INCONCLUSIVE
  cleanup_sidecar=INCONCLUSIVE cleanup_network_result=INCONCLUSIVE cleanup_image_result=INCONCLUSIVE cleanup_files=PASS
  if [[ -n "$caddy_pid" ]]; then
    cleanup_caddy=PASS
    cleanup_caddy_process "$caddy_pid" || { cleanup_caddy=FAIL; clean_ok=0; }
  fi
  if [[ $api_attempted == 1 ]]; then
    cleanup_api=PASS
    [[ -n "$api_cid" ]] || api_cid=$(read_cid "$evidence_dir/api.cid") || cleanup_api=FAIL
    [[ -z "$api_cid" ]] || cleanup_container "$api_cid" >/dev/null 2>&1 || cleanup_api=FAIL
    [[ $cleanup_api == PASS ]] || clean_ok=0
  fi
  if [[ $browser_attempted == 1 ]]; then
    cleanup_browser=PASS
    [[ -n "$browser_cid" ]] || browser_cid=$(read_cid "$evidence_dir/web.cid") || cleanup_browser=FAIL
    [[ -z "$browser_cid" ]] || cleanup_container "$browser_cid" >/dev/null 2>&1 || cleanup_browser=FAIL
    [[ $cleanup_browser == PASS ]] || clean_ok=0
  fi
  if [[ $sidecar_attempted == 1 ]]; then
    cleanup_sidecar=PASS
    [[ -n "$sidecar_cid" ]] || sidecar_cid=$(read_cid "$evidence_dir/sidecar.cid") || cleanup_sidecar=FAIL
    [[ -z "$sidecar_cid" ]] || cleanup_container "$sidecar_cid" >/dev/null 2>&1 || cleanup_sidecar=FAIL
    [[ $cleanup_sidecar == PASS ]] || clean_ok=0
  fi
  if [[ $network_created == 1 ]]; then cleanup_network_result=PASS; cleanup_network "$network" >/dev/null 2>&1 || { cleanup_network_result=FAIL; clean_ok=0; }; fi
  if [[ $image_attempted == 1 ]]; then cleanup_image_result=PASS; cleanup_image "$image_tag" >/dev/null 2>&1 || { cleanup_image_result=FAIL; clean_ok=0; }; fi
  # Never remove the module copy if an owning Yuvomi container could still exist.
  module_cleanup_safe=1
  if [[ $cleanup_api == FAIL || $cleanup_browser == FAIL ]]; then module_cleanup_safe=0; fi
  cleanup_temporary_files || clean_ok=0
  [[ $clean_ok == 1 ]] && cleanup=PASS || cleanup=FAIL
  if [[ -n "$before" ]]; then
    after=$(candidate_hash 2>/dev/null) || after=''
    if [[ -n "$after" && "$before" == "$after" ]]; then candidate=PASS; else candidate=FAIL; rc=1; fi
  fi
  [[ $cleanup == FAIL ]] && rc=1
  # Values are restricted to generated identifiers, fixed statuses and hashes.
  export preflight tests api container http candidate cleanup before after commit node_version podman_version
  export network image_tag api_cid browser_cid sidecar_cid
  export cleanup_caddy cleanup_api cleanup_browser cleanup_sidecar cleanup_network_result cleanup_image_result cleanup_files cleanup_file_failures
  if command -v node >/dev/null 2>&1; then
    node --input-type=commonjs - "$evidence" <<'NODE'
const fs = require('node:fs');
const e = process.env;
const data = {
  schema: 1, target_version: '2.102.0',
  yuvomi_image_id: 'c7f876711a28dddb28525d4d9637419e39684c899797d75d3972d6cd75200b2d',
  yuvomi_digest: 'sha256:698c78a16162292212ee91895c246451cb3cb4241917a69aefe28092817d94d3',
  sidecar_base_id: '9564952982df837e05d23c77e319715650fafc77b1abce39a504b920fda46a44',
  sidecar_base_digest: 'sha256:c86ecead9e55a5210ac1727de38a4ca840bf03dcaf34dc9749addbf383b1920c',
  commit: e.commit || null, candidate_before: e.before || null, candidate_after: e.after || null,
  node: e.node_version || null, podman: e.podman_version || null,
  resources: { network: e.network, sidecar_image_tag: e.image_tag,
    api_container_id: e.api_cid || null, browser_container_id: e.browser_cid || null,
    sidecar_container_id: e.sidecar_cid || null },
  cleanup_details: { caddy: e.cleanup_caddy, api: e.cleanup_api, browser: e.cleanup_browser,
    sidecar: e.cleanup_sidecar, network: e.cleanup_network_result, image: e.cleanup_image_result, files: e.cleanup_files,
    failed_file_operations: e.cleanup_file_failures ? e.cleanup_file_failures.split(' ').map(item => {
      const [operation, code] = item.split(':'); return { operation, exit_code: Number(code) };
    }) : [] },
  results: { preflight: e.preflight, socket_tests: e.tests, target_api: e.api,
    container_hardening: e.container, proxy_http: e.http, candidate_identity: e.candidate,
    manual_browser_and_display: 'INCONCLUSIVE', runtime_egress: 'INCONCLUSIVE', cleanup: e.cleanup }
};
fs.writeFileSync(process.argv[2], JSON.stringify(data, null, 2) + '\n', {mode: 0o600});
NODE
  else
    printf '{"schema":1,"results":{"preflight":"FAIL","socket_tests":"INCONCLUSIVE","target_api":"INCONCLUSIVE","container_hardening":"INCONCLUSIVE","proxy_http":"INCONCLUSIVE","candidate_identity":"INCONCLUSIVE","manual_browser_and_display":"INCONCLUSIVE","runtime_egress":"INCONCLUSIVE","cleanup":"%s"}}\n' "$cleanup" > "$evidence"
  fi
  [[ -s "$evidence" ]] || { printf 'Evidence could not be written.\n' >&2; rc=1; }
  printf '\nEvidence: %s\n' "$evidence"
  [[ $rc -eq 0 ]] || printf 'Qualification stopped at %s; inspect sanitized evidence.\n' "$stage" >&2
  exit "$rc"
}
trap finish EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
printf 'Evidence directory: %s\n' "$evidence_dir"
printf 'Test resources: %s %s %s %s %s\n' "$network" "$api_name" "$browser_name" "$sidecar_name" "$image_tag"

mode=interactive
if [[ $# == 1 && $1 == --automated-only ]]; then mode=automated
elif [[ $# != 0 ]]; then printf 'Usage: bash deploy/qualify-host.sh [--automated-only]\n' >&2; exit 2
fi
[[ $mode == automated || -t 0 ]] || { printf 'An interactive terminal is required for browser handoff.\n' >&2; exit 1; }
case "$(cd "$evidence_dir" && pwd -P)/" in
  "$root/"*) printf 'TMPDIR must be outside the checkout.\n' >&2; exit 1 ;;
esac
for tool in git node podman caddy curl ss sha256sum awk grep find cp chmod sleep id; do command -v "$tool" >/dev/null || { printf 'Missing required tool: %s\n' "$tool" >&2; exit 1; }; done
node_version=$(node --version)
[[ "$node_version" == v24.24.0 ]]
[[ $(id -u) != 0 ]]
podman_version=$(podman --version)
[[ $(podman info --format '{{.Host.Security.Rootless}}') == true ]]
commit=$(git rev-parse HEAD)
before=$(candidate_hash)
# The copied module and build context must contain only inputs covered by the hash.
[[ -z $(git ls-files --others --ignored --exclude-standard -- modules sidecar) ]]
[[ -z $(find modules sidecar -type l -print -quit) ]]
# Port listeners on any local address would make the intended loopback ambiguous.
if ss -H -ltn | awk '{print $4}' | grep -Eq '(^|:)(13000|13001|13002)$'; then
  printf 'A required test port is already in use.\n' >&2; exit 1
fi
for name in "$api_name" "$browser_name" "$sidecar_name"; do
  if podman container exists "$name"; then printf 'Container name already exists.\n' >&2; exit 1; fi
done
if podman network exists "$network"; then printf 'Test network already exists.\n' >&2; exit 1; fi
require_absent_image "$image_tag" || { printf 'Test image exists or its status could not be determined.\n' >&2; exit 1; }
podman image inspect "$yuvomi_id" | node --input-type=commonjs -e '
let s=""; process.stdin.on("data",x=>s+=x).on("end",()=>{const i=JSON.parse(s)[0], labels=i.Labels||i.Config?.Labels||{}; const refs=[i.Digest,...(i.RepoDigests||[])].filter(Boolean).join(" "); if(i.Id?.replace(/^sha256:/, "")!==process.argv[1] || !refs.includes(process.argv[2]) || labels["org.opencontainers.image.version"]!=="2.102.0" || labels["org.opencontainers.image.revision"]!=="5330c3b5f1f74d881e2b35d9de2d0368ee11649c" || labels["org.opencontainers.image.source"]!=="https://github.com/ulsklyc/yuvomi") process.exit(1);});' "$yuvomi_id" "$yuvomi_digest"
podman image inspect "$base_ref" | node --input-type=commonjs -e 'let s=""; process.stdin.on("data",x=>s+=x).on("end",()=>{const i=JSON.parse(s)[0]; if(i.Id?.replace(/^sha256:/, "")!==process.argv[1]) process.exit(1);});' "$base_id"
preflight=PASS

stage=tests
node --test sidecar/test/*.test.js
tests=PASS
stage=container
cp -R modules "$evidence_dir/modules"
chmod 755 "$evidence_dir" "$evidence_dir/modules"
podman network create --internal "$network" >/dev/null
network_created=1
image_attempted=1
podman build --pull=never --network=none -t "$image_tag" -f sidecar/Containerfile sidecar >/dev/null

wait_health() {
  local url=$1 name=$2
  for ((i=0; i<60; i++)); do
    [[ $(podman inspect --format '{{.State.Running}}' "$name") == true ]] || { printf 'Container stopped during health wait: %s\n' "$name" >&2; return 1; }
    if curl --noproxy '*' -fsS --max-time 2 "$url" >/dev/null 2>&1; then return 0; fi
    sleep 2
  done
  printf 'Health endpoint did not become ready: %s\n' "$name" >&2
  return 1
}

wait_runtime_health() {
  local cid=$1
  for ((i=0; i<10; i++)); do
    [[ $(podman inspect --format '{{.State.Running}}' "$cid") == true ]] || { printf 'Sidecar stopped during runtime health wait.\n' >&2; return 1; }
    if podman healthcheck run "$cid" >/dev/null 2>&1 &&
       [[ $(podman inspect --format '{{.State.Health.Status}}' "$cid") == healthy ]]; then return 0; fi
    sleep 2
  done
  printf 'Sidecar runtime healthcheck did not become healthy.\n' >&2
  return 1
}
run_yuvomi() {
  local name=$1 cidfile=$2 origin=$3
  podman run -d --pull=never --name "$name" --cidfile "$cidfile" --network "$network" \
    -p 127.0.0.1:13000:3000 -e NODE_ENV=production -e SESSION_SECURE=false \
    -e "BASE_URL=$origin" -e MODULES_DIR=/app/modules -e ENABLE_API_DOCS=true \
    -e DB_PATH=/data/yuvomi.db -e BACKUP_DIR=/backups \
    -v "$evidence_dir/modules:/app/modules:Z" "$yuvomi_id" >/dev/null
}
api_attempted=1
run_yuvomi "$api_name" "$evidence_dir/api.cid" http://127.0.0.1:13000
api_cid=$(read_cid "$evidence_dir/api.cid")
wait_health http://127.0.0.1:13000/health "$api_name"
stage=api
YUVOMI_EXPECTED_VERSION=2.102.0 node sidecar/tools/smoke-yuvomi.js
api=PASS
cleanup_container "$api_cid"
rm -f -- "$evidence_dir/api.cid"
stage=container
browser_attempted=1
run_yuvomi "$browser_name" "$evidence_dir/web.cid" http://127.0.0.1:13002
browser_cid=$(read_cid "$evidence_dir/web.cid")
sidecar_attempted=1
podman run -d --pull=never --name "$sidecar_name" --cidfile "$evidence_dir/sidecar.cid" --network "$network" \
  -p 127.0.0.1:13001:8080 --read-only --cap-drop=ALL --security-opt=no-new-privileges \
  --health-cmd 'node -e "fetch('\''http://127.0.0.1:8080/api/extensions/baby-care/health'\'').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"' \
  --health-interval=30s --health-timeout=5s --health-retries=3 --health-start-period=5s \
  -e "YUVOMI_INTERNAL_URL=http://$browser_name:3000" "$image_tag" >/dev/null
sidecar_cid=$(read_cid "$evidence_dir/sidecar.cid")
wait_health http://127.0.0.1:13000/health "$browser_name"
wait_health http://127.0.0.1:13001/api/extensions/baby-care/health "$sidecar_name"
wait_runtime_health "$sidecar_cid"
[[ $(podman inspect --format '{{.HostConfig.ReadonlyRootfs}}' "$sidecar_name") == true ]]
[[ $(podman exec "$sidecar_name" id -u) == 1000 ]]
podman exec "$sidecar_name" node -e 'const s=require("node:fs").readFileSync("/proc/self/status","utf8"); if(!/^CapEff:\s+0+$/m.test(s)||!/^NoNewPrivs:\s+1$/m.test(s)) process.exit(1)'
container=PASS
stage=http
cat > "$evidence_dir/Caddyfile" <<'CADDY'
{
    admin off
    auto_https off
}
http://127.0.0.1:13002 {
    bind 127.0.0.1
    handle /api/extensions/baby-care/* {
        reverse_proxy 127.0.0.1:13001
    }
    handle {
        reverse_proxy 127.0.0.1:13000
    }
}
CADDY
caddy run --config "$evidence_dir/Caddyfile" --adapter caddyfile >"$evidence_dir/caddy.log" 2>&1 &
caddy_pid=$!
proxy_ready=0
for ((i=0; i<30; i++)); do
  if curl --noproxy '*' -fsS --max-time 2 http://127.0.0.1:13002/api/extensions/baby-care/health >/dev/null 2>&1; then proxy_ready=1; break; fi
  kill -0 "$caddy_pid"
  sleep 1
done
[[ $proxy_ready == 1 ]] || { printf 'Proxy health endpoint did not become ready.\n' >&2; exit 1; }
check_response() {
  local method=$1 route=$2 expected_code=$3 expected_body=$4
  local status
  status=$(curl --noproxy '*' -sS --max-time 5 -X "$method" -D "$evidence_dir/headers" -o "$evidence_dir/body" -w '%{http_code}' "http://127.0.0.1:13002/api/extensions/baby-care/$route")
  [[ "$status" == "$expected_code" ]]
  node --input-type=commonjs - "$evidence_dir/headers" "$evidence_dir/body" "$expected_body" "$method" <<'NODE'
const fs = require('node:fs');
const [headers, body, expected, method] = process.argv.slice(2);
const h = fs.readFileSync(headers, 'utf8').toLowerCase();
if (!/^cache-control:\s*no-store\s*$/m.test(h.replace(/\r/g,'')) || !/^x-content-type-options:\s*nosniff\s*$/m.test(h.replace(/\r/g,''))) process.exit(1);
if (!/^content-type:\s*application\/json(?:\s*;[^\r\n]*)?\s*$/m.test(h.replace(/\r/g,''))) process.exit(1);
if (method === 'POST' && !/^allow:\s*get\s*$/m.test(h.replace(/\r/g,''))) process.exit(1);
const result = JSON.parse(fs.readFileSync(body, 'utf8'));
if (Object.keys(result).length !== 1 || result.status !== expected) process.exit(1);
NODE
}
check_response GET health 200 ok
check_response GET status 401 denied
check_response POST status 405 method_not_allowed
http=PASS
stage=candidate
[[ "$before" == "$(candidate_hash)" ]]
candidate=PASS
if [[ $mode == interactive ]]; then
  stage=manual
  printf '\nAutomatic checks passed. Browser: http://127.0.0.1:13002\n'
  printf 'Sidecar container: %s\n' "$sidecar_name"
  printf 'Perform the manual checklist in deploy/host-qualification-2.102.0.md.\n'
  printf 'Press Enter to end the session and clean up; Ctrl-C aborts.\n'
  IFS= read -r _
fi
stage=http
kill -0 "$caddy_pid"
[[ $(podman inspect --format '{{.State.Running}}' "$browser_name") == true ]]
[[ $(podman inspect --format '{{.State.Running}}' "$sidecar_name") == true ]]
