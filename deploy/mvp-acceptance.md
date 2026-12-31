# Functional MVP: isolated host acceptance

This procedure is prepared, not executed. Use an authorized private development host with Node 24.24.0, rootless Podman, Caddy and the locally available digest-pinned Yuvomi 2.102.0 image. Use synthetic accounts and no production data or credentials. The script does not download images and binds its test services only to loopback.

The non-interactive browser suite, reviewed lockfile and actual host evidence are documented in [browser-tests/README.md](../browser-tests/README.md). The manual walkthrough below remains available for targeted acceptance where needed.

From the reviewed checkout, in an interactive terminal, run:

```sh
bash deploy/qualify-mvp.sh
```

The script checks prerequisites, prints HEAD and the candidate hash, runs the complete Node.js suite including socket tests, and starts the isolated Yuvomi instance, sidecar and Caddy. Open the printed `http://127.0.0.1:13002` URL from the host, or use an SSH tunnel to that loopback port. Create synthetic admin and member accounts and grant appropriate module permissions. No personal infant data is needed. The time zone shown by the module is the browser device's local time zone; dates and numbers use Yuvomi's format locale.

Leave the terminal open during the checks. Enter `restart` to restart the sidecar for timer persistence; `stop` and `start` support the unavailable-state check. Enter `quit` when finished to remove the test resources. Ctrl-C also initiates cleanup. If cleanup reports failure, inspect the printed directory and resources before taking further action. The script prints the candidate hash again after cleanup; a changed hash invalidates the association with the initial candidate.

| Check | Expected |
| --- | --- |
| Navigate Overview, Nutrition, Sleep, Diapers and History with pointer and keyboard | Correct view opens; left/right and Home/End operate tabs; active timers continue |
| Open a capture, enter a draft, switch tabs, then choose another quick capture or Cancel | Tab navigation preserves the draft; the explicit capture switch or Cancel discards it immediately, without affecting running timers |
| Capture breastfeeding as a running timer, with a known end, and with unknown duration; create bottle, diapers and a note | Each appears with entered details; unknown duration is labeled and does not create a timer or inferred end. A second active timer and real overlaps produce distinct messages |
| Edit breastfeeding with known end, unknown duration and an active timer | Correct mode and side are selected; changes save without self-conflict, unchanged timestamps retain their precision and the active timer remains running |
| Review Overview and category views | Latest cards and recent entries reflect records; today's nutrition and diaper counts and completed sleep duration are accurate and labeled as recorded |
| Start sleep, refresh, restart only the sidecar, then stop | Timer survives, elapsed time is shown and recorded duration derives from start/end |
| Attempt a second overlapping sleep or breastfeeding and submit the same correction twice | Conflict is visible; no duplicate or silent overwrite |
| Filter History by category, load multiple pages, add a retrospective entry, edit and delete a record, then refresh | Events remain ordered by actual start and deterministic ID; loaded pages persist through refresh without duplicate entries; deletion requires confirmation |
| View a selected local day around midnight/DST; load all pages | Chronological records use local-day boundaries; only known sleep boundaries produce wake intervals |
| In Nutrition, Sleep and Diapers switch Day/Week and select a date | Week starts Monday; totals describe recorded entries, known and ongoing durations remain separate, and both-type diapers count once |
| Inspect the Sleep timeline around midnight and a DST transition | Labels use the device time zone and offset; sleeping, derived wake and unknown intervals remain distinct; an incomplete timeline is explicitly labeled |
| Review the weekly bottle, sleep and diaper charts | Different recorded daily values produce distinct zero-based bars; stacked diaper categories count combined events once, and the text lists give the same values |
| Review the overview with recent synthetic events | Elapsed values use minutes, hours/minutes or days/hours without implying that unrecorded periods are known |
| Inspect Overview with no sleep timer and with one running | No active sleep is described as not recorded, not as proof of wakefulness; the running timer remains prominent |
| At 320 and 390 CSS pixels, navigate every module tab and scroll to the final event action | Labels remain understandable, focus remains visible, and the final control can be brought above Yuvomi's mobile navigation |
| Use a second signed-in member; change permissions none/read/write and sign out | Shared changes appear; read cannot write, none and revoked sessions cannot read |
| Stop the sidecar during a draft, restore it and retry | Unavailable state is visible and draft input remains |
| Switch DE/EN, inspect module settings and buttons, navigate by keyboard, use 320 CSS px and 200% zoom | Labels and settings description are localized, buttons are compact, segmented choices and time inputs work, focus is visible and controls remain usable |
| Open Baby Care's household settings as admin and remove the child | Confirmation precedes removal; subsequent read has no child/events; explicit creation in settings starts a new child |


