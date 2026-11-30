"""Generated-feature training contracts. These are not real food-model evidence."""
import copy
import hashlib
import importlib.util
import json
import tempfile
import unittest
from pathlib import Path

from benchmark import digest, file_digest, read_json
from refine_head import PLAN as HEAD_PLAN, grouped_training_fold, load_evidence, run as run_head, validate_plan as validate_head_plan
from refine_kernel import PLAN as KERNEL_PLAN, grouped_folds, run as run_kernel, validate_plan as validate_kernel_plan
from train import BACKBONE, BACKBONE_REF

AVAILABLE = importlib.util.find_spec("torch") is not None and importlib.util.find_spec("numpy") is not None


def write_json(path, value):
    path.write_text(json.dumps(value), encoding="utf-8")


def fixture(root):
    import torch
    torch.manual_seed(3)
    classes = ["synthetic_a", "synthetic_b"]
    rows, values = [], []
    for split, count in [("train", 16), ("validation", 4), ("test", 1)]:
        for label_index, label in enumerate(classes):
            for index in range(count):
                sid = f"{split}-{label}-{index}"
                rows.append({"id": sid, "label": label, "split": split, "group_id": sid,
                             "region": "synthetic-contract-region", "source_id": "generated",
                             "image": "never-opened/" + sid + ".jpg", "sha256": hashlib.sha256(sid.encode()).hexdigest()})
                if split != "test":
                    vector = torch.randn(384) * .01
                    vector[label_index] = 5
                    values.append(vector)
    data = {"dataset_id": "generated-feature-contract-only", "version": "1", "research_only": True,
            "classes": classes, "samples": rows}
    manifest = root / "manifest.json"
    write_json(manifest, data)
    baseline = root / "baseline"
    baseline.mkdir()
    config = {"manifest_sha256": digest(data), "backbone": BACKBONE, "backbone_ref": BACKBONE_REF,
              "backbone_weights_sha256": "b" * 64, "preprocessing": "fit224_bicubic_imagenet_v1", "scope": "research"}
    head = torch.nn.Linear(384, 2)
    with torch.no_grad():
        head.weight.zero_(); head.bias.zero_()
        head.weight[0, 1] = 1
        head.weight[1, 0] = 1
    torch.save({"head": head.state_dict(), "classes": classes, "config": config}, baseline / "head.pt")
    calibration = {"model_sha256": file_digest(baseline / "head.pt"), "manifest_sha256": digest(data), "temperature": 1.,
                   "threshold": 1., "selection_split": "validation", "validation_operating_point_passed": False}
    write_json(baseline / "calibration.json", calibration)
    write_json(baseline / "metadata.json", {"config": config, "model_sha256": file_digest(baseline / "head.pt"), "calibration_sha256": digest(calibration)})
    feature_path = root / "features.pt"
    non_test = [row for row in rows if row["split"] != "test"]
    cache_hash = digest({"manifest": digest(data), "backbone": config["backbone_weights_sha256"],
                         "preprocessing": config["preprocessing"], "ids": [row["id"] for row in non_test]})
    torch.save({"features": torch.stack(values), "cache_sha256": cache_hash}, feature_path)
    head_plan = read_json(HEAD_PLAN)
    head_plan.update(ensemble_size=1, bootstrap_repetitions=100, batch_size=8)
    head_plan["candidates"] = [dict(head_plan["candidates"][0], epochs=8, learning_rate=.03)]
    head_plan_path = root / "head-plan.json"
    write_json(head_plan_path, head_plan)
    kernel_plan = read_json(KERNEL_PLAN)
    kernel_plan.update(folds=2, gammas=[2.], ridge_penalties=[.1], bootstrap_repetitions=100)
    kernel_plan_path = root / "kernel-plan.json"
    write_json(kernel_plan_path, kernel_plan)
    return manifest, feature_path, baseline, head_plan_path, kernel_plan_path


class FoldContracts(unittest.TestCase):
    def setUp(self):
        self.rows = [{"id": f"{label}-{group}-{copy_index}", "label": label, "group_id": f"{label}-{group}", "split": "train"}
                     for label in ["a", "b"] for group in range(6) for copy_index in range(2)]

    def test_related_images_stay_together_in_reproducible_internal_fold(self):
        train, valid = grouped_training_fold(self.rows, .2, 42)
        self.assertEqual((train, valid), grouped_training_fold(self.rows, .2, 42))
        self.assertEqual(sorted(train + valid), list(range(len(self.rows))))
        self.assertFalse({self.rows[i]["group_id"] for i in train} & {self.rows[i]["group_id"] for i in valid})
        self.assertEqual({self.rows[i]["label"] for i in valid}, {"a", "b"})

    def test_kernel_folds_cover_every_training_example_once(self):
        folds = grouped_folds(self.rows, 3, 42)
        self.assertEqual(sorted(index for fold in folds for index in fold), list(range(len(self.rows))))
        group_to_fold = {}
        for fold_number, fold in enumerate(folds):
            for index in fold:
                group = self.rows[index]["group_id"]
                self.assertEqual(group_to_fold.setdefault(group, fold_number), fold_number)

    def test_selection_rejects_validation_or_conflicting_group_labels(self):
        for function in [lambda rows: grouped_training_fold(rows, .2, 42), lambda rows: grouped_folds(rows, 3, 42)]:
            for bad in [dict(self.rows[0], split="validation"), dict(self.rows[0], label="wrong")]:
                with self.assertRaises(ValueError):
                    function(self.rows + [bad])

    def test_preregistered_plans_are_bounded_and_cannot_relax_promotion(self):
        for path, validate in [(HEAD_PLAN, validate_head_plan), (KERNEL_PLAN, validate_kernel_plan)]:
            plan = read_json(path)
            validate(plan)
            for key, value in [("min_validation_macro_f1_gain", 0), ("max_class_recall_drop", .5), ("bootstrap_repetitions", True)]:
                bad = copy.deepcopy(plan); bad[key] = value
                with self.assertRaises(ValueError):
                    validate(bad)


