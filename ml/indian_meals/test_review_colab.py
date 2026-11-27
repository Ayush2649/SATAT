"""Exercise the callback with real generated images and the shipped notebook."""
import hashlib
import json
import sys
import tempfile
import unittest
from pathlib import Path

from review_colab import handle_request
from review_data import ReviewSession


class ColabReviewTests(unittest.TestCase):
    def setUp(self):
        from PIL import Image
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name) / "data"
        self.root.mkdir()
        rows = []
        for i, split in enumerate(("train", "train", "validation", "test")):
            path = self.root / f"{i}.jpg"
            Image.new("RGB", (80, 60), (i*50, 90, 130)).save(path)
            rows.append({"id": f"s{i}", "image": path.name, "sha256": hashlib.sha256(path.read_bytes()).hexdigest(),
                         "group_id": f"g{i}", "split": split, "label": "idli"})
        self.manifest = self.root / "manifest.json"
        self.manifest.write_text(json.dumps({"dataset_id": "fixture", "research_only": True,
                                             "classes": ["idli", "plain_roti"], "samples": rows}))
        self.session = ReviewSession(self.manifest, self.root, self.root.parent / "review.jsonl", "reviewer-1")
        self.filters = {"split": "train", "pending": True}

    def test_view_save_resume_and_export_do_not_run_a_model_or_edit_data(self):
        before = self.manifest.read_bytes()
        view = handle_request(self.session, {"op": "view", "filters": self.filters})
        self.assertEqual(view["remaining"], 2)
        self.assertTrue(view["image"]["data"])
        self.assertNotIn("prediction", view["image"])
        saved = handle_request(self.session, {"op": "save", "filters": self.filters,
                                             "sample_id": view["image"]["id"], "action": "confirm"})
        self.assertTrue(saved["saved"])
        self.assertEqual(saved["remaining"], 1)
        exported = handle_request(self.session, {"op": "export"})["export"]
        self.assertEqual(len(exported["history"]), 1)
        self.assertEqual(self.manifest.read_bytes(), before)

    def test_bad_decision_does_not_advance_queue_or_save(self):
        view = handle_request(self.session, {"op": "view"})
        with self.assertRaises(ValueError):
            handle_request(self.session, {"op": "save", "sample_id": view["image"]["id"], "action": "correct"})
        self.assertEqual(self.session.summary()["events"], 0)
        self.assertEqual(handle_request(self.session, {"op": "view"})["image"]["id"], view["image"]["id"])

    def test_test_view_cannot_be_opened_without_acknowledgement(self):
        with self.assertRaises(ValueError):
            handle_request(self.session, {"op": "view", "filters": {"split": "test"}})
        view = handle_request(self.session, {"op": "view", "filters": {"split": "test", "acknowledge_test": True}})
        self.assertEqual(view["image"]["split"], "test")

    def test_duplicate_click_cannot_review_a_hidden_or_already_saved_image(self):
        view = handle_request(self.session, {"op": "view"})
        request = {"op": "save", "sample_id": view["image"]["id"], "action": "confirm"}
        handle_request(self.session, request)
        with self.assertRaises(ValueError):
            handle_request(self.session, request)

    def test_reload_reads_other_reviewers_and_keeps_own_queue(self):
        other = ReviewSession(self.manifest, self.root, self.session.ledger, "reviewer-2")
        other.record("s0", "confirm")
        reloaded = handle_request(self.session, {"op": "reload"})
        self.assertEqual(reloaded["remaining"], 2)
        self.assertEqual(reloaded["summary"]["events"], 1)

    def test_saved_decision_is_reported_if_next_image_is_invalid(self):
        queue = self.session.queue()
        (self.root / self.session.samples[queue[1]]["image"]).write_bytes(b"changed")
        result = handle_request(self.session, {"op": "save", "sample_id": queue[0], "action": "confirm"})
        self.assertTrue(result["saved"])
        self.assertIn("checksum", result["error"])
        self.assertEqual(self.session.summary()["events"], 1)

    def test_self_contained_notebook_embeds_the_exact_tested_sources(self):
        package = Path(__file__).parent
        notebook = json.loads((package / "review_colab.ipynb").read_text(encoding="utf-8"))
        code = ["".join(cell["source"]) for cell in notebook["cells"] if cell["cell_type"] == "code"]
        self.assertEqual(len(code), 3)
        namespace = {}
        # The bootstrap loads definitions only. Drive is mounted in the separate first cell.
        old = {name: sys.modules.get(name) for name in ("review_data", "review_colab")}
        try:
            exec(compile(code[1], "notebook-bootstrap", "exec"), namespace)
        finally:
            for name, module in old.items():
                if module is None:
                    sys.modules.pop(name, None)
                else:
                    sys.modules[name] = module
        for key, name in (("CORE_SOURCE", "review_data.py"), ("BRIDGE_SOURCE", "review_colab.py"), ("REVIEW_TEMPLATE", "review_ui.html")):
            self.assertEqual(namespace[key], (package / name).read_text(encoding="utf-8"))


if __name__ == "__main__":
    unittest.main()
