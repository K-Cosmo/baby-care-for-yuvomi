#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
export LC_ALL=C

root=$(git rev-parse --show-toplevel)
cd "$root"
image='ghcr.io/ulsklyc/yuvomi@sha256:698c78a16162292212ee91895c246451cb3cb4241917a69aefe28092817d94d3'
dir='' cid='' network='' sidecar_pid='' caddy_pid='' browser_pid='' before=''
network_created=0 container_attempted=0

# Identical candidate hash to qualify-host.sh: HEAD, diffs, paths, modes and contents.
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

stop_process() {
  local pid=$1 result=0
  [[ -n $pid ]] || return 0
  if kill -0 "$pid" 2>/dev/null; then kill "$pid" || return 1; fi
  wait "$pid" || result=$?
  [[ $result == 0 || $result == 130 || $result == 143 ]]
}

finish() {
  local result=$? clean=0 container_safe=1 after
  trap - EXIT INT TERM
  set +e
  if [[ -n $browser_pid ]]; then stop_process "$browser_pid" || clean=1; fi
  stop_process "$sidecar_pid" || { printf 'Sidecar stop failed.\n' >&2; clean=1; }
  stop_process "$caddy_pid" || { printf 'Caddy stop failed.\n' >&2; clean=1; }
  if [[ $container_attempted == 1 ]]; then
    if [[ -z $cid && -s $dir/yuvomi.cid ]]; then cid=$(cat "$dir/yuvomi.cid"); fi
    if [[ ! $cid =~ ^[0-9a-f]{64}$ ]]; then
      printf 'Container ID unavailable; refusing name-based cleanup. Inspect %s.\n' "$dir" >&2
      container_safe=0; clean=1
    elif podman container exists "$cid"; then
      podman rm -f -v "$cid" >/dev/null || { container_safe=0; clean=1; }
    else
      case $? in 1) ;; *) container_safe=0; clean=1 ;; esac
    fi
  fi
  if [[ $network_created == 1 && $container_safe == 1 ]]; then
    if podman network exists "$network"; then podman network rm "$network" >/dev/null || clean=1
    else case $? in 1) ;; *) clean=1 ;; esac; fi
  elif [[ $network_created == 1 ]]; then clean=1; fi
  if [[ -n $dir && -d $dir ]]; then
    if [[ $container_safe == 1 ]]; then
      if [[ -e $dir/modules || -L $dir/modules ]]; then
        "$root/deploy/cleanup-module-copy.sh" "$dir" || clean=1
      fi
    else clean=1; fi
    if [[ $clean == 0 ]]; then
      rm -rf -- "$dir/data" || clean=1
      rm -f -- "$dir/Caddyfile" "$dir/yuvomi.cid" "$dir/sidecar.log" "$dir/caddy.log" "$dir/control" "$dir/yuvomi-ready" || clean=1
      rmdir -- "$dir" || clean=1
    fi
    if [[ $clean != 0 ]]; then printf 'Cleanup incomplete; inspect retained directory: %s\n' "$dir" >&2; fi
  fi
  if [[ -n $before ]]; then
    after=$(candidate_hash) || { after=''; clean=1; }
    printf 'Candidate after:  %s\n' "${after:-unavailable}"
    if [[ $after != "$before" ]]; then printf 'Candidate changed during acceptance.\n' >&2; result=1; fi
  fi
  if [[ $clean != 0 ]]; then result=1; else printf 'Cleanup: PASS\n'; fi
  exit "$result"
}
trap finish EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