@unittest.skipUnless(AVAILABLE, "CPU training contracts require PyTorch and NumPy; CI installs pinned versions")
class TensorContracts(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        import torch
        torch.set_num_threads(2)

    def test_cache_corruption_cannot_enter_training(self):
        import torch
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            manifest, features, baseline, _, _ = fixture(root)
            original = torch.load(features, weights_only=True)
            for mutation in [lambda d: d.update(cache_sha256="wrong"), lambda d: d.update(features=d["features"][:-1]),
                             lambda d: d["features"].fill_(float("nan"))]:
                bad = copy.deepcopy(original); mutation(bad); torch.save(bad, features)
                with self.assertRaises(ValueError):
                    load_evidence(manifest, features, baseline)

    def test_checkpoint_hash_or_taxonomy_mismatch_is_rejected(self):
        import torch
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            manifest, features, baseline, _, _ = fixture(root)
            payload = torch.load(baseline / "head.pt", weights_only=True)
            payload["classes"].reverse(); torch.save(payload, baseline / "head.pt")
            with self.assertRaises(ValueError):
                load_evidence(manifest, features, baseline)

    def test_head_training_exports_candidate_without_reading_test_images_or_changing_inputs(self):
        import torch
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            manifest, features, baseline, head_plan, _ = fixture(root)
            before = {path: file_digest(path) for path in [manifest, features, baseline / "head.pt"]}
            report = run_head(manifest, features, baseline, root / "run", head_plan)
            self.assertEqual(report["status"], "research_candidate_improved")
            self.assertFalse(report["production_qualified"])
            self.assertFalse(report["validation_operating_point_passed"])
            self.assertEqual(report["inputs"]["test_features_used"], 0)
            payload = torch.load(root / "run/candidate-head.pt", weights_only=True)
            self.assertEqual(payload["format"], "satat-frozen-feature-ensemble-v1")
            self.assertEqual(len(payload["heads"]), 1)
            self.assertEqual(before, {path: file_digest(path) for path in before})
            with self.assertRaises(ValueError):
                run_head(manifest, features, baseline, root / "run", head_plan)

    def test_original_validation_cannot_select_head_family_or_epoch(self):
        import torch
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            manifest, features, baseline, head_plan, _ = fixture(root)
            first = run_head(manifest, features, baseline, root / "first", head_plan)
            cache = torch.load(features, weights_only=True)
            data = read_json(manifest)
            rows = [r for r in data["samples"] if r["split"] != "test"]
            for i, row in enumerate(rows):
                if row["split"] == "validation":
                    cache["features"][i] = cache["features"][i].flip(0)
            torch.save(cache, features)
            second = run_head(manifest, features, baseline, root / "second", head_plan)
            self.assertEqual(first["selected_family"], second["selected_family"])
            self.assertEqual(first["fixed_refit_epochs"], second["fixed_refit_epochs"])
            a = torch.load(root / "first/candidate-head.pt", weights_only=True)
            b = torch.load(root / "second/candidate-head.pt", weights_only=True)
            self.assertTrue(all(torch.equal(a["heads"][0][key], b["heads"][0][key]) for key in a["heads"][0]))

    def test_kernel_training_preserves_inputs_and_exports_safe_tensor_artifact(self):
        import torch
        from refine_kernel import distances
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            manifest, features, baseline, _, kernel_plan = fixture(root)
            before = file_digest(features)
            report = run_kernel(manifest, features, baseline, root / "kernel", kernel_plan)
            self.assertEqual(report["status"], "research_candidate_improved")
            self.assertFalse(report["production_qualified"])
            self.assertEqual(report["inputs"]["test_features_used"], 0)
            model = torch.load(root / "kernel/candidate-kernel.pt", weights_only=True)
            cache = torch.load(features, weights_only=True)
            logits = model["logit_scale"] * torch.exp(-model["gamma"] * distances(torch.nn.functional.normalize(cache["features"][-8:], dim=1), model["support"])) @ model["coefficients"]
            self.assertTrue(torch.isfinite(logits).all())
            self.assertEqual(tuple(logits.shape), (8, 2))
            self.assertEqual(file_digest(features), before)
            with self.assertRaises(ValueError):
                run_kernel(manifest, features, baseline, root / "kernel", kernel_plan)

    def test_paired_comparison_does_not_claim_a_gain_for_identical_predictions(self):
        import numpy as np
        from refine_head import paired_interval
        target = np.array([0, 1, 0, 1])
        same = paired_interval(target, target, target, ["a", "b", "c", "d"], 2, 100, 42)
        self.assertEqual(same, [0., 0.])


if __name__ == "__main__":
    unittest.main()
