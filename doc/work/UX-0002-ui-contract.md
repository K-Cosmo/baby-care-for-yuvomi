# UX-0002 — UI contract and wireframes

**Status: owner-directed UX-0002 implementation contract; visual acceptance remains pending.** `../UX_LOCALIZATION.md`, `../PRODUCT_CONTRACT.md`, security and architecture contracts continue to apply. This document contains the screen-specific contract; it does not replace the general UX rules. FOOD-0001 and its qualified candidate remain separate. CSV-0001 is deferred; CHILD-0001 is separately authorized under D-013.

The wireframes use German example labels and synthetic values. English labels and equivalent accessible names are required. Values are examples, not recommendations or thresholds. Boxes indicate component boundaries, not exact pixels or a mandate for nested cards.

## Global composition and responsive rules

In DOM and visual order: (1) page title **Babypflege / Baby Care**, (2) the six global capture actions in one distinct surface labelled **Erfassen / Capture**, (3) six primary tabs, (4) only the selected tab panel. For CHILD-0001, place the profile selector after the title when more than one profile is available; preserve the remaining order. All quick actions remain in the same position on every tab: **Stillen, Fläschchen, Beikost, Windel, Schlaf, Notiz**. Windel opens the dialog's kind selector. Persisted active timers remain directly operable in Overview and their category view.

At phone widths the action group and navigation wrap with consistent gaps; a symmetric 3+3 tab layout is preferred when every label fits. At wide widths the actions and tabs each fit in one row when possible. The actual content-container width, not device classification, determines columns and reflow. Do not reduce font size or touch targets to force a particular geometry. Use at least 44 × 44 CSS px for controls where applicable; maintain text scaling, visible focus, DE/EN, light/dark, reduced motion and keyboard operation. At 200% text enlargement, wrap naturally; no clipped labels, isolated letters or unnecessary horizontal overflow. Charts and tables reflow into readable components; bounded horizontal scrolling is allowed only when the data genuinely require it and must be keyboard accessible.

Remove the routine updated badge and the child-management link from the main view. Keep loading, failed refresh, denied access, expired session and recovery visibly and accessibly communicated; never present errors as zero values. Administrators manage child data only through the existing module settings. Show the technical device time zone only there; its existing effect on local day boundaries and DST remains unchanged. If no child exists, show the localized empty state without capture actions, tabs or a main-view management action; settings remain the management location for administrators with write permission. For a read-only user the empty state does not instruct them to administer profiles. The native child selector uses Yuvomi field styling, remains keyboard-accessible and is hidden when only one profile exists; inactive profiles remain selectable for history. Settings list profile names and status with a compact, labelled delete icon and explicit confirmation.

Main navigation uses accessible tablist/tab/tabpanel relationships, left/right, Home/End and logical focus order. Selected state is visible beyond color. Actions disabled by read-only access or an in-flight write remain clearly explained; server-side authorization remains authoritative.

## Smartphone wireframes: all six primary tabs

The complete global shell is repeated below to establish position and content order. `[✎]` and `[🗑]` represent directly accessible edit and delete icon buttons, not decorative text. Sections may scroll within the Yuvomi content area; global actions and tabs are not duplicated inside a panel.

### 1. Übersicht / Overview

```text
Babypflege
┌ Erfassen ──────────────────────────────────────┐
│ [Stillen]  [Fläschchen] [Beikost]             │
│ [Windel]   [Schlaf]     [Notiz]               │
└────────────────────────────────────────────────┘
[Übersicht]  [Ernährung]  [Schlaf]
[Windeln]    [Tagesverlauf] [Statistik]

Aktive Timer · only when at least one exists
┌ Schlaf läuft · 35 Min.        [Stoppen] [✎] ┐
└──────────────────────────────────────────────┘
Heute im Überblick
┌ Letzte Mahlzeit vor   1 Std. 10 Min. ┐
└──────────────────────────────────────┘
┌ Windelwechsel gesamt  3              ┐
└──────────────────────────────────────┘
┌ Schlafzeit gesamt      1 Std. 20 Min. ┐
└───────────────────────────────────────┘
┌ Wachzeit gesamt        Nicht erfasst  ┐
└───────────────────────────────────────┘
Einträge heute
┌ Birne                  35 g   [✎] [🗑] ┐
│ Beikost · 10:30                         │
└─────────────────────────────────────────┘
[up to ten items initially]
[Weitere zehn Einträge anzeigen] (only if more exist)
```

