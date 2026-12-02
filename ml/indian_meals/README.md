# Indian meal classifier starter

Read [the feature PRD](../../PRD.md) first. This is an offline **single-food crop classifier baseline**, not a replacement scanner. No real dataset, trained weights, detector, portion model or production integration is included.

## Files

- `acceptance.v1.json`: frozen initial taxonomy, sample minima and C1 targets.
- `benchmark.py`: standard-library manifest validator and C1 evaluator. Exit 0 = valid data / classifier candidate passed, 1 = failed acceptance targets, 2 = invalid evidence. `production_qualified` remains false.
- `train.py`: frozen DINOv2 ViT-S/14 + linear-head training, resumable checkpoints, validation-only calibration and separate test inference. Official source is pinned to a specific commit; weights are hashed per run.
- `test_benchmark.py`: synthetic contract tests, requiring only Python 3.11+.
- `test_training.py`: tiny CPU mechanics checks; requires PyTorch, Pillow and NumPy; no network or pretrained download. A skip is not evidence that training mechanics passed.
- `train_colab.ipynb`: upload-and-run handoff. Dataset and Google GPU assignment are separate prerequisites.
- `prepare_khana.py` / `test_prepare_khana.py`: explicitly acknowledged research-only download/import of a bounded 10-dish Khana pilot. Requires Pillow; downloading additionally uses `gdown==6.5.2` in Colab. No production-mode conversion exists.
- `review_colab.ipynb`: self-contained CPU-only review screen; uses the existing Drive dataset without another ZIP upload or package/model download.
- `review_data.py`, `review_colab.py`, `review_ui.html`: tested review ledger, Colab callback and responsive interface embedded in the review notebook. `test_review_data.py` / `test_review_colab.py` cover source preservation, persistence, history, conflict detection and notebook source parity.

## Review the completed pilot before training again

The first research pilot and its 25 test disagreements are documented in [the visual review](../../docs/indian-meal-pilot-review-2026-11-27.md). Source labels need human review; 94.71% label agreement is not an independently verified food-accuracy claim.

1. Download **`review_colab.ipynb`**, then open it with Colab's **File → Open notebook → Upload**. Uploading it into the runtime Files sidebar does not open the notebook.
2. Connect a CPU runtime and run its **three code cells in order**: connect Drive, load the tool, open the review screen. Use the same Drive account as the pilot. No starter ZIP or GPU is needed. The long embedded-source cell is collapsed as a Colab form.
3. Keep the reviewer alias `reviewer-1` for your own decisions. Use a different alias for another person; avoid email addresses. Keep one notebook actively writing to the ledger. Two opinions or disagreements are recorded, not automatically adjudicated.
4. Start with **Training / All dishes**. Review 20–30 images, including apparent successes. Model predictions are hidden. Confirm a visible label; for a correction select a candidate and give a reason; use Ambiguous or Multiple dishes when needed. Unknown groups/unusable images are additional options. Candidate labels beyond the trained ten are proposed annotations, not new model capabilities. The scope guide reminds reviewers not to infer hidden filling/ingredients.
5. Each successful decision saves immediately under `MyDrive/SATAT/research/reviews/khana-10-v1/review-ledger.v1.jsonl`. Edits append history; reopening the notebook with the same alias/paths resumes unreviewed items. Use **Download review notes** to save a small JSON backup and return the first batch for inspection.
6. After a runtime reset, rerun all three review cells. Do not rerun training/evaluation. Source images/manifest/model and existing splits remain unchanged. The screen marks existing test images diagnostic; they cannot serve as a fresh independent benchmark after review-informed development.

The ledger binds the manifest, image hashes and candidate-label/guideline version. Stale writers, mismatched data and incomplete history fail with an explicit error instead of silently overwriting. A local lock is a single-writer guard, not a distributed Drive transaction guarantee. Preserve any interrupted ledger/lock and inspect it before recovery; do not delete it to force a green status. Notes are human proposals, never a production approval or automatically generated training manifest.

