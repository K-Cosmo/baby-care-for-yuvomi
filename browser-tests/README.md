# Browser tests

The isolated package is development-only; the sidecar image does not include it. The owner reports that Playwright 1.66.1 and Chromium v1260 were installed after review. The first host run passed all 50 Node.js tests, including sockets, and started the sidecar, but all ten browser tests failed before their functional checks because Chromium could not load `libasound.so.2`. Candidate hash before and after was `1f482b5db50eaf07766ff4e271999c35252ac0a2c5a0609c20695a5482741782`; cleanup passed. This is host-reported evidence for that candidate, not a browser or CI pass.

For candidate `17a7a4ec09e145b490c466c594c008a1cefa658c2f4bbf789b3ab74453c37c0d`, the owner reports that Ubuntu 26.04 packages `libasound2t64` and `libasound2-data` version `1.2.15.3-1ubuntu1.3` were installed, sandboxed Chromium preflight passed, all 53 Node tests including sockets passed, 4/10 browser tests passed and cleanup passed. Five failures waited for `History`; the local error contexts and trace show the actual accessible name `Day history`. The two-caregiver trace shows the same unresolved locator before the test timed out; the subsequent context-close error occurred after the timeout. The remaining permission assertions were not reached. These results belong to the stated candidate and do not qualify the later test corrections.

For candidate `86073f235bf2077a5b3735a1358c21b4f2533ca6dd396a29d99d5e46f021dad3`, the owner reports sandboxed Chromium preflight PASS, 55/55 Node tests including sockets, 7/10 browser tests in 46.5 seconds and cleanup PASS. The two-caregiver permission test passed. Traces show that `known synthetic` matched the newer `unknown synthetic` entry, the child recreation navigation occurred before the create request, and the screenshot scenario encountered Yuvomi HTTP 429 responses. The subsequent test and orchestration corrections were exercised in the fourth run described below.


The owner reports a fourth run with **10/10 Playwright tests passed in 42.3 seconds**, cleanup PASS and candidate **after** `4ab1cecfdc9f9f9a6d3e74ffdb0eab6e767ecb0e8f16fc159b1bfd0d7ed25ea2`. The local Playwright report independently records 10 expected, zero unexpected/flaky/skipped and 42.319 seconds; `.last-run.json` records passed. The report does not contain a candidate hash, so its association with the owner-reported candidate relies on the host report. The fourth run's candidate **before**, full Node test result and Chromium preflight log are not present in the available artifacts and remain INCONCLUSIVE. The preceding 55/55 Node and preflight evidence belongs to `86073f…`, not automatically to this candidate. This documentation update itself changes the uncommitted candidate.

For commit `95b05e937a93a4dbc15aada512b0276b46fa69d3`, the owner reports CI run `52401298530`: `verify` PASS; `browser` FAIL at Chromium preflight with `No usable sandbox!` and SIGTRAP, before functional browser tests; cleanup PASS. The supplied evidence does not establish the runner's AppArmor status or user-namespace sysctl values. The previous host pass does not prove CI sandbox availability.

The proposed CI-only remedy logs those values and loads a root-owned AppArmor profile for the exact Playwright 1.66.1 headless-shell executable derived from its installed browser manifest. The executable tree is moved to a root-owned, non-writable location on the disposable runner before activation. Its `unconfined` profile grants that executable user-namespace use without imposing an additional AppArmor confinement policy; it does not itself prove Chromium's sandbox is operational. It does not change global AppArmor or sysctl settings. The existing sandbox-enabled Chromium preflight remains mandatory. Profile loading, namespace behavior and successful sandboxed launch on the actual GitHub runner remain INCONCLUSIVE until CI executes them. The linked upstream Chromium guidance must be checked against this candidate before accepting the change.

The owner visually reviewed all 20 images from that report and accepted them as suitable for the functional MVP. This is visual acceptance of the historical screenshots, not proof of pixel reproducibility or acceptance of later changes. The two sleep attachments per width in the historical report share a name and are distinguished by capture order. Current test code uses distinct `sleep-view` and `sleep-capture` names; that change has not been host-tested. The responsive functional test also exercises 390 and 768 CSS pixels, but there are no visual candidates for those widths. Actual MVP CI remains INCONCLUSIVE.

## Accepted images and CI comparison

The original images and archive are unchanged. The archive `baby-care-test-0001-4ab1cec-screenshots.zip` has SHA-256 `d8977bff032d51b0aa93d0800689b8f28c27b04bc27f44ea4c3ea24af7f4ded8`; its original index predates owner acceptance. Each archive PNG was matched byte-for-byte to the corresponding historical report attachment in capture order. For both widths `W = 320, 1280`, the mapping from `W/<archive file>` to the corrected Playwright snapshot name `<name>-W.png` is:

| Archive file | Snapshot name prefix |
| --- | --- |
| `01-overview.png` | `overview` |
| `02-nutrition.png` | `nutrition` |
| `03-sleep-view.png` | `sleep-view` |
| `04-diapers.png` | `diapers` |
| `05-history.png` | `day history` |
| `06-breastfeeding-form.png` | `breastfeeding` |
| `07-bottle-form.png` | `bottle` |
| `08-sleep-form.png` | `sleep-capture` |
| `09-diaper-form.png` | `diaper-wet` |
| `10-settings.png` | `settings` |