mode=manual
browser_args=()
if [[ $# == 1 && $1 == --browser-tests ]]; then mode=browser
elif [[ $# == 1 && $1 == --browser-failures ]]; then
  mode=focused
  browser_args=(--grep 'dirty dialog cancellation is confirmed and outage retry preserves inputs|statistics show recorded day and Monday-based week with derived sleep intervals')
elif [[ $# == 1 && $1 == --browser-login ]]; then
  mode=focused
  browser_args=(--grep 'login, module navigation and all six tabs')
elif [[ $# == 1 && $1 == --browser-child ]]; then
  mode=focused
  browser_args=(--grep 'child selection isolates active timers and history across profiles')
elif [[ $# == 1 && $1 == --browser-quantity ]]; then
  mode=focused
  browser_args=(--grep 'quantity suggestion selection tracks edited values and resize')
elif [[ $# == 1 && $1 == --visual-acceptance ]]; then
  mode=visual
  browser_args=(tests/visual-acceptance.spec.js)
elif [[ $# == 1 && $1 == --browser-navigation ]]; then
  mode=browser
  browser_args=(--grep 'responsive layouts, keyboard selection, localization and themes|statistics show recorded day and Monday-based week with derived sleep intervals')
elif [[ $# != 0 || ! -t 0 ]]; then printf 'Usage: bash deploy/qualify-mvp.sh [--browser-tests|--browser-failures|--browser-login|--browser-child|--browser-quantity|--browser-navigation|--visual-acceptance]\n' >&2; exit 2
fi
for tool in git node podman caddy curl ss awk grep cp chmod mktemp mkdir find cat rm rmdir sleep; do
  command -v "$tool" >/dev/null || { printf 'Missing required program: %s\n' "$tool" >&2; exit 1; }
done
if [[ $mode != manual ]]; then
  command -v mkfifo >/dev/null || { printf 'Missing required program: mkfifo\n' >&2; exit 1; }
  [[ -f browser-tests/node_modules/@playwright/test/cli.js && -f browser-tests/package-lock.json ]] || { printf 'Reviewed Playwright lockfile and local installation are required.\n' >&2; exit 1; }
fi
[[ $(node --version) == v24.24.0 ]] || { printf 'Node.js 24.24.0 is required.\n' >&2; exit 1; }
if [[ $mode != manual ]]; then
  node browser-tests/chromium-preflight.js || { printf 'Chromium could not start; host test environment was not created.\n' >&2; exit 1; }
fi
[[ $(podman info --format '{{.Host.Security.Rootless}}') == true ]] || { printf 'Rootless Podman is required.\n' >&2; exit 1; }
podman image exists "$image" || { printf 'Required digest-pinned Yuvomi image is not available locally.\n' >&2; exit 1; }
listeners=$(ss -H -ltn) || { printf 'Cannot inspect listening ports.\n' >&2; exit 1; }
if printf '%s\n' "$listeners" | awk '{print $4}' | grep -Eq '(^|:)(13000|13001|13002)$'; then
  printf 'A required port (13000–13002) is already in use.\n' >&2; exit 1
fi
[[ -z $(git ls-files --others --ignored --exclude-standard -- modules sidecar) ]] || { printf 'Ignored files in modules or sidecar are not covered by the candidate hash.\n' >&2; exit 1; }
[[ -z $(find modules sidecar -type l -print -quit) ]] || { printf 'Symlinks in modules or sidecar are not supported.\n' >&2; exit 1; }
before=$(candidate_hash)
printf 'HEAD: %s\nCandidate before: %s\n' "$(git rev-parse HEAD)" "$before"
if [[ $mode == visual ]]; then
  printf 'Visual-only mode: full Node.js regression remains pending.\n'
elif [[ $mode == focused ]]; then
  printf 'Focused browser mode: full Node.js regression remains pending.\n'
else
  printf 'Running full Node.js test suite, including socket tests...\n'
  node --test sidecar/test/*.test.js
fi
[[ $(candidate_hash) == "$before" ]] || { printf 'Candidate changed during tests.\n' >&2; exit 1; }

dir=$(mktemp -d /tmp/baby-care-qualification.XXXXXXXX)
run_id=${dir##*.}; run_id=${run_id,,}
network="bcq-mvp-net-$run_id"; name="bcq-mvp-yuvomi-$run_id"
for kind in container network; do
  resource=$name; [[ $kind == network ]] && resource=$network
  if podman "$kind" exists "$resource"; then printf '%s already exists: %s\n' "$kind" "$resource" >&2; exit 1
  else code=$?; [[ $code == 1 ]] || { printf 'Cannot check %s: %s\n' "$kind" "$resource" >&2; exit 1; }; fi
done
mkdir -m 700 "$dir/data"
if [[ $mode == visual ]]; then node browser-tests/seed-visual.js "$dir/data"; fi
cp -R modules "$dir/modules"
chmod 755 "$dir" "$dir/modules"
podman network create --internal "$network" >/dev/null
network_created=1
container_attempted=1
podman run -d --pull=never --name "$name" --cidfile "$dir/yuvomi.cid" --network "$network" \
  -p 127.0.0.1:13000:3000 -e NODE_ENV=production -e SESSION_SECURE=false \
  -e BASE_URL=http://127.0.0.1:13002 -e MODULES_DIR=/app/modules \
  -e DB_PATH=/data/yuvomi.db -e BACKUP_DIR=/backups \
  -v "$dir/modules:/app/modules:Z" "$image" >/dev/null
cid=$(cat "$dir/yuvomi.cid")
[[ $cid =~ ^[0-9a-f]{64}$ ]] || { printf 'Invalid container ID.\n' >&2; exit 1; }

wait_http() {
  local url=$1 pid=${2:-} i
  for ((i=0; i<60; i++)); do
    if curl -fsS --max-time 2 "$url" >/dev/null 2>&1; then return 0; fi
    if [[ -n $pid ]] && ! kill -0 "$pid" 2>/dev/null; then printf 'Process stopped before %s was ready.\n' "$url" >&2; return 1; fi
    sleep 1
  done
  printf 'Timed out waiting for %s\n' "$url" >&2; return 1
}
restart_yuvomi() {
  local token=$1
  [[ $token =~ ^[0-9a-f]{32}$ && $cid =~ ^[0-9a-f]{64}$ ]] || { printf 'Invalid test restart identity.\n' >&2; return 1; }
  podman restart --time 10 "$cid" >/dev/null || return 1
  wait_http http://127.0.0.1:13000/readyz || return 1
  printf '%s\n' "$token" > "$dir/yuvomi-ready"
}
wait_http http://127.0.0.1:13000/health
start_sidecar() {
  [[ -z $sidecar_pid ]] || { printf 'Sidecar already running.\n'; return 0; }
  local -a clock_args=()
  if [[ $mode == visual ]]; then clock_args=(--import ./browser-tests/visual-clock.js); fi
  YUVOMI_INTERNAL_URL=http://127.0.0.1:13000 ALLOWED_ORIGIN=http://127.0.0.1:13002 \
    DATA_PATH="$dir/data/baby-care.sqlite" HOST=127.0.0.1 PORT=13001 \
    node "${clock_args[@]}" sidecar/src/server.js >"$dir/sidecar.log" 2>&1 &
  sidecar_pid=$!
  wait_http http://127.0.0.1:13001/api/extensions/baby-care/health "$sidecar_pid"
  printf 'Sidecar ready.\n'
}
start_sidecar
cat > "$dir/Caddyfile" <<'CADDY'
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
caddy run --config "$dir/Caddyfile" --adapter caddyfile >"$dir/caddy.log" 2>&1 &
caddy_pid=$!
wait_http http://127.0.0.1:13002/health "$caddy_pid"
wait_http http://127.0.0.1:13002/api/extensions/baby-care/health "$caddy_pid"
if [[ $mode != manual ]]; then
  mkfifo -m 600 "$dir/control"
  exec 3<>"$dir/control"
  BABY_CARE_CONTROL_FIFO="$dir/control" BABY_CARE_VISUAL_CANDIDATE="$before" node browser-tests/node_modules/@playwright/test/cli.js test --config browser-tests/playwright.config.js "${browser_args[@]}" &
  browser_pid=$!
  while kill -0 "$browser_pid" 2>/dev/null; do
    if IFS= read -r -t 1 action <&3; then
      case $action in
        stop) stop_process "$sidecar_pid" || { printf 'Sidecar stop failed.\n' >&2; exit 1; }; sidecar_pid='' ;;
        start) start_sidecar ;;
        restart-yuvomi:*) restart_yuvomi "${action#restart-yuvomi:}" || { printf 'Yuvomi test restart failed.\n' >&2; exit 1; } ;;
        *) printf 'Invalid test control command.\n' >&2; exit 1 ;;
      esac
    fi
  done
  browser_result=0
  wait "$browser_pid" || browser_result=$?
  browser_pid=''
  exec 3>&-
  exit "$browser_result"
fi
printf '\nBrowser: http://127.0.0.1:13002\nUse synthetic accounts and follow deploy/mvp-acceptance.md.\n'
printf 'Commands: restart (timer persistence), stop, start, quit (cleanup).\n'
while IFS= read -r -p 'mvp> ' action; do
  case $action in
    restart) stop_process "$sidecar_pid" || { printf 'Sidecar stop failed.\n' >&2; exit 1; }; sidecar_pid=''; start_sidecar ;;
    stop) stop_process "$sidecar_pid" || { printf 'Sidecar stop failed.\n' >&2; exit 1; }; sidecar_pid=''; printf 'Sidecar stopped.\n' ;;
    start) start_sidecar ;;
    quit) break ;;
    *) printf 'Use restart, stop, start or quit.\n' ;;
  esac
done
