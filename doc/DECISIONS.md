# Decision ledger

Initial baseline accepted by owner on 2026-12-03 (PR #1, merge 0f8f1e4). MIT explicitly approved. Future changes require explicit supersession, not silent edits.

| ID | Decision | Status |
| --- | --- | --- |
| D-001 | Independent Baby Care module plus Node.js sidecar and SQLite; no reuse of unlicensed third-party code or Yuvomi core fork | Accepted |
| D-002 | Actual care events, not prescriptive weekly schedules; DE/EN | Accepted |
| D-003 | Reuse documented Yuvomi session and module permissions; no task bridge or permanent API token in MVP | Accepted |
| D-004 | Backup product, cadence and retention are operator decisions; document consistent recovery and verify product behavior | Owner confirmed |
| D-005 | Capacity Engine governance adapted proportionally to this product; English engineering docs | Accepted |
| D-006 | MIT license for independently authored project | Accepted |
| D-007 | Matching module ZIP and OCI release, Docker/rootless Podman examples | Accepted |

| D-008 | Native-first dependency admission for runtime/dev/build tools, exact pins, malware and vulnerability review, normally seven-day cooldown, default-deny install scripts and runtime egress, isolated execution and human approval; SECURITY.md owns details | Accepted by owner 2026-12-04 |

No third-party Baby Schedule code or translation is included. This project starts at independent conception, not upstream contribution.
