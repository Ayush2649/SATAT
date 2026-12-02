# Indian meal encoder experiment — 2 December 2026

The planned GPU experiment is complete. The fine-tuned candidate performed worse
than the preserved baseline on the same 437 exposed research validation images.
The baseline is retained; this candidate does not replace the application scanner.
This closes the existing head/kernel/encoder pilot sequence, rather than starting
another equivalent run.

## Executed experiment

The saved Colab notebook used a standard Tesla T4 with PyTorch `2.14.1+cu130`,
NumPy `2.4.6` and Pillow `11.3.0`. Drive mounted successfully after consent. The
unchanged embedded training source revision was `c8d57af8cf78`, from source commit
`2bc5ba12ec31bdba25fcaf41fbc8b19b86f3cb6b`.

All 2,090 training and 437 validation images were copied with checksum checks.
Twelve selection epochs used a grouped fold of training rows only. Epoch five
was selected, then a fresh encoder/head was refitted on all training rows for
five epochs: one head warm-up plus four encoder-tail epochs. No original test
images/features were copied, encoded or evaluated. Labels, splits, review notes,
baseline weights and acceptance thresholds were preserved.

| Exposed research validation | Baseline | Fine-tuned candidate |
|---|---:|---:|
| Correct source-label predictions | 410 / 437 | 406 / 437 |
| Top-1 agreement | 93.82% | 92.91% |
| Macro F1 | 0.938350 | 0.929033 |
| Macro-F1 difference | — | −0.009317 |
| Paired group bootstrap 95% interval for difference | — | −0.027737 to +0.008034 |
| Validation operating point qualified | No | No |

The unchanged research promotion rule requires at least +0.01 macro F1, a
positive bootstrap lower bound and bounded per-class recall regressions. The
candidate fails the gain and interval conditions. The saved decision is
`research_baseline_retained`. Calibration stays at threshold `1.0`, with no
accepted predictions; unknown-food examples remain absent. Validation is already
exposed and source labels are not independently adjudicated, so these figures
are diagnostic agreement, not a real-world accuracy guarantee.

## Saved evidence and inference implementation

The experiment folder is
`SATAT/research/meal-runs/finetune-tail-v1-001` in the authorised Drive. It contains
the full candidate encoder/head, atomic selection/refit checkpoints, selected
epoch history, configuration, calibration, validation predictions and final
report. `review-artifacts.zip` was exported, downloaded and inspected locally;
its five JSON files are retained under ignored
`artifacts/khana-pilot-review/refinement-v1/finetune-tail-v1-001/`.

| Identity | SHA-256 |
|---|---|
| Original manifest, canonical JSON | `c84dc174e0dd04aa23b710e44b4c0e22214767ab84f36a8f9f2e2d78e6089e4a` |
| Candidate encoder file | `91980dbf4fae5c5ebf44b86f5435ff9a740fa8b2468138c25f3061e566b230fe` |
| Calibration, canonical JSON | `49d64e39d085a72ca7ad099af81922b1c850634b630468036a3e6e9b3c961a1f` |
| Validation predictions, canonical JSON | `727a11079ef153d80057c58b7788fd1d33480bc8fdf2083daacf22db258e1e40` |

Added `infer_crop.py` so a completed encoder artifact can actually be loaded and
exercised. It verifies artifact identities, restricts reconstruction to the pinned
DINOv2 architecture, loads weights safely and strictly, and uses the new encoder
rather than old frozen features. Explicit single-food crops and bounded batches
are required. Failed calibration abstains; all results retain research scope,
`production_qualified=false` and the API-fallback requirement. Existing evidence
cannot be overwritten by the CLI.

Five generated-weight/image contracts cover loading, evidence preservation,
tampering, architecture/taxonomy/finite-weight checks, crop/batch restrictions and
fallback. The exact module was also checksum-verified and executed in Colab
against the real candidate checkpoint. A generated 224-pixel image produced
rankings with the expected checkpoint hash, abstention and fallback flags. This
is an inference plumbing check, **not a food-recognition evaluation**. Its output
is saved separately as `inference-smoke.json`; it does not change the training
report or ZIP. The large checkpoint download was cancelled at Drive's size-based
virus-scan warning; the file remains in Drive. No warning was bypassed.

## Next development boundary

The next prerequisite is a new reviewed component dataset, beginning with whole
boiled eggs, khaman/dhokla and curd/dahi, plus unsupported/ambiguous/international
foods and non-food examples. These foods are absent from the ten-class pilot;
additional epochs cannot teach absent labels. Keep the original release protocol
unchanged. Any expanded taxonomy needs its own version, class definitions and a
fresh household/capture-independent holdout. Preserve existing human decisions;
AI review proposals are not replacement ground truth.

Then evaluate multi-food detection/counting and specialist/API routing against
the same meals. Weighed portions and documented recipe nutrition remain separate
P1/N1 work. None is established by a crop classifier or its software tests.
The research data and weights are not production-cleared. No application model,
provider configuration, UI, authentication or Firestore structure changed here.

## Software checks

- **121 Python tests passed**, zero skipped, including the five new inference contracts.
- Standalone TypeScript and lint passed; existing non-fatal lint warnings remain.
- Production build passed and generated **34 routes**.
- Full app suite passed: **76 files, 867 tests passed, 33 emulator-dependent skipped**.
  The initial concurrent run hit ten module-loading timeouts; the unchanged full
  `npm test` suite passed when run alone in 11.53 seconds. The failed log is retained.
- Logs are ignored under `artifacts/khana-encoder-*.log`. Hosted CI for this new
  software checkpoint must be checked after pushing; it is separate from model qualification.