Record PASS/FAIL/INCONCLUSIVE for each check, the candidate hash and versions; do not record cookies, tokens, notes or personal data. This browser walkthrough does not qualify network egress or paired-display UI. No production deployment is implied.

FOOD-0001 acceptance: capture complementary food with an unknown amount and with explicit 0 g, correct and delete an entry, and verify shared history and day/week statistics. Review the separate gram chart and the generated `food-*` screenshot candidates at narrow and desktop widths, including DE/dark. Use the same consolidated browser command below; screenshots are candidates for human review, not approved pixel baselines.

For the PR #5 whole-quantity and card redesign, also verify that new decimal grams and milliliters are rejected, zero and whole quantities work, and existing fractional records can be edited without changing the amount. Review the full-page mobile and desktop candidates and DE/dark views for all five tabs, as well as event cards and statistics; confirm focus, 200% text scaling and responsive layouts. The synthetic SQLite tests cover legacy records; screenshots and the host run remain separate evidence.

For the consolidated STAT-0001 browser suite, run the established host command with the already reviewed local Playwright and Chromium installation:

```sh
(
  set -o pipefail
  mkdir -p browser-tests/.cache/stat-0001-evidence
  stat_log=$(mktemp "$PWD/browser-tests/.cache/stat-0001-evidence/qualification.XXXXXXXX.log") || exit 1
  printf 'Qualification log: %s\n' "$stat_log"
  stat_result=0
  PLAYWRIGHT_BROWSERS_PATH="$PWD/browser-tests/.cache/chromium" PATH="/opt/nodejs/node-v24.24.0-linux-x64/bin:$PATH" \
    bash deploy/qualify-mvp.sh --browser-tests 2>&1 | tee "$stat_log" || stat_result=$?
  printf 'Qualification exit: %s\n' "$stat_result" | tee -a "$stat_log" || exit 1
  exit "$stat_result"
)
```

The uniquely named, ignored log retains the preflight, before/after candidate hashes, complete Node and Playwright output, cleanup and process exit together. A failure before candidate hashing can legitimately leave the before/after fields absent. Keep the synthetic-data-only log alongside the ignored HTML report; a later run can replace the report but not this log. The resulting report contains overall views and targeted statistics-region candidates, not automatically approved references. Review Statistics in all four views at 320, 390, 768 and 1280 CSS pixels, including representative DE/dark, unknown-duration and ongoing-sleep states, keyboard focus and 200% text scaling. Record visual acceptance separately. Use the existing manual procedure above only for the remaining visual review.

For the reported STAT-0001 host run, `qualification.ReHNISY1.log` has SHA-256 `cd9d704313c048a7d971c635a1742422c6d3c8b809da2db518d3f343b7b44471` and records 63/63 Node and 12/12 Playwright tests, matching candidate before/after `f4cc091db7293861cf8b54faacf9067121ae55130eb0522605c5109bfa1d98b6`, sandboxed Chromium preflight and cleanup PASS, and exit 0. The associated local report has 54 unapproved screenshot attachments; the report itself does not contain the candidate hash. See [status](../doc/STATUS.md) for evidence scope and remaining visual review.

