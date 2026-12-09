# SATAT — Senior Engineering Review

**Date:** 9 December 2026 · **Repo:** github.com/Ayush2649/SATAT @ `70c095f` (main) · **Reviewer stance:** 10+ years building production PWAs

**Method.** Cloned the repository, read every document in the root and `docs/`, ran the project's own gates (`tsc`, `lint`, `vitest`, `next build`), and audited five areas in depth: PWA/offline/push, auth and security, AI/nutrition pipeline, frontend architecture, and docs/repo hygiene. Every finding below was verified against code; line numbers refer to the commit above.

---

## 0. Executive summary

SATAT is far more serious than a typical side project: a NextAuth → Firebase custom-token bridge with owner-only Firestore rules, Zod on every LLM JSON path, a deterministic nutrition engine, typed AI errors with timeouts and fallbacks, 892 passing tests and a CI pipeline. The team has clearly thought about security and about AI unreliability.

But the project is carrying three kinds of debt that now outweigh the good work:

1. **Correctness regressions that no test caught.** Task completion/edit/delete no longer persist (dropped in a merge on 21 Nov). Orbit's action schema is cut off by prompt truncation for any user with real history. Client-side reminders throw on Android and iOS. Orbit can update or delete Firestore documents by an LLM-chosen id with no ownership check.
2. **"PWA" is a label, not a capability.** The service worker only handles push. There is no caching, no offline fallback, no Firestore persistence, no install prompt. Launched from the home screen without a network, the app shows a browser error page.
3. **Documentation and process sprawl.** Roughly 500 KB of AI-agent session logs sit alongside six "source of truth" documents that contradict each other and the code. 19 of 78 test files assert on source text with regex instead of behaviour. The repo ships design showcase pages, scratch files, three lockfiles, a 293 KB code dump, and runs a PyTorch install on every push to a Next.js app.

The gates pass (typecheck clean, 892/892 tests, build OK). That is exactly the problem: the gates are green while core user flows are broken. The highest-value change is not a feature. It is making the tests measure behaviour.

**Gate results on this machine**

| Gate | Result |
|---|---|
| `tsc --noEmit` | 0 errors |
| `next lint` | 0 errors, ~22 warnings (`<img>`, one missing hook dep) |
| `vitest run` | 78 files, 892 passed, 33 skipped |
| `next build` | OK, 34 routes; First Load JS 245–272 kB on dashboard pages |

---

## 1. Critical and High findings (fix first)

### C1. Task toggle / edit / delete never reach Firestore
`components/tasks/TaskBoard.tsx:451-490`. `handleToggleTask`, `handleDeleteTask`, `handleUpdateTask` update local state, show a success toast, then call `getAllTasks(userId)` which overwrites state with the unchanged server data. `updateTask`/`deleteTask` are imported but only `updateTask` is used, once, in project deletion. `prevTasks` is declared and unused in all three.

**Root cause (verified with `git log -L`):** merge commit `d589e08` (2026‑11‑21, "Merge branch 'main' into feat/complete-ui-change-e2e") removed the three `await updateTask/deleteTask` lines. Classic bad conflict resolution. No test exercised the handlers, so CI stayed green for 18 days.

**Fix:** restore the awaits inside try/catch, roll back to `prevTasks` on failure, drop the full refetch. Add a behavioural test that renders TaskBoard with a mocked repository and asserts the mock is called.

### C2. No offline capability at all
`public/sw.js` has install/activate/push/notificationclick only; `CACHE_NAME` is declared and never used. No `fetch` handler, no precache, no navigation fallback. `lib/firebase.ts:16` uses plain `getFirestore()`; no `persistentLocalCache`. `app/dashboard/layout.tsx` is a server component that calls `getServerSession` + Admin SDK on every navigation, so the shell itself cannot be served from cache. `start_url: /dashboard` therefore fails offline.

**Fix:** Serwist (or Workbox) with precache + `navigateFallback` to an offline page; `initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) })`; move the onboarding/session check so the shell renders from cache and data hydrates from the Firestore cache.