The first metric is elapsed time since the latest recorded meal began. Diapers count recorded changes today; sleep is documented completed plus ongoing duration within today; wake is the sum of reliably derived intervals between known sleep boundaries. Missing data are not displayed as zero; a bounded incomplete sleep timeline is explicitly incomplete. Do not infer waking from unknown intervals. Omit the entire active-timers section when none exists. The former Overview "Zuletzt erfasst" section is removed. Today's entries are ordered by actual start descending, then deterministic ID; initially show at most ten, reveal ten more per activation, keep the button hidden when exhausted and reconcile refresh without duplicates or silently skipping previously shown entries.

### 2. Ernährung / Nutrition

```text
Babypflege
┌ Erfassen ──────────────────────────────────────┐
│ [Stillen]  [Fläschchen] [Beikost]             │
│ [Windel]   [Schlaf]     [Notiz]               │
└────────────────────────────────────────────────┘
[Übersicht]  [Ernährung]  [Schlaf]
[Windeln]    [Tagesverlauf] [Statistik]

Heute · Ernährung
┌ Fläschchen getrunken    90 ml ┐
└───────────────────────────────┘
┌ Erfasste Stilldauer     15 Min. ┐
└─────────────────────────────────┘
┌ Beikostmenge            35 g   ┐
│ 1 Mahlzeit · 0 Mengen unbekannt │
└────────────────────────────────┘
┌ Stillen                 1      ┐
│ 0 Dauern unbekannt · 0 laufend │
└────────────────────────────────┘
Ernährungsverlauf · heute
┌ Birne                  35 g  [✎] [🗑] ┐
│ Beikost · 10:30                  │
└──────────────────────────────────┘
┌ Fläschchen             90 ml [✎] [🗑] ┐
│ Formula · 09:00                  │
└──────────────────────────────────┘
[partial-data indication or empty state if applicable]
```

During stage B, present breastfeeding meal counts and sides as a compact graphic, and bottle/food facts as grouped metrics and suitable compact daily graphics only when existing data support them. Do not leave a permanent `Laufend bisher: 0 Min. · Dauer unbekannt: 0` text line: actual unknown durations and running timers remain visible within the relevant components. Shared metrics, chart and summary components must apply consistently to categories and Statistics. Food grams and bottle ml never combine. The count of complementary-food meals and known amount have distinct names, including the known long-label overflow case. Unknown amount, zero amount, active breastfeeding duration and unknown duration remain distinct. Today metrics use complete aggregation, not history-page length.

### 3. Schlaf / Sleep

```text
Babypflege
┌ Erfassen ──────────────────────────────────────┐
│ [Stillen]  [Fläschchen] [Beikost]             │
│ [Windel]   [Schlaf]     [Notiz]               │
└────────────────────────────────────────────────┘
[Übersicht]  [Ernährung]  [Schlaf]
[Windeln]    [Tagesverlauf] [Statistik]

Schlafstatus
┌ Schlaf läuft · 35 Min.           [Stoppen] [✎] ┐
└────────────────────────────────────────────────────┘
┌ Dokumentierter Schlaf heute  1 Std. 20 Min. ┐
└─────────────────────────────────────────────┘
Bekannte Wachzeiten
┌ 08:15–09:00 · 45 Min.             │
│ Aus bekannten Schlafgrenzen abgeleitet │
└───────────────────────────────────────┘
Schlafverlauf · heute
┌ Schlaf · 07:30–08:15   45 Min. [✎] [🗑] ┐
└────────────────────────────────────┘
[unknown / incomplete-history explanation if applicable]
```

