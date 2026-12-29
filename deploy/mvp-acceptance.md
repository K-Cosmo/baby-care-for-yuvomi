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
