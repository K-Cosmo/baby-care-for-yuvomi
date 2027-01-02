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
| D-009 | Local deterministic care statistics are permitted; telemetry, tracking, behavioral analytics, external analysis, AI assessment and medical evaluation are excluded | Accepted by owner |
| D-010 | Bottle volume validation remains unchanged; unknown bottle volumes are outside STAT-0001 and explicitly recorded 0 ml is valid | Accepted by owner |
| D-011 | Sleep status and derived wake intervals rely solely on recorded events; absence of an active sleep does not imply wakefulness | Accepted by owner |
| D-012 | New or changed food grams and bottle milliliters are whole numbers; preserve unchanged historical fractions. Supersedes D-010's unchanged bottle-validation rule; its zero and unknown-volume scope remains | Accepted by owner |
| D-013 | CHILD-0001 links household profiles to stable Yuvomi user IDs; fresh schema 3 starts empty, rejects older databases without modification and does not migrate or associate old profiles because no production installation exists. Existing module permissions apply to all profiles. | Accepted by owner |

No third-party Baby Schedule code or translation is included. This project starts at independent conception, not upstream contribution.

UX-0004 owner direction refines D-011: a clearly marked ongoing derived wake state may start at the latest known sleep end when no sleep timer is active. It is not a recorded or completed interval, and absence of an active timer without such an end remains insufficient evidence. Completed wake intervals continue to require both recorded boundaries.