If no sleep timer exists, say no active sleep is recorded; do not assert waking. Show wake intervals only when both boundaries are known. Active sleep keeps direct stop/edit; completed sleep uses the same direct icon buttons as other cards.

### 4. Windeln / Diapers

```text
Babypflege
┌ Erfassen ──────────────────────────────────────┐
│ [Stillen]  [Fläschchen] [Beikost]             │
│ [Windel]   [Schlaf]     [Notiz]               │
└────────────────────────────────────────────────┘
[Übersicht]  [Ernährung]  [Schlaf]
[Windeln]    [Tagesverlauf] [Statistik]

Letzter Wechsel
┌ Nass und Stuhl · 10:15          [✎] [🗑] ┐
└─────────────────────────────────────┘
Heute
┌ Wechsel gesamt       3             ┐
│ Nass 1 · Stuhl 1 · Beides 1       │
└────────────────────────────────────┘
Windelverlauf · heute
┌ Nass und Stuhl · 10:15          [✎] [🗑] ┐
└─────────────────────────────────────┘
[partial-data indication or empty state if applicable]
```

A combined event contributes once to the total; it is not also counted as a separate wet and stool event.

### 5. Tagesverlauf / Day history

```text
Babypflege
┌ Erfassen ──────────────────────────────────────┐
│ [Stillen]  [Fläschchen] [Beikost]             │
│ [Windel]   [Schlaf]     [Notiz]               │
└────────────────────────────────────────────────┘
[Übersicht]  [Ernährung]  [Schlaf]
[Windeln]    [Tagesverlauf] [Statistik]

Tagesverlauf
Datum      [28.03.2026       ▾]
Kategorie  [Alle             ▾]
┌ Birne                  35 g [✎] [🗑] ┐
│ Beikost · 10:30                 │
└─────────────────────────────────┘
┌ Nass und Stuhl · 10:15      [✎] [🗑] ┐
└─────────────────────────────────┘
┌ Schlaf · 07:30–08:15  45 Min. [✎] [🗑] ┐
└───────────────────────────────────┘
[Weitere laden]  [partial / loading / empty / error]
```

Order by actual start instant newest first, with the established deterministic ID tie-breaker, across filters, pagination, corrections and refresh. Preserve keyset behavior and explicit incomplete/filtered states. Each event supports correction and deletion in place.

### 6. Statistik / Statistics

```text
Babypflege
┌ Erfassen ──────────────────────────────────────┐
│ [Stillen]  [Fläschchen] [Beikost]             │
│ [Windel]   [Schlaf]     [Notiz]               │
└────────────────────────────────────────────────┘
[Übersicht]  [Ernährung]  [Schlaf]
[Windeln]    [Tagesverlauf] [Statistik]

[Tag] [Woche]       (shared period selector)
[‹]   28. März 2026   [› disabled at today]
[Kalender ▦] (opens the date picker)
[Ernährung] [Schlaf] [Windeln]  (secondary category selector)

[selected category only]
┌ Fläschchen getrunken    90 ml ┐
└───────────────────────────────┘
┌ Beikostmenge            35 g  ┐
│ 1 Mahlzeit · 0 unbekannt      │
└───────────────────────────────┘
[chart card only where existing data support it]
```

Period controls always precede the secondary category controls and apply to all three categories. Selecting another category retains the current period and renders only that category. Statistics has no event editing or deletion.

## Wide desktop wireframes

Each selected panel is framed by the same full-width shell. Cards may form columns only when their content fits; reflow retains the phone order above. Dialogs are centered with a readable max-width, while long dialog content scrolls inside the dialog. No layout choice depends on device identity.