The subsequent host run `qualification.1WfFVNgz.log` has SHA-256 `a9aa5f67f5be7b3ea75695e7165c4ae35a846245a661a3dca737a3181e9b16d7` and records sandboxed Chromium preflight PASS, 66/66 Node and 12/12 Playwright tests, cleanup PASS, exit 0 and matching candidate before/after `83336129f7b508c99497a1d73b4373bbbb0febdd4063b0a7250f3bb8524ab442`. The report has 60 unapproved synthetic screenshot candidates and does not itself contain a candidate hash. See [status](../doc/STATUS.md) for the visual findings and evidence limitations; human visual acceptance remains open.

For the later targeted display and localization corrections, rerun the same consolidated command above. The existing browser scenarios additionally check bar and timeline geometry at 320/390 CSS pixels and DE/EN formatting with an opposing browser and number locale. Review the resulting unapproved screenshot candidates and retain the new log separately from historical evidence.

For candidate `06e1ca34dfa68fec725d10a443547ecb6bd6350404a25c5cf0a70421d6d315df`, `qualification.Q1FAtx1m.log` (SHA-256 `e5b5d93abe428b69d24bbcd7babc96c0867b73fa2e20a52750645b55893b59e0`) records sandboxed Chromium preflight PASS, 66/66 Node tests and 12/12 Playwright tests PASS, cleanup PASS, exit 0 and matching before/after hashes. The associated report does not contain a candidate hash. Human review of the unapproved screenshots remains open; see [status](../doc/STATUS.md) for the comparison with the preceding failed run and visual observations.

The owner subsequently accepted the functional qualification and all 60 screenshot candidates for this candidate. The narrow German bottle-volume label at 390 CSS pixels is a non-blocking improvement opportunity. This does not approve blocking pixel baselines, which remain dependent on demonstrated rendering reproducibility.

For the post-`660cb33` FOOD-0001 correction, inspect the new `food-composition-*` captures in scroll order: Yuvomi scrolls inside `#main-content`, so a single full-page image does not show the entire module. The added `food-legacy-*` images show synthetic historical decimal values and correction fields; `food-desktop-*-1280-de-dark` supplements desktop dark-mode coverage. Confirm the last history actions remain reachable above the mobile navigation. These are unapproved candidates, not pixel baselines.

Actual browser zoom is a separate manual host check: in a normal sandboxed Chromium window, reset zoom with Ctrl+0 and use the browser zoom controls until the browser menu explicitly reports 200%. At effective content widths of 320 and 390 CSS pixels, inspect all five tabs in German and English, including selected and unselected History, keyboard focus, touch targets, wrapping, and the last event action. Capture the displayed zoom setting and views without sensitive information. Font-size or device-pixel-ratio emulation alone is not evidence of browser zoom. Record this check separately; it is not claimed by the automated screenshots.

For the complete FOOD-0001 host qualification using the existing installation and evidence procedure:

```sh
(
  set -o pipefail
  mkdir -p browser-tests/.cache/food-0001-evidence
  food_log=$(mktemp "$PWD/browser-tests/.cache/food-0001-evidence/qualification.XXXXXXXX.log") || exit 1
  printf 'Qualification log: %s\n' "$food_log"
  food_result=0
  PLAYWRIGHT_BROWSERS_PATH="$PWD/browser-tests/.cache/chromium" PATH="/opt/nodejs/node-v24.24.0-linux-x64/bin:$PATH" \
    bash deploy/qualify-mvp.sh --browser-tests 2>&1 | tee "$food_log" || food_result=$?
  printf 'Qualification exit: %s\n' "$food_result" | tee -a "$food_log" || exit 1
  sha256sum "$food_log"
  exit "$food_result"
)
```

UX-0002 combined preview (isolated `feat/ux-0002` checkout): inspect the separate global capture surface, six tabs and overview; verify active timers, ten-at-a-time entries, labelled edit/delete icons, and dirty and unchanged Cancel/Escape/X behavior. Check future and reversed sleep times, a valid completed sleep and overlap messages without weakening validation. Inspect category metrics and the Statistics tab in day and week mode, including the shared previous/next/date controls, current-period limit, future-day labels, distinct units, chart summaries and expandable exact values. Review complete pages and scrolled content in DE/EN and light/dark on narrow and wide layouts. Confirm the technical time zone is in module settings and routine sync and child-management controls are absent from the main view. Browser Back within the SPA and Yuvomi shell navigation are not protected by a documented host leave guard; record these paths as unsupported, not PASS. The manual host script executes the Node suite but does not execute the full browser qualification. Use only synthetic preview records and terminate with `quit`.

