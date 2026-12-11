# SATAT — full UI/UX audit (11 Dec 2026, branch `fix/ui-ux-sweep`)

How it was found: five parallel code audits (shell/landing, Today/Orbit/Settings, Plan, Fuel, Train/onboarding) that re-checked both earlier lists (`UI-UX-BUGS-2026-12-10.md`, `UI-UX-AUDIT-2026-12-11.md`), plus a live pass with a measuring script on every signed-in screen at 375 px, light and dark.

Live measurements before fixes (375 px, light):

| Screen | Text < 12 px | Low-contrast text | Tap targets < 44 px | Sideways overflow |
|---|---|---|---|---|
| Today | 67 | 81 | 66 | none |
| Plan | 38 | 16 | 28 | **yes, toolbar 461 px wide** |
| Train | 26 | 5 | 8 | none |
| Fuel | 27 | 15 | 15 | none |
| Settings | 16 | 25 | 13 | none |
| Orbit | 4 | 1 | 11 | none, 1 unlabelled button |

Corrections to the code audits: several agents reported "dark text on dark background" (Fuel, Plan, Train headings and sheets). The live check disproves that: `styles/app-shell.css` remaps the hard-coded hex classes in dark mode. Those items are dropped. The real dark-mode problems found live are contrast ones (dark muted grey 3.5–4.3:1, sage "10%" at 2.5:1).

Status key: **Fix** = in this branch · **Done** = already fixed earlier on `fix/mobile-sheet` · **Later** = needs a decision, a download or a bigger redesign (listed at the end).

---

## 1. Whole app (tokens, accessibility, shell)

| id | sev | Issue | Status |
|---|---|---|---|
| G1 | P1 | Muted grey `#8C857B` is 3.3:1 (needs 4.5:1); dark muted `#6E7872` 3.9–4.3:1 | Done |
| G2 | P1 | White on coral `#E05A47` buttons is 3.7:1; coral text on cream 3.3–3.5:1 | Done |
| G3 | P1 | 675 places use 8–11 px text (nav labels, eyebrows, chips, set headers) | Fix (12 px floor) |
| G4 | P1 | Pinch-zoom disabled (`maximumScale: 1`) | Done |
| G5 | P1 | Phone inputs at 12–14 px make iOS zoom on focus | Fix (16 px on phones) |
| G6 | P1 | Header bell and avatar 32 px; menu rows ~36 px; toast dismiss ~34 px; sheet close 40 px | Done |
| G7 | P1 | Bottom nav pills fixed 64 px in a 5-column grid overlap at 320 px | Done |
| G8 | P1 | No `error.tsx`, `global-error.tsx`, `not-found.tsx`: crashes and bad URLs show Next's white default page | Done |
| G9 | P1 | Product tour: not a dialog, no Escape/focus, backdrop tap kills it for good, Next clipped on short screens, second `<h1>`, labels "Tasks/Workout/Diet" vs nav "Plan/Train/Fuel" | Done |
| G10 | P1 | Orbit on phones hides the header: no avatar, no Settings, no Sign out | Done |
| G11 | P1 | NotificationBell: a service-worker failure after "Allow" shows "Notifications blocked" (false); crossed-out bell before ever asking | Done |
| G12 | P2 | Error toasts announced politely and vanish in 3.5 s; duplicates stack | Done |
| G13 | P2 | Skeletons not announced (`role="status"` missing); Orbit and Settings have no `loading.tsx` | Done |
| G14 | P2 | Account menu: no Escape, no outside close, no `aria-haspopup` | Done |
| G15 | P2 | Connection-error screen: grey 12 px text at 2.3:1, jargon, Firebase-console hint shown to users | Done |
| G16 | P2 | `/design-system` public and indexable | Done |
| G17 | P2 | PWA manifest splash is dark while the app opens light; `orientation` locked to portrait | Done |
| G18 | P2 | Track sheet copy is jargon ("Instant Capture", "Execution Studio", "Unified Copilot") | Done |
| G19 | P2 | Sidebar fake "OS v2.4" badge and filler "Account connected" card | Done |
| G20 | P2 | Landing shows "Start free" + "Sign in with Google" to signed-in users; double tap fires two sign-ins | Done |
| G21 | P2 | Landing mounts mobile and desktop trees together: duplicate h1/ids, desktop anchor links point at the hidden copy | Later (restructure) |
| G22 | P2 | 61 Unsplash hot-linked images, mostly no fallback (alt text spills) | Fix fallback · self-hosting = Later |
| G23 | P2 | `metadataBase` falls back to a domain that doesn't resolve | Later (needs your real domain) |
| G24 | P2 | Hard-coded "Ayush" as the fallback name (Today, onboarding reveal) | Done |
| G25 | P2 | Dead code: `ActivityHeatmap.tsx`, `DayMomentumProgress.tsx`, `ThemeSwitcher.tsx` | Done |