### H1. Orbit mutation engine writes by LLM-chosen id without ownership check (IDOR)
`lib/orbit/mutationEngine.ts:586, 616` and five other `.doc(id).update()/delete()` sites. `delete_diet_entry` deletes `meals/{entryId}` whenever `entryId` is present; the id comes from structured LLM output seeded by client-supplied `activeContext` (`app/api/aria/route.ts:183` spreads it untrusted). Admin SDK bypasses rules. Deterministic ids exist (`default_{uid}`, `initial_{uid}_{date}`), so guessing is feasible. Zero `userId === ` assertions in the file.

**Fix:** every handler `get()`s the document and asserts `data.userId === sessionUserId` before mutating, or resolves ids only via `where("userId","==",uid)` queries. Zod-validate the aria request body (`messages`, `activeContext`).

### H2. Orbit system prompt truncation silently disables actions
`app/api/aria/route.ts:738-794` appends the "STRUCTURED ENTITY EXTRACTION & ACTIONS" contract at the *end* of the system prompt; `:814-817` then `system.slice(0, 10_000)` when context is large. Any user with a few weeks of data never gets the schema, so "log my lunch" returns prose and only the regex fallback remains.

**Fix:** build prompt as [rules + schema] + [context]; trim only context; test that the schema marker survives trimming.

### H3. Client-side reminders throw on mobile
`hooks/useNotifications.ts:22` uses `new Notification(...)`. Chrome Android and iOS home-screen apps throw "Illegal constructor" for page-created notifications; only `registration.showNotification` works. The error is inside a `setTimeout`, so it is silent. Also `:47-52,85,115,140`: three effects share one `timers.current` array and each cleanup clears it, so a change to `pendingTasksCount` wipes meal timers.

**Fix:** `navigator.serviceWorker.ready.then(r => r.showNotification(...))`; one timer array per effect or a single scheduling effect.

### H4. Nothing schedules the push cron
`vercel.json` is `{"framework":"nextjs"}`; D‑007 moved to an external scheduler but no runbook, env check or heartbeat confirms it exists. `context.md:125` and `TECHNICAL_AUDIT_REPORT.md:253` still claim a `crons` entry. The PRD's core promise, reminders when the app is closed, rests on an unverified manual step.

**Fix:** a "last cron run" document + settings badge, documented scheduler setup in an ops runbook, or Vercel cron on a paid plan.

### H5. No request-size limits or rate limits on AI routes
`analyze-meal` accepts unbounded `imageBase64` (client allows 15 MB), and on Sharp failure forwards the raw image (`route.ts:150-152`). `voice-*` accept unbounded audio with no recording cap. `aria` user messages uncapped. None of the six AI routes are rate limited; the in-memory limiter (`lib/onboarding/rateLimit.ts`) is per-lambda and resets on cold start, so it is ineffective on Vercel anyway.

**Fix:** caps (image ~6 MB, text 2 000 chars, audio 90 s / 5 MB) returning 413/400; per-user token bucket in Upstash/Firestore on AI routes.

### H6. Health ingest token in query string, never expires, stored in plaintext
`app/api/health/ingest/route.ts:72-78` accepts `?token=`; tokens (`healthTokens`) have no expiry and grant unlimited writes to `workouts`/`bodyweight`. Body is `any`, dates unvalidated, no rate limit. `health/token?regenerate=1` is a state-changing GET (CSRF-able under SameSite=Lax).

**Fix:** header-only, sha256 at rest, `expiresAt`/`lastUsedAt`, Zod schema, rate limit per token, POST for regenerate.

### H7. Text fallback chain points at a retired model
`lib/ai/models.ts:62-66` `TEXT_FALLBACK = [gpt-oss-120b, llama-3.3-70b-versatile, llama-3.1-8b-instant]`; `aria/route.ts:1031` hardcodes the same. `docs/MEMORY.md:58` records llama‑3.3‑70b retired 2026‑08‑16; D‑001 says fallback is `gpt-oss-20b`. Every primary failure burns a round trip on a 404, then drops to an 8B model, contradicting AI_RULES "never a weaker model".

**Fix:** fallback to `openai/gpt-oss-20b`; dedupe aria's chain; make `check:models` assert every id in `MODELS`/`TEXT_FALLBACK`.

