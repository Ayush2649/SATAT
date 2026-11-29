"""Review persistence/data integrity tests; no GPU, Colab account or downloads."""
import hashlib
import json
import tempfile
import unittest
from pathlib import Path

from review_data import ReviewSession


class ReviewTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.base = Path(self.temp.name)
        self.root = self.base / "data"
        self.root.mkdir()
        self.manifest = self.root / "manifest.json"
        self.ledger = self.base / "reviews" / "notes.jsonl"
        rows = []
        for i, split in enumerate(("train", "train", "validation", "test")):
            raw = f"fixture image {i}".encode()
            (self.root / f"{i}.jpg").write_bytes(raw)
            rows.append({"id": f"image-{i}", "image": f"{i}.jpg", "split": split,
                         "label": "idli" if i % 2 else "plain_roti", "group_id": f"group-{i}",
                         "sha256": hashlib.sha256(raw).hexdigest()})
        self.data = {"dataset_id": "fixture", "version": "1", "research_only": True,
                     "classes": ["idli", "plain_roti"], "samples": rows}
        self.manifest.write_text(json.dumps(self.data), encoding="utf-8")
        self.baseline = {p.name: p.read_bytes() for p in self.root.iterdir()}

    def session(self, reviewer="reviewer-1"):
        return ReviewSession(self.manifest, self.root, self.ledger, reviewer, ["plain_paratha"])

    def test_saving_and_restarting_resumes_without_touching_source(self):
        session = self.session()
        session.record("image-0", "confirm")
        resumed = self.session()
        self.assertEqual(resumed.summary()["reviewed_by_you"], 1)
        self.assertNotIn("image-0", resumed.queue())
        self.assertEqual(self.baseline, {p.name: p.read_bytes() for p in self.root.iterdir()})

    def test_edits_append_history_and_preserve_original_evidence(self):
        session = self.session()
        session.record("image-0", "confirm")
        session.record("image-0", "correct", "plain_paratha", "Visible layers; second review needed")
        export = session.export()
        self.assertEqual(len(export["history"]), 2)
        self.assertEqual(len(export["latest_decisions"]), 1)
        self.assertEqual(export["latest_decisions"][0]["original_label"], "plain_roti")
        self.assertFalse(export["summary"]["training_manifest_generated"])
        self.assertFalse(export["summary"]["production_qualified"])

    def test_ambiguous_and_multiple_do_not_fabricate_labels(self):
        session = self.session()
        for action in ("ambiguous", "multiple", "unusable"):
            with self.subTest(action=action):
                event = session.record("image-0", action, notes="Identity not established")
                self.assertIsNone(event["proposed_label"])
                with self.assertRaises(ValueError):
                    session.record("image-0", action, "idli", "Guess")

    def test_corrections_require_supported_candidate_and_a_reason(self):
        session = self.session()
        for label, reason in (("sushi", "visible"), ("idli", ""), ("plain_roti", "same")):
            with self.assertRaises(ValueError):
                session.record("image-0", "correct", label, reason)
        self.assertEqual(session.summary()["events"], 0)

    def test_unknown_requires_explicit_group_and_reason(self):
        session = self.session()
        with self.assertRaises(ValueError):
            session.record("image-0", "unknown", notes="Not a supported dish")
        event = session.record("image-0", "unknown", notes="Not a supported dish", unknown_kind="unsupported_indian")
        self.assertEqual(event["unknown_kind"], "unsupported_indian")

    def test_test_images_require_ack_and_remain_diagnostic(self):
        session = self.session()
        with self.assertRaises(ValueError):
            session.queue("test")
        with self.assertRaises(ValueError):
            session.record("image-3", "confirm")
        event = session.record("image-3", "confirm", acknowledge_test=True)
        self.assertTrue(event["diagnostic_test_only"])
        self.assertEqual(event["original_split"], "test")

    def test_manifest_and_vocabulary_changes_cannot_reuse_a_ledger(self):
        self.session()
        with self.assertRaises(ValueError):
            ReviewSession(self.manifest, self.root, self.ledger, "reviewer-1", ["samosa"])
        self.data["version"] = "2"
        self.manifest.write_text(json.dumps(self.data))
        with self.assertRaises(ValueError):
            self.session()

    def test_changed_image_blocks_display_and_decision(self):
        session = self.session()
        (self.root / "0.jpg").write_bytes(b"changed")
        with self.assertRaises(ValueError):
            session.image_bytes("image-0")
        with self.assertRaises(ValueError):
            session.record("image-0", "confirm")
        self.assertEqual(session.summary()["events"], 0)

    def test_path_traversal_and_dataset_ledger_location_are_rejected(self):
        self.data["samples"][0]["image"] = "../private.jpg"
        self.manifest.write_text(json.dumps(self.data))
        session = self.session()
        with self.assertRaises(ValueError):
            session.image_bytes("image-0")
        with self.assertRaises(ValueError):
            ReviewSession(self.manifest, self.root, self.root / "notes.jsonl", "reviewer-1")

    def test_stale_writer_cannot_silently_overwrite_other_reviews(self):
        first, second = self.session(), self.session("reviewer-2")
        first.record("image-0", "confirm")
        with self.assertRaises(RuntimeError):
            second.record("image-1", "confirm")
        second.reload()
        second.record("image-1", "confirm")
        self.assertEqual(second.summary()["events"], 2)

    def test_other_reviewers_do_not_hide_images_and_conflicts_require_adjudication(self):
        first = self.session()
        first.record("image-0", "confirm")
        second = self.session("reviewer-2")
        self.assertIn("image-0", second.queue())
        second.record("image-0", "correct", "idli", "Different visible preparation")
        self.assertEqual(second.summary()["reviewer_disagreements"], 1)
        self.assertEqual(second.summary()["reviewed_by_you"], 1)

    def test_incomplete_or_modified_history_is_not_overwritten(self):
        session = self.session()
        session.record("image-0", "confirm")
        raw = self.ledger.read_bytes()
        self.ledger.write_bytes(raw[:-1])
        with self.assertRaises(ValueError):
            self.session()
        self.ledger.write_bytes(raw.replace(b'"confirm"', b'"changed"'))
        with self.assertRaises(ValueError):
            self.session()

    def test_scope_alias_and_duplicate_id_validation(self):
        with self.assertRaises(ValueError):
            self.session("someone@example.com")
        self.data["research_only"] = False
        self.manifest.write_text(json.dumps(self.data))
        with self.assertRaises(ValueError):
            self.session()

    def test_queue_covers_correct_and_wrong_examples_without_prediction_bias(self):
        session = self.session()
        self.assertEqual(set(session.queue()), {"image-0", "image-1"})
        self.assertEqual(session.queue(label="idli"), ["image-1"])
        self.assertEqual(session.queue(), self.session().queue())


if __name__ == "__main__":
    unittest.main()