This review screen uses [Colab's official callback bridge](https://github.com/googlecolab/colabtools/blob/main/google/colab/output/_js.py). The real callback adapter and HTML are tested locally with generated images. Browser layout/keyboard checks use simulated viewports, not physical devices or an authenticated Colab session. Run the first small review batch in your Colab account before reviewing all images.

## Local checks (no dataset or credentials)

```powershell
python -m unittest discover -s ml/indian_meals -p 'test_*.py' -v
python ml/indian_meals/benchmark.py --help
```

The test suite uses fabricated labels/features and temporary byte files. Its results only test evaluator/training mechanics; they do not measure a real model's food recognition. Training-image decoding is verified separately by the training preflight.

## Dataset layout

Keep large/private files outside Git, for example `ml/indian_meals/data/` (ignored) or an external data folder:

```text
meal-data/
  manifest.json
  crops/
    meal-0001-rice.jpg
    ...
```

Follow PRD section 7 for the manifest. Populate SHA-256 from the actual image bytes; use reviewed source permissions and stable capture-family groups. The illustrated manifest in the PRD deliberately fails validation until replaced. There is no synthetic or public photo package masquerading as a weighed reference set.

```powershell
python ml/indian_meals/benchmark.py validate --manifest ml/indian_meals/data/manifest.json --data-root ml/indian_meals/data --scope production
```

Production mode rejects sources marked research-only. Research mode permits approved research sources, but does not grant permission or qualify weights for a product. The metadata needs an independent rights audit; typing `approved: true` is not proof of rights.

### First research-only dataset: Khana

On 27 November 2026 the user selected a **research-only prototype**, isolated from future SATAT production training. [Khana's publisher](https://khana.omkarprabhu.in/) permits non-commercial research/education only. These images/weights must not silently become production assets. Prototype intent does not grant additional commercial rights.

The verified publisher Drive folder contains `dataset.tar.gz` (6,904,199,066 bytes, approximately 6.9 GB / 6.43 GiB), with named class folders under `khana/` and extensionless image filenames. AppleDouble/resource metadata and hidden files are ignored. Initially only archive headers were inspected locally within a 12 MB cap per inspection. The user subsequently completed the real research import/training in Colab and returned its reports and disagreement images for review. Source file ID and mapping are recorded in the importer. No full dataset was downloaded into this repository.

The pilot selects ten source categories with explicit mappings: aloo paratha, bhindi masala, chana masala, chapati, fish curry, idli, masala dosa, pav bhaji, poha and samosa. Ambiguous labels such as generic biryani are not mapped to a specific meat/vegetarian subtype. Original image labels have not been independently re-annotated.

Run the new optional **Prepare Khana research pilot** cell after mounting Drive and before dataset validation. Set `PREPARE_KHANA_RESEARCH=True` only for this acknowledged research experiment. It downloads to Drive, preserves the source archive, writes normalised images and the real manifest to a separate research folder, and sets research scope in the subsequent configuration cell. It requires more than 6.9 GB of available Drive space plus room for the prepared subset. Data preparation runs on CPU; a GPU is needed for the later training stage.

Equivalent command after installing the pinned downloader in the training environment:

```bash
python ml/indian_meals/prepare_khana.py --archive /content/drive/MyDrive/SATAT/research/khana-source/dataset.tar.gz --output /content/drive/MyDrive/SATAT/research/khana-10-v1 --download --reuse-prepared --research-only --acknowledge-source-terms
```

Download interruptions use a `.part` file and resume. A source quota/access error must be resolved through the publisher's normal link or by waiting; no permissions, TLS or quotas are bypassed. Existing unexpected archives/datasets are never overwritten. The expected file size is a change/incompleteness check, not a publisher-signed content checksum; the actual SHA-256 is recorded after import. A changed publisher archive requires review and a source-version update.

The importer avoids tar extraction and instead decodes only bounded food-image members, strips metadata, removes exact duplicates, groups nearby dHash/colour images and quarantines conflicting labels/splits. Published splits are preserved if present; otherwise the pilot gets deterministic provisional grouped 70/15/15 splits. Perceptual hashes are imperfect and household provenance is unavailable: **this is not an independently qualified release benchmark**.

The 10-class pilot can train a recognition head. Its absent classes/unknown groups and unreviewed reference independence mean the unchanged 30-class C1 release protocol cannot pass. A failed release gate on this pilot is expected; do not lower it or claim quantity/nutrition accuracy. Use `preparation-report.json` to inspect counts, skipped images and grouping before training.

## GPU run

### Exact Colab sequence

1. Open [Colab](https://colab.research.google.com/) with the intended Google account. Check **Settings → Subscription** for that account's plan and compute balance before buying anything. Eligible paid Google AI Pro plans currently include Colab compute; storage-only plans and trials do not. Google lists additional eligibility requirements, including 18+, for the bundled benefit. See [Google's benefit details](https://support.google.com/googleone/answer/14534406?hl=en) and [Colab FAQ](https://research.google.com/colaboratory/intl/en-GB/faq.html). A specific GPU is not guaranteed.
2. Download `ml/indian_meals/train_colab.ipynb` from the `feat/indian-meal-specialist` branch, or use the local file. In Colab choose **File → Upload notebook** and select it. Save your own copy in Drive.
3. Prepare the actual authorised image dataset and `manifest.json` using PRD section 7. This is still a prerequisite, not a bundled asset. Review train/validation/test capture families and source permissions before using GPU time.
4. Connect and run the first code cell to check the environment. CPU is sufficient for dataset preparation. Before training, choose **Runtime → Change runtime type → Python 3 → GPU** and reconnect; start with a T4 if offered for this small baseline. A CPU-only result means GPU training must not start yet. After switching runtimes, rerun setup/upload and Drive mounting; prepared research data stays in Drive and can be reused.
5. In Colab's left **Files** panel, upload `artifacts/indian-meal-starter.zip` from the local project. The uploaded runtime path must be `/content/indian-meal-starter.zip`. Run the extraction/tests cell; it checks the offline tools without downloading pretrained weights.
6. Put the authorised dataset at `/content/meal-data/manifest.json` and `/content/meal-data/crops/...`, matching manifest-relative paths. For many images, copy an authorised dataset archive into the runtime and unpack it after inspecting its paths. Do not upload `.env` or service credentials. Runtime-local data must be restored after a restart.
7. Run the **Durable checkpoints** cell and complete the Google Drive connection yourself after reviewing the notebook. Keep `OUTPUT` under `/content/drive/MyDrive/SATAT/meal-runs/pilot-001`; this persists checkpoints. Merely creating a folder called `drive` without mounting Drive is not durable storage.
8. Run the configuration/validation cell with `EPOCHS=30`, `BATCH_SIZE=32`, `SEED=42`, `RESUME=False`. Keep `SCOPE='production'` only for production-approved data; use `research` for a research-only experiment. A failed validation must be fixed before training. Use a new output folder for a changed configuration; after a genuine interruption use the unchanged configuration with `RESUME=True`.
9. Run the **Train using train/validation only** cell. It downloads the pinned official DINOv2 backbone and trains the small head. If GPU memory is insufficient, start a new run with a smaller batch size; do not resume a mismatched configuration.
10. Freeze the candidate and its validation-selected calibration. Set `RUN_FINAL_TEST=True` in the **Sealed test evaluation** cell, then run it. An acceptance failure is a real failure, not a reason to delete difficult test images or lower protocol counts. Pilot datasets below release sample minima can train but cannot qualify.
11. Run the export cell and retain `satat-meal-review.zip` with metadata, calibration, predictions and the classifier report. Keep the large checkpoint files in Drive. Disconnect the runtime when finished so it does not consume compute unnecessarily. Return the report for review; classifier success alone does not qualify thali detection or portions.

Use Python 3.11+ with a compatible preinstalled CUDA PyTorch build, NumPy and Pillow. Colab normally supplies these; the notebook records exact versions. If unavailable, install from the official package registry in that separate training environment, never add Python/ML dependencies to the Next.js app.

The following commands are real, but **require approved data and a GPU**:

```bash
python ml/indian_meals/train.py train --manifest /content/meal-data/manifest.json --data-root /content/meal-data --output /content/drive/MyDrive/SATAT/meal-runs/pilot-001 --scope production
```

Resume an interrupted run with exactly the same arguments plus `--resume`. Save to durable storage. Data, backbone weights, preprocessing, epochs, seed, batch size, learning rate and scope must match the checkpoint. A new configuration needs a new run directory. `--allow-cpu-smoke` is only for deliberately small development checks; it is not a substitute for an assigned GPU.

Training only encodes train/validation examples. Test-file hashes/decode validity are checked in preflight, but their contents are not encoded or used for fitting/checkpoint/calibration selection. Do not inspect test predictions to tune hyperparameters.

After freezing the candidate and validation-selected operating point:

```bash
python ml/indian_meals/train.py predict --manifest /content/meal-data/manifest.json --data-root /content/meal-data --output /content/drive/MyDrive/SATAT/meal-runs/pilot-001 --scope production
```

This exports test predictions and runs C1 automatically. A pilot below the required scope/counts should fail acceptance; do not lower release counts to make it green. If validation cannot meet the precision/coverage/unknown targets, that failure is preserved in calibration and C1 cannot pass.

You can re-run the evaluator without a GPU:

```bash
python ml/indian_meals/benchmark.py evaluate --manifest /content/meal-data/manifest.json --data-root /content/meal-data --predictions /content/drive/MyDrive/SATAT/meal-runs/pilot-001/predictions.json --calibration /content/drive/MyDrive/SATAT/meal-runs/pilot-001/calibration.json --scope production --output /content/drive/MyDrive/SATAT/meal-runs/pilot-001/classifier-report.json
```

## Measured portions and nutrients (P1/N1)

`meal_benchmark.py` and `meal_acceptance.v1.json` implement the PRD's portion and nutrient **candidate** gates separately from crop recognition. This does not add a portion model or change the application scanner. A passing software test is not a passing model experiment.

`prepare_nutrition5k.py` prepares a bounded development subset from the [publisher's Nutrition5k objects](https://github.com/google-research-datasets/Nutrition5k). It preserves the official training/test distinction, selects only training IDs with publisher-listed overhead imagery, records all source-object hashes and strips image metadata. Publisher-labelled plate-only/tare records are excluded before prediction and their IDs are disclosed. Unavailable selected images or invalid metadata abort preparation; existing output directories are never overwritten.

```bash
python ml/indian_meals/prepare_nutrition5k.py --output /path/to/new-nutrition5k-development --count 24 --acknowledge-source-terms
```

This downloads two metadata tables, official split lists, the bounded overhead inventory and at most 100 selected RGB images. It does not download the 181 GB archive, videos or test images. Sources are retained with the publisher's CC BY 4.0 attribution. Our imported subset remains research/development evidence. Cafeteria composition-derived nutrients are not laboratory assays or independently reviewed Indian household recipes.

The importer deliberately leaves `components: []` and `components_complete: false`: ingredient weights are not visible cooked-food region annotations. Oil accounting, cooked recipe yield and Indian domain remain unverified. The subset therefore cannot pass P1/N1 release gates. Do not invent missing annotations or change these fields merely to obtain a pass.

To evaluate real prediction artifacts once available:

```bash
python ml/indian_meals/meal_benchmark.py --manifest /path/to/manifest.json --data-root /path/to/images --predictions /path/to/predictions.json --baseline /path/to/fixed-portion-baseline.json --split held-out --output /path/outside-dataset/new-report.json
```

Reference schema `satat-measured-meals-v1` records dataset/version/scope/purpose, sources, independent-review evidence and `meals`. Each meal binds ID, capture group, split, domain, image hash, weighed mass/provenance, component masses/completeness and calories/protein/carbohydrate/fat totals. Nutrition provenance must identify weighed-ingredient composition or laboratory evidence; documented oil and cooked yield require their own references. Complete component masses must agree with plate mass within 1 g or 1%. An image hash or a typed provenance string is not independent certification.

Prediction files bind `manifest_sha256`, checkpoint `model_sha256` and one row for every selected meal, including `status: "abstained"` or `"error"`. Successful rows provide `components: [{id, grams}]` and `nutrition: {calories, proteinG, carbsG, fatG}`. Component IDs require frozen external alignment; this evaluator does not qualify thali detection. The fixed-portion baseline additionally records `method: "fixed_portion"`, `selection_split: "train"` and `configuration_reference`; freeze it before evaluating the holdout.

Missing component predictions contribute zero estimated grams to errors and remain in coverage denominators. Missing nutrient predictions cannot earn a passing MAE through omission. The report includes per-food grams MAE, median/p90 relative mass/calorie error, coverage, baseline improvement, catastrophic undercount and macro MAE, binding all artifact/policy hashes. Release evidence requires 300 independent held-out Indian meals and reviewed component/recipe/oil/yield references. Development, incomplete or missing evidence fails; report paths cannot overwrite inputs, existing reports or the reference dataset. Exit 0 means portion/nutrient candidate gates passed, 1 means saved failed gates, 2 means invalid evidence. `production_qualified` always remains false pending the other release gates.

New contract tests use generated data only; the live API development experiment, if run, is separate from CI.

## Research recognition refinement

`refine_head.py` fits three preregistered classifier families on the existing frozen feature cache, selects family/epoch using a grouped fold of training rows only, and refits a three-seed ensemble. `refine_kernel.py` selects a bounded RBF kernel classifier using grouped training-only cross-validation. Both verify cache, manifest and baseline identity, exclude test features, preserve original inputs and save failed promotion reports. Exact-kernel fitting refuses more than 5,000 training samples rather than silently truncating data.

```bash
python ml/indian_meals/refine_head.py --help
python ml/indian_meals/refine_kernel.py --help
```

Both were actually run on the research pilot on 30 November. Each correctly matched 411/437 validation labels versus the baseline's 410/437, with uncertain macro-F1 gains and a class-recall regression. Neither is promoted. See [executed refinement evidence](../../docs/indian-meal-refinement-2026-11-30.md). No labels were automatically corrected, no release test was reused and no application model was replaced.

The encoder experiment **completed on 2 December**: 12 selection epochs and five
fresh refit epochs on a standard T4. It regressed to 406/437 validation labels
correct versus baseline 410/437, so the baseline is retained. See [saved encoder
result](../../docs/indian-meal-encoder-result-2026-12-02.md). Do not rerun this pilot
as setup; next work is the missing component classes, unknowns and fresh holdout.

For reproducibility, **`finetune_colab.ipynb`** is self-contained: no new ZIP upload,
manual source copying or dataset download is needed when existing SATAT research
files are present in Drive. It adapts the last two pinned encoder blocks, selects
epochs on training rows only, resets/refits and scores exposed research
validation. It does not train portions/macros or use test photos. Saves remain in
`SATAT/research/meal-runs/finetune-tail-v1-001`, separate from the baseline.

Checkpoints save every epoch; an unchanged interrupted run resumes automatically. A changed source/configuration requires a new run name. Keep the GPU run within the standard resources offered to the account; no paid benefit is required or activated by this code. Disconnect the runtime when finished. A better research score still cannot qualify the production scanner.

The notebook is generated from reviewed source using `python ml/indian_meals/build_finetune_notebook.py`. Regenerate it after changing an embedded source file. Notebook contracts check exact source parity, empty saved outputs, executable cells and complete atomic report export. Full offline tests need CPU PyTorch `2.8.0`, NumPy `2.3.2` and Pillow; CI installs pinned CPU packages separately from the Next.js app and downloads no pretrained model or food images. GPU runs record their actual preinstalled versions; numerical identity across different hardware is not assumed.

## Component data collection (version 2)

`component_collection.v2.json` extends the collection vocabulary with
`whole_boiled_egg` and the broad `khaman_dhokla` family; `curd` already exists in
the original 30 classes. It binds the unchanged original acceptance policy by
canonical checksum. This is a collection plan, **not a relaxed release policy**.

`component_data.py` reuses the saved Khana archive only after matching its complete
checksum to the preserved preparation receipt. It stages dhokla, selected
unsupported Indian/international foods and thali candidates outside old data.
Source labels are hints; anda curry is not boiled egg, chaas is not curd, and a
thali label supplies neither component boxes nor an automatic unknown label.

```bash
python ml/indian_meals/component_data.py --archive /path/to/dataset.tar.gz --prior-manifest /path/to/khana-10-v1/manifest.json --output /path/to/new-component-collection --research-only --acknowledge-source-terms
```

Old member identities and exact image hashes are excluded, and similar new images
are grouped as visual proxies. Images are decoded/re-encoded without EXIF. Every
row remains `pending`, `unassigned`, with no component truth. The output deliberately
is `collection.json`, not a training manifest. `verify_pool()` checks its image and
JSON identities without modifying it. No download, model fitting, automatic split,
gram mass or nutrition labels are generated.

`component_intake.py` offers the same local-only staging for supplied meal images:

```bash
python ml/indian_meals/component_intake.py --images /path/to/meal.jpg --output /path/to/new-supplied-collection --permission-reference "Recorded source permission" --research-only
```

This performs no cloud upload. Supplied failures are marked exposed development
data and cannot become a fresh sealed holdout. Original files stay unchanged.
The owner's dish descriptions are context, not independently reviewed boxes or
weighed reference labels.

`validate_annotations(pool_root, annotations)` checks a separate
`satat-component-annotations-v2` review object bound to the collection checksum.
Records supply image ID/hash, two distinct human review attestations, capture
group/provenance, explicit split, prior-overlap review, scene/completeness and
normalized `bbox_xywh` component boxes. Components carry a class or unknown kind
and `visible_count` as an integer or null. It rejects out-of-image/duplicate boxes,
invalid counts, AI-only adjudication and capture/proxy leakage across splits.
It never changes original data or asserts that attestations are genuine. Coverage,
rights, independent holdout review and model/detection qualification remain
separate; a structurally valid review alone cannot mark training or production ready.

## Research crop inference

After an encoder experiment has completed, `infer_crop.py` can load its full
`candidate-encoder.pt` and run **single-food crop** rankings. It verifies model,
report, configuration, calibration and prediction hashes before constructing the
pinned architecture. It uses the fine-tuned encoder, not the baseline feature
cache, and does not download pretrained weights again. The pinned architecture
source may be downloaded from the official DINOv2 repository on first use.

```bash
python ml/indian_meals/infer_crop.py --run /path/to/completed-encoder-run --input-kind single_food_crop --images /path/to/crop.jpg --output /path/to/new-crop-predictions.json
```

This does not detect/crop a whole thali or estimate portions/nutrition. Failed
calibration abstains; even a diagnostic acceptance retains `research` scope,
`production_qualified=false` and the API-fallback requirement. Existing output
files are never overwritten. Input images, checkpoints and reports remain
unchanged. Hash agreement establishes artifact consistency, not independent
accuracy, data rights or release approval. CPU/generated-image contracts run in
CI without a model/dataset download. The same module also loaded the actual
candidate in Colab and passed a generated-image smoke check; this checks the
loading/prediction path, not food-recognition accuracy.

## Classifier results to return

Return `metadata.json`, `calibration.json`, `predictions.json` and `classifier-report.json` for review. Save `head.pt`, `last.pt` and `features.pt` outside Git and record their checksums/artifact location. Do not share contributor images or Drive contents without authorisation. Reproducibility is a recorded run and checkpoint, not a guarantee of identical floating-point results across different GPU/software stacks.

C1 success is only a classifier milestone. The paired DeepSeek comparison, independent provenance review, detection, weighed-portion/nutrition gates, app integration and operational checks remain mandatory before marking the feature done or pushing a completed trained-feature release. See the PRD completion ledger.