### H8. Client-controllable `onboarded` claim
`lib/auth.ts:23-25` copies `session.onboarded` into the JWT on `trigger === "update"` with no server verification. Any user can POST to the NextAuth session endpoint and skip onboarding. Low data impact, but a trust-the-client pattern in the auth layer. `app/dashboard/layout.tsx:36-40` also fails open on Firestore error.

**Fix:** on update, re-read `userProfiles/{uid}` via Admin SDK; fail closed.

---

## 2. Medium findings

**Architecture / data layer**
- No repository or caching layer. `lib/firestore.ts` is 226 lines of `getDocs(where userId==)` with no `limit`, `orderBy` or pagination; `getAllMeals`/`getWorkoutSessions`/`getAllTasks` load a user's entire history on every mount. `HomeView.tsx:122-130` fires 7 full reads on mount; cross-tab sync is a `window.dispatchEvent("satat:data-refresh")` bus that triggers more full refetches. Firestore cost grows linearly with history. Only one `onSnapshot` in the app.
- Everything is client-rendered: 102 of 112 TSX files are `"use client"`; dashboard pages are 2-line re-exports. `loading.tsx` files flash for ~0 ms, then components render their own skeletons again.
- God components: `WorkoutPage.tsx` 2 916 lines / 34 `useState` / 30 `any`, with a fully duplicated mobile tree (:1196‑1674) and desktop tree (:1675‑2161); `TaskBoard.tsx` 2 585; `DietPage.tsx` 2 434 with 45 `useState`, defining its own `AddMealModal`, `GoalsModal`, `SavedMealsModal` while identically named files exist unused in `components/diet/`. Zero `React.memo`, zero `useCallback` in the three largest files.
- `lib/orbit/mutationEngine.ts` is 3 925 lines in one file.
- 349 `any` usages (206 `: any`, 143 `as any`); `tsconfig` is `strict` but ESLint is bare `core-web-vitals` with one rule disabled and no `no-explicit-any`, `jsx-a11y` or import rules.

**PWA polish**
- `manifest.json`: `theme_color`/`background_color` `#08090A` (dark) vs `layout.tsx` light `#F6F3EC` with `defaultTheme="light"` → dark splash, light app. Missing `id`, `scope`, `purpose: "any maskable"` icon (Android letterboxes), `screenshots`, `shortcuts`; `orientation: portrait` locks tablets.
- `layout.tsx:117` `maximumScale: 1` disables pinch zoom (WCAG 1.4.4).
- `theme-color` follows `prefers-color-scheme`, not the user's chosen class theme.
- No `beforeinstallprompt` handling; iOS install guide only inside Notification settings.
- SW `notificationclick` posts `{type:"NAVIGATE"}` but no client listens; cron sends action `log` which the SW ignores. Tags are `${url}-${Date.now()}` so `renotify` never collapses duplicates; client timers and server push both fire at the same minute.
- `DELETE /api/push/subscribe` exists but nothing calls it; sign-out leaves subscriptions live.
- SW registered in three different places.

