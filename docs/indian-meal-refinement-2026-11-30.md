# Indian meal recognition: measured refinement, 30 November 2026

Two new research classifiers were actually fitted and compared with the preserved baseline. Neither demonstrated a reliable improvement, so neither replaces the baseline or the application scanner. Encoder fine-tuning is implemented and tested, but its real GPU experiment is not yet complete.

## Executed experiments

The unchanged Khana pilot has 2,090 training images and 437 validation images across ten source-labelled classes. The downloaded frozen DINOv2 feature cache contains exactly these 2,527 images, with no test features. Its checksum, manifest identity, pretrained encoder configuration and baseline checkpoint were verified before fitting.

| Model | How it was fitted | Validation agreement | Macro F1 | Paired 95% interval for F1 gain | Decision |
|---|---|---|---|---|---|
| Preserved linear baseline | Original research run | 410/437 (93.82%) | 0.938350 | — | Retained |
| Normalised MLP ensemble | Three head families, training-only grouped epoch/architecture selection; selected MLP refitted for 19 epochs with three seeds | 411/437 (94.05%) | 0.940529 | −0.014058 to +0.019416 | Insufficient gain; aloo-paratha recall also regressed |
| RBF kernel classifier | Twelve gamma/regularisation combinations, three grouped training-only folds; chosen configuration refitted on all training rows | 411/437 (94.05%) | 0.940635 | −0.017031 to +0.021142 | Insufficient gain; aloo-paratha recall also regressed |

Both plans required at least 0.01 macro-F1 gain, a positive paired-group-bootstrap lower bound and per-class recall of at least `max(0.70, baseline − 0.05)`. Neither met these research promotion rules. Thresholds and release policy were not relaxed. Calibration still cannot establish unknown-food rejection: no unknown validation examples exist, and `validation_operating_point_passed` remains false.

Architecture/epoch/kernel selection used training rows only. The original validation set was scored after refitting each experiment and used for calibration. It is already exposed research data, not a fresh independent release holdout. No original test features, photos or predictions were used in these experiments. Original labels, splits, images, human-review decisions, baseline weights and calibration were preserved; AI review proposals were not silently converted into training labels.

## Reproducible artifacts

Raw artifacts remain outside Git under `artifacts/khana-pilot-review/refinement-v1/`:

| Artifact | SHA-256 |
|---|---|
| Original manifest (canonical JSON) | `c84dc174e0dd04aa23b710e44b4c0e22214767ab84f36a8f9f2e2d78e6089e4a` |
| Frozen feature file | `49dcba7e91c472dfffdf9bd9fcc1e84fadcb852997230e2018c1f56510950191` |
| Baseline head file | `1a6bccfe24563cbf3ac4d6938f9b1641daedc3e097dd41d21cfc991e5634ff1f` |
| `run-001/candidate-head.pt` | `394a137dd45ea66275da377b590933b6d140e121e2e6fdff698ec5148161a2da` |
| `kernel-run-001/candidate-kernel.pt` | `5e94ba5823af8567def722dea02ad62e297eabf5b103070457e9152100f36fb0` |

Each output retains its experiment plan, internal selection, validation predictions, calibration, result report and executed-source snapshot. Local runs used PyTorch `2.8.0+cpu` and NumPy `2.3.2`. Generated-fixture software tests are distinct from these real-image-feature experiments.

## Next experiment: image encoder adaptation

`finetune.py`, `finetune.v1.json` and the generated, self-contained `finetune_colab.ipynb` fine-tune the last two pinned DINOv2 transformer blocks and final norm, with a new classifier head. This can change the visual representation, unlike the two frozen-feature experiments above.

- Standard GPU preflight; no automatic paid upgrade or CPU fallback for this full image experiment.
- Up to 12 training-only selection epochs, including one head-only warm-up, followed by a fresh pretrained-encoder refit for the selected fixed epoch count. The old all-training head cannot leak into the internal fold.
- Bounded crop, mirror, brightness and contrast augmentation; separate head/encoder learning rates, class weights, gradient clipping and finite-value checks.
- Only training/validation photos are copied into the runtime cache, with original image hashes checked. No test photos are copied or encoded.
- Atomic per-epoch checkpoints bind source, plan, manifest, baseline and feature hashes. Interrupted runs restore model, optimiser, epoch and RNG state; changed configurations require a different output directory.
- Saves a separate encoder checkpoint, predictions, calibration and a small review ZIP under `SATAT/research/meal-runs/finetune-tail-v1-001`. Old frozen features cannot be reused with the new encoder.

The notebook embeds verified source code, so the user need not prepare another source ZIP or repeat image annotation. Drive authentication/permission consent, if requested, remains a user action. No GPU fine-tuning outcome is claimed until its report is received.

Execution was attempted in the authorised Colab account on 30 November. The first runtime had no CUDA accelerator and correctly stopped at the preflight. Applying the standard T4 setting, waiting for provisioning and refreshing the saved notebook produced Colab's explicit **“No backend with GPU available”** error. The offered CPU-only fallback was declined. A saved Drive copy is ready to resume when a standard GPU is available; no paid upgrade, account switch, training launch or completed encoder report is claimed. No dataset download or new annotation task is required to retry this experiment.

## What this does not establish

All artifacts remain research-only and `production_qualified=false`. Recognition agreement against imperfect source labels is not real-world meal accuracy. Twenty required classes, unknown groups, independent adjudication and a fresh household-independent holdout are still missing. These experiments do not train thali detection, weighed portion estimation or recipe/macronutrient calculation. P1/N1 and the live API findings remain separately documented in [measured evaluation](indian-meal-measured-evaluation-2026-11-30.md).

## Software verification

Nineteen new contracts cover train-only grouped selection, cache/checkpoint integrity, validation independence of fitted heads, real generated-feature fitting, encoder-tail updates, deterministic interruption recovery, finite losses, test-image exclusion and exact notebook/source/export identity. CI now installs pinned CPU PyTorch/NumPy and runs the existing training-mechanics tests as well. It downloads no dataset or pretrained encoder for these checks.

All 116 offline tests passed without skips; 860 application tests passed and 33 emulator-dependent tests were skipped. Standalone TypeScript, lint and production build passed (34 routes). Hosted Actions for source commit `2bc5ba12ec31bdba25fcaf41fbc8b19b86f3cb6b` passed in [run 46442220479](https://github.com/Ayush2649/SATAT/actions/runs/46442220479), including the newly installed CPU training dependencies and contracts. Further checkpoint results are recorded in `PROJECT_STATUS.md`; model promotion remains failed regardless of software checks passing.
