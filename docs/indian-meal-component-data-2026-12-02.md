# Indian meal component data — 2 December 2026

The next development stage has moved beyond the closed classifier pilot. A new
research collection contains **825 candidate images**, saved in the authorised
Drive at `SATAT/research/component-collection-v2-001`. The existing source archive
was reused; no new dataset download, paid upgrade or training run was started.

| Candidate source label | Staged images | Intended review |
|---|---:|---|
| Dhokla | 300 | Broad khaman/dhokla family; verify visible food and subtype |
| Anda curry, chaas, gulab jamun | 225 total | Unsupported Indian foods, including egg/curd look-alikes |
| Margherita pizza, garlic bread, grilled sandwich | 225 total | International-food fallback examples |
| Thali | 75 | Multiple component boxes/counts; no automatic unknown label |

One exact duplicate was skipped. The source inventory contained 1,211 dhokla and
1,632 thali image entries; the bounded collection deliberately does not ingest all
131,000+ source images. These are source-labelled candidates, not independently
verified examples. The publisher's [labels](https://khana.omkarprabhu.in/files/labels.txt)
include dhokla, anda curry and chaas, but no plain boiled-egg or curd class.
Egg curry must not be substituted for plain boiled eggs, or chaas for dahi.
Khana remains [non-commercial research/education data](https://khana.omkarprabhu.in/).

## Implemented preparation and annotation contracts

- `component_collection.v2.json` binds the original acceptance-policy checksum
  and adds `whole_boiled_egg` and the broad `khaman_dhokla` family to the collection
  vocabulary. `curd` already exists among the original 30 classes. The original
  classifier acceptance policy remains unchanged; this plan cannot qualify a new release.
- `component_data.py` validates the complete source-archive hash against the
  original preparation receipt, excludes prior source members/image hashes,
  re-encodes bounded images without EXIF, detects exact duplicates and groups
  perceptually similar candidates. It stages into a separate temporary directory
  and publishes only after image/collection integrity checks pass. Existing output,
  old data and unsafe archive paths are never overwritten/extracted.
- Every new row remains `pending`, `unassigned`, with no component labels, counts
  or capture identity. The output is `collection.json`, deliberately incompatible
  with the existing training-manifest contract. Folder labels are hints. Thali
  photos do not receive invented component boxes or an unknown-food ground truth.
- Separate annotation validation checks image/collection identity, two distinct
  human review attestations, capture provenance, prior-overlap review, explicit
  splits, complete scene evidence, normalized boxes, visible counts and unknown
  kinds. Invalid/duplicate boxes and capture/visual-proxy split leakage fail.
  AI proposals cannot masquerade as independent adjudication. These structural
  checks cannot verify the truth of a reviewer or permission attestation.
- `component_intake.py` stages supplied meal photos locally with metadata removal,
  immutable input checks and a bounded duplicate-safe intake. Exposed development
  photos cannot become a new sealed holdout. No cloud upload is performed.

The two meal-scan failures supplied on 1 December were actually staged locally in
ignored `artifacts/khana-pilot-review/component-supplied-v2-001/`. Their original
files remain unchanged. The owner's food descriptions are preserved separately as
context, not independent annotations or measured nutrition. This keeps those exact
failures in the development scope without claiming two images provide a training
or release dataset.

## Execution evidence

The archive was confirmed in Drive at 6,904,199,066 bytes. After the previous GPU
session expired, an ordinary CPU runtime was connected. The user completed the
fresh Drive permission prompt; one mount rerun then succeeded. The new source
bundle was uploaded and checksum-verified, and its eleven original collection
contracts ran before preparation. The final repository additionally includes two
supplied-photo intake contracts and the exposed-holdout/duplicate-region guards.
No GPU, model API or Colab AI feature was used for collection.

| Evidence | Identity |
|---|---|
| New candidate collection, canonical JSON | `fe6d6b54ebcd6e4795b2c979dc33cae944207ee884cffb7cb0ae27e4c539f590` |
| Preserved full source archive | `4d8955b1a270d168e479d96572d96c465dba4cc3cce58ae20f546b9b796bf7a3` |
| Executed source ZIP | `e9541ba6d63603b894d23df0c86b8f2bb410abc478ff134a3b0a9618fe3c0542` |
| Preserved prior manifest, canonical JSON | `c84dc174e0dd04aa23b710e44b4c0e22214767ab84f36a8f9f2e2d78e6089e4a` |
| Local supplied-photo collection, canonical JSON | `81e5eed5cedcc62d602eba87fea61c687b318947be149b0ee811437d9bbf5d26` |

The Drive folder preserves `collection.json`, `collection-report.json`, sanitized
images and `executed-source.zip`. Saved notebook cells retain the exact execution
and verification steps. The prepared data, source snapshot and permission context
remain research-only and outside Git. Runtime-upload files are temporary; the
published Drive collection is durable.
An additional read-only notebook check verified all 825 saved image checksums,
the collection identity, prior manifest and executed source ZIP after publication.

## Remaining data and model work

The bounded archive import still has **no plain boiled-egg or curd candidates**,
and no reviewed non-food or ambiguous examples. The two supplied failure scenes
provide development context only. Component boxes/counts, independently established
capture identities, adjudication, broader examples of the missing foods and a new
independent holdout remain necessary. Visual proxy grouping and exact exclusion do
not establish household independence or eliminate all near-duplicate overlap.

The collection report therefore records `reviewed_samples=0`, `training_ready=false`
and `production_qualified=false`. No expanded model or thali detector was trained
or integrated. The next concrete milestone is complete reviewed component data
and baseline detector evaluation, not another run of the unchanged ten-class pilot.
Weighed portions and recipe/macronutrient qualification remain separate P1/N1 work.

Thirteen new generated-image/archive tests cover taxonomy preservation, source
receipts, pending-state/trainer exclusion, old-image exclusion, atomic failure,
annotation integrity, reviewers, boxes/counts, split leakage, metadata removal,
duplicate supplied inputs and exposed-holdout rejection. Full test/build results
are recorded in `PROJECT_STATUS.md`; software checks do not establish food accuracy.
