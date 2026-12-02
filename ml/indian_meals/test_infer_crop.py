"""Generated-weight/image contracts; no pretrained download or user images."""
import importlib.util
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from benchmark import digest, file_digest
from infer_crop import ResearchCropClassifier
from train import BACKBONE, BACKBONE_REF


@unittest.skipUnless(importlib.util.find_spec("torch") and importlib.util.find_spec("numpy"), "CPU PyTorch and NumPy required")
class InferenceContracts(unittest.TestCase):
    def setUp(self):
        import torch
        from PIL import Image
        torch.set_num_threads(1)
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        class Encoder(torch.nn.Module):
            num_features = 3
            def __init__(self):
                super().__init__()
                self.scale = torch.nn.Parameter(torch.tensor(2.))
            def forward(self, x):
                return x.mean((2, 3)) * self.scale
        self.factory = Encoder
        self.image = self.root / "generated.jpg"
        Image.new("RGB", (40, 50), (200, 100, 50)).save(self.image)
        self.config = {"manifest_sha256": "generated", "plan_sha256": digest({"generated": True})}
        self.artifact = {"format": "satat-finetuned-dinov2-tail-v1", "classes": ["test_a", "test_b"],
                         "config": self.config, "plan": {"generated": True}, "production_qualified": False,
                         "feature_cache_reuse_allowed": False, "encoder": Encoder().state_dict(),
                         "head": torch.nn.Linear(3, 2).state_dict(), "pretrained_encoder_config": {
                             "backbone": BACKBONE, "backbone_ref": BACKBONE_REF, "preprocessing": "fit224_bicubic_imagenet_v1"}}
        self.publish()

    def save(self, name, value):
        (self.root / name).write_text(json.dumps(value), encoding="utf-8")

    def publish(self, **calibration_changes):
        import torch
        torch.save(self.artifact, self.root / "candidate-encoder.pt")
        self.calibration = {"model_sha256": file_digest(self.root / "candidate-encoder.pt"), "manifest_sha256": "generated", "scope": "research",
                            "selection_split": "validation", "temperature": 1.5, "threshold": 1., "validation_operating_point_passed": False,
                            **calibration_changes}
        predictions = {"rows": []}
        self.report = {"config": self.config, "candidate_model_sha256": self.calibration["model_sha256"],
                       "production_qualified": False, "class_ids": self.artifact["classes"],
                       "calibration_sha256": digest(self.calibration), "predictions_sha256": digest(predictions)}
        for name, value in [("config.json", self.config), ("calibration.json", self.calibration),
                            ("finetune-report.json", self.report), ("validation-predictions.json", predictions)]:
            self.save(name, value)

    def test_candidate_reconstructs_trained_encoder_and_preserves_evidence(self):
        before = {p.name: p.read_bytes() for p in self.root.iterdir()}
        with patch("torch.hub.load", side_effect=AssertionError("No network allowed in test")):
            model = ResearchCropClassifier(self.root, self.factory)
            result = model.predict([self.image], input_kind="single_food_crop")
        self.assertEqual(result["model_sha256"], self.calibration["model_sha256"])
        self.assertEqual(len(result["predictions"][0]["ranking"]), 2)
        self.assertFalse(result["predictions"][0]["diagnostic_acceptance"])
        self.assertTrue(result["predictions"][0]["requires_api_fallback"])
        self.assertFalse(result["production_qualified"])
        self.assertEqual(float(model.encoder.scale), 2.)
        self.assertFalse(model.encoder.training)
        self.assertTrue(all(not p.requires_grad for p in model.encoder.parameters()))
        self.assertEqual(before, {p.name: p.read_bytes() for p in self.root.iterdir()})

    def test_explicit_crop_scope_and_batch_bound(self):
        model = ResearchCropClassifier(self.root, self.factory)
        for paths, kind in [([], "single_food_crop"), ([self.image] * 33, "single_food_crop"), ([self.image], "whole_meal")]:
            with self.assertRaises(ValueError):
                model.predict(paths, input_kind=kind)

    def test_tampered_artifacts_are_rejected_before_encoder_construction(self):
        self.save("calibration.json", {**self.calibration, "threshold": 0})
        with patch("torch.hub.load", side_effect=AssertionError("Must stop before network")):
            with self.assertRaises(ValueError):
                ResearchCropClassifier(self.root)

    def test_unpinned_backbone_and_nonfinite_weights_are_rejected(self):
        import torch
        for mode in ["backbone", "weights", "old_features", "taxonomy"]:
            self.setUp_artifact_for_invalid(mode, torch)
            with self.assertRaises(ValueError):
                ResearchCropClassifier(self.root, self.factory)

    def setUp_artifact_for_invalid(self, mode, torch):
        self.artifact["pretrained_encoder_config"]["backbone_ref"] = BACKBONE_REF
        self.artifact["encoder"]["scale"] = torch.tensor(float("nan") if mode == "weights" else 2.)
        self.artifact["feature_cache_reuse_allowed"] = mode == "old_features"
        self.artifact["classes"] = ["duplicate", "duplicate"] if mode == "taxonomy" else ["test_a", "test_b"]
        if mode == "backbone":
            self.artifact["pretrained_encoder_config"]["backbone_ref"] = "untrusted/model:main"
        self.publish()

    def test_valid_diagnostic_acceptance_still_cannot_qualify_production(self):
        self.publish(threshold=0., validation_operating_point_passed=True)
        result = ResearchCropClassifier(self.root, self.factory).predict([self.image], input_kind="single_food_crop")
        self.assertTrue(result["predictions"][0]["diagnostic_acceptance"])
        self.assertFalse(result["production_qualified"])
        self.assertTrue(result["predictions"][0]["requires_api_fallback"])


if __name__ == "__main__":
    unittest.main()
