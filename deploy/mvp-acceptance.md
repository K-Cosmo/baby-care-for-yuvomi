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
| Use a second signed-in member; change permissions none/read/write and sign out | Shared changes appear; read cannot write, none and revoked sessions cannot read |
| Stop the sidecar during a draft, restore it and retry | Unavailable state is visible and draft input remains |
| Switch DE/EN, inspect module settings and buttons, navigate by keyboard, use 320 CSS px and 200% zoom | Labels and settings description are localized, buttons are compact, segmented choices and time inputs work, focus is visible and controls remain usable |
| Open Baby Care's household settings as admin and remove the child | Confirmation precedes removal; subsequent read has no child/events; explicit creation in settings starts a new child |


Record PASS/FAIL/INCONCLUSIVE for each check, the candidate hash and versions; do not record cookies, tokens, notes or personal data. This browser walkthrough does not qualify network egress or paired-display UI. No production deployment is implied.
