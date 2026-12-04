# Isolated rootless browser acceptance

For a Linux development host with rootless Podman and an existing Caddy executable. No production service, database, proxy configuration or credential is needed. Use a disposable test account. All published ports bind to loopback. On a remote host use an SSH tunnel, not public plaintext HTTP. This is a proposed manual procedure, not yet verified on a rootless target.

From the reviewed checkout (ensure names and ports 13000–13002 are unused; do not remove unrelated resources):

```sh
testdir=$(mktemp -d)
cp -R modules "$testdir/"
chmod 755 "$testdir" "$testdir/modules"
podman network create baby-care-dev-test
podman build -t localhost/baby-care:dev -f sidecar/Containerfile sidecar
podman run -d --name baby-care-dev-yuvomi --network baby-care-dev-test \
  -p 127.0.0.1:13000:3000 \
  -e NODE_ENV=production -e SESSION_SECURE=false \
  -e BASE_URL=http://127.0.0.1:13002 -e MODULES_DIR=/app/modules \
  -v "$testdir/modules:/app/modules:Z" \
  ghcr.io/ulsklyc/yuvomi@sha256:f436a2e7961ae8ff91bbe1d5f981b3519a2161546dbe470a9cb2f759a0982b1d
podman run -d --name baby-care-dev-sidecar --network baby-care-dev-test \
  -p 127.0.0.1:13001:8080 --read-only --cap-drop=ALL \
  --security-opt=no-new-privileges \
  -e YUVOMI_INTERNAL_URL=http://baby-care-dev-yuvomi:3000 \
  localhost/baby-care:dev
```

The temporary module copy must be writable: upstream's root entrypoint changes ownership before dropping privileges. Do not mount a working tree or production module directory. The test Yuvomi database lives in the disposable container. Check both container logs and health before proceeding.

Create a separate Caddy configuration (does not change the running production proxy):

```sh
cat > "$testdir/Caddyfile" <<'EOF'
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
EOF
caddy run --config "$testdir/Caddyfile" --adapter caddyfile
```

Keep this process in its own terminal. For a remote development host, from the workstation use `ssh -N -L 13002:127.0.0.1:13002 USER@HOST` and open http://127.0.0.1:13002 in the browser. Create a synthetic administrator using Yuvomi's setup screen.

## Checklist

| ID | Check | Expected |
| --- | --- | --- |
| B01 | Open Baby Care as signed-in admin | Connection established, no care data |
| B02 | Change UI language German/English | Correct localized menu and status |
| B03 | Stop test sidecar, retry | Unavailable, no false success |
| B04 | Start test sidecar, retry | Connection restored |
| B05 | Narrow viewport around 320 CSS px, keyboard Tab and 200% zoom | Controls readable, focus visible, no clipped content |
| B06 | Create synthetic member, set module permission none | Hidden module; direct API status 403 |
| B07 | Set same member read, then write | Read-only probe accessible in both |
| B08 | Sign out | Anonymous status 401 |
| B09 | Paired display, if available in test | No access to Baby Care |
| B10 | Navigate away during retry | No stale rendering or console error |
| B11 | Check rootless runtime and health | Non-root sidecar, no effective caps, read-only filesystem, no-new-privileges |

Admin-only OpenAPI: inspect GET /api/v1/openapi.json in the authenticated test browser for required /auth/me and /version operations; never share session cookies, tokens, response bodies containing personal data or unsanitized logs. Record only version, revision and PASS/FAIL/INCONCLUSIVE results. No real infant data exists in this probe.

Cleanup: stop only the separately started Caddy process with Ctrl-C, then remove only the test containers and network:

```sh
podman rm -f -v baby-care-dev-sidecar baby-care-dev-yuvomi
podman network rm baby-care-dev-test
```

Remove the temporary directory after verifying its path and contents (rootless UID ownership may require `podman unshare` for the module copy). No backup product or persistent operator configuration is mandated.