## 2. Today (Home)

| id | sev | Issue | Status |
|---|---|---|---|
| H1 | P0 | One failed read shows 0 kcal, empty plan, 0-day streak as if real; no error, no Retry | Done |
| H2 | P1 | Week-day buttons have no name ("T 3"), selection by colour only; on phones a tapped day stays "hovered" cream in dark mode | Done |
| H3 | P1 | Task tick 28 px, every one labelled "Toggle task completion"; failed update rolls back silently | Done |
| H4 | P1 | Icon-only link (20 px) on the workout card with no name | Done |
| H5 | P1 | Default calorie target 2000 on Today, 2200 in the chart | Done |
| H6 | P1 | Chart "Strength ↑ +4.2%" is invented (`sessions × 4.2`) | Done |
| H7 | P1 | 30D/90D chart plots only 7 days and keeps "Weekly" title and M–S labels | Done |
| H8 | P2 | Workout with no duration shows "45 MIN" | Done |
| H9 | P2 | "Log first meal" shown 3 times for a new user | Done |
| H10 | P2 | Canned "Mindful Whisper" note; "Based on your log" pill on fixed text | Done |
| H11 | P2 | Jargon: "Circadian alignment", "Target protein synthesis", "Chronological biological & cognitive execution cadence" | Done |
| H12 | P2 | "1 tasks" in chart tooltip; raw ISO date in desktop subtitle | Done |
| H13 | P2 | Week strip and "today" frozen at mount (stale after midnight) | Done |
| H14 | P2 | Bento cards fixed `h-[244px]` clip with bigger text | Done |
| H15 | P2 | Range chips 23 px tall, no `aria-pressed`; chart is `aria-hidden` but contains focusable bars | Done |
| H16 | P2 | "2 of 3 Done" is unclear and stays "Today's rhythm" on past days | Done |
| H17 | P2 | `select-none` on Today/Settings/Orbit cards blocks copying | Done |
| H18 | P2 | Emoji not hidden from screen readers ("fire 0d") | Done |
| H19 | P2 | Daily rituals exist only on desktop | Later (design) |
| H20 | P2 | Heatmap cells unnamed buttons, 10 px | Fix (labels) |

## 3. Plan (Tasks)

| id | sev | Issue | Status |
|---|---|---|---|
| T1 | P1 | Failed load shows "No tasks scheduled" — looks like data loss; first paint flashes empty state | Done |
| T2 | P1 | Editing a task closes the sheet before the write; on failure the edits are lost | Done |
| T3 | P1 | Every new task defaults to "High"; no "none" option; editing a no-priority task makes it High | Done |
| T4 | P1 | Completing by mis-tap has no Undo | Done |
| T5 | P1 | Toolbar (Schedule/History + date pill) 461 px wide in 375 px — "Today" cut off (live) | Done |
| T6 | P1 | Focus timer fills the first screen even with no tasks; hero names a task from another date | Done |
| T7 | P1 | Workspace create and empty-state quick-add buttons have no double-tap guard | Done |
| T8 | P1 | Workspace cards are clickable `div`s (no keyboard/screen reader) | Done |
| T9 | P1 | History stats invented: "24 day streak" literal, 85 % with no tasks, "25m logged", "Orbit auto-logged N blocks" | Done |
| T10 | P1 | Card controls 32/32/36 px; trash 2.4:1 contrast | Done |
| T11 | P2 | Week arrows 19×24, Yesterday/Today chips 20 px, timer chips 21 px | Done |
| T12 | P2 | Completed-from-overdue task vanishes from view | Later |
| T13 | P2 | Date input has no min; clearing it saves an empty date | Done |
| T14 | P2 | No `maxLength`/`enterKeyHint`; labels not tied to inputs; chips lack `aria-pressed` | Done |
| T15 | P2 | Focus −/+ 24 px; reset button unnamed; timer chips no `aria-pressed` | Done |
| T16 | P2 | Workspace delete uses `window.confirm`, unlink fire-and-forget | Done |
| T17 | P2 | "1 tasks", "Overdue · 1 tasks" | Done |
| T18 | P2 | Jargon: "Schedule into Today's Rhythm", "Domain Workspace", "High/Med/Low Load", "Edit Deep Work Task", "Evening Restoration" | Done |
| T19 | P2 | Task photos matched by loose regex ("dev" in "device"), fake "✓ Matched" badge | Fix (badge) · icon set = Later |
| T20 | P2 | Mobile History delete unnamed, 28 px; can't un-complete from History | Done |
| T21 | P2 | Workspace colour selection invisible in dark | Done |

## 4. Fuel (Diet)

