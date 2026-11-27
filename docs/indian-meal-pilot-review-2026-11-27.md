# Indian meal pilot: visual disagreement review

Date: 27 November 2026. Research only; no application integration or qualification.

## Evidence and limits

- User-supplied artifacts: `khana-10-001-review.zip` and `khana-pilot-mistakes.zip`. Images and weights remain outside Git.
- Saved head SHA-256 `1a6bccfe24563cbf3ac4d6938f9b1641daedc3e097dd41d21cfc991e5634ff1f` matches the classifier report. All 25 exported image hashes match their manifest entries and retain source folder provenance. This rules out observed export swaps, not source annotation errors.
- Metadata: frozen DINOv2 ViT-S/14, linear head, 30 epochs, batch 32, seed 42, Tesla T4. 2,090 training / 437 validation / 473 test images, ten classes.
- Validation top-1 agreement 93.82%; held-out agreement 448/473 (94.71%), macro F1 94.73%. These are agreement with source labels, not independently adjudicated real-world accuracy.
- C1 status remains failed: 20 missing required classes, no unknown-food groups, unqualified calibration; threshold 1.0 accepts no predictions. No policy/threshold was changed.
- The review covers only the 25 disagreements. It cannot estimate noise in all 3,000 images, certify the other 448 test images, or produce a corrected accuracy. Observations below are provisional visual assessments, not verified replacement labels.
- Seven disagreements have raw confidence at least 90%, four at least 95%. Confidence alone cannot establish dish identity. None was accepted by the saved threshold.

## Findings by image

| Image | Source label | Raw prediction | Confidence | Provisional visual finding |
|---|---|---|---:|---|
| 01 | plain_roti | aloo_paratha | 58.4% | Folded browned flatbread with sides; plain roti versus paratha is not secure from appearance. Review the source recipe. |
| 02 | bhindi_sabzi | chole | 90.4% | Garnished red/green curry; exact ingredients need closer review. Do not change bhindi to chole from the prediction alone. |
| 03 | fish_curry | masala_dosa | 45.7% | A fish-like fillet and a separate curry/rice are visible; whole-image label does not identify one cooked component. |
| 04 | fish_curry | idli | 39.3% | Full rice/curry thali; one fish-curry label is not a complete annotation. Needs regions/multi-label handling. |
| 05 | samosa | pav_bhaji | 94.1% | Samosa in a bread bun with condiments; both samosa and bread cues are present. Whole-image single-label scope is inadequate. |
| 06 | aloo_paratha | plain_roti | 67.3% | Layered parotta-like bread; potato filling is not established visually. Review aloo-paratha annotation. |
| 07 | plain_roti | aloo_paratha | 98.9% | Thick browned bread with butter resembles paratha; neither potato stuffing nor plain-roti identity is confirmed. |
| 08 | idli | samosa | 45.1% | Red fried/sauced pieces do not establish plain steamed idli; possible transformed variant or incorrect source label. |
| 09 | masala_dosa | poha | 60.1% | Round preparation with shredded topping and sides; masala-dosa definition needs review. Do not relabel as poha automatically. |
| 10 | fish_curry | bhindi_sabzi | 39.0% | Small bowl of greenish curry with chunks; fish identity is not safely established from this image. |
| 11 | idli | fish_curry | 95.8% | Yellow curry-like dish without recognisable steamed idli. Strong review candidate; exact replacement identity unverified. |
| 12 | fish_curry | bhindi_sabzi | 43.0% | Red chunky curry; fish identity may be plausible but exact ingredients remain visually uncertain. |
| 13 | bhindi_sabzi | chole | 68.6% | Visible green pod-like pieces in gravy make bhindi plausible; chole prediction needs review. Preserve reference pending adjudication. |
| 14 | idli | chole | 92.0% | Glossy fried balls/pieces with garnish; plain-idli identity is unsupported visually. Transformed variant remains possible. |
| 15 | plain_roti | aloo_paratha | 59.3% | Browned round bread; plain roti versus layered/stuffed bread requires source or preparation evidence. |
| 16 | plain_roti | aloo_paratha | 97.9% | Bread with shredded/topped or exposed filling-like centre; plain-roti label needs source review. |
| 17 | samosa | fish_curry | 35.1% | One small cut fried piece beside chutney; insufficient visual evidence for a confident exact dish. |
| 18 | plain_roti | aloo_paratha | 59.2% | Pale flatbread with browned spots; roti-like identity is plausible, but grain/filling is not established visually. |
| 19 | idli | fish_curry | 38.6% | Fried chunky preparation with sauces; cannot establish plain idli. Review source recipe and class scope. |
| 20 | masala_dosa | chole | 63.1% | Round heavily topped preparation; possible dosa variant, not a clean canonical masala-dosa example. |
| 21 | plain_roti | aloo_paratha | 82.8% | Stack of thin browned flatbreads is compatible with roti; potato stuffing is not visible. |
| 22 | idli | bhindi_sabzi | 49.1% | Glossy sauced strips/pieces with peppers; plain-idli label needs review. Do not infer exact alternative ingredients. |
| 23 | bhindi_sabzi | chole | 79.7% | Green pod-like pieces in curry make bhindi plausible; model chole is a likely recognition disagreement requiring human review. |
| 24 | masala_dosa | aloo_paratha | 98.8% | Thick round vegetable-topped pancake is uttapam-like; masala-dosa label/class definition needs human review. |
| 25 | fish_curry | chole | 89.1% | Smooth orange curry/soup; fish identity is not visible. Source recipe/annotation is needed. |