For example, `320/03-sleep-view.png` maps to `sleep-view-320.png`, and `1280/08-sleep-form.png` maps to `sleep-capture-1280.png`. The test's deterministic name check covers all 20 names. The files are not installed as comparison baselines: the host used Ubuntu 26.04, while CI uses `ubuntu-latest` and installs runner fonts and system dependencies. No CI screenshot output or matching rendering environment is available to establish reproducibility. The CI browser job still runs the functional suite and fails on test failure; blocking screenshot comparisons remain open until reproducibility and baseline placement are separately established. Do not use broad pixel tolerances or automatic baseline updates.

## Ubuntu libraries and direct retry

The installed Playwright 1.66.1 dependency map identifies the following Chromium packages for Ubuntu x64:

| Ubuntu 22.04 | Ubuntu 24.04 | Purpose |
| --- | --- | --- |
| `libasound2` | `libasound2t64` | Provides the missing `libasound.so.2` |
| `libatk-bridge2.0-0`, `libatk1.0-0`, `libatspi2.0-0` | `libatk-bridge2.0-0t64`, `libatk1.0-0t64`, `libatspi2.0-0t64` | Accessibility libraries |
| `libcups2`, `libglib2.0-0` | `libcups2t64`, `libglib2.0-0t64` | Printing and GLib |

On the reported Ubuntu 26.04 host, `libasound2t64` and `libasound2-data` `1.2.15.3-1ubuntu1.3` provided the needed audio library; Chromium preflight passed after installation. Other host libraries may still depend on the Ubuntu release and installed packages.

Both lists also include `libcairo2`, `libdbus-1-3`, `libdrm2`, `libgbm1`, `libnspr4`, `libnss3`, `libpango-1.0-0`, `libwayland-client0`, `libx11-6`, `libxcb1`, `libxcomposite1`, `libxdamage1`, `libxext6`, `libxfixes3`, `libxkbcommon0` and `libxrandr2`. Playwright also lists Xvfb and font packages as tools. Playwright's own non-modifying diagnostic can show the complete list for the current host:

```bash
/opt/nodejs/node-v24.24.0-linux-x64/bin/node browser-tests/node_modules/@playwright/test/cli.js install-deps --dry-run chromium
```

Have the host owner provide the missing OS library using the applicable Ubuntu package and existing host approval process. Do not disable Chromium's sandbox. After the missing library is available, repeat directly from the repository root, using the existing reviewed package and browser binaries; no npm review, npm installation or browser download is needed:

```bash
PLAYWRIGHT_BROWSERS_PATH="$PWD/browser-tests/.cache/chromium" PATH="/opt/nodejs/node-v24.24.0-linux-x64/bin:$PATH" bash deploy/qualify-mvp.sh --browser-tests
```

The browser-mode preflight launches Chromium with its sandbox enabled before running Node tests or creating the isolated services. It reports the Chromium error, including a missing library name where available. Host evidence is recorded above; the MVP CI browser result remains inconclusive until its actual run.

## Preparation for a future dependency change

For a future Playwright dependency change, run this block from the repository root in an interactive terminal on the authorized isolated host. Discovery queries the official npm registry's `latest` tag; it does not select or adopt it. Choose an exact stable version for review, which may differ from `latest` when compatibility, age or advisories warrant it. Preparation downloads registry metadata and archives and generates a candidate lock in an ignored directory. It does **not** install packages or run package lifecycle scripts.

When the block pauses, review `selected.json`, `dependency-tree.json`, `package-lock.json`, the registry and pack metadata, archives, `advisories.json` and its exit/status files. Check publication dates, Node compatibility, integrity, scripts, license, available advisories and malware/provenance information under [SECURITY.md](../doc/SECURITY.md). An unavailable advisory result is explicitly inconclusive and stops the block. Resolve other inconclusive or adverse findings before approval. Only enter the requested approval phrase after reviewing the concrete version and its dependencies; otherwise press Enter to stop. No signature or provenance verification is implied.

```bash
bash deploy/run-playwright-host.sh
```

The reviewed lock and exact version become repository changes only after the explicit approval. npm and Chromium caches stay inside the ignored test directory; the PATH change applies to the test process only. Caddy, rootless Podman and the digest-pinned Yuvomi image must already be present. If OS libraries or Chromium's own sandbox are unavailable, stop and resolve that with the owner rather than disabling the browser sandbox. Use no production credentials, endpoints or data.

The entry point runs all Node tests including sockets, starts disposable loopback-only services and executes Chromium with its sandbox enabled. It removes only its own test resources. The browser suite uses synthetic accounts and a fresh child per test. It restarts its own Yuvomi container and waits for readiness before each case, isolating the target's in-memory per-IP rate budget while retaining its normal limits and the disposable database.

The terminal reports results. The ignored `playwright-report/` contains the HTML report and visual attachments; `test-results/` retains the last-run status and failure artifacts when present. New visual candidates are attachments, not automatically approved baselines. Once suitable references and the rendering environment are established, selected images may be placed under `browser-tests/snapshots/` using Playwright's `testInfo.snapshotPath` layout. Set `BABY_CARE_COMPARE_APPROVED=1` when running the host entry point to compare them; missing references fail rather than being created. Never use automatic snapshot updates to turn failures green.
