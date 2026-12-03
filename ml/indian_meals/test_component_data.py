"""Generated image/archive/annotation contracts; no food-accuracy assertions."""
import copy
import io
import json
import random
import tarfile
import tempfile
import unittest
from pathlib import Path

from PIL import Image
from benchmark import digest, file_digest, read_json, validate_manifest
from component_data import PLAN, load_plan, prepare, validate_annotations, verify_pool


class ComponentDataTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.archive = self.root / "source.tar.gz"
        self.prior = self.root / "prior/manifest.json"
        self.prior.parent.mkdir()
        self.old = {"research_only": True, "samples": [{"sha256": "0" * 64, "source_member": "prior/photo.jpg"}]}
        self.make_archive()
        self.receipt()

    def make_archive(self, unsafe=None):
        with tarfile.open(self.archive, "w:gz") as bundle:
            for i, label in enumerate(["dhokla", "dhokla", "anda curry", "chaas", "margherita pizza", "thali"]):
                rng = random.Random(i)
                raw = io.BytesIO()
                Image.frombytes("RGB", (24, 24), rng.randbytes(24 * 24 * 3)).save(raw, format="PNG")
                item = tarfile.TarInfo(f"dataset/{label}/{i}.png")
                item.size = len(raw.getvalue())
                bundle.addfile(item, io.BytesIO(raw.getvalue()))
            if unsafe:
                item = tarfile.TarInfo(unsafe); item.size = 1
                bundle.addfile(item, io.BytesIO(b"x"))

    def receipt(self):
        self.prior.write_text(json.dumps(self.old))
        self.prior.with_name("preparation-report.json").write_text(json.dumps({"archive_sha256": file_digest(self.archive)}))

    def build(self):
        output = self.root / "new-collection"
        report = prepare(self.archive, self.prior, output, research_only=True, acknowledge_terms=True)
        return output, report

    def annotation(self, root):
        pool, _ = verify_pool(root)
        sample = next(r for r in pool["samples"] if r["source_label"] == "dhokla")
        return {"schema": "satat-component-annotations-v2", "collection_sha256": digest(pool), "records": [{
            "sample_id": sample["id"], "image_sha256": sample["sha256"],
            "reviewers": [{"alias": "reviewer_a", "kind": "human", "reference": "generated contract"}, {"alias": "reviewer_b", "kind": "human", "reference": "generated contract"}],
            "capture_group": "generated-household-1", "capture_reference": "generated example only",
            "split": "train", "prior_overlap_review": "generated overlap review only",
            "components_complete": True, "scene_kind": "single_food", "components": [{
                "label": "khaman_dhokla", "unknown_kind": None, "bbox_xywh": [.1, .1, .7, .7], "visible_count": 3}]}]}

    def test_versioned_taxonomy_preserves_original_policy(self):
        before = file_digest(PLAN.with_name("acceptance.v1.json"))
        plan, classes = load_plan()
        self.assertEqual(len(classes), 32)
        self.assertIn("curd", classes)
        self.assertEqual(classes[-2:], ["whole_boiled_egg", "khaman_dhokla"])
        self.assertEqual(before, file_digest(PLAN.with_name("acceptance.v1.json")))
        self.assertEqual(plan["source_rules"]["anda curry"]["label_hint"], "unknown")
        self.assertEqual(plan["source_rules"]["chaas"]["label_hint"], "unknown")

    def test_pending_pool_has_real_files_no_fabricated_labels_or_splits(self):
        before = self.prior.read_bytes()
        root, report = self.build()
        pool, _ = verify_pool(root)
        self.assertEqual(len(pool["samples"]), 6)
        self.assertEqual(before, self.prior.read_bytes())
        self.assertFalse(report["training_ready"])
        self.assertEqual(set(report["missing_focus_classes"]), {"whole_boiled_egg", "curd"})
        self.assertIn("non_food", report["unknown_groups_without_candidates"])
        self.assertTrue(all(r["split"] == "unassigned" and r["components"] is None for r in pool["samples"]))
        self.assertFalse((root / "manifest.json").exists())
        with self.assertRaises(ValueError): validate_manifest(pool, root, "research")

    def test_prior_exposed_members_excluded_without_decoding(self):
        self.old["samples"][0]["source_member"] = "dataset/dhokla/0.png"
        self.receipt()
        root, report = self.build()
        self.assertEqual(len(verify_pool(root)[0]["samples"]), 5)
        self.assertEqual(report["skipped"]["prior_exposed_source_member"], 1)

    def test_research_terms_and_existing_output_protected(self):
        for kwargs in [{}, {"research_only": True}, {"acknowledge_terms": True}]:
            with self.assertRaises(ValueError):
                prepare(self.archive, self.prior, self.root / "none", **kwargs)
        root, _ = self.build()
        before = (root / "collection.json").read_bytes()
        with self.assertRaises(ValueError): self.build()
        self.assertEqual(before, (root / "collection.json").read_bytes())

    def test_archive_receipt_and_unsafe_paths_rejected_atomically(self):
        self.make_archive("../outside.jpg")
        with self.assertRaises(ValueError): self.build()  # archive hash changed
        self.receipt()
        with self.assertRaises(ValueError): self.build()  # unsafe member
        self.assertFalse((self.root / "new-collection").exists())
        self.assertFalse((self.root / "outside.jpg").exists())

    def test_valid_annotation_attestations_preserve_pool_and_do_not_qualify_model(self):
        root, _ = self.build()
        before = (root / "collection.json").read_bytes()
        report = validate_annotations(root, self.annotation(root))
        self.assertEqual(report["reviewed_records"], 1)
        self.assertEqual(report["pending_records"], 5)
        self.assertFalse(report["training_ready"])
        self.assertFalse(report["production_qualified"])
        self.assertEqual(before, (root / "collection.json").read_bytes())

    def test_missing_ai_or_same_reviewer_cannot_adjudicate(self):
        root, _ = self.build()
        for mode in ["missing", "ai", "same"]:
            data = self.annotation(root); people = data["records"][0]["reviewers"]
            if mode == "missing": people.pop()
            if mode == "ai": people[1]["kind"] = "ai"
            if mode == "same": people[1]["alias"] = people[0]["alias"]
            with self.assertRaises(ValueError): validate_annotations(root, data)

    def test_bad_boxes_counts_and_unknown_identity_rejected(self):
        root, _ = self.build()
        for changes in [{"bbox_xywh": [.8, .1, .5, .5]}, {"bbox_xywh": [0, 0, 0, 1]}, {"bbox_xywh": [False, 0, 1, 1]},
                        {"visible_count": True}, {"visible_count": -1}, {"label": "invented"}, {"unknown_kind": "international"}]:
            data = self.annotation(root)
            data["records"][0]["components"][0].update(changes)
            with self.assertRaises(ValueError): validate_annotations(root, data)

    def test_component_scenes_and_capture_evidence_required(self):
        root, _ = self.build()
        for changes in [{"scene_kind": "non_food"}, {"scene_kind": "multi_food"}, {"components_complete": False},
                        {"capture_group": "visual-proxy-123"}, {"split": "unassigned"}, {"prior_overlap_review": ""}]:
            data = self.annotation(root); data["records"][0].update(changes)
            with self.assertRaises(ValueError): validate_annotations(root, data)
        data = self.annotation(root)
        data["records"][0]["components"] *= 2
        with self.assertRaisesRegex(ValueError, "Duplicate component box"):
            validate_annotations(root, data)

    def test_capture_group_split_leakage_rejected(self):
        root, _ = self.build()
        data = self.annotation(root); pool, _ = verify_pool(root)
        other = next(r for r in pool["samples"] if r["id"] != data["records"][0]["sample_id"])
        row = copy.deepcopy(data["records"][0]); row.update(sample_id=other["id"], image_sha256=other["sha256"], split="sealed_holdout")
        data["records"].append(row)
        with self.assertRaisesRegex(ValueError, "Capture identity leaks"): validate_annotations(root, data)

    def test_collection_image_or_json_tamper_detected(self):
        root, _ = self.build()
        data = self.annotation(root); pool, _ = verify_pool(root)
        (root / pool["samples"][0]["image"]).write_bytes(b"changed")
        with self.assertRaises(ValueError): validate_annotations(root, data)

    def test_supplied_intake_strips_metadata_preserves_inputs_and_blocks_holdout(self):
        from component_intake import prepare as supplied
        photo = self.root / "supplied.jpg"
        exif = Image.Exif(); exif[270] = "Generated private metadata"
        Image.new("RGB", (30, 40), (100, 120, 140)).save(photo, exif=exif)
        before = photo.read_bytes()
        root = self.root / "supplied-collection"
        report = supplied([photo], root, permission_reference="Generated owner consent", research_only=True)
        self.assertEqual(before, photo.read_bytes())
        self.assertFalse(report["training_ready"])
        pool, _ = verify_pool(root)
        self.assertTrue(pool["exposed_development"])
        with Image.open(root / pool["samples"][0]["image"]) as image:
            self.assertFalse(image.getexif())
        data = self.annotation_for_supplied(pool)
        with self.assertRaisesRegex(ValueError, "Exposed development"):
            validate_annotations(root, data)

    def annotation_for_supplied(self, pool):
        sample = pool["samples"][0]
        return {"schema": "satat-component-annotations-v2", "collection_sha256": digest(pool), "records": [{
            "sample_id": sample["id"], "image_sha256": sample["sha256"],
            "reviewers": [{"alias": "a", "kind": "human", "reference": "generated"}, {"alias": "b", "kind": "human", "reference": "generated"}],
            "capture_group": "generated-family", "capture_reference": "generated",
            "split": "sealed_holdout", "prior_overlap_review": "generated"}]}

    def test_supplied_intake_rejects_duplicates_scope_and_existing_outputs(self):
        from component_intake import prepare as supplied
        photo = self.root / "supplied.png"
        Image.new("RGB", (20, 20)).save(photo)
        root = self.root / "supplied-collection"
        with self.assertRaises(ValueError): supplied([photo], root, permission_reference="generated")
        with self.assertRaises(ValueError): supplied([photo, photo], root, permission_reference="generated", research_only=True)
        self.assertFalse(root.exists())
        supplied([photo], root, permission_reference="generated", research_only=True)
        with self.assertRaises(ValueError): supplied([photo], root, permission_reference="generated", research_only=True)


if __name__ == "__main__":
    unittest.main()
