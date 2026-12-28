# Development integration (not a production release)

For the functional MVP candidate, use the separate [consolidated synthetic acceptance procedure](mvp-acceptance.md). The sidecar needs `DATA_PATH` pointing to a SQLite file in a private directory (mode 0700, database mode 0600) and `ALLOWED_ORIGIN` set to the exact public HTTP(S) origin. Without either, the original read-only health/status probe still starts but care routes return unavailable. A reverse proxy must preserve the same-origin prefix and enforce per-client rate limits; the sidecar does not trust forwarded addresses.

Before upgrades, stop writes and take a consistent database backup using a stopped database with its required journal/WAL files or a supported SQLite online backup. Never rely on copying only a live SQLite database file. Test restore with synthetic records; backup schedule, storage and encryption are operator decisions. Deleting a child removes live records but cannot delete existing backups.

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
For a host-based proxy, publish only on loopback. The following legacy Quadlet runs the read-only integration probe only; the functional MVP also needs a private writable data volume, `DATA_PATH` and `ALLOWED_ORIGIN` as described above. Replace the internal URL with the verified test Yuvomi origin:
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

## Historical baseline probe

For a disposable setup without touching production, follow [the isolated rootless browser procedure](host-qualification-2.102.0.md).
- Verify anonymous health returns 200 and anonymous status returns 401 via the proxy; no redirect to a different origin.
- With synthetic admin and member accounts, open Baby Care; confirm connection success, DE/EN labels, retry, narrow viewport and keyboard focus.
- Set member module access to none and confirm the API denies access even if called directly; verify read/write both allow this read-only probe. Restore only intended test permissions.
- Sign out and confirm the old session no longer authorizes status. Verify paired display has no access.
- Stop sidecar and confirm the UI shows an unavailable state; restart and retry.
- Record revision, Yuvomi version, environment and PASS/FAIL results only; never export cookies, tokens or personal responses.

Remove only the test module, test proxy route and test service when finished. No production deployment or release is implied. Backup tooling remains operator-owned.