```text
Babypflege
┌ Erfassen: [Stillen] [Fläschchen] [Beikost] [Windel] [Schlaf] [Notiz] ┐
└───────────────────────────────────────────────────────────────────────┘
[Übersicht] [Ernährung] [Schlaf] [Windeln] [Tagesverlauf] [Statistik]

ÜBERSICHT: [active timer + Stop/Edit                         ]
           [last meal elapsed] [diaper total] [sleep total] [known wake total]
           [today's entries: 10 initially, reveal 10 more] [✎] [🗑]

ERNÄHRUNG: [bottle ml] [breastfeeding duration] [food g/count] [unknown]
           [today's nutrition event cards in chronological order [✎] [🗑]      ]

SCHLAF:    [active timer + Stop/Edit] [recorded duration]
           [known wake intervals]    [sleep event cards [✎] [🗑]                ]

WINDELN:   [latest diaper [✎] [🗑]] [today total with wet/stool/both details]
           [today's diaper event cards [✎] [🗑]                                ]

VERLAUF:   [date] [category filter]
           [chronological event cards [✎] [🗑]                                 ]
           [load more / partial indication]

STATISTIK: [Tag] [Woche] [‹] period [›] [Datum wählen]
           [Ernährung] [Schlaf] [Windeln]
           [selected category's metric cards                            ]
           [chart card, title/unit/axis/values/summary/disclosure       ]
```

## Statistics: concrete day and week examples

### Day: selected sleep category

```text
[Tag selected] [Woche]    [‹] 28. März 2026 [›]
[Kalender ▦] (opens the date picker)
[Ernährung] [Schlaf selected] [Windeln]
┌ Dokumentierter Schlaf   1 Std. 20 Min. ┐  ┌ Laufend   15 Min. ┐
└────────────────────────────────────────┘  └───────────────────┘
┌ Schlafverlauf · Stunden                                      ┐
│ 00:00        06:00        12:00        18:00        24:00  │
│ [unknown][recorded sleep][derived wake][ongoing][unknown]   │
│ Schlaf · Laufend · Abgeleitete Wachzeit · Nicht bekannt      │
│ Erfasst: 1 Std. 20 Min. · laufend: 15 Min.                 │
│ ▸ Exakte Abschnitte und Zeitangaben                          │
└──────────────────────────────────────────────────────────────┘
```

The timeline derives only from documented boundaries and explicitly labels incomplete bounded responses. DST days show unambiguous offset labels when needed. On an empty day, show a clear empty state inside the relevant surface; no bars or sleep/wake intervals are fabricated. Day nutrition and diaper views show metrics, and render a day graphic only if the existing API supplies appropriate data; no new API is introduced merely to make a chart.

### Week: selected nutrition category

```text
[Tag] [Woche selected]    [‹] 23.–29. März 2026 [›]
[Kalender ▦] (opens the date picker)
[Ernährung selected] [Schlaf] [Windeln]
┌ Fläschchen getrunken  390 ml ┐ ┌ Beikostmenge  110 g ┐
│ 4 Mahlzeiten                 │ │ 3 Mahlzeiten · 1 unbekannt │
└──────────────────────────────┘ └───────────────────────────┘
┌ Fläschchenmenge pro Tag · ml                                ┐
│ ml   120 ┤      ●───●                                      │
│       60 ┤  ●──╯     ╲──●                                  │
│        0 ┼──────────────────────────────────────────────    │
│           Mo    Di    Mi    Do    Fr    Sa    So            │
│ Summe: 390 ml · 4 erfasste Mahlzeiten                       │
│ ▸ Exakte Tageswerte                                          │
└──────────────────────────────────────────────────────────────┘
┌ Beikostmenge pro Tag · g                                    ┐
│ [separate line, weekday axis and selectable exact data points] │
│ Bekannt: 110 g · 1 Menge unbekannt                          │
│ ▸ Exakte Tageswerte und unbekannte Mengen                    │
└──────────────────────────────────────────────────────────────┘
```

The illustrated values are schematic; charts must show the exact actual result. Bottle ml and food g never share an axis or sum. Weekly sleep and diaper categories show their own metric cards and separate charts: documented sleep duration by day, ongoing sleep separately; diaper totals with combined events counted once. Each chart has its own surface, title, optional concise explanation, unit, relevant axes, directly legible values, compact deterministic summary and a native keyboard-accessible `details`/`summary` for exact values. Do not show permanent duplicate full data lists or unstructured prose between surfaces.

