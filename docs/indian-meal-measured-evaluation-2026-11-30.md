# Measured meal evaluation: development findings

30 November 2026. Research and evaluation tooling only. No new trained model or production qualification.

## Implemented

- `ml/indian_meals/meal_benchmark.py` and `meal_acceptance.v1.json` implement the PRD's P1/N1 numerical and evidence gates. They require complete prediction identities, a training-selected fixed-portion baseline, independent held-out Indian references, recipe/oil/yield evidence and the original 300-meal minimum. Synthetic contracts test software, not food-model accuracy.
- Missing component predictions contribute zero estimated grams and count against coverage. Missing nutrients cannot disappear from error denominators. Component completeness, mass consistency, duplicate/invalid predictions and evidence overwrites are checked. Component IDs require frozen external alignment; this is not a thali detector evaluator.
- `prepare_nutrition5k.py` prepares a bounded official-training development set. It records source-object hashes and attribution, preserves official split membership and strips image metadata. Publisher-labelled plate-only records are excluded before prediction and their IDs retained. Selected download/schema failures abort rather than substitute easier cases. Existing datasets are never overwritten.

## Actual reference import

Prepared **24 food plates**, with **13,398,663 bytes** of publisher metadata/inventory/RGB objects, from the [official Nutrition5k source](https://github.com/google-research-datasets/Nutrition5k). Attribution: Thames et al., Nutrition5k: Towards Automatic Nutritional Understanding of Generic Food, CVPR 2021; CC BY 4.0. No full archive, video or official test image was downloaded.

Final local manifest hash: `a2c709d8419425e71403f678d8d8e2e926f680dbe775b8d0a8d28717eb5531b4`. The manifest and all selected image hashes validate. The final dataset is under ignored `artifacts/khana-pilot-review/nutrition5k-development-v2`; the earlier import attempt remains unchanged separately.

Publisher ingredient masses and composition-derived nutrient totals are references, not lab assays. Ingredients are not annotated visible cooked-food regions, so `components` is empty and `components_complete` false. Independent oil/cooked-yield records and Indian-domain review are absent. The development set deliberately cannot pass P1/N1 release gates.

## Live DeepSeek experiment

An isolated mocked session called the existing scan route on the **first four prepared food images**, selected before responses. DeepSeek vision was selected explicitly and the legacy Groq vision override disabled. The app's current nutrition routing remained active. No meal logs or user state were written.

| Public image | Source reference | Scan finding |
|---|---|---|
| `dish_1556572657` | 36 g olives | Identified dates by count. Complete nutrition response; absolute calorie error about 211.6, relative error about 511%. |
| `dish_1556573514` | 23 g mixed greens | Added a caramelized-onion interpretation and estimated 90 g; unresolved nutrition. |
| `dish_1556575014` | 62 g olives | Olive identity plausible; dates retained as an alternative; response remained incomplete. |
| `dish_1556575083` | 64 g Brussels sprouts | Sprouts identified by count; preparation/oil remained uncertain. Complete response; absolute calorie error about 98.5, relative error about 358%. |

All four returned HTTP 200, but only **two returned complete nutrition**. The separate development test's 4/4 completeness assertion **failed (exit 1)** and has not been relaxed. The two complete numeric estimates were substantially above publisher references. HTTP success, reported confidence and complete numbers do not establish measured accuracy.

These are conditional per-image diagnostics, not a pooled accuracy estimate. Incomplete cases remain failures, plates may be related captures, and four cafeteria images are not Indian-domain validation. They identify recognition, quantity and recipe assumptions as investigation areas without establishing every error's exact cause. The existing crop classifier's 94.71% agreement remains unchanged and does not measure macros.

Raw experiment/configuration files remain ignored under `artifacts/khana-pilot-review/measured-live-*`; the log is `artifacts/khana-measured-live.log`. The raw JSON report SHA-256 is `043c49bc15c36bb663e69425330fdddbe91aaea1540ae9c7ea4165d3ec5c7b88`. This external API experiment is separate from generated-data CI and its failure must not be described as a passed model benchmark.

## Remaining work

P1/N1 evaluation software is implemented, but no portion regressor, thali detector or new classifier was trained. Adjudicated Indian labels, unknown-food groups and fresh independently weighed Indian meal/recipe references are still needed before qualification. Oil and cooked yield cannot be manufactured from a photo or another model's estimate. Exposed development/test material must remain separate from a fresh release holdout.

The [Khana labels](https://khana.omkarprabhu.in/files/labels.txt) do not contain separate source categories for all 30 required classes: rajma chawal cannot safely stand in for rajma alone, and generic biryani does not establish meat/vegetarian subtype. Mapping changes alone cannot fill the missing data. The existing API scanner and trained specialist remain unqualified for automatic accurate-macro claims.
