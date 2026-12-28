# Project status

BUILD-0001 was accepted by the owner as a development baseline and merged into main at `16ff9de485ecbded9c3d9cadb3acb2528abbfdba`; it is not a production release. The owner reports CI run 52145184068 passed on `4594cef20ef5f3d06e56403183050b4f29db472a`. Earlier host, browser and failure evidence remains in [BUILD-0001](work/BUILD-0001-integration-baseline.md).

DATA-0001/AUTH-0001/MVP-0001 is an uncommitted functional candidate on `feat/functional-mvp`: SQLite persistence, session-derived read/write access, CSRF/origin checks and the care-entry UI are implemented. The owner has accepted the functional MVP and authorized its commit, push and PR for CI review; exact-revision CI and the outstanding qualifications remain open. This is not a production release. See [MVP work record](work/functional-mvp.md).

TEST-0001 uses the owner-reviewed Playwright 1.66.1 lockfile. The owner reports 10/10 browser tests and cleanup PASS for the fourth run, with candidate after `4ab1cecfdc9f9f9a6d3e74ffdb0eab6e767ecb0e8f16fc159b1bfd0d7ed25ea2`; the local Playwright report corroborates the 10/10 result but does not identify the candidate. The fourth run’s preflight, Node results and candidate before are not available in the local artifacts. The owner accepted all 20 historical screenshots as visually suitable for the functional MVP. Blocking visual comparisons, reproducibility on CI and actual MVP CI remain open. Candidate identities and details are in [browser-test preparation](../browser-tests/README.md).

## Planned
- 0.1.0: qualify official Yuvomi module/API contracts against target version; module skeleton, backend, fail-closed auth and DE/EN.
- 0.2.0: event model, breastfeeding, bottle and diaper capture.
- 0.3.0: sleep timers, corrections and day history.
- 0.4.0: shared refresh, dashboard, day/week summaries.
- UX follow-up: compact mobile module navigation and status/settings area; examine Yuvomi's parent mobile navigation for word wrapping and content overlap.
- 0.5.0: CSV, qualified wall integration, deployment/recovery docs.
- 0.9.0: security, accessibility and actual target qualification.
- 1.0.0: stable release after human acceptance.

## Open qualifications
Exact-candidate functional host/browser end-to-end and backup/restore; paired-display denial in actual browser; MVP event/API semantics and security boundaries require target verification; JS lint/static and security scanner qualification; D-008 dependency-admission enforcement and runtime egress verification; hosted integration protection and release provenance. Ruleset listing returned empty; branch protection could not be read (403). Do not infer enforcement; explicit manual owner review remains required. No specific at-rest encryption product chosen. No operator-specific backup stack required.

Documentation audit counter: zero after bootstrap acceptance; candidate CI evidence is recorded in BUILD-0001; no full audit claimed.