Day navigation and the date picker stop at today in the device time zone. Week navigation stops at the current Monday–Sunday week; next is disabled at the limit. The picker accepts dates through today, and maps the chosen day to its Monday-based week when Week is selected. Switching modes retains an allowed anchor date; crossing midnight refreshes the limit. The current week displays Monday through Sunday, but later days are marked **future**, not zero, missing, or recorded. Current-day future hours remain unknown. Local-calendar stepping and explicit UTC-offset boundaries preserve DST, month and year transitions; stale responses after a period/category change are discarded. Unknown food quantities and breastfeeding durations, ongoing durations, no recorded events, actual recorded zeros and errors are never conflated. No medical assessments, recommendations or AI-generated interpretation.

## Event card and directly accessible icon actions

```text
┌ Birne                         35 g   [✎] [🗑] ┐
│ Beikost · 28. März, 10:30                     │
│ Optionale Notiz                               │
└───────────────────────────────────────────────┘
```

Show edit and delete directly as icon-only buttons on event cards in Overview, category views and Day history. Use Yuvomi-compatible Lucide `pencil` and `trash-2`, consistent placement, localized event-specific accessible names, localized tooltips, visible focus and at least 44 × 44 CSS px touch targets. Delete still requires confirmation and existing permission/revision checks. Active timers keep a directly visible Stop action and edit icon; persisted timer behavior remains unchanged. Statistics has no event actions. No ellipsis menu or menu-overlay logic remains; keep focused actions stable during refresh where possible and announce when their event disappears.

## Capture and correction dialog

```text
┌ Beikost erfassen                                      [×] ┐
│ Zeitpunkt        [28.03.2026 10:30]                       │
│ Lebensmittel     [Birne                         ]          │
│ Menge (g)        [35            ]  optional                │
│ Notizen          [                               ]         │
│ [localized validation or failed-request message]           │
│                                [Abbrechen] [Speichern]     │
└────────────────────────────────────────────────────────────┘
```

Use a module-owned native HTML `<dialog>` / `showModal()`, Yuvomi tokens and documented button/shell conventions. Yuvomi's shared modal helper is internal and not a documented stable extension import; do not import it or assume its CSS classes are a stable contract. Provide an accessible name, initial focus, focus containment, focus restoration, `Escape`, a visible close control, appropriate background inertness and an internal scroll region when needed. Desktop fields use one or two logical columns; mobile uses one column. Notes occupy their own row; actions form a separate footer with Save primary and content-sized desktop buttons. No action may be hidden behind host navigation or a keyboard.

The close control in the header is a labelled X icon; Cancel and Save remain in the footer. Recorded durations use the application language, show minutes below one hour and days, hours and minutes as applicable, and omit unnecessary zero components. Unknown duration is never shown as zero. Future event times and an end before the start receive distinct actionable validation messages; the existing server checks and overlap protection remain authoritative.

Exactly one edit/capture state may exist. Dirty means a user-editable value differs from its initialized value; merely opening or focusing the form is not dirty. For **Cancel, Escape, close, switching to another capture and other module-controlled transitions**: an unchanged form closes/switches immediately; a changed form requires confirmation before discarding. Declining confirmation keeps the same dialog, values and focus context; accepting discards that single draft and completes the requested transition. There are no hidden or parallel drafts. A different quick action can be selected after closing the modal or through an accessible explicit switch, but it never silently discards changes. This intentionally supersedes the earlier UX-0002 proposal and current FOOD-0001 behavior that discarded a switched capture without confirmation.

For browser reload and window/tab close, use the browser's standard `beforeunload` mechanism only while a dirty form needs protection; remove the listener when the form becomes clean and when the module is disposed. The browser controls whether and how a warning is shown. Browser Back within the SPA and Yuvomi shell navigation do not have a documented module leave-guard interface in Yuvomi 2.102.0, so complete draft-loss protection on those host-controlled paths is **not guaranteed**. This is an open upstream dependency, not a PASS. Do not introduce internal imports, browser-history manipulation, global router hooks or persistence of drafts as a workaround.

