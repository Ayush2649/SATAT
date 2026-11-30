"""Synthetic evaluator contracts, never evidence of a real model's accuracy."""
import copy
import hashlib
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

from benchmark import digest, read_json
from meal_benchmark import POLICY, evaluate, validate_references


def fixture(count=300):
    meals = []
    for i in range(count):
        meals.append({"id": f"meal-{i}", "group_id": f"capture-{i}", "source_id": "synthetic",
                      "split": "held-out", "domain": "indian", "image": f"meal-{i}.jpg", "sha256": hashlib.sha256(str(i).encode()).hexdigest(),
                      "mass_g": 100, "mass_reference": "Synthetic scale contract",
                      "nutrition": {"calories": 150, "proteinG": 0, "carbsG": 30, "fatG": 3},
                      "nutrition_reference": {"method": "weighed_ingredients_composition", "reference": "Synthetic recipe contract",
                                              "oil_accounting": "documented", "oil_reference": "Synthetic retained oil record",
                                              "yield_basis": "cooked_recipe", "cooked_yield_g": 100, "yield_reference": "Synthetic measured yield record"},
                      "components_complete": True,
                      "components": [{"id": "region-1", "food_id": "test-food", "grams": 100, "mass_reference": "Synthetic scale contract"}]})
    data = {"schema": "satat-measured-meals-v1", "dataset_id": "synthetic-contract-only", "version": "1", "purpose": "release", "scope": "research",
            "independence_review": {"status": "reviewed", "reference": "Synthetic attestation, not real evidence"},
            "sources": [{"id": "synthetic", "url": "https://example.invalid", "approved_scope": "research", "permission_reference": "Generated fixtures"}],
            "meals": meals}
    prediction = {"manifest_sha256": digest(data), "model_sha256": "a" * 64,
                  "predictions": [{"id": row["id"], "status": "ok", "components": [{"id": "region-1", "grams": 95}],
                                   "nutrition": dict(row["nutrition"])} for row in meals]}
    baseline = copy.deepcopy(prediction)
    baseline.update(method="fixed_portion", selection_split="train", configuration_reference="Synthetic training-only fixed portion of 150g")
    for row in baseline["predictions"]:
        row["components"][0]["grams"] = 150
    return data, prediction, baseline


