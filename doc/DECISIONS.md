# Decision ledger

Initial baseline proposed for owner review, 2026-12-03. Owner broadly agreed to prior architecture and explicitly required operator-owned backup choice; exact details below remain subject to review of this bootstrap PR. Future changes require explicit supersession, not silent edits.

| ID | Decision | Status |
| --- | --- | --- |
| D-001 | Independent Baby Care module plus Node.js sidecar and SQLite; no reuse of unlicensed third-party code or Yuvomi core fork | Proposed baseline |
| D-002 | Actual care events, not prescriptive weekly schedules; DE/EN | Proposed baseline |
| D-003 | Reuse documented Yuvomi session and module permissions; no task bridge or permanent API token in MVP | Proposed baseline |
| D-004 | Backup product, cadence and retention are operator decisions; document consistent recovery and verify product behavior | Owner confirmed |
| D-005 | Capacity Engine governance adapted proportionally to this product; English engineering docs | Proposed baseline |
| D-006 | MIT license for independently authored project | Proposed baseline; owner confirmation via PR |
| D-007 | Matching module ZIP and OCI release, Docker/rootless Podman examples | Proposed baseline |

No third-party Baby Schedule code or translation is included. This project starts at independent conception, not upstream contribution.