**Security**
- No security headers at all: no CSP, `frame-ancestors`, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`.
- `aria/route.ts:983`, `barcode/route.ts:248,427,674` log raw error objects (may contain health data from prompts). `analyze-meal:461`, `voice-meal:137`, `estimate-meal:104`, `aria:1105` return `err.message` verbatim to clients.
- User text interpolated verbatim into prompts (`USER HINT: "${hint}"`, `TRANSCRIPT: "${transcript}"`, stored meal names in summaries). Zod + clamping limit damage, but add delimiters and a "data, not instructions" line.
- `getUserKey` falls back to `email` as the Firestore owner key; emails can change. Remove the fallback.
- `lib/firebaseAdmin.ts:21-23` silently falls back to credential-less init when the private key is missing; fail at boot instead.
- `lib/firestore.ts:123` `getAllHabits()` queries a collection with no rule (always denied); `habits`/`sprints` written server-side appear in no document.
- No server-side session revocation path for Firebase (open tab keeps Firestore access after logout elsewhere).

**AI pipeline**
- Gemini (the default provider) never calls `cost-accounting.ts`; the pricing table lists only 2.0/1.5 flash while production uses 3.8. The scanner comparison reports "UNKNOWN" cost for the production path.
- Circuit breaker header says 5 failures / 5 min; code is 3 / 30 s; it is a per-lambda `Map` and `gemini.ts` re-implements the shared `createUserCircuitBreaker` (~100 duplicated lines). `gemini.ts:148-262` also duplicates `VisionAnalysisSchema`, `cleanDishName`, `computeEffectiveAmbiguity` from `common.ts`, with a stricter confidence parser for no reason.
- `maxDuration = 30` can be exceeded: JSON-repair call defaults to 25 s after a 25 s first call; Gemini text fallback has no abort signal.
- The "99.7% clinical accuracy" benchmark (`tests/diet/nutrition-benchmark-report.test.ts:170-205`) compares `findFoodAnchor()` against reference values copied from the same anchor table. It is tautological, and `:293` writes `docs/NUTRITION_ACCURACY_BENCHMARK_2026-10-28.md` on every `npm test`. The "IFCT 2017 & USDA validated" claim has no independent data behind it.
- Image sizing drift: client 1536 px, server default 1536, `image-preprocessing.ts` header says 768, research docs say 1024/`detail:low`, DeepSeek defaults to `detail:high`.

**Tests**
- 19 of 78 test files (79 call sites) `readFileSync` source files and assert `toContain("bottom-[7px]")` style strings. All nine `tests/sprint7-*`/`sprint8-*` suites (52 tests) are this kind. They break on refactor and pass on bugs; C1 is the proof. `vitest.config.ts` environment is `node`, so component tests cannot run; only 2 files use Testing Library.
- Strong tests exist and should be the model: `tests/orbit/continuity-mutations.test.ts`, `nutrition-engine`, `vision-pipeline` (drives the real route with a mocked provider), `push-*`, `firestore-rules`.

**Styling**
- Three overlapping token systems (`satat.tokens.css` 249 vars, `globals.css` 32, `app-shell.css` 14) plus `styles/themes.css` (108 vars, 10 theme classes) that **nothing imports**, yet `ThemeProvider.tsx` and `AppearanceSettings.tsx` still offer those theme ids. 3 782 hard-coded hex literals and 693 inline `style={{}}` bypass the tokens. Four regex codemods (`scripts/replace-*colors*.js`) are committed evidence of a half-done migration.
- 46 raw `<img>` vs 5 `next/image`.
- Landing: desktop and mobile trees both render and download (`md:hidden` / `hidden md:block`). `components/landing-preview/*`, `app/design-system/*`, `app/design-preview/` (5 733 lines) ship to production; only one has `noindex`.

**Accessibility**
- 10 custom `role="dialog"` modals; the five installed Radix packages (`dialog`, `progress`, `select`, `tabs`, `toast`) are never imported. `lib/useDialogFocus.ts` finds the dialog via `querySelectorAll('[role="dialog"]').at(-1)` and is used in only 4 of 7 modal files; `VoiceMealModal`, `VoiceLogModal`, `TrackSheet` have no focus management. `useReducedMotion` applied in 5 files.

---

## 3. Documentation discrepancies

| Doc says | Code says |
|---|---|
| `README.md`: AI is "OpenAI GPT‑4o", needs `OPENAI_API_KEY`, `cp .env.local.example`, `cd dailyos-app`, 6 collections | Gemini default + Groq text; file is `.env.example`; 13 collections in rules |
| `README.md:97-107` recommends rules keyed on `request.auth.token.email` | Actual rules key on `uid`; the README version is weaker and unrelated |
| `AGENTS.md §1` references `DESIGN.md` | File does not exist |
| `ARCHITECTURE.md §15`, `AI_RULES.md`: `SECURITY.md`, `DATABASE.md`, `API.md`, `TESTING.md`, `release/` | None exist two months later |
| `ARCHITECTURE.md §5`: data under `users/{uid}/**` | Flat collections with a `userId` field; no ADR records the change |
| `ARCHITECTURE.md §10`: `reminders` collection with `nextFireAt`, due-only query, skip-if-logged | Cron scans all `notificationPrefs` + all subscriptions every minute; no skip logic |
| `DECISIONS.md` D‑001: approved providers Gemini + Groq; AI_RULES §7: new provider needs an ADR | DeepSeek, Nemotron, OpenAI providers added with no decision record; DECISIONS stops at D‑011 (3 Oct); D‑006 bridge still "PROPOSED" though live |
| `DECISIONS.md` D‑002: all model ids in `lib/ai/models.ts` | Only Groq ids; Gemini/DeepSeek/Nemotron/OpenAI ids live in their provider files |
| `docs/MEMORY.md` ("true now"): 59 tests, no CI, no `firestore.rules`, no `.env.example`, no rate limiting | 892 tests, CI exists, rules deployed, example exists, partial limiter. Nine weeks stale |
| `context.md`: 13 API routes, "see `.env` for all 17 variables", `vercel.json` has crons, deprecated config "fixed", `openai`/`anthropic`/`generative-ai` removed | 19 routes; ~45 env vars; no crons; `experimental.serverComponentsExternalPackages` unchanged; all three packages are back |
| `.env.example`: 17 variables | Code reads ~45; undocumented: `MEAL_VISION_PROVIDER`, `GEMINI_VISION_MODEL`, `GEMINI_VISION_FALLBACK_MODEL`, `GROQ_VISION_ENABLED`, 10× `GROQ_MODEL_*`, 7× `DEEPSEEK_*`, 5× `NEMOTRON_*`, `ADMIN_USER_IDS`, `ALLOW_DEV_RESET`, `MEAL_SCAN_MAX_DIMENSION`, `SCAN_EVAL_*` |
| `PHASES.md`/`PRD.md`: launch 8 Nov 2026, "Week 1", credits, Razorpay, consent, export/deletion | Launch passed; zero Razorpay code; no credits, export or deletion. Docs never updated |
| `PROJECT_STATUS.md`: header "Current Branch: feat/indian-meal-specialist"; metrics 695 tests/56 suites at bottom vs 892/78 at top; three "## 3. Pending" headings | On `main`; single metrics block needed |
| `gemini.ts` header: breaker 5 failures / 5 min | Code: 3 / 30 s |
| `AI_RULES.md §5`: never commit test photos or `results*.json` | 15 JPEGs in `scripts/photos/edge-cases/`, 6 benchmark JSONs in `scripts/` tracked |
| `firestore-security-audit.md`: "app does NOT import firebase/auth", "no firestore.rules" | Both false now; also contains a real production user id |

**Decision quality.** D‑006 (bridge) and D‑007 (external cron) are sound and well argued. D‑001 rests on a 10‑photo sample and is silently superseded. The flat-collection model, the module-level Orbit store instead of a state library, and the in-memory rate limiter were never decided anywhere. D‑003/4/5 (pricing, credits, Razorpay) list no alternatives and nothing was built.

**Sprawl.** Two PRDs (root 47 KB feature PRD vs `docs/PRD.md`); four "state" documents (`PROJECT_STATUS.md` 212 KB, `MEMORY.md`, `context.md`, `PHASES.md`) each claiming authority; three agent rulebooks; ~500 KB of dated session logs in `docs/`; `satat-landing-onboarding.txt` (293 KB code dump with another machine's paths). Missing: CONTRIBUTING, ADR index, ops runbook, API reference, schema doc, SECURITY, CHANGELOG, ML data licensing page (Khana is non-commercial).

---

## 4. Repository hygiene and dependencies

- Tracked junk: `package-lock.backup.json`, `package-lock.before-ci-fix.json` (432 KB each), `scratch/orbit_preview.html`, `satat-landing-onboarding.txt`, `artifacts/scan-evaluation/*.json`, `scripts/*-benchmark-results.json`, `reports/phase-2b-*.md` (dir is gitignored), logos in three places including `public/SATAT logo/` with a space.
- `package.json` name `dailyos-app`, version `0.1.0`, no CHANGELOG.
- **Never imported:** `@anthropic-ai/sdk`, `@google/generative-ai` (second Gemini SDK), all five `@radix-ui/*`, `@zxing/library`, `date-fns`, `@emnapi/core`, `@emnapi/runtime`, `@types/sharp`. Twelve removable packages.
- **Stale majors (as of 2026‑12‑09):** next 14.2.5 (two majors behind, out of active support), react 18, next-auth v4 (Auth.js v5 is the maintained line), firebase 10 (three majors), firebase-admin 12, zod 3, vitest 2, tailwind 3, eslint 8 (EOL). No dependabot, `npm audit` not in CI.
- **CI:** installs `torch 2.8.0` + numpy uncached and runs 11 Python test modules before `tsc`/`vitest`/`build`, on every push to four branch patterns. Research ML tooling gates a Next.js build and delays TypeScript failures by several minutes.
- Git: single author, 249 commits, 29% merges from long-lived branches (`feat/complete-ui-change-e2e` × 21); non-merge commits average 15–20 files mixing code, docs and data. The C1 regression came out of exactly this pattern. No CODEOWNERS, PR template or branch protection evidence.

---

## 5. What is done well (keep it)

- Push hardening: endpoint allowlist with suffix-boundary checks, Zod schemas, timing-safe `CRON_SECRET` compare, fail-closed cron, 404/410 cleanup, 63 focused tests.
- Onboarding API: `.strict()` Zod schemas, `z.never()` on health keys in drafts, health answers reduced to booleans before persistence. Good privacy design.
- Firestore rules: default deny, `ownerUnchanged()`, deterministic-id guard, server-only collections, emulator tests that match the rules.
- Firebase session sync (`lib/auth/firebase-session.ts`): revision counter, AbortController, identity-mismatch check. Textbook.
- AI layer: typed `AiError` codes, per-call timeouts, bounded retries, Zod on every LLM JSON path, deterministic nutrition DB owning the final numbers, `vision-pipeline.test.ts` driving the real route handler.
- Safe-area and keyboard handling across iOS/Android is thorough.
- Fonts via `next/font/local`; Admin SDK and `sharp` marked external.

---

## 6. Target architecture

```
app/
  (marketing)/page.tsx                 one responsive landing; showcase pages removed or dev-only
  (app)/dashboard/layout.tsx           server: session → <UserProvider>; prefetch via adminDb
  (app)/dashboard/{tasks,diet,workout,orbit}/page.tsx   server shells + Suspense; loading.tsx is THE skeleton
features/
  tasks/    repository.ts  hooks/useTasks.ts  model/selectors.ts  ui/{TaskBoard,TaskCard,TaskComposer,ProjectDialog}.tsx
  workout/  repository.ts  hooks/*  model/{cardio,normalize}.ts  ui/{LogTab,TemplatesTab,HistoryTab}.tsx  dialogs/*
  diet/     repository.ts  hooks/useMeals.ts  model/macros.ts  ui/DietPage.tsx  dialogs/{AddMeal,Goals,SavedMeals,EditMeal}.tsx
  orbit/    client.ts (one fetch fn)  hooks/useOrbitChat.ts  engine/{diet,workout,tasks,habits}.ts (split mutationEngine)
  home/     hooks/useHomeData.ts  ui/*
shared/
  ui/       Dialog (Radix), Sheet, Button, Skeleton, Logo, OrbitMark — single copies
  lib/      firebase.ts (persistent cache), query-client.ts, date.ts, cn
  styles/   tokens.css (one source), globals.css (reset + @tailwind only)
server/
  ai/       providers/, models registry (ALL ids), cost/, prompts/ (schema-first, context-trimmed)
  auth/     session, userKey (no email fallback)
  guards/   withAuth, withRateLimit (Upstash), withBodyLimit, assertOwner(doc, uid)
docs/
  product/  architecture/  decisions/ADR-*  ops/RUNBOOK.md  SECURITY.md  archive/<date>-*.md
```

Data layer: typed repositories with `withConverter`, `orderBy` + `limit`, date-range queries instead of `getAll*`; TanStack Query over Firestore (`useQuery(['tasks', uid])`, optimistic `useMutation`) replacing the refetch-after-write pattern and the `satat:data-refresh` bus; `onSnapshot` wrapped into the query cache for live data; Firestore persistent cache so the dashboard renders offline. Component rule: one component per file, page shells ≤150 lines, one responsive tree, Radix dialogs everywhere.

---

## 7. Prioritised roadmap

**Week 1 — stop the bleeding (small diffs, high impact)**
1. Restore the three Firestore writes in TaskBoard (C1) + behavioural test.
2. Ownership assertion in every mutationEngine `.doc(id)` write; Zod on the aria body (H1).
3. Reorder the Orbit prompt so the schema survives trimming (H2) + test.
4. `showNotification` instead of `new Notification`; split timer arrays (H3).
5. `TEXT_FALLBACK` → `gpt-oss-20b`; dedupe aria's chain (H7).
6. Stop trusting `session.onboarded` on update; fail closed in dashboard layout (H8).
7. Security headers block in `next.config.mjs`.

**Weeks 2–3 — make it a PWA and make it safe to scale**
8. Serwist precache + offline fallback + Firestore persistent cache (C2). Manifest fixes (colors, `id`, `scope`, maskable icon, drop orientation lock). Remove `maximumScale: 1`. Install prompt + global iOS guide. SW message listener + `log` action. Unsubscribe on sign-out.
9. Body-size caps + Upstash rate limiting on the six AI routes and health ingest (H5). Header-only hashed, expiring health tokens; POST for regenerate (H6).
10. Cron heartbeat document + settings indicator; ops runbook (H4).
11. Gemini cost accounting with 3.x pricing; shared circuit breaker; fix header docs.

**Weeks 3–6 — pay down structure**
12. Vitest → jsdom + Testing Library. Delete the 19 source-grep test files (or convert the visual ones to Playwright). Stop the benchmark test from writing docs; relabel the accuracy doc honestly.
13. Introduce `features/*/repository.ts` + TanStack Query; convert TaskBoard first (it is the one with the bug), then Diet, then Workout.
14. Split `WorkoutPage`, `DietPage`, `TaskBoard`, `mutationEngine` along the boundaries in §6. Delete the dead duplicate modals, `themes.css`, `ui/Logo` + `ui/OrbitMark` shims, landing-preview and design-system routes from production.
15. Dependency cleanup (12 unused packages), then upgrades in order: eslint 10, next 16 / react 19, firebase 13, next-auth → Auth.js v5, zod 4.
16. CI: separate `ml.yml` with `paths: ml/**` and pip cache; `ci.yml` runs tsc → lint → vitest → build with caching; add `npm audit --audit-level=high`, dependabot, CODEOWNERS, PR template; squash-merge policy.

**Docs (parallel, one afternoon)**
17. Move every dated session log, `TECHNICAL_AUDIT_REPORT.md`, `context.md`, `PHASES.md`, `MEMORY.md`, `firestore-security-audit.md` (redacted) to `docs/archive/`. Keep one status doc. Rewrite README from `.env.example`, rules and providers. Regenerate `.env.example` from a grep of `process.env` (required / optional / eval-only). Convert `DECISIONS.md` into `docs/decisions/ADR-nnn.md` and add retroactive ADRs for: DeepSeek/Nemotron/OpenAI providers, flat collections, in-memory limiter (and its replacement), bridge going live, Orbit mutation engine, ML research separation and Khana licensing. Delete `satat-landing-onboarding.txt`, `.agents/`, `scratch/`, extra lockfiles, benchmark JSONs and tracked photos.

---

## 8. Process observations (why this happened)

- Long-lived feature branches merged with merge commits, and large commits mixing code + docs + data, produced the conflict that broke tasks. Short branches and squash merges would have made the regression visible in review.
- Tests were written to lock in UI strings rather than behaviour, so they protect past sprints instead of users. Every "sprint" test file should be replaced by one behavioural test per user flow.
- Agents were allowed to write status narration into the repo as if it were documentation. Session logs belong in PRs, not `docs/`. Keep the rulebook (AI_RULES is genuinely good) and one living status page.
- "Verified" in docs meant "an agent said so". Add a CI step that fails when `.env.example` and `process.env` usage diverge, and a pre-release checklist that re-verifies the ARCHITECTURE "current vs target" table.
