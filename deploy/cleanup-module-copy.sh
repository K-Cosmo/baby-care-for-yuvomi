#!/usr/bin/env bash
set -Eeuo pipefail

# Only the caller-selected, owned qualification directory may be inspected.
[[ $# == 1 && $1 == /* ]] || { printf 'Usage: %s /absolute/baby-care-qualification.XXXXXXXX\n' "$0" >&2; exit 2; }
exec podman unshare node --input-type=commonjs - "$1" <<'NODE'
const fs = require('node:fs');
const path = require('node:path');

try {
  const root = process.argv[2];
  if (path.normalize(root) !== root || !/^baby-care-qualification\.[A-Za-z0-9]{8}$/.test(path.basename(root))) {
    throw new Error('invalid qualification directory');
  }
  const stat = fs.lstatSync(root);
  if (!stat.isDirectory() || stat.isSymbolicLink() || fs.realpathSync(root) !== root ||
      stat.uid !== process.getuid() || (stat.mode & 0o022) !== 0) {
    throw new Error('qualification directory is not safely owned and canonical');
  }
  const modules = path.join(root, 'modules');
  let moduleStat;
  try { moduleStat = fs.lstatSync(modules); } catch (error) {
    if (error.code === 'ENOENT') process.exit(0);
    throw error;
  }
  if (!moduleStat.isDirectory() || moduleStat.isSymbolicLink()) throw new Error('module copy is not a directory');
  // mountinfo uses octal escapes for whitespace and backslashes in mount paths.
  const mounts = fs.readFileSync('/proc/self/mountinfo', 'utf8').trim().split('\n').map(line =>
    line.split(' ')[4].replace(/\\([0-7]{3})/g, (_, octal) => String.fromCharCode(parseInt(octal, 8))));
  if (mounts.some(mount => mount === modules || mount.startsWith(modules + '/'))) {
    throw new Error('module copy contains a mount');
  }
  // Recursive removal unlinks descendant symlinks and does not traverse them.
  fs.rmSync(modules, { recursive: true });
} catch (error) {
  console.error('Module-copy cleanup refused or failed:', error.message);
  process.exitCode = 1;
}
NODE
