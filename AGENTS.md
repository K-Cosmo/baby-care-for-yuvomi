# Baby Care — agent routing

Read doc/SOURCE_OF_TRUTH.md, CONSTITUTION.md and GOVERNANCE.md before nontrivial work. Read QUALITY.md and SECURITY.md for implementation/verification; ARCHITECTURE.md for runtime/deployment; PRODUCT_CONTRACT.md for data/API/behavior; UX_LOCALIZATION.md for UI; DECISIONS.md and STATUS.md for scope/status. Read every affected contract; this file is a router, not independent authority.

Before dependency intake or updates, follow SECURITY.md's native-first admission, malware review, cooldown, script-denial, isolated execution and human approval requirements; do not run dynamic npx or install unreviewed packages. Read SECURITY.md for runtime egress and tool qualification.

Work from reviewed main on a scoped branch; check existing changes, specify expected behavior and independent tests, implement the smallest supported solution, verify exact revision and converge documentation. KISS applies equally to tests and tooling. Never weaken requirements, oracles or gates for green results. Use synthetic data; no production credentials, privileged commands or untrusted scripts. Stop before material complexity, architecture/security/governance changes, merge or deployment without approval. Report scope, files/commits, PASS/FAIL/INCONCLUSIVE/NOT_APPLICABLE evidence and open decisions; humans accept.