class MealBenchmarkTests(unittest.TestCase):
    def setUp(self):
        self.data, self.prediction, self.baseline = fixture()

    def run_gate(self):
        for artifact in [self.prediction, self.baseline]:
            artifact["manifest_sha256"] = digest(self.data)
        return evaluate(self.data, self.prediction, self.baseline)

    def test_synthetic_success_never_qualifies_the_product(self):
        report = self.run_gate()
        self.assertEqual(report["status"], "portion_nutrient_candidate_passed")
        self.assertFalse(report["production_qualified"])
        self.assertEqual(report["metrics"]["grams_mae"], 5)
        self.assertAlmostEqual(report["metrics"]["grams_mae_relative_improvement"], .9)
        self.assertEqual(report["metrics"]["macro_mae_g"]["proteinG"], 0)

    def test_all_abstentions_are_counted_and_fail(self):
        for row in self.prediction["predictions"]:
            row.update(status="abstained", components=[], nutrition={})
        report = self.run_gate()
        self.assertEqual(report["metrics"]["meal_count"], 300)
        self.assertEqual(report["metrics"]["missing_component_estimates"], 300)
        self.assertEqual(report["metrics"]["nutrition_coverage"], 0)
        self.assertIsNone(report["metrics"]["macro_mae_g"]["proteinG"])
        self.assertIn("component_coverage", report["failures"])

    def test_missing_duplicate_and_extra_meals_are_rejected(self):
        original = copy.deepcopy(self.prediction["predictions"])
        for rows in [original[:-1], original + [original[0]], original + [{"id": "extra", "status": "error"}]]:
            self.prediction["predictions"] = rows
            with self.assertRaises(ValueError):
                self.run_gate()

    def test_duplicate_or_unknown_component_ids_are_rejected(self):
        for items in [[{"id": "region-1", "grams": 95}] * 2, [{"id": "invented", "grams": 100}]]:
            self.prediction["predictions"][0]["components"] = items
            with self.assertRaises(ValueError):
                self.run_gate()

    def test_invalid_numeric_predictions_cannot_improve_scores(self):
        for value in [float("nan"), float("inf"), -1, True, "100"]:
            self.prediction["predictions"][0]["components"][0]["grams"] = value
            with self.assertRaises(ValueError):
                self.run_gate()
        for bad in [None, [], {"predictions": None}, {"predictions": [None]}]:
            with self.assertRaises(ValueError):
                evaluate(self.data, bad, self.baseline)

    def test_partial_macros_cannot_pass_on_calories_alone(self):
        del self.prediction["predictions"][0]["nutrition"]["carbsG"]
        report = self.run_gate()
        self.assertIn("nutrition_coverage", report["failures"])
        self.assertIn("carbsG_mae", report["failures"])

    def test_error_rows_cannot_smuggle_successful_estimates(self):
        self.prediction["predictions"][0]["status"] = "error"
        report = self.run_gate()
        self.assertEqual(report["metrics"]["missing_component_estimates"], 1)
        self.assertLess(report["metrics"]["nutrition_coverage"], 1)

    def test_five_percent_missing_mass_estimates_remain_in_denominators(self):
        for row in self.prediction["predictions"][:15]:
            row["components"] = []
        report = self.run_gate()
        self.assertEqual(report["metrics"]["component_coverage"], .95)
        self.assertEqual(report["metrics"]["grams_mae"], 9.75)
        self.assertNotIn("component_coverage", report["failures"])

    def test_partial_reference_components_cannot_claim_complete_portion_evidence(self):
        self.data["meals"][0]["components_complete"] = False
        self.assertIn("weighed_component_references", self.run_gate()["failures"])

    def test_masses_missing_yields_and_bad_image_identity_are_rejected(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            data, _, _ = fixture(1)
            (root / "meal-0.jpg").write_bytes(b"0")
            validate_references(data, root)
            for key, value in [("mass_g", 400), ("components_complete", None), ("sha256", "f" * 64)]:
                candidate = copy.deepcopy(data)
                candidate["meals"][0][key] = value
                with self.assertRaises(ValueError):
                    validate_references(candidate, root)
            for key in ["oil_reference", "cooked_yield_g", "yield_reference"]:
                candidate = copy.deepcopy(data)
                del candidate["meals"][0]["nutrition_reference"][key]
                with self.assertRaises(ValueError):
                    validate_references(candidate, root)

    def test_catastrophic_undercount_and_macro_errors_fail(self):
        for row in self.prediction["predictions"]:
            row["nutrition"].update(calories=70, proteinG=10)
        report = self.run_gate()
        self.assertEqual(report["metrics"]["catastrophic_undercount_rate"], 1)
        self.assertIn("catastrophic_undercount_rate", report["failures"])
        self.assertIn("proteinG_mae", report["failures"])

    def test_development_data_cannot_pass_even_with_perfect_predictions(self):
        self.data.update(purpose="development", independence_review={"status": "pending", "reference": ""})
        self.data["meals"][0]["domain"] = "not_recorded"
        self.data["meals"][0]["nutrition_reference"]["oil_accounting"] = "not_recorded"
        report = self.run_gate()
        for failure in ["independent_release_split", "independent_data_review", "indian_meal_domain", "recipe_oil_yield_provenance"]:
            self.assertIn(failure, report["failures"])

    def test_insufficient_independent_groups_fail(self):
        for meal in self.data["meals"]:
            meal["group_id"] = "one-household-capture"
        self.assertIn("independent_meal_count", self.run_gate()["failures"])

    def test_repeated_capture_does_not_reweight_a_release_benchmark(self):
        self.data, self.prediction, self.baseline = fixture(301)
        self.data["meals"][-1]["group_id"] = self.data["meals"][0]["group_id"]
        report = self.run_gate()
        self.assertEqual(report["metrics"]["independent_group_count"], 300)
        self.assertIn("one_meal_per_capture_family", report["failures"])

    def test_missing_component_references_are_not_a_portion_success(self):
        for meal, pred, baseline in zip(self.data["meals"], self.prediction["predictions"], self.baseline["predictions"]):
            meal["components"] = []
            pred["components"] = baseline["components"] = []
        report = self.run_gate()
        self.assertIn("weighed_component_references", report["failures"])
        self.assertIsNone(report["metrics"]["grams_mae"])

    def test_baseline_must_be_pinned_to_training_selection(self):
        self.baseline["selection_split"] = "held-out"
        with self.assertRaises(ValueError):
            self.run_gate()

    def test_reference_identity_checks_and_provenance(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            for bad in [None, [], {"schema": "satat-measured-meals-v1", "purpose": "release"}]:
                with self.assertRaises(ValueError):
                    validate_references(bad, root)
            data, _, _ = fixture(2)
            for i, row in enumerate(data["meals"]):
                (root / row["image"]).write_bytes(str(i).encode())
            self.assertEqual(validate_references(data, root)["meals"], 2)
            original = copy.deepcopy(data)
            for change in [lambda d: d["meals"][0].update(image="../outside.jpg"),
                           lambda d: d["meals"][0].update(sha256="b" * 64),
                           lambda d: d["meals"][0]["nutrition_reference"].update(method="photo_guess"),
                           lambda d: d["meals"][0].update(mass_g=0),
                           lambda d: d["meals"][1].update(group_id=d["meals"][0]["group_id"], split="development")]:
                data = copy.deepcopy(original)
                change(data)
                with self.assertRaises(ValueError):
                    validate_references(data, root)

    def test_cli_preserves_failed_reports_and_refuses_to_overwrite_evidence(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            images = root / "images"
            images.mkdir()
            data, predictions, baseline = fixture(2)
            for i, row in enumerate(data["meals"]):
                (images / row["image"]).write_bytes(str(i).encode())
            paths = [root / name for name in ["manifest.json", "predictions.json", "baseline.json"]]
            for path, value in zip(paths, [data, predictions, baseline]):
                path.write_text(json.dumps(value), encoding="utf-8")
            output = root / "report.json"
            command = [sys.executable, str(Path(__file__).with_name("meal_benchmark.py")),
                       "--manifest", str(paths[0]), "--data-root", str(images),
                       "--predictions", str(paths[1]), "--baseline", str(paths[2]), "--output", str(output)]
            completed = subprocess.run(command, capture_output=True, text=True)
            self.assertEqual(completed.returncode, 1, completed.stdout + completed.stderr)
            self.assertEqual(read_json(output)["status"], "failed")
            before = output.read_bytes()
            self.assertEqual(subprocess.run(command, capture_output=True).returncode, 2)
            self.assertEqual(output.read_bytes(), before)
            command[-1] = str(images / "report.json")
            self.assertEqual(subprocess.run(command, capture_output=True).returncode, 2)
            self.assertFalse((images / "report.json").exists())

    def test_artifact_hash_mismatch_and_empty_split_rejected(self):
        self.prediction["manifest_sha256"] = "b" * 64
        with self.assertRaises(ValueError):
            evaluate(self.data, self.prediction, self.baseline)
        with self.assertRaises(ValueError):
            evaluate(self.data, self.prediction, self.baseline, "development")


if __name__ == "__main__":
    unittest.main()
