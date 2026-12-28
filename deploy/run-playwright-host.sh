#!/usr/bin/env bash
set -Eeuo pipefail
cd "$(git rev-parse --show-toplevel)"
[[ -t 0 ]] || { printf "Interactive review and approval are required.\n" >&2; exit 2; }
TASK_NODE=/opt/nodejs/node-v24.24.0-linux-x64/bin/node
TASK_NPM=/opt/nodejs/node-v24.24.0-linux-x64/lib/node_modules/npm/bin/npm-cli.js
TASK_CACHE="$PWD/browser-tests/.cache"
bash deploy/prepare-playwright-review.sh --discover
read -r -p 'Exact stable version to review (MAJOR.MINOR.PATCH): ' TASK_VERSION
TASK_REVIEW_DIR=$(bash deploy/prepare-playwright-review.sh --version "$TASK_VERSION")
printf '\nReview version %s and all material in: %s\n' "$TASK_VERSION" "$TASK_REVIEW_DIR"
[[ $(cat "$TASK_REVIEW_DIR/advisories-status.txt") == available ]] || { printf 'Advisory lookup inconclusive; stop and resolve before installation.\n' >&2; exit 1; }
read -r -p "After review, type FREIGABE $TASK_VERSION to approve installation: " TASK_APPROVAL
[[ "$TASK_APPROVAL" == "FREIGABE $TASK_VERSION" ]] || { printf 'No approval; no version adopted and no packages installed.\n' >&2; exit 1; }
"$TASK_NODE" - "$TASK_REVIEW_DIR" "$TASK_VERSION" <<'NODE'
const fs = require('node:fs');
const { createHash } = require('node:crypto');
const [dir, version] = process.argv.slice(2);
const baseline = JSON.parse(fs.readFileSync(`${dir}/baseline.json`, 'utf8'));
const hash = path => fs.existsSync(path) ? createHash('sha256').update(fs.readFileSync(path)).digest('hex') : null;
if (baseline.package !== hash('browser-tests/package.json') || baseline.lock !== hash('browser-tests/package-lock.json')) throw Error('Project package or lock changed during review; start a fresh review');
const pkg = JSON.parse(fs.readFileSync(`${dir}/package.json`, 'utf8'));
const lock = JSON.parse(fs.readFileSync(`${dir}/package-lock.json`, 'utf8'));
if (pkg.devDependencies?.['@playwright/test'] !== version || lock.packages?.['']?.devDependencies?.['@playwright/test'] !== version || lock.packages?.['node_modules/@playwright/test']?.version !== version) throw Error('Candidate package/lock version mismatch');
NODE
cp "$TASK_REVIEW_DIR/package.json" browser-tests/package.json
cp "$TASK_REVIEW_DIR/package-lock.json" browser-tests/package-lock.json
export PLAYWRIGHT_BROWSERS_PATH="$TASK_CACHE/chromium"
"$TASK_NODE" "$TASK_NPM" ci --prefix browser-tests --ignore-scripts --no-audit --no-fund \
  --registry=https://registry.npmjs.org/ --cache "$TASK_CACHE/npm" \
  --userconfig "$TASK_REVIEW_DIR/user.npmrc" --globalconfig "$TASK_REVIEW_DIR/global.npmrc"
"$TASK_NODE" browser-tests/node_modules/@playwright/test/cli.js install chromium
PATH="/opt/nodejs/node-v24.24.0-linux-x64/bin:$PATH" bash deploy/qualify-mvp.sh --browser-tests
