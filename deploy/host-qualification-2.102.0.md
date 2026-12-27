# Yuvomi 2.102.0 host qualification

This procedure is prepared but not yet qualified on a host. Use a reviewed checkout on an authorized Linux development host with rootless Podman, Node 24.24.0, Caddy, curl, `ss`, Git and the locally available images specified in [BUILD-0001](../doc/work/BUILD-0001-integration-baseline.md). The temporary directory must be outside the checkout, and `modules/` and `sidecar/` must contain no ignored files or symbolic links. No downloads, production credentials, production data or production resources are used. The base image must be available under the pinned digest in `sidecar/Containerfile`; the supplied Yuvomi image must have the recorded ID, digest and OCI labels. Image inspection does not prove a signature or provenance.

From the repository root, in an interactive terminal on a private workstation:

```sh
bash deploy/qualify-host.sh
```

For a focused automated host recheck, including actual cleanup but without another manual browser session, run `bash deploy/qualify-host.sh --automated-only`. It still runs the socket, target API, container and proxy checks with disposable resources; manual browser/display and egress remain INCONCLUSIVE. Inspect the aggregate cleanup result and `cleanup_details` in its JSON evidence.

For a narrower file-cleanup check without containers or sockets, run `node --test --test-isolation=none --test-name-pattern='temporary file cleanup' sidecar/test/qualify-host.test.js`. It creates and removes only a synthetic temporary fixture in the checkout. This verifies ordinary file deletion and failure reporting; it does not reproduce rootless bind-mount ownership or prove the original host failure fixed. The `failed_file_operations` evidence field lists only fixed operation names and exit codes, not file contents.

For a focused rootless host test of the reported UID/GID 1000 and mode 700 case, run `bash deploy/test-rootless-cleanup.sh`. It creates a new synthetic directory and uses `podman unshare`, but starts no container or network service. To let the mapped UID create the fixture, it temporarily changes permissions **only on that new test parent**, then restores that parent's mode to 755; it never recursively chmods or chowns a tree. It checks mapped ownership and modes, invokes the same module-copy cleanup as the qualification and requires its synthetic `evidence.json` to remain. The synthetic evidence directory is intentionally retained and its path printed. A failure is not a pass and may leave the synthetic tree for inspection.

For the reported residual directory, first independently verify that no container still uses its module copy and that this is the intended run. From the repository root, the following separate command is restricted to that exact owned qualification directory and leaves `evidence.json` untouched:

```sh
node --input-type=commonjs - <<'NODE' &&
const fs = require('node:fs');
const { spawnSync } = require('node:child_process');
const evidence = JSON.parse(fs.readFileSync('/tmp/baby-care-qualification.uBogSxn3/evidence.json', 'utf8'));
for (const [field, check] of [['api_container_id', 'api'], ['browser_container_id', 'browser'], ['sidecar_container_id', 'sidecar']]) {
  const id = evidence.resources?.[field];
  if (!/^[0-9a-f]{64}$/.test(id || '') || evidence.cleanup_details?.[check] !== 'PASS' ||
      spawnSync('podman', ['container', 'exists', id]).status !== 1) {
    throw new Error(`Container ${check} is not demonstrably removed`);
  }
}
NODE
  bash deploy/cleanup-module-copy.sh /tmp/baby-care-qualification.uBogSxn3 &&
  test -f /tmp/baby-care-qualification.uBogSxn3/evidence.json
```

The helper validates the qualification directory's canonical path, owner and mode, rejects a symbolic-link root or module copy and visible mounts under the copy, and removes only `modules` through the rootless Podman user namespace. Descendant symbolic links are unlinked, not followed. It cannot see bind mounts in unrelated mount namespaces, which is why the operator must first establish that no container uses the copy. A refusal or Podman error must be investigated, not overridden.

If the failed run's temporary directory remains, inspect its exact path read-only before altering it. Substitute the actual directory printed by that run for `D`; never guess a path or include production data:

```sh
(
D='/tmp/baby-care-qualification.REPLACE_WITH_EXACT_RUN'
test -d "$D" || { printf 'Run directory is missing or inaccessible\n'; exit 1; }
id
stat -c '%F mode=%a uid=%u gid=%g %n' "$D"
namei -l "$D"
for f in modules Caddyfile api.cid web.cid sidecar.cid headers body caddy.log; do
  if [ -e "$D/$f" ] || [ -L "$D/$f" ]; then stat -c '%F mode=%a uid=%u gid=%g %n' "$D/$f"; fi
done
if [ -d "$D/modules" ]; then
  namei -l "$D/modules"
  find -P "$D/modules" -printf '%y mode=%m uid=%U gid=%G %p\n'
  findmnt -T "$D/modules"
  ls -ldnZ "$D" "$D/modules"
fi
printf 'Host uid/gid maps:\n'
cat /proc/self/uid_map /proc/self/gid_map
printf 'Rootless Podman uid/gid maps:\n'
podman unshare sh -c 'cat /proc/self/uid_map /proc/self/gid_map'
)
```

