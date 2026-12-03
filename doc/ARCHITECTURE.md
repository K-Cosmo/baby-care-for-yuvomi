# Architecture and stack

## Baseline
Independent Yuvomi frontend module plus one separately deployable backend companion (sidecar), no Yuvomi core changes. Browser uses same-origin /api/extensions/baby-care; operator reverse proxy routes this prefix to the sidecar and other requests to Yuvomi. Sidecar validates caller identity and permissions via documented Yuvomi interface. SQLite is the sole canonical care data store; no direct access to Yuvomi database. No task bridge or permanent Yuvomi API token in MVP. One installation/household per sidecar; no multi-tenant promise.

Frontend: vanilla JavaScript ES modules, CSS, Yuvomi design tokens and i18n. Backend: Node.js 24 LTS, native HTTP and node:sqlite as baseline; versioned SQL migrations; REST JSON. Native node:test; minimal explicit dependencies, independently justified if needed (security primitives must not be improvised to avoid dependencies). GitHub Actions and OCI image plus module ZIP with matching versions are planned. Use documented module APIs; qualify actual Yuvomi version and auth response, module directory, widget lifecycle and wall mode before declaring support. No speculative framework, broker, cache, database server or additional proxy.

## Deployment and persistence
Support OCI runtimes with documented Docker and rootless Podman examples; Caddy example and generic reverse-proxy requirements. Backend non-root, writable data volume only where possible, read-only root filesystem, minimal capabilities, no privileged socket; private backend listener accessible only through intended proxy. Health endpoint contains no personal data. Explicit allowed origins and trusted proxy boundary; retain TLS verification. Configuration via environment and mounted secrets where needed; no operator-specific hardcoded addresses or credentials.

The product owns documented data paths, schema compatibility and a consistent backup/restore procedure, including SQLite WAL handling (online backup API or stopped database with all required files). Raw live database file copying alone is not a guaranteed consistent backup. Document pre-upgrade backup and recovery; test migration and restore using synthetic data. Backup tooling, schedule, retention, encryption, media and offsite strategy are operator choices. Examples are non-normative; no mandatory Restic, Borg, NAS, or external service. Export is not a substitute for complete backup. No automatic backup scheduler unless separately justified and approved.

## Qualification
Exact internal routing, supported Yuvomi versions, wall-display privileges, release tooling and at-rest protection guidance are to be verified. No claim that any deployment currently works.