### UX-0002: separate visual acceptance candidate

After the existing reviewed Node.js, Playwright/Chromium, Caddy and rootless Podman prerequisites are available on the host, run from the isolated UX checkout:

```sh
PLAYWRIGHT_BROWSERS_PATH="$HOME/workspace/baby-care-for-yuvomi/browser-tests/.cache/chromium" \
  PATH=/opt/nodejs/node-v24.24.0-linux-x64/bin:$PATH bash deploy/visual-acceptance.sh
```

This creates a new disposable instance and uses only synthetic events at the fixed 4 January 2027 Berlin reference time. The sidecar test clock is activated only for the verified temporary loopback process; the browser receives the same initial time. It does not change the host time or expose a test-time API. The command records candidate identity and cleanup, then creates a PNG and SHA-256 manifest ZIP in `~/workspace` only if the visual Playwright run and cleanup succeed. Its output names the archive, log and hashes. The manifest identifies measured checks and explicit gaps; the owner reviews responsive chart layout and complete content. Browser/Shell SPA navigation draft protection remains unsupported, and 200% browser zoom was deferred by owner decision. This visual run does not replace the complete Node and Playwright regression after visual approval.

### UX-0002 full technical regression

Following the owner's visual review, run the full existing Node/socket and Playwright suite on the isolated host. The suite includes the focused polling, stale-response, button-state, timeline and asset-response checks. This is a new candidate after the historical visual run, not a retroactive qualification of that screenshot hash. No browser zoom check is requested.

```sh
(
  set -o pipefail
  cd /home/ocdev/workspace/baby-care-for-yuvomi/browser-tests/.cache/ux-0002/checkout || exit 1
  mkdir -p browser-tests/.cache/ux-0002/full-evidence
  ux_log=$(mktemp "$PWD/browser-tests/.cache/ux-0002/full-evidence/qualification.XXXXXXXX.log") || exit 1
  printf 'Qualification log: %s\n' "$ux_log"
  if PLAYWRIGHT_BROWSERS_PATH="$HOME/workspace/baby-care-for-yuvomi/browser-tests/.cache/chromium" PATH="/opt/nodejs/node-v24.24.0-linux-x64/bin:$PATH" bash deploy/qualify-mvp.sh --browser-tests 2>&1 | tee "$ux_log"; then ux_result=0; else ux_result=$?; fi
  printf 'Qualification exit: %s\n' "$ux_result" | tee -a "$ux_log" || exit 1
  sha256sum "$ux_log" || exit 1
  exit "$ux_result"
)
```

The ignored HTML report includes the `module-asset-responses.json` attachment, containing only loopback asset URLs and response metadata. The previous visual manifest's empty CSS body remains unexplained unless this run or another retained source establishes its cause. Polling, button and timeline checks are PASS only if the corresponding browser tests pass in this full run. SPA-back and shell-navigation draft protection remain unsupported; display and runtime-egress qualification remain open.

For the two UX-0002 regression corrections, run the focused scenarios first and, only if they pass, the complete regression. The existing qualification script creates and cleans a separate isolated environment for each phase; Chromium sandbox and all preflights remain required. The focused phase skips the redundant Node suite; the full phase runs it, including sockets. The final candidate hashes must agree across both phases.

