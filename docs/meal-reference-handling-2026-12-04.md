# Meal reference and portion handling — 4 December 2026

This iteration fixes nutrition-basis and editing errors found after the full-plate
comparison. It does not retrain the model, add guessed food compositions, change
the selected provider or establish photo/macronutrient accuracy.

| Problem | Change | Current behavior |
|---|---|---|
| An explicit per-serving estimate could be used as the total for several bowls | `lib/ai/nutrition/aiEstimator.ts` aligns the prompt and scaling | Per-unit and per-serving values multiply by the requested count exactly once; legacy basis-free responses retain their prior contract |
| Nested per-unit values were ignored for a single piece | Same estimator | The supplied per-unit object is used even for quantity one; its own sanity is checked |
| Per-100g, per-100ml and counted responses could be interchanged | Same estimator | Explicit mismatched bases stay unresolved; grams are not inferred for unknown pieces |
| Unknown counted foods had only a per-100g manual editor and no weight conversion | `ScanComponentEditor.tsx`, `scan-review.ts` | Enter a label/recipe per one selected unit, or per 100 g with total grams / weight of one unit |
| Selecting grams could relabel three pieces as three grams | Shared unit-change helper | Known conversion preserves the portion; otherwise amount is cleared for re-entry. Mass/volume switches require a fresh amount |
| A generic database reference could displace a valid counted AI estimate | Scan response conversion | Counted AI nutrition is preserved independently of unrelated per-100g defaults |
| An unknown food could be labelled as a SATAT reference | Review source copy and missing-information helper | Missing reference/basis/weight is explained; blank nutrients remain unknown |

The manual basis selector clears incompatible values instead of reusing numbers
under a different label. A user-entered unit weight belongs to that food and unit
only; replacing the food clears it and old nutrient-source metadata. Edits affect
only the selected component. Existing quantity/name/unit input labels, component
IDs, parent save interface, routes and Firestore/auth flows remain unchanged.
New weight metadata is optional inside the existing review/draft component payload.
Cancelling returns to the original food. Full-meal logging still requires complete
and reviewed components; no unknown food is silently assigned zero nutrition.

## Saved-response replay

The two saved DeepSeek development responses were replayed offline through the
updated review helpers, without another paid API request. Their food inventories
and subtotals are preserved. The egg plate still has one unresolved component;
the mixed thali still has four. The AI did not supply sufficient valid nutrition
for these foods in those recorded responses. This patch makes explicit label/
recipe and portion corrections usable; it does not fabricate reference values to
mark those photos complete. Private output: `artifacts/scan-diagnosis/reference-replay.json`.

## Verification

### Final live replay (completed; reviewed 5 December)

After the production build, the same two supplied photos were sent once more to
the existing DeepSeek provider, with no food hints. Both returned HTTP 200.
The egg plate again named three eggs, three dhokla/khaman pieces, paratha and curd;
dhokla/khaman still lacked nutrition and remained unresolved. The mixed thali's
optional nutrition call returned usable estimates for its four previously
unresolved food rows; review conversion had zero unresolved nutrient rows and
preserved the API subtotal. Inventory ambiguity/suggestions still require review:
row-level nutrient completeness is not confirmed whole-plate completeness.
Observed local request times were about 7.3 / 5.4 seconds, not a general latency
benchmark. These are new variable provider responses, not a controlled proof of
accuracy improvement. No weighed food or recipe reference exists for these photos.
The private report is `artifacts/scan-diagnosis/comparison/reference-handling-2026-12-04.md`.

### Software and responsive checks

- Twelve regression cases cover counted label edits/serialization, unknown piece
  mass, explicit unit weight and invalid values, clearing weight on food replacement,
  safe unit changes, counted AI preservation, per-serving multiplication, one-unit
  nested values, incompatible bases and invalid nested nutrient references.
- Focused nutrition/review suites: **92 passed**. Full application rerun:
  **78 files, 892 passed, 33 emulator-dependent skipped**. The first full run had
  one existing image-processing test exceed its five-second timeout during heavy
  local checks; the normal full rerun passed without changing its assertion or timeout.
- Clean standalone TypeScript and regular TypeScript/lint passed; lint retains
  existing image/hook warnings. Production build exited **0**, generating all
  **34 routes**. Changes remain local and unpushed; hosted CI is not claimed.
- Browser checks use the real component in an isolated synthetic-data harness,
  not real meal logging: light/dark, 320/393/768/1280 px widths, 852/320 px heights,
  no horizontal overflow, retained draft fields, save/cancel and focus return.
  Simulated keyboard-height reduction kept the editor and focused amount input.
  Per-unit values resolved a counted row without gram mass; per-100g values stayed
  blocked until a weight was supplied. No physical iPhone was tested.

Remaining: reviewed food-reference coverage, reliable recipe/portion evidence,
alternative-provider live evaluation (access absent), and independent measured
nutrition tests. A software test pass is not a model-accuracy certificate.
