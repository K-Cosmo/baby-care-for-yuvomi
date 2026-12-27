#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
[[ $(id -u) != 0 ]] || { printf 'Run as the rootless Podman user.\n' >&2; exit 1; }
root=$(git rev-parse --show-toplevel)
# Only this new synthetic directory is made temporarily writable for namespace UID 1000.
dir=$(mktemp -d /tmp/baby-care-qualification.XXXXXXXX)
printf 'Synthetic test directory: %s\n' "$dir"
trap 'chmod 755 -- "$dir" 2>/dev/null || true' EXIT
printf '{"synthetic":true}\n' > "$dir/evidence.json"
chmod 1733 -- "$dir"
podman unshare node --input-type=commonjs - "$dir" <<'NODE'
const fs = require('node:fs');
const path = require('node:path');
process.setgid(1000);
process.setuid(1000);
process.umask(0o022);
const modules = path.join(process.argv[2], 'modules');
fs.mkdirSync(modules, { mode: 0o755 });
fs.mkdirSync(path.join(modules, 'baby-care'), { mode: 0o700 });
fs.writeFileSync(path.join(modules, 'baby-care', 'fixture.txt'), 'synthetic');
NODE
# Tighten only the newly created synthetic parent; never chmod or chown the tree.
chmod 755 -- "$dir"
podman unshare node --input-type=commonjs - "$dir" <<'NODE'
const fs = require('node:fs');
const path = require('node:path');
const modules = path.join(process.argv[2], 'modules');
const parent = fs.statSync(modules), child = fs.statSync(path.join(modules, 'baby-care'));
if (parent.uid !== 1000 || parent.gid !== 1000 || (parent.mode & 0o777) !== 0o755 ||
    child.uid !== 1000 || child.gid !== 1000 || (child.mode & 0o777) !== 0o700) process.exit(1);
NODE
if [[ -r "$dir/modules/baby-care" || -x "$dir/modules/baby-care" ]]; then
  printf 'Synthetic child is unexpectedly accessible to the host user.\n' >&2
  exit 1
fi
"$root/deploy/cleanup-module-copy.sh" "$dir"
[[ ! -e "$dir/modules" && -f "$dir/evidence.json" ]]
printf 'PASS: mapped UID/GID 1000 module copy removed; synthetic evidence.json preserved.\n'
printf 'The synthetic evidence directory remains at %s.\n' "$dir"