| id | sev | Issue | Status |
|---|---|---|---|
| D1 | P0 | Edit meal fails → sheet closes anyway, edits lost | Done |
| D2 | P0 | Day load fails → "No meals logged today", 0 kcal as if true | Done |
| D3 | P0 | Voice "Log All": a failed item still closes the sheet; one toast per item; no guard | Done |
| D4 | P0 | Edit saves 0 kcal as 1 kcal silently | Done |
| D5 | P1 | Scanner error: no Retry, no "choose another photo" | Done |
| D6 | P1 | "No food" card points to a hint box that's hidden | Done |
| D7 | P1 | `capture="environment"` blocks gallery; same photo can't be re-picked | Done |
| D8 | P1 | Number inputs without `inputMode`; edit fields snap to "0" then "05" | Done |
| D9 | P1 | Edit saves name as "lunch: name" and defaults slot to lunch; drops fibre | Done |
| D10 | P1 | Past day: titles and buttons still say "Today's"; meal gets today's clock time | Done |
| D11 | P1 | Date navigation goes into the future; `formatDate` parses as UTC | Done |
| D12 | P1 | Saved-meal delete instant, no undo, 28 px; logging a saved meal gives no toast | Done |
| D13 | P1 | Goals: no save guard, button looks enabled when invalid, no ranges | Done |
| D14 | P1 | Steppers 24 px; card icons 32 px 4 px apart; meal header a clickable `div` | Done |
| D15 | P1 | "Scan again"/"Enter manually" 16 px links; backdrop tap aborts a scan | Done |
| D16 | P1 | Add-meal disabled with no reason; 99 999 kcal accepted | Done |
| D17 | P1 | Template saved before the meal (orphans/duplicates); "Save staple" unguarded | Done |
| D18 | P2 | Desktop prints `37.400000000000006g`; "kcal deficit" means remaining; fallback goals 150/200/65 shown as yours | Done |
| D19 | P2 | "1 Serving" on every meal; "Matched" badge on generic photos | Done |
| D20 | P2 | Voice: macros unrounded, remove buttons unnamed, no Cancel while processing | Done |
| D21 | P2 | Saved-meal search shows a blank list for no matches; nested scroll areas | Done |
| D22 | P2 | Jargon: "Ritual Scan", "Repertoire", "Staples", "Nourishment log", "Night restoration" | Done |
| D23 | P2 | Disabled "Log Meal"/"Save Goals" look enabled | Done |
| D24 | P2 | "1 Meals Logged" | Done |
| D25 | P2 | First meal auto-expands on every date change | Done |
| D26 | P2 | Meal-idea cards log in one tap with fixed macros | Done |
| D27 | P2 | Recalculate overwrites typed numbers without asking | Done |
| D28 | P2 | Header icons 36 px, date arrows 32 px, Yesterday/Today 24 px | Done |
| D29 | P2 | Race: slow response for the previous date overwrites the new day | Done |

## 5. Train (Workout)

| id | sev | Issue | Status |
|---|---|---|---|
| W1 | P0 | Save silently drops unticked sets, even with weight and reps typed | Done |
| W2 | P0 | Summary shows volume "3,240" when real volume is 0; "Volume PR" invented | Done |
| W3 | P0 | "Load session/template" replaces logged sets without asking; loading history can overwrite today | Done |
| W4 | P1 | Set row: "CLICK" label, 28 px button, reps ~40 px, no remove-set, inputs unlabelled | Done |
| W5 | P1 | Finishing with 1 of 24 sets ticked: no warning | Fix (with W1) |
| W6 | P1 | "Add set" invents 20 kg | Done |
| W7 | P1 | Duration 45 min default shown as fact | Done |
| W8 | P1 | No ranges on weight/reps; body weight unguarded (double tap, 0, 500) | Done |
| W9 | P1 | Failed loads show first-time empty state | Done |
| W10 | P1 | Cardio entry can't be removed | Done |
| W11 | P1 | "Create template" on empty log invents three exercises | Done |
| W12 | P1 | Calories assume 70 kg silently; "Assigned split" shown with no plan | Done |
| W13 | P1 | Date arrows 18×15, duration ± 28 px, "+ Add"/"Voice" 26 px, trash 28 px | Done |
| W14 | P1 | Voice "lbs" sets added into kg totals | Done |
| W15 | P1 | Data refresh can overwrite sets being typed; draft has no date | Done |
| W16 | P2 | Exercise and template delete: no undo | Done |
| W17 | P2 | "1 exercises", "1 mvts" | Done |
| W18 | P2 | Jargon: "Complete & Analyze Session", "Computed telemetry locally", dead RPE column | Done |
| W19 | P2 | Cardio: list cut at 6, no max duration | Done |
| W20 | P2 | Date accepts empty and future | Done |
| W21 | P2 | History card header clickable `div`; tabs half-implemented | Done |
| W22 | P1 | No rest timer on phones | Later (feature) |