A failed save preserves every value and shows a localized error. While a write is in flight, prevent conflicting submissions, dismissal and action switches until its result is known. Persisted timers continue independently. Preserve event IDs, revisions, unchanged precise timestamps and legacy quantity values, validation, duplicate-submission protection and CSRF. If the actor changes or session is revoked, never send a draft under another identity: immediately disable submission and remove or securely clear the prior actor's data when identity changes, with a clear message; do not expose one user's draft to another. Same-actor temporary failures retain the draft where safe. Destructive event or child-data deletion still requires confirmation.

## Component and visual system contract

- **Metrics:** one clear surface per group, short label and prominent value, with unit attached. Related counts, unknown amounts and qualifiers belong inside the relevant card, not detached prose. Reflow labels and columns before clipping; specifically verify `Beikostmahlzeiten` at 390 px and long translations.
- **Events:** one compact surface per event; food name or event type is primary; time, notes and secondary attributes are subordinate; amounts and units stay together. The same direct icon actions and semantic hierarchy apply everywhere. Avoid nested cards.
- **Charts:** each has its own card, title, unit, axes, directly legible values and deterministic summary; exact values remain accessible via a native disclosure. Use HTML/CSS/SVG and visual plus textual distinctions; no chart library or misleading blank/zero points.
- **Tables:** when tabular information is needed, place it on its own surface with a visible title, column header row, aligned values and recognizable row separation. Use semantic table markup; reflow into labelled rows on narrow screens or provide a deliberately bounded, keyboard-operable scroll region only if unavoidable.
- **Forms:** labels remain associated and close to controls, neutral boundaries, meaningful field-specific errors, consistent control heights and an action footer. Use segmented controls with equal weight where appropriate; no orphan segment.
- **Empty states:** inside the relevant panel/component, concise category-specific language and an appropriate next action only when the user has permission. Separate no records, unknown data and partial loading.
- **Errors:** localized, visible and programmatically announced near the affected surface or dialog; retain inputs and provide retry when applicable. Never replace an error with a zero metric or false success.
- **Tokens:** reuse documented Yuvomi composition, typography, spacing, surfaces and buttons; restrained category cues, focus, selection, disabled and loading states must work in light/dark without relying on color alone. Group related information without decorative or redundant nested cards.

## Supported building blocks and data boundaries

Yuvomi `MODULES.md` documents `page-toolbar`, `page-toolbar__title`, `app-page__body`, `page-section`, `page.composition`/`page.width`, Lucide menu icons and module i18n. The documented import facades are `/api.js`, `/i18n.js` and `/utils/html.js`; internal Yuvomi modal, tab and date-picker implementations are not stable module imports. Existing buttons and design tokens guide appearance; module-local CSS and native elements cover unsupported behavior. No core modification or new dependency is planned.

Reuse existing same-origin API, authorization, CSRF, SQLite data, polling, `time.js` local/DST boundaries and `summary.js` exact quantity formatting. The statistics API already provides one to seven complete day aggregates, bounded timeline completeness, exact amount strings and `asOf`; do not derive totals from paginated history. No additional endpoint is introduced solely for graphics. CHILD-0001 uses a fresh schema 3 and rejects incompatible older databases as specified by D-013; no legacy migration is performed. If a necessary behavior is unsupported, document the concrete gap before proposing changes. Request generation, selected tab/category/period and `signal` lifecycle must prevent stale or aborted responses from replacing the current view; do not create duplicate polling loops.

## Acceptance criteria

