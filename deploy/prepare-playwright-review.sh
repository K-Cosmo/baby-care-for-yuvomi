#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

if [[ $# == 1 && $1 == --discover ]]; then
  mode=discover
elif [[ $# == 2 && $1 == --version && $2 =~ ^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$ ]]; then
  mode=review
  TASK_VERSION=$2
else
  printf 'Usage: %s --discover | --version MAJOR.MINOR.PATCH\n' "$0" >&2
  exit 2
fi

cd "$(git rev-parse --show-toplevel)"
TASK_NODE=/opt/nodejs/node-v24.24.0-linux-x64/bin/node
TASK_NPM=/opt/nodejs/node-v24.24.0-linux-x64/lib/node_modules/npm/bin/npm-cli.js
TASK_CACHE="$PWD/browser-tests/.cache"
[[ $("$TASK_NODE" --version) == v24.24.0 ]] || { printf 'Node.js 24.24.0 is required.\n' >&2; exit 1; }
mkdir -p "$TASK_CACHE/npm"
TASK_CONFIG_DIR=$(mktemp -d "$TASK_CACHE/npm-config.XXXXXXXX")
touch "$TASK_CONFIG_DIR/user.npmrc" "$TASK_CONFIG_DIR/global.npmrc"
TASK_NPM_ARGS=(--registry=https://registry.npmjs.org/ --cache "$TASK_CACHE/npm" --userconfig "$TASK_CONFIG_DIR/user.npmrc" --globalconfig "$TASK_CONFIG_DIR/global.npmrc")

if [[ $mode == discover ]]; then
  # Print registry metadata only; discovery never selects or installs a version.
  TASK_LATEST=$("$TASK_NODE" "$TASK_NPM" view @playwright/test dist-tags.latest --json "${TASK_NPM_ARGS[@]}" | "$TASK_NODE" -e '
    let input=""; process.stdin.on("data", c => input += c).on("end", () => {
      const version=JSON.parse(input); if (!/^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/.test(version)) throw Error("Unexpected latest tag");
      process.stdout.write(version);
    });')
  printf 'Registry latest stable tag: %s\n' "$TASK_LATEST"
  "$TASK_NODE" "$TASK_NPM" view "@playwright/test@$TASK_LATEST" name version engines time dist --json "${TASK_NPM_ARGS[@]}" | "$TASK_NODE" -e '
    let input=""; process.stdin.on("data", c => input += c).on("end", () => {
      const meta=JSON.parse(input);
      console.log(JSON.stringify({name:meta.name,version:meta.version,engines:meta.engines,published:meta.time?.[meta.version] ?? null,integrity:meta.dist?.integrity ?? null}, null, 2));
    });'
  exit 0
fi

# Work only in a new ignored review directory. Never overwrite the project package or lock.
TASK_REVIEW_DIR=$(mktemp -d "$TASK_CACHE/review-${TASK_VERSION}.XXXXXXXX")
mkdir -p "$TASK_REVIEW_DIR/metadata" "$TASK_REVIEW_DIR/packages"
cp "$TASK_CONFIG_DIR/user.npmrc" "$TASK_REVIEW_DIR/user.npmrc"
cp "$TASK_CONFIG_DIR/global.npmrc" "$TASK_REVIEW_DIR/global.npmrc"
"$TASK_NODE" "$TASK_NPM" view "@playwright/test@$TASK_VERSION" name version license engines time dist dependencies optionalDependencies scripts --json "${TASK_NPM_ARGS[@]}" > "$TASK_REVIEW_DIR/selected.json"
"$TASK_NODE" - "$TASK_REVIEW_DIR" "$TASK_VERSION" <<'NODE'
const fs = require('node:fs');
const { createHash } = require('node:crypto');
const semver = require('/opt/nodejs/node-v24.24.0-linux-x64/lib/node_modules/npm/node_modules/semver');
const [dir, selected] = process.argv.slice(2);
const metadata = JSON.parse(fs.readFileSync(`${dir}/selected.json`, 'utf8'));
if (metadata.name !== '@playwright/test' || metadata.version !== selected) throw Error('Registry version mismatch');
if (!metadata.engines?.node || !semver.satisfies('24.24.0', metadata.engines.node)) throw Error('Node 24.24.0 compatibility is missing or not satisfied');
const packagePath = 'browser-tests/package.json', lockPath = 'browser-tests/package-lock.json';
const hash = path => fs.existsSync(path) ? createHash('sha256').update(fs.readFileSync(path)).digest('hex') : null;
const original = JSON.parse(fs.readFileSync(packagePath, 'utf8'));
original.devDependencies ??= {};
original.devDependencies['@playwright/test'] = selected;
fs.writeFileSync(`${dir}/package.json`, JSON.stringify(original, null, 2) + '\n');
fs.writeFileSync(`${dir}/baseline.json`, JSON.stringify({ package: hash(packagePath), lock: hash(lockPath) }, null, 2) + '\n');
console.error(`Selected ${selected}; Node 24.24.0 satisfies ${metadata.engines.node}.`);
NODE
# Lock resolution and pack download are script-disabled; neither installs packages.
"$TASK_NODE" "$TASK_NPM" install --prefix "$TASK_REVIEW_DIR" --package-lock-only --ignore-scripts --engine-strict --no-audit --no-fund "${TASK_NPM_ARGS[@]}" >&2
[[ ! -e "$TASK_REVIEW_DIR/node_modules" ]] || { printf 'Unexpected package installation in review directory.\n' >&2; exit 1; }
"$TASK_NODE" - "$TASK_REVIEW_DIR" <<'NODE'
const fs = require('node:fs');
const dir = process.argv[2];
const lock = JSON.parse(fs.readFileSync(`${dir}/package-lock.json`, 'utf8'));
const graph = [], specs = [];
for (const [path, entry] of Object.entries(lock.packages)) {
  if (!path) continue;
  if (!path.includes('node_modules/') || !entry.version || !entry.integrity || !entry.resolved?.startsWith('https://registry.npmjs.org/')) throw Error('Unexpected lock entry: ' + path);
  const name = path.slice(path.lastIndexOf('node_modules/') + 'node_modules/'.length);
  graph.push({ path, name, ...entry });
  specs.push(name + '@' + entry.version);
}
fs.writeFileSync(`${dir}/dependency-tree.json`, JSON.stringify({ root: lock.packages[''], packages: graph }, null, 2) + '\n');
fs.writeFileSync(`${dir}/specs.txt`, specs.join('\n') + '\n');
NODE
TASK_INDEX=0
while IFS= read -r TASK_SPEC; do
  TASK_INDEX=$((TASK_INDEX + 1))
  "$TASK_NODE" "$TASK_NPM" view "$TASK_SPEC" name version license engines time dist dependencies optionalDependencies scripts --json "${TASK_NPM_ARGS[@]}" > "$TASK_REVIEW_DIR/metadata/$TASK_INDEX.json"
  "$TASK_NODE" "$TASK_NPM" pack "$TASK_SPEC" --ignore-scripts --json --pack-destination "$TASK_REVIEW_DIR/packages" "${TASK_NPM_ARGS[@]}" > "$TASK_REVIEW_DIR/metadata/$TASK_INDEX-pack.json"
done < "$TASK_REVIEW_DIR/specs.txt"
"$TASK_NODE" - "$TASK_REVIEW_DIR" <<'NODE'
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const dir = process.argv[2];
const graph = JSON.parse(fs.readFileSync(`${dir}/dependency-tree.json`, 'utf8')).packages;
for (const [index, item] of graph.entries()) {
  const registry = JSON.parse(fs.readFileSync(`${dir}/metadata/${index + 1}.json`, 'utf8'));
  const packed = JSON.parse(fs.readFileSync(`${dir}/metadata/${index + 1}-pack.json`, 'utf8'))[0];
  if (!packed.filename || path.basename(packed.filename) !== packed.filename) throw Error('Unexpected archive filename');
  const archive = `${dir}/packages/${packed.filename}`;
  if (!fs.lstatSync(archive).isFile()) throw Error('Archive is not a regular file');
  const actual = 'sha512-' + createHash('sha512').update(fs.readFileSync(archive)).digest('base64');
  if (registry.name !== item.name || registry.version !== item.version || registry.dist?.integrity !== item.integrity || packed.integrity !== item.integrity || !item.integrity.split(' ').includes(actual)) throw Error(`Package identity or integrity mismatch: ${item.name}@${item.version}`);
}
console.error('Registry, candidate lock and archive bytes have matching identities and SHA-512 integrities.');
NODE
set +e
"$TASK_NODE" "$TASK_NPM" audit --prefix "$TASK_REVIEW_DIR" --package-lock-only --ignore-scripts --json "${TASK_NPM_ARGS[@]}" > "$TASK_REVIEW_DIR/advisories.json"
TASK_AUDIT_RESULT=$?
set -e
printf '%s\n' "$TASK_AUDIT_RESULT" > "$TASK_REVIEW_DIR/advisories-exit.txt"
"$TASK_NODE" - "$TASK_REVIEW_DIR" "$TASK_AUDIT_RESULT" <<'NODE'
const fs = require('node:fs');
const dir = process.argv[2];
try {
  if (!['0', '1'].includes(process.argv[3])) throw Error('registry audit exited unexpectedly');
  const audit = JSON.parse(fs.readFileSync(`${dir}/advisories.json`, 'utf8'));
  if (audit.error || !audit.metadata?.vulnerabilities) throw Error('registry audit did not return advisory results');
  fs.writeFileSync(`${dir}/advisories-status.txt`, 'available\n');
  console.error('Advisory results available; review advisories.json and its exit status.');
} catch (error) {
  fs.writeFileSync(`${dir}/advisories-status.txt`, 'inconclusive\n');
  console.error(`Advisory results inconclusive: ${error.message}`);
}
NODE
[[ ! -e "$TASK_REVIEW_DIR/node_modules" ]] || { printf 'Unexpected package installation in review directory.\n' >&2; exit 1; }
printf '%s\n' "$TASK_REVIEW_DIR"