```sh
(
  set -o pipefail
  cd /home/ocdev/workspace/baby-care-for-yuvomi/browser-tests/.cache/ux-0002/checkout || exit 1
  unset BABY_CARE_VISUAL_OUTPUT
  mkdir -p browser-tests/.cache/ux-0002/full-evidence
  ux_log=$(mktemp "$PWD/browser-tests/.cache/ux-0002/full-evidence/qualification.XXXXXXXX.log") || exit 1
  printf 'Qualification log: %s\n' "$ux_log"
  export PLAYWRIGHT_BROWSERS_PATH="$HOME/workspace/baby-care-for-yuvomi/browser-tests/.cache/chromium"
  export PATH="/opt/nodejs/node-v24.24.0-linux-x64/bin:$PATH"
  ux_result=0
  printf 'Phase: focused browser scenarios\n' | tee -a "$ux_log"
  bash deploy/qualify-mvp.sh --browser-failures 2>&1 | tee -a "$ux_log" || ux_result=$?
  if [[ $ux_result == 0 ]]; then
    printf 'Phase: complete Node and browser regression\n' | tee -a "$ux_log"
    bash deploy/qualify-mvp.sh --browser-tests 2>&1 | tee -a "$ux_log" || ux_result=$?
  fi
  if [[ $ux_result == 0 ]]; then
    mapfile -t ux_hashes < <(awk '/^Candidate (before|after):/ {print $3}' "$ux_log")
    if [[ ${#ux_hashes[@]} != 4 || ${ux_hashes[0]} != "${ux_hashes[1]}" || ${ux_hashes[0]} != "${ux_hashes[2]}" || ${ux_hashes[0]} != "${ux_hashes[3]}" || $(grep -c '^Cleanup: PASS$' "$ux_log") != 2 ]]; then
      printf 'FAIL: candidate identity or cleanup differs across phases.\n' | tee -a "$ux_log"
      ux_result=1
    fi
  fi
  printf 'Qualification exit: %s\n' "$ux_result" | tee -a "$ux_log" || exit 1
  sha256sum "$ux_log" || exit 1
  exit "$ux_result"
)
```

The completed UX-0002 two-phase host run `qualification.jClXyVI7.log` has SHA-256 `bcbe5d128f96047b7233dfbd886a54fc4c975fb727809bebf2421f2cd6945799`. It reports focused browser 2/2, full Node/socket 85/85 and full Playwright 18/18 PASS; sandboxed Chromium, identical before/after candidate `20839f0fb25f93191d7bf6061c3a3a327d6072b55a8dd3bf57ca70e66f6a3ac6` and cleanup PASS in both phases, with exit 0. This paragraph and the final status entry were added afterward. CI must still qualify the eventual published commit. The owner-deferred actual 200% browser zoom, unsupported SPA/shell draft guard and historical empty-CSS-entry INCONCLUSIVE remain as documented in STATUS.md.

CHILD-0001 follow-up: the historical candidate `08914e98e7028154efbada231342d692af86f69534f79348e7329b48e8048d39` passed focused browser 1/1, full Node/socket 89/89 and Playwright 19/19 with sandbox, candidate identity and cleanup PASS; see STATUS.md for both log hashes and the independent report review. Its visual owner review identified mismatched synthetic browser/sidecar clocks, an unstyled child selector, prominent profile-delete buttons and unnecessary capture controls in the empty state. A later candidate addresses those findings and adds DE/dark settings and duplicate-name coverage. Run the existing `--browser-child` focused phase followed, only on success, by `--browser-tests` full qualification; require matching candidate before/after and cleanup in both phases. Produce the CHILD-only synthetic screenshot bundle and contact sheet from the successful report, and review it with an owner. Historical evidence remains associated only with `08914e9...`; the current candidate has not yet been visually accepted. The owner-deferred actual 200% browser zoom, unsupported SPA/shell leave guard and separately inconclusive display/runtime-egress qualification remain unchanged.

CHILD-0001 final owner-reported visual review has no new blockers. The technical host candidate `8399a3994ba04d2423ffbd9c1d382b42a577574f79efa6480e47244a86854af8` passed focused browser 1/1, full Node/socket 90/90 from both supported directories and Playwright 19/19; Chromium sandbox, candidate identity and cleanup passed. STATUS.md records the three log hashes and the independent report/manifest verification. These results belong to the historical working candidate before this documentation update, not automatically to any future commit. SPA/shell draft protection, display/runtime-egress qualification and a separate real Yuvomi reactivation remain open; the closed native selector can ellipsize long names and the 320 px capture area uses substantial vertical space. No blanket WCAG or automatic pixel-baseline approval is claimed.