## 6. Orbit and Settings

| id | sev | Issue | Status |
|---|---|---|---|
| S1 | P0 | Health Sync "Send test data" writes a real run, 78.2 kg body weight and 8,200 steps into the account | Done |
| S2 | P0 | Notification prefs: load failure shows defaults as yours, a toggle then overwrites real prefs; save failure leaves the toggle flipped | Done |
| S3 | P1 | Health Sync link "Generating…" forever on failure; regenerate failure silent | Done |
| S4 | P1 | Time picker saves on every change and saves blank times | Done |
| S5 | P1 | Notification help says "Settings → Safari" to every platform; debug text shown | Done |
| S6 | P1 | Toggles 24 px tall, off state low contrast | Done |
| S7 | P1 | Orbit Send does nothing silently before sign-in is ready; every error says "couldn't connect"; no Stop | Done |
| S8 | P1 | Orbit markdown links accept `javascript:` | Done |
| S9 | P2 | "Reset chat" wipes with no confirm; header buttons 36 px | Done |
| S10 | P2 | Sign out: no confirm, stuck "Signing out…" on error; strong privacy claims; no export/delete | Fix (confirm, error) · claims = Later (your call) |
| S11 | P2 | Reset-onboarding modal not a dialog, full reload | Done |
| S12 | P2 | Appearance: manual class toggling fights next-themes; no `aria-pressed` | Done |
| S13 | P2 | Avatar has no fallback; duplicate headings; "Active" badge | Done |
| S14 | P2 | Test-push network error reported as "no subscription"; low-contrast status colours | Done |
| S15 | P2 | Health Sync example hard-codes 75 kg; accordion lacks `aria-expanded` | Done |
| S16 | P2 | Orbit tools menu doesn't close on outside tap; no `enterKeyHint="send"`; full reloads on actions | Done |

## 7. Onboarding

| id | sev | Issue | Status |
|---|---|---|---|
| O1 | P0 | Consent to Terms/Privacy that aren't links | Later (needs your Terms/Privacy pages) |
| O2 | P1 | "Held strictly in RAM · never saved" health banner may not be true | Later (needs your call on wording) |
| O3 | P1 | Update mode doesn't load health conditions; "None" pre-ticked | Done |
| O4 | P1 | Steppers on empty fields invent values (176 cm, 29 yrs, 70 kg); no range errors | Done |
| O5 | P1 | Disabled Continue with no reason | Done |
| O6 | P1 | Status fetch failure: no Retry | Done |
| O7 | P1 | Mistyped age < 18 is a dead end | Done |
| O8 | P1 | Inputs borderless with invisible focus; placeholders look like values | Done |
| O9 | P1 | Android Back exits the funnel | Done |
| O10 | P1 | Errors shown at top, step 8 error twice | Done |
| O11 | P1 | Header title wraps in `h-10`; Back 36 px, Skip ~16 px | Done |
| O12 | P2 | Unit choice resets; target weight kg only | Later |
| O13 | P2 | Counter "02 / 10" skips hidden steps | Done |
| O14 | P2 | Back on reveal re-posts completion | Done |
| O15 | P2 | No focus move on step change; no `role="alert"`/progressbar; chips lack `aria-pressed` | Done |
| O16 | P2 | Jargon: "System calibration", "Metabolism" for sex, "Neutral", "Blueprint assembled" | Done |
| O17 | P2 | Imperial height row overflow, sex chips 18 px | Done |
| O18 | P2 | Finishing onboarding marks the tour seen, so new users never get the tour | Done |
| O19 | P2 | No dark mode in onboarding | Later (forced light for now is consistent) |

## 8. Results after the sweep (live, 360px, signed-in test account)

| Screen | Text <12px | Low contrast (light) | Low contrast (dark) | Overflow |
|---|---|---|---|---|
| Today | 67 → 0 | 81 → 1* | 0 | none |
| Plan | 38 → 0 | 16 → 0 | 0 | 461px toolbar → none |
| Train | 26 → 0 | 5 → 0 | 0 | none |
| Fuel | 27 → 0 | 15 → 0 | 0 | none |
| Settings | 16 → 0 | 25 → 0 | 0 | none |
| Orbit | 4 → 0 | 1 → 0 | 0 | none |

\* A completed task's struck-through title is intentionally faded.

Tap targets under 44px went from 66 / 28 / 8 / 15 / 13 / 11 to a handful of
intentional exceptions: the seven week-day buttons (41px wide, 62-76px tall,
they must fit seven across 360px) and the 90-day chart labels.

Every item marked Fix is now Done. Items marked Later are unchanged and listed
in the final report for a decision.