- **Architecture and composition:** all six global actions precede six primary tabs on every view; exactly one primary panel is visible; when Statistics is selected, exactly one statistics category is visible. The capture actions occupy a shared, visually distinct surface labelled Erfassen / Capture. All six views, the single shared period selector and the component order match these wireframes. No full historical statistics occur in category views; no routine updated badge, main-view child management or main-view technical zone appears.
- **Component structure:** event cards, metrics, tables, dialogs, empty/error states and every chart visibly follow the specified surfaces, hierarchy, grouping and units. No unstructured lines separate cards from charts, no redundant permanent exact-value lists, and no clipped `Beikostmahlzeiten` label. The owner reviews both complete page composition and scrolled content, not only isolated screenshots.
- **Interaction and data:** every event card offers accessible direct icon-only edit/delete without an ellipsis menu, deletion is confirmed, active timers retain direct controls, and statistics never edit events. Verify dirty and unchanged forms for Cancel, Escape, close, switch and module-controlled transitions; verify listener registration/removal for reload and close where the browser supports it, and record SPA Back and Yuvomi shell navigation as unsupported rather than PASS; failed saves, concurrent writes, actor changes, permissions and persisted timers. Preserve exact historical values, revisions, timestamps and pagination.
- **Statistics:** day cannot move past today; week cannot move beyond current week; future days in it remain visibly future. Verify shared selector state, no false zeros, unknown and ongoing data, corrections/deletions, all categories, exact food/bottle units, overlap, partial timeline, DST, week/year transitions and discarded stale responses.
- **Accessibility and responsiveness:** DE/EN, light/dark, keyboard and screen-reader semantics, icon-action/dialog focus and dismissal, 44 px controls, 320/390/768/1280 CSS px, actual container widths and 200% text enlargement; no isolated letters, clipping, horizontal overflow or obscured actions. Use the existing Node and Playwright suites and one consolidated synthetic host/browser review. Screenshot candidates require human review and never become approved pixel baselines automatically.

## Implementation plan and affected files after approval

1. Restructure `modules/baby-care/index.js` for one action region, six primary tabs, a secondary statistics selector and shared period state; keep one polling/lifecycle path. Move technical zone information to `modules/baby-care/settings.js`.
2. Adapt existing form state to the native dialog and event cards to directly accessible icon actions. Implement dirty confirmation uniformly, preserving authorization, concurrency, timer and error behavior.
3. Consolidate complete historical aggregation under Statistics, retain compact current-day category summaries, and implement chart/card/table surfaces. Adjust `style.css`, `locales/de.json` and `locales/en.json`; update `time.js`/`summary.js` only where a demonstrated need requires it.
4. Extend focused `sidecar/test/ui.test.js`, locale/time tests and existing `browser-tests/tests/mvp.spec.js`; retain backend/API/SQLite tests and all CI/security gates. Update `deploy/mvp-acceptance.md` and applicable documentation alongside the implementation.

Consistency review: the draft follows the general principles in `UX_LOCALIZATION.md` and recorded-data/DST, privacy, permissions and quantity semantics in `PRODUCT_CONTRACT.md`. No product, data, API or security contract change is currently required. The dirty-confirmation rule is an explicit UX change from the currently implemented capture-switch behavior and requires updating affected tests and acceptance wording during implementation; it does not authorize changing FOOD-0001 now. If the existing normative text or real API proves insufficient during implementation, propose the smallest affected contract update before changing it. The prior 200%-browser-zoom deferral for FOOD-0001 does not remove UX-0002's general 200% text-reflow requirement.


## Proposed upstream module leave-guard capability (not submitted)

An extension with an unsaved form needs a documented host-owned way to ask before Yuvomi changes pages, including sidebar, mobile navigation, command palette and SPA Back. A future module render context could optionally expose a supported way to register an asynchronous leave decision while the module is mounted. Registration should identify only the current module instance; it must return an explicit deregistration function and be automatically removed on the provided abort signal or module teardown. The host should invoke the guard before navigation, allow the module to confirm or decline, retain the current route and focus when declined, and handle browser-history reconciliation itself. Identity/session termination and security-driven redirects need an explicit policy that prevents one user's draft becoming visible to another. Page reload/tab close remain browser-dependent `beforeunload` behavior. This is a requested capability, not a claimed Yuvomi 2.102.0 API; no public issue has been created.

Owner UX-0002A review supersedes earlier overview, capture-heading and context-menu directions: implement the revised overview, ten-item reveal and direct icon buttons first; the shared nutrition and statistical component redesign remains UX-0002B after the next interactive A review. No new API or dependency is authorized.

## Owner-directed chart and refresh refinement

