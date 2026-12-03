# BUILD-0001 — integration baseline

Status: source qualification and initial read-only skeleton; runtime verification pending. Accepted base: 0f8f1e4ce60e9c2bcda0426cdb67bce423f5901c. Owner accepted PR #1 and MIT on 2026-12-03.

## Source evidence

Reference: Yuvomi v2.96.0, tree e68027b21ddeceefdf253aa3f2d6750d571f661b.
- [MODULES.md](https://github.com/ulsklyc/yuvomi/blob/v2.96.0/MODULES.md): manifest format 1; folder matches ID; render(container, context), AbortSignal; only /api.js, /i18n.js, /utils/html.js stable imports; flat locale keys and extensions.baby-care namespace; same-origin API prefix exactly /api/extensions/baby-care; persistent /app/modules mount; separate backend; session cookie forwarded to GET /api/v1/auth/me; own CSRF for mutations.
- [server/auth.js](https://github.com/ulsklyc/yuvomi/blob/v2.96.0/server/auth.js): current yuvomi.sid and legacy oikos.sid; response has user and permissions; publicUser exposes access_scope.
- [server/display-scopes.js](https://github.com/ulsklyc/yuvomi/blob/v2.96.0/server/display-scopes.js): paired display scopes only dashboard/calendar/tasks/rewards/weather read and narrow task/reward writes. No extension care permission established. Deny paired displays in skeleton; ordinary signed-in tablet is distinct. Never circumvent display restrictions with task bridge.
- Widget entry renderWidget(container, {size, options, user}); not injected into core dashboard endpoint. Defer widget until actual care state exists.
- Admin-only OpenAPI endpoint /api/v1/openapi.json and authenticated /api/v1/version can qualify deployed instance. Source inspection is not live compatibility.

## Scope and acceptance criteria

Read-only integration probe, no child data, SQLite, events, mutations, CSRF implementation, auth cache, widget, install script or production release. GET health is public and minimal. GET status requires a current human family session and explicit read/write module permission. Fail closed on missing/unknown permissions, guest/display, invalid user, expired session or unavailable/malformed upstream response. Do not forward arbitrary headers, API tokens, display cookies or upstream response data to caller. No cache initially; reconsider only with evidence of actual load. No forwarded client IP until trusted proxy contract verified. HTTPS origin supplied by operator or isolated internal HTTP. No redirect following. Browser uses same-origin fetch, no-store, AbortSignal, localized text, safe DOM APIs. Status UI distinguishes success from unavailable/denied; no personal information.

Independent expected tests: no cookie -> 401 and no upstream; valid family read/write -> 200; no permission/none/unknown/display/guest -> 403; upstream 401 -> 401; failure/malformed response -> 502; mutation -> 405; health -> 200; unknown route -> 404; only selected session cookie forwarded. DE/EN key parity. No real data.

## Runtime qualification still required

Run node tests on exact candidate, install on isolated Yuvomi v2.96.0 with persistent module mount, route prefix to sidecar, verify actual auth response and module permission behavior for admin/member/denied/display, test DE/EN and abort/navigation. Check OpenAPI using authorized admin session without capturing credentials or personal response data. Container, CSRF/write contract, SQLite, release gates and actual wall integration are future work. No claim of production readiness.
