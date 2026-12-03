# BUILD-0001 — integration baseline

Status: read-only skeleton implemented; automated integration and Docker runtime verified on a3f644cfb26d4920b9562882c449f51b56a5df02; manual target checks and acceptance pending. Accepted base: 0f8f1e4ce60e9c2bcda0426cdb67bce423f5901c. Owner accepted PR #1 and MIT on 2026-12-03.

## Source evidence

Reference: Yuvomi v2.96.0, tree e68027b21ddeceefdf253aa3f2d6750d571f661b.
- [MODULES.md](https://github.com/ulsklyc/yuvomi/blob/v2.96.0/MODULES.md): manifest format 1; folder matches ID; render(container, context), AbortSignal; only /api.js, /i18n.js, /utils/html.js stable imports; flat locale keys and extensions.baby-care namespace; same-origin API prefix exactly /api/extensions/baby-care; persistent /app/modules mount; separate backend; session cookie forwarded to GET /api/v1/auth/me; own CSRF for mutations.
- [server/auth.js](https://github.com/ulsklyc/yuvomi/blob/v2.96.0/server/auth.js): current yuvomi.sid and legacy oikos.sid; response has user and permissions; publicUser exposes access_scope.
- [server/display-scopes.js](https://github.com/ulsklyc/yuvomi/blob/v2.96.0/server/display-scopes.js): paired display scopes only dashboard/calendar/tasks/rewards/weather read and narrow task/reward writes. No extension care permission established. Deny paired displays in skeleton; ordinary signed-in tablet is distinct. Never circumvent display restrictions with task bridge.
- Widget entry renderWidget(container, {size, options, user}); not injected into core dashboard endpoint. Defer widget until actual care state exists.
- Admin-only OpenAPI endpoint /api/v1/openapi.json and authenticated /api/v1/version can qualify deployed instance. Source inspection is not live compatibility.

## Scope and acceptance criteria

Read-only integration probe, no child data, SQLite, events, mutations, CSRF implementation, auth cache, widget, install script or production release. GET health is public and minimal. GET status requires a current human family session and explicit read/write module permission. Fail closed on missing/unknown permissions, guest/display, invalid user, expired session or unavailable/malformed upstream response. Do not forward arbitrary headers, API tokens, display cookies or upstream response data to caller. No cache initially; reconsider only with evidence of actual load. No forwarded client IP until trusted proxy contract verified. HTTPS origin supplied by operator or isolated internal HTTP. No redirect following. Browser uses same-origin fetch, no-store, AbortSignal, localized text, safe DOM APIs. Status UI distinguishes success from unavailable/denied; no personal information.

Independent expected tests: no cookie -> 401 and no upstream; valid family read/write -> 200; no permission/none/unknown or resolved non-family scope -> 403; display-only or mixed display/human cookie -> 401 without forwarding; upstream 401 -> 401; failure/malformed response -> 502; mutation -> 405; health -> 200; unknown route -> 404; only selected session cookie forwarded. DE/EN key parity. No real data.

## Verification evidence

- [Failed run 47217219542](https://github.com/K-Cosmo/baby-care-for-yuvomi/actions/runs/47217219542), SHA 7003d69: upstream container exited before health. Read-only module bind mount conflicts with upstream root entrypoint ownership change; plausible cause, not proven because logs were removed. Changed only disposable test setup to writable copy and retained logs; pinned actual upstream image digest.
- [Run 47218488942](https://github.com/K-Cosmo/baby-care-for-yuvomi/actions/runs/47218488942), exact source a3f644cfb26d4920b9562882c449f51b56a5df02: Node v24.22.3 syntax and 6/6 tests PASS. Official Yuvomi 2.96.0 image digest sha256:f436a2e7961ae8ff91bbe1d5f981b3519a2161546dbe470a9cb2f759a0982b1d; actual admin, member read/none/write, logout and anonymous status PASS. Separate Docker sidecar image build, UID 1000, read-only rootfs, zero effective capabilities, no-new-privileges, HTTP health and anonymous 401 PASS. These are separate smoke checks, not an end-to-end browser/proxy test. No production data.
- RED evidence for initial auth implementation not captured; cannot reconstruct as observed evidence. No oracle relaxation to obtain green. Clarified display-cookie 401 (no eligible human session) vs resolved scope 403, consistent with existing tests and denial invariant.
- Static convergence review: authority/placement, source links, scope and normative preservation reviewed; status freshness corrected here; unresolved verification remains explicit. No automated full documentation audit or independent human acceptance claimed.
- Rulesets listing empty; branch protection read 403; enforcement INCONCLUSIVE. Manual owner review required. No automated secret/image scan or signing/provenance qualification yet; do not infer supply-chain compliance from passing CI. No trusted release.

## Remaining checks

Actual same-origin browser and proxy routing, DE/EN, retry/recovery, narrow viewport and keyboard walkthrough, paired display denial, authorized OpenAPI schema inspection and rootless Podman. See [isolated manual acceptance](../../deploy/README.md). Security scanning and JS lint/static tooling qualification remain open; no production promotion. CSRF/write contract and SQLite checks are NOT_APPLICABLE to the read-only probe; required before corresponding functionality. No claim of production readiness.