Replace weekly bars with separate native line charts for completed sleep (hours), bottle ml, complementary-food g and total diapers. Draw straight lines only between adjacent known days; show actual zero points, never future or missing points. Each accessible point exposes the exact unrounded day value by pointer, touch and keyboard; retain a compact summary and native details for exact values. A food day with any unknown amount is not a complete daily amount and breaks the line. Show breastfeeding sides as a ring using meal counts, with left/right/both/unknown counts and percentages in a text legend; an empty set has no fictitious ring. Sleep-day intervals remain the documented sleep/derived-wake/ongoing/unknown timeline. Use module-local semantic pastel colors plus shape, pattern, labels and contrast, never color alone.

Group day/week selection, adjacent period arrows, the centered date or Monday–Sunday range and a calendar disclosure as one control. The date field is not permanently displayed. Primary capture says Start for a new active breastfeeding or sleep timer; completed events and corrections say Save. Stopping a timer stays explicit.

Polling is a 30-second module-owned refresh of session/permissions (`/csrf`), profiles, selected-child active/latest events, loaded history pages, today pages and selected statistics. Writes, retry and date/filter/period changes trigger their relevant updates; the one-second clock updates displayed active durations. Polling remains enabled while hidden, subject to browser timer throttling; there is no special visibility transition. Module abort removes timers/listeners and aborts in-flight requests. Open dialogs and drafts remain intact except the existing identity/permission safety rules. Render unchanged data without replacing the existing cards or statistics; preserve focus and never infer host-navigation draft protection.

UX-0002C owner direction supersedes the earlier chart-scroll allowance: all seven weekdays and the entire weekly plot remain visible without horizontal scrolling at 320 and 390 CSS pixels. The earlier separate day controls are superseded by the UX-0003 in-plot targets; pointer or touch on the plot selects the nearest recorded day. Missing and future days remain distinguishable and are never turned into zeros. The breastfeeding ring shows the total in its center and four explicitly colored, text-labelled legend entries. The displayed period opens the native calendar disclosure; compact mobile capture keeps six accessible actions. These changes remain subject to browser verification and owner visual review.


## UX-0003 owner-directed visual refinement

The child selector remains a native select with an explicit localized caption and visible chevron; duplicate names remain disambiguated and the selector remains hidden for a single profile. Weekly line charts retain seven weekday labels and the exact-value disclosure. Use a zero-based, evenly spaced rounded axis; counts use integer intervals and sleep uses time-oriented intervals. Axis presentation never changes recorded values or aggregates. The in-plot focusable targets provide exact localized date and value, a point highlight, vertical guide and a bounded tooltip for pointer, touch and keyboard. Remove the former separate weekday buttons and live text row; unchanged polling must preserve the current chart and focus. Missing, unknown and future values remain gaps. Period mode and previous/date/next form cohesive controls, with a return to the current day or week. The visible period opens the existing date picker. The breastfeeding graphic is titled Breast side / Brustseite. These directions supersede the earlier separate-button and readout design; all data, security and draft-protection rules remain in force.

Owner UX-0003 closing review: at narrow widths, previous and next period controls remain beside the date in a three-column layout, preserving 44-pixel targets and keyboard focus. A localized compact week range may wrap in the center; both years remain explicit across a year boundary, and the calendar control exposes the complete range to assistive technology. Desktop presentation and calendar/day-boundary semantics remain unchanged.

## UX-0004 supersession

The capture actions no longer have an enclosing card. The native child selector has no visible caption; it retains a localized accessible name, a visible chevron and a safe local avatar or initial. The breastfeeding ring uses two segments (left and right, each including both) with a side-assignment total; unknown is separate. Capture suggestions and derived wake cards follow the current product contract.

## UX-0004 final owner refinement

The capture heading is outside the card containing only the six actions, superseding the earlier no-card direction. Food names use a filtered accessible combobox overlay; quantity suggestions occupy a single measured adaptive row. The breast-side ring keeps its accessible assignment total, with unknown as a grey third legend entry. Wake cards say wake phase and calculated, and a current wake hides the empty-timer notice. Chart tooltips contain a short localized date and exact value; detailed breakdown remains available in the exact-values disclosure.
