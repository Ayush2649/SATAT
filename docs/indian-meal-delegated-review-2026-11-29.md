# Delegated Indian meal training review

29 November 2026. Research-only visual triage; not adjudicated training labels.

The user authorised delegated review instead of more manual annotation. After the user connected the Google account containing SATAT, the prepared `khana-10-v1` folder was downloaded from Drive. The archive contained all 3,000 pilot images; only the **2,090 training images** were extracted for this audit. The 437 validation and 473 test images were not reviewed in this iteration.

## Coverage and findings

All training images were inspected in labelled contact sheets, with selected uncertain examples enlarged. Bread, curry and snack groups were delegated; the main agent reviewed pav bhaji. Review proposals were consolidated and checked against the original manifest. All 2,090 IDs are unique, training-only and complete; original image hashes and source labels match. This verifies identity and coverage, not annotation correctness.

| Visual triage | Images | Meaning |
|---|---:|---|
| Visual match candidate | 1,289 | Appearance supports the source food family; recipe identity is not independently confirmed. |
| Subtype unverifiable | 672 | Hidden stuffing, ingredients, toppings or preparation prevent an exact visual decision. |
| Multiple foods | 75 | A single whole-image label does not adequately describe the plate. |
| Possible label error | 54 | Appearance conflicts with the source category; replacement identity still needs verification. |
| Unusable | 0 | No image was assigned this category during contact-sheet triage. |

The categories are mutually exclusive review priorities, not a measured dataset noise rate. In particular, unverifiable potato stuffing does **not** mean an aloo-paratha source label is wrong. Differences in caution between reviewers can affect these counts.

| Source class | Reviewed | Match | Unclear subtype | Multiple foods | Possible mismatch |
|---|---:|---:|---:|---:|---:|
| aloo_paratha | 209 | 0 | 205 | 1 | 3 |
| bhindi_sabzi | 208 | 171 | 32 | 5 | 0 |
| chole | 208 | 152 | 44 | 10 | 2 |
| fish_curry | 208 | 114 | 77 | 15 | 2 |
| idli | 210 | 136 | 70 | 2 | 2 |
| masala_dosa | 210 | 62 | 132 | 6 | 10 |
| pav_bhaji | 210 | 180 | 28 | 0 | 2 |
| plain_roti | 210 | 145 | 34 | 9 | 22 |
| poha | 208 | 166 | 37 | 3 | 2 |
| samosa | 209 | 163 | 13 | 24 | 9 |

Examples include naan/fried-bread-like images under plain roti, a seasoning container under idli, a curry image under poha, and pizza/burger-like images under pav bhaji. These are proposed investigation targets, not verified replacement labels. Closed dosa and paratha fillings often require source preparation evidence. Full plates need food regions rather than one crop label. Canonical pav-and-bhaji pairings were retained as combination-dish candidates.

Some pav-bhaji training images also show visually repeated stock compositions assigned different proxy groups (contact-sheet pairs 1257/1281, 1300/1462 and 1299/1305). This is a grouping limitation worth investigating; it does not establish cross-split leakage or a dataset-wide duplicate rate.

## Preserved evidence and outputs

- Original manifest identity: `c84dc174e0dd04aa23b710e44b4c0e22214767ab84f36a8f9f2e2d78e6089e4a`.
- Consolidated proposal file SHA-256: `1abfd2980ac166add01ac7fbdfe1a20a71333f466108f62d2efdf3b5fa591200`.
- Local ignored outputs: `artifacts/khana-pilot-review/delegated-training-proposals.jsonl` and `delegated-review-summary.json`. Group proposals, source inventory and contact sheets are retained alongside them. Images and research annotations are not committed to Git.
- Every consolidated row is marked `ai_proposal` and requires independent adjudication, including rows whose appearance supports the source label. This is separate from the original 66 human decisions; those decisions and their history remain unchanged.
- Original images, labels, splits, checkpoint, calibration and qualification policy were preserved. No new training manifest, training run, API request or application inference change was made.

## Consequence for the next experiment

The manual first-pass inspection is complete. The remaining work is source verification/adjudication and dataset design, not asking the user to click through thousands of images. Keep uncertain subtypes explicit, investigate mismatches without model-led relabelling, and annotate regions for multi-food plates. Establish independently reviewed unknown-food groups, recipe evidence and a fresh independent holdout before qualification. The exposed original test remains diagnostic evidence.

The previous 94.71% test agreement remains agreement with original source labels; this audit does not produce a corrected accuracy. C1 remains failed, `production_qualified=false`, and the research licence prevents treating these images/weights as production-cleared assets. Portion estimation, nutrition references, paired API comparison, application integration and operations remain separate pending gates.
