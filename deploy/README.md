# Development integration probe (not a production release)

Use an isolated Yuvomi 2.102.0 instance with synthetic accounts. Do not copy production data or credentials. Review the exact PR revision and configure Baby Care permissions before any real care data is recorded in later versions: upstream module default is write, including for members unless restricted; administrators retain write. Paired display credentials are denied by the probe.

Build from the checkout using Docker or rootless Podman:
```sh
podman build -t localhost/baby-care:dev -f sidecar/Containerfile sidecar
```

Copy the module folder `modules/baby-care` into the test instance's persistent modules directory; do not overwrite existing modules. Configure the reverse proxy to preserve the full path `/api/extensions/baby-care/*` and route it to the private sidecar listener. Example Caddy handler inside the existing test site (before its catch-all):
```caddyfile
handle /api/extensions/baby-care/* {
    reverse_proxy 127.0.0.1:6541
}
```
For a host-based proxy, publish only on loopback. Example Quadlet (replace the internal URL with the verified test Yuvomi origin):
```ini
[Container]
Image=localhost/baby-care:dev
PublishPort=127.0.0.1:6541:8080
Environment=YUVOMI_INTERNAL_URL=https://test.example.invalid
ReadOnly=true
NoNewPrivileges=true
DropCapability=all

[Service]
Restart=on-failure

[Install]
WantedBy=default.target
```
If using rootless Pasta and a proxy on the same host, the operator may need `AddHost=test.example.invalid:host-gateway`; keep hostname/TLS verification intact. This is environment-dependent, not a mandatory network configuration. Never use public plaintext HTTP for session traffic. Docker users can apply equivalent --read-only, --cap-drop=ALL, --security-opt=no-new-privileges and loopback port settings. No persistent data volume is required by this read-only probe.

## Manual acceptance

For a disposable setup without touching production, follow [the isolated rootless browser procedure](host-qualification-2.102.0.md).
- Verify anonymous health returns 200 and anonymous status returns 401 via the proxy; no redirect to a different origin.
- With synthetic admin and member accounts, open Baby Care; confirm connection success, DE/EN labels, retry, narrow viewport and keyboard focus.
- Set member module access to none and confirm the API denies access even if called directly; verify read/write both allow this read-only probe. Restore only intended test permissions.
- Sign out and confirm the old session no longer authorizes status. Verify paired display has no access.
- Stop sidecar and confirm the UI shows an unavailable state; restart and retry.
- Record revision, Yuvomi version, environment and PASS/FAIL results only; never export cookies, tokens or personal responses.

Remove only the test module, test proxy route and test service when finished. No production deployment or release is implied. Backup tooling is operator-owned; persistence/recovery guidance will expand when SQLite is introduced.