## Next experiment: data review before more training

1. Freeze the original model, calibration, manifest, predictions and report as baseline; retain failed checks. Do not remove/relabel these 25 test cases to advertise an improved score.
2. Write class definitions: plain roti versus plain/layered/stuffed paratha; canonical steamed idli versus fried/chilli variants; masala dosa versus uttapam/other variants. Allow unknown/ambiguous instead of guessing hidden fillings or ingredients.
3. Create a versioned human-review ledger for all 3,000 pilot images across all splits. Audit apparent successes as well as failures. Record original label, proposed label, reviewer decisions, reason, source, crop/region and provenance; second review/adjudication for difficult pairs. AI visual notes may triage but must not become ground truth automatically.
4. Mark multi-dish/composite inputs separately. A crop classifier needs reviewed regions; whole-thali/component detection remains a separate milestone. Keep source groups together when deriving crops.
5. Prepare new independently reviewed validation and sealed test data. Because the current test images now inform development, they are a diagnostic baseline; a fresh holdout is required for the next qualification claim. Exclude their image/near-duplicate groups from new training and the new holdout.
6. Add reviewed unknown examples from all four policy groups: unsupported Indian food, international food, non-food and genuinely ambiguous inputs. Select temperature/threshold on validation only; keep test sealed. Research usage and permissions remain explicit.
7. Expand supported classes toward the unchanged 30-class protocol only when suitable reviewed data exists. Do not fabricate labels for missing classes or treat a nonzero confidence as acceptance.
8. Rerun a documented baseline before considering backbone fine-tuning. Compare recognition on the same reviewed inputs against the current API in a separately authorised, privacy-appropriate experiment. Portion/nutrition require independent weighed references and recipe data; no such accuracy was measured here.

## Artifacts and software checks

Local contact sheets: `artifacts/khana-pilot-review/contact-sheet-1.jpg` and `contact-sheet-2.jpg` (ignored by Git). No source images, model weights or private paths are committed. Current verification and pending work are recorded in `PROJECT_STATUS.md`.

## First human review batch: 66 training images

The user returned `satat-research-review-notes.json` from the Colab screen. Its manifest identity matches the preserved pilot; all 66 event hashes form a valid chain and latest decisions match history. The 66 unique decisions are from one reviewer and the training split only: **51 Confirm, 15 Ambiguous**. No corrections, unknown-group decisions or Multiple dishes actions were saved. Original annotations and model remain unchanged. The JSON contains notes, not images, so this audit does not independently establish image identity.

| Source class | Confirm | Ambiguous | Reviewed |
|---|---:|---:|---:|
| aloo_paratha | 5 | 4 | 9 |
| bhindi_sabzi | 7 | 1 | 8 |
| chole | 3 | 0 | 3 |
| fish_curry | 6 | 4 | 10 |
| idli | 1 | 1 | 2 |
| masala_dosa | 3 | 1 | 4 |
| pav_bhaji | 9 | 0 | 9 |
| plain_roti | 7 | 1 | 8 |
| poha | 4 | 2 | 6 |
| samosa | 6 | 1 | 7 |

**15/66 (22.7%) were marked ambiguous in this batch.** This is not a measured mislabelling rate for the batch or the full dataset. A valid source label can be visually unverifiable because filling/ingredients are hidden. Four additional confirmations have notes that warrant rechecking; they have not been automatically edited.

| Sample ID | Saved label/action | Note | Suggested recheck, not applied |
|---|---|---|---|
| `khana-c73c0f0dcb4b74f1d4057c01bca276c6269f45f6fdb43bcdd331bee4ead0c08b` | aloo_paratha / Confirm | Looks like some kind of paratha, but not sure that it is aloo paratha | ambiguous |
| `khana-89edb5be76c26f62adbb721727e4afa8b04eed0af2584f48bfdb67990c495b86` | fish_curry / Confirm | This particular image contains a curry which contains a fish, a chapati, rice, achar, dal, another curry, then achar, and another bound fish. It contains multiple dishes not just fish curry. | multiple |
| `khana-80c849341a4e25f6ac16919c0fab4e2013402b410789775a219ce5f1deeda418` | masala_dosa / Confirm | Since we cannot see the filling inside the dosa, it is not sure whether it is a normal dosa or a masala dosa. | ambiguous |
| `khana-b8da1a0334af33c92394d8b65513e8f541e8105bd670f4634d47530d967b912f` | aloo_paratha / Confirm | Again we cannot see the filling inside the paratha so we cannot determine it as an aloo paratha. | ambiguous |

Next: revisit these four images with their notes (three uncertain identities and one whole plate); retain ambiguous proposals for adjudication rather than silently converting them to known classes or training on them. Review additional examples per class, particularly idli (only two in this batch), without interpreting one reviewer as independent truth. Patties/sev-murmura are proposed alternatives in two ambiguous notes, not verified labels; inspect their images and scope before marking an unknown group. No fresh model run or threshold change is justified by this export alone. Hidden fillings and visually indistinguishable curry ingredients need source/recipe evidence or a short user confirmation in the eventual scan workflow.

Local audit summary: `artifacts/khana-pilot-review/review-batch-1-summary.json` (ignored). The original user export is preserved outside Git; its notes are evidence, not instructions for source changes.