Share sanitized metadata and any error messages, not file contents, cookies or credentials. If the run directory is absent, its ownership cannot be reconstructed from this check. Do not change ownership, run privileged cleanup, or remove unrelated files to make the check pass.

The script checks prerequisites, image identity, rootless Podman, candidate identity and free ports; runs the complete Node suite including sockets; builds the sidecar without network or pulls; and runs the existing Yuvomi API smoke against an empty disposable 2.102.0 instance. It creates a separate fresh instance for the browser, checks health, sidecar hardening and proxy HTTP responses, and prints its URL and sidecar container name. The image remains OCI: Podman may warn that the Containerfile healthcheck is ignored for that format. The script configures a runtime healthcheck, runs it and requires a healthy result. Published ports are bound to loopback. Keep the script running during manual checks. On a remote host use an SSH tunnel to loopback port 13002. `--internal` networking does not by itself prove the full runtime egress policy.

Stop on an unexpected result. The API smoke creates synthetic accounts before it can check the authenticated version; it runs only against the newly created disposable container. Health checks have time limits. The script cleans up its own containers, network, temporary module copy, proxy and built image tag on Enter, interruption or failure. A forced kill, host crash or failed cleanup can leave resources; use the printed JSON evidence and Podman inspection to identify only that run's resources before manual cleanup. Do not run global cleanup. No release or production readiness follows from these checks.

## Manual browser checks

Use clean browser profiles and synthetic accounts only. Open `http://127.0.0.1:13002`, create a synthetic admin and confirm Baby Care is enabled in module settings. Inspect the authenticated `/api/v1/version` and admin `/api/v1/openapi.json`: expect 2.102.0 and the auth/me and version paths. Record results only, never cookies, tokens, passwords, personal responses or unsanitized logs.

| ID | Action | Expected |
| --- | --- | --- |
| B01 | Open Baby Care as admin; switch DE and EN | Connection established without care records; menu, status and retry localized |
| B02 | Stop the printed sidecar container with `podman stop NAME`, retry, then `podman start NAME` and retry | Unavailable while stopped; connection restored afterwards |
| B03 | Check 320 CSS px, 200% zoom, keyboard navigation and focus | Readable, visible focus, no clipped controls |
| B04 | Create a synthetic member with permission none; sign in using a separate clean profile and try to open Baby Care | Navigation does not grant access. Yuvomi 2.102.0 may show third-party entries while its route guard denies access; the API smoke separately asserts 403 |
| B05 | Change that member to read, then write, then none; refresh navigation as needed | UI access follows the current permission; direct status codes are covered by the API smoke |
| B06 | Sign the member out and try the module in the browser | Signed-out navigation does not reveal the module; old-session 401 is covered by the API smoke |
| B07 | Pair a disposable display in a third clean profile and try to open Baby Care | No access or care data in the display UI; if pairing is unavailable, INCONCLUSIVE. The API smoke separately tests paired and mixed-cookie denial |
| B08 | Navigate away while retry is pending | No stale rendering or console error |

Do not put human and display credentials in the same profile. Component tests cover mixed-cookie denial; an actual mixed-cookie browser check needs a disposable profile and must not expose cookie values in evidence. Record PASS, FAIL or INCONCLUSIVE for each row, browser and OS versions, and the exact candidate identity; a screenshot alone does not establish accessibility.

When finished, press Enter in the script terminal. It performs cleanup and prints the path to a sanitized JSON evidence file in a new temporary directory. The file records candidate hashes before and after the run, target identity, tool versions and separate stage results. Manual browser/display and runtime egress remain `INCONCLUSIVE` in JSON even when automatic stages pass: attach the human checklist results separately. An interrupted or failed run is not a successful qualification. Examine `cleanup`; if it failed, remove only resources from that run and record the disposition. Delete synthetic browser profiles when finished.

The owner reports a successful CI run for commit `4594cef`; later changes need their own applicable evidence. Host results and owner acceptance remain separate gates.
