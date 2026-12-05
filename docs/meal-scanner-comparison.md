# Meal scanner comparison

The immediate development task is to compare full-plate recognition through the
actual scanner route, rather than restart the closed ten-class crop-training pilot.
The existing production provider/default is preserved. OpenAI vision is opt-in
through `MEAL_VISION_PROVIDER=openai`, with `OPENAI_API_KEY` and optional
`OPENAI_VISION_MODEL` (default `gpt-6.2-sol`). No nutrition provider is replaced.

## What the report checks

`npm run scan:compare` uses the existing isolated evaluation configuration with a
mock session. It calls the real `/api/analyze-meal` handler, captures that same
vision request's inventory, and replays the resulting food rows through the actual
review-screen conversion/summing helpers. It never logs in as a real user, logs a
meal, or writes Firestore. Requests are sequential; there is no duplicate vision
call just to collect diagnostics. Nutrition fallback can make additional API calls.

The private Markdown/JSON reports preserve model IDs reported by provider
implementations (these may be aliases), source-image and
shared-prompt hashes, image resolution, stage timings, call/token/cost traces,
raw vision inventory, API inventory, unresolved nutrition, review totals and
API-to-review differences. Differences can reflect rounding; they are diagnostic,
not automatic proof of a product bug. Cost estimates use the existing catalog;
unknown rates remain unknown and older provider rates need refreshing before a
spending decision. There is no automatic model winner or deployment change.

## Run a bounded comparison

Put keys in local environment settings, never in chat or a committed file.
With the current runner, no paid requests are sent unless explicitly enabled:

```powershell
$env:SCAN_EVAL_ALLOW_LIVE = 'true'
$env:SCAN_EVAL_PROFILES = 'deepseek:high,openai:high'
$env:SCAN_EVAL_MANIFEST = 'artifacts/scan-diagnosis/comparison-reference.json'
$env:SCAN_EVAL_LABEL = 'supplied-plates'
npm run scan:compare
```

Missing-key profiles are skipped and named in the report; a skipped alternative
is not a passing comparison. Do not enable all 15 default smoke photos accidentally:
use a small explicit manifest first. Disable `GROQ_VISION_ENABLED` for comparisons
so that a legacy override cannot silently bypass the selected provider. The two
supplied photos are exposed **development** examples, without weighed nutrition
truth. Their food names/aliases are developer visual checks plus owner context,
not independently adjudicated release labels. The mixed thali has a partial food
reference, so extras are not scored as false positives. Piece-count comparisons
require the same unit; grams cannot prove a count is correct.
Exact alias checks can flag descriptive names such as “Yellow Dhokla/Khaman” as
unmatched even though they visibly name the food. These are transparent development
checks, not adjudicated semantic recognition scores; inspect the raw inventories.

Private reports go to ignored `artifacts/scan-diagnosis/comparison/<label>.md` and
`.json`. Each run replaces that label: use a new label to preserve prior results.
JSON includes local paths and user-food responses; do not commit or publish it.
No image or key is embedded in the report. Without `SCAN_EVAL_ALLOW_LIVE=true`,
the runner writes an explicitly disabled report and skips the requests.

## Decision boundary

1. Diagnose the two reported failures, keeping incomplete scans and HTTP failures
   in the report. A successful request is not proof of correct food recognition.
2. Compare alternatives on the same development photos/prompt and comparable image
   dimensions; record the actual provider/model used. The optional legacy Gemini
   path retains its own provider implementation, so prompts are not guaranteed
   identical for that path. Initial comparison uses DeepSeek/OpenAI.
3. Freeze provider settings and references before evaluating a separate reviewed,
   previously unused set of representative plates. Record misses, false positives,
   counts, failure rate and latency, including international and non-food examples.
4. Check portions against recorded quantities and nutrition against documented
   ingredients/cooked yield on a separate measured subset. Single-dish accuracy,
   API success and UI arithmetic are separate evidence, not macro accuracy.
5. Select a provider only on reviewed paired results. Ship behind the existing
   provider setting after software CI passes; custom detector training remains
   deferred until an API baseline identifies a specific remaining need.

## Provider implementation references

- [OpenAI vision](https://developers.openai.com/api/docs/guides/images-vision)
- [Responses API](https://developers.openai.com/api/reference/resources/responses/methods/create)
- [GPT-6.2 Sol capabilities and standard pricing](https://developers.openai.com/api/docs/models/gpt-6.2-sol)

The optional provider uses structured JSON, `store:false`, a 25-second abort,
isolated circuit state and no automatic retries. It calls the official Responses
endpoint directly so the application's older OpenAI SDK need not be upgraded.
Provider errors/refusals/empty inventories produce the existing photo-unavailable
contract without propagating request data. Mocked contracts verify plumbing;
they are not evidence of real food-recognition accuracy.

## 3 December development execution

- Local DeepSeek access was configured; OpenAI was absent and the owner selected
  DeepSeek-only continuation. No alternative-provider live accuracy was measured.
- The restricted-network attempt returned two 503s after connection errors. A
  network-enabled replay returned two HTTP 200s. Both attempts remain saved under
  separate private report labels; connection failures are not recognition scores.
- On the egg plate, the raw inventory was paratha (2 pieces), yellow dhokla/khaman
  (3 pieces), boiled egg (3 pieces), and plain curd (120 g). These are estimates,
  not independently confirmed masses or hidden filling/recipe evidence.
- Dhokla/khaman stayed unresolved in nutrition; the other three foods received
  database estimates. The UI conversion preserved the API subtotal exactly but
  remained incomplete. No full-meal calorie accuracy is inferred.
- The mixed thali's inventory named chicken, rice, greens/curry, roti, dal, papad
  and raita. Three items received database estimates; four remained unresolved
  after the optional text-estimation stage failed. Raw labels are not confirmation
  of the visually uncertain curries/drink. UI conversion preserved the subtotal.
- The mixed run coincided with other local checks and reported about 62 seconds;
  a subsequent offline replay of the same inventory/routing took about 42 ms
  (egg plate about 39 ms). This is not a controlled production latency measurement.
  Do not diagnose synchronous routing as a 57-second algorithm from that one trace.
- Recommended next product task: explicit handling of uncertain food identity and
  counted portions/reference availability, preserving the subtotal until resolved.
  Do not fill unknown nutrition with guessed reference weights to make scans pass.
