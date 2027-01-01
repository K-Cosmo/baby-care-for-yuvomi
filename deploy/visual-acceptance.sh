#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
root=$(git rev-parse --show-toplevel)
cd "$root"
command -v python3 >/dev/null || { printf 'Python 3 is required for the ZIP manifest.\n' >&2; exit 1; }
mkdir -p browser-tests/.cache/ux-0002
output=$(mktemp -d "$root/browser-tests/.cache/ux-0002/visual-XXXXXXXX")
export BABY_CARE_VISUAL_OUTPUT="$output"
printf 'Visual artifacts: %s\n' "$output"
set +e
bash deploy/qualify-mvp.sh --visual-acceptance 2>&1 | tee "$output/qualification.log"
statuses=("${PIPESTATUS[@]}")
result=${statuses[0]}
set -e
if [[ ${statuses[1]} != 0 ]]; then printf 'Could not save the qualification log; no bundle created.\n' >&2; exit 1; fi
if [[ $result != 0 ]]; then printf 'Visual run failed (exit %s); no acceptance bundle created. Artifacts remain in %s\n' "$result" "$output" >&2; exit "$result"; fi
python3 - "$output" "$HOME/workspace" <<'PY'
import hashlib, json, os, re, struct, sys, zipfile
from pathlib import Path
out, destination = map(Path, sys.argv[1:])
log = (out / 'qualification.log').read_text()
manifest = json.loads((out / 'manifest.json').read_text())
before = re.findall(r'^Candidate before: ([0-9a-f]{64})$', log, re.M)
after = re.findall(r'^Candidate after:\s+([0-9a-f]{64})$', log, re.M)
if len(before) != 1 or after != before or manifest['candidate'] != before[0] or 'Cleanup: PASS' not in log or manifest['result'] != 'PASS':
    raise SystemExit('Candidate identity or controlled cleanup could not be verified; bundle not created.')
entries = manifest['captures']
names = [item['name'] for item in entries]
if len(names) != len(set(names)) or any(not re.fullmatch(r'[a-z0-9-]+\.png', n) for n in names):
    raise SystemExit('Invalid or duplicate screenshot name.')
for item in entries:
    data = (out / item['name']).read_bytes()
    if data[:8] != b'\x89PNG\r\n\x1a\n' or hashlib.sha256(data).hexdigest() != item['sha256'] or list(struct.unpack('>II', data[16:24])) != [item['width'], item['height']]:
        raise SystemExit('Screenshot integrity failed: ' + item['name'])
manifest['qualificationLogSha256'] = hashlib.sha256((out / 'qualification.log').read_bytes()).hexdigest()
manifest['candidateBefore'] = before[0]
manifest['candidateAfter'] = after[0]
manifest['cleanup'] = 'PASS'
(out / 'manifest.json').write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + '\n')
destination.mkdir(parents=True, exist_ok=True)
label = "ux-0004-quantity" if os.environ.get("BABY_CARE_UX4_QUANTITY_ONLY") == "1" else "ux-0004" if os.environ.get("BABY_CARE_UX4_VISUAL") == "1" else "ux-0003-period" if os.environ.get("BABY_CARE_UX3_PERIOD_ONLY") == "1" else "ux-0003" if os.environ.get("BABY_CARE_UX3_VISUAL") == "1" else "ux-0002"
archive = destination / f"{label}-visual-{before[0][:7]}-{out.name[-8:]}.zip"
with zipfile.ZipFile(archive, 'x', compression=zipfile.ZIP_DEFLATED) as z:
    z.write(out / 'manifest.json', 'manifest.json')
    for name in sorted(names): z.write(out / name, name)
with zipfile.ZipFile(archive) as z:
    if z.testzip() is not None or len(z.namelist()) != len(names) + 1 or len(set(z.namelist())) != len(names) + 1:
        raise SystemExit('ZIP integrity failed: ' + str(archive))
    for item in entries:
        if hashlib.sha256(z.read(item['name'])).hexdigest() != item['sha256']:
            raise SystemExit('ZIP member integrity failed: ' + item['name'])
print('Bundle:', archive)
print('SHA-256:', hashlib.sha256(archive.read_bytes()).hexdigest())
print('PNG files:', len(names))
print('Qualification log SHA-256:', manifest['qualificationLogSha256'])
print('Historical evidence remains unchanged; visual owner acceptance is pending.')
PY
