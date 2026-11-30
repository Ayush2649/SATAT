"""Generated publisher-shaped fixtures; no network or real nutrition evidence."""
import io
import json
import tempfile
import unittest
from pathlib import Path

from PIL import Image
from prepare_nutrition5k import parse_ids, parse_inventory, parse_metadata, prepare


def metadata(sid, count_field=False):
    head = [sid, "150", "100", "3", "30", "0"] + (["1"] if count_field else [])
    return (",".join(head + ["ingr_0001", "test ingredient", "100", "150", "3", "30", "0"]) + "\n").encode()


class NutritionPreparationTests(unittest.TestCase):
    def setUp(self):
        self.fetched = []

    def fetch(self, relative, limit):
        self.fetched.append(relative)
        if relative == "overhead-inventory.xml":
            return b'<ListBucketResult xmlns="http://doc.s3.amazonaws.com/2006-03-01"><IsTruncated>false</IsTruncated><CommonPrefixes><Prefix>nutrition5k_dataset/imagery/realsense_overhead/dish_1/</Prefix></CommonPrefixes><CommonPrefixes><Prefix>nutrition5k_dataset/imagery/realsense_overhead/dish_2/</Prefix></CommonPrefixes></ListBucketResult>'
        if "cafe1" in relative:
            return metadata("dish_1")
        if "cafe2" in relative:
            return metadata("dish_2", True)
        if "train_ids" in relative:
            return b"dish_2\ndish_1\n"
        if "test_ids" in relative:
            return b"dish_3\n"
        stream = io.BytesIO()
        Image.new("RGB", (32, 32), "green" if "dish_1" in relative else "red").save(stream, "PNG")
        return stream.getvalue()

    def test_both_released_metadata_layouts_preserve_nutrients(self):
        for has_count in [False, True]:
            row = parse_metadata(metadata("dish_1", has_count))["dish_1"]
            self.assertEqual(row["nutrition"]["carbsG"], 30)
            self.assertEqual(row["ingredients"][0]["grams"], 100)

    def test_bad_metadata_is_rejected(self):
        valid = metadata("dish_1")
        for raw in [b"", valid + valid, valid.replace(b"150", b"nan"), valid.replace(b"100", b"-1"), b"dish_1,1,2\n"]:
            with self.assertRaises(ValueError):
                parse_metadata(raw)

    def test_source_omits_ingredient_name_without_inventing_one(self):
        raw = metadata("dish_1").replace(b"test ingredient", b"")
        row = parse_metadata(raw)["dish_1"]
        self.assertEqual(row["ingredients"][0]["name"], "")
        self.assertEqual(row["ingredients"][0]["id"], "ingr_0001")

    def test_bad_split_ids_rejected(self):
        for raw in [b"", b"dish_1 dish_1", b"../secret", b"dish_x"]:
            with self.assertRaises(ValueError):
                parse_ids(raw)

    def test_development_import_never_downloads_test_images_or_invents_components(self):
        with tempfile.TemporaryDirectory() as directory:
            output = Path(directory) / "new"
            report = prepare(output, 2, True, self.fetch)
            manifest = json.loads((output / "manifest.json").read_text())
            self.assertFalse(report["production_qualified"])
            self.assertEqual(manifest["purpose"], "development")
            self.assertEqual([r["id"] for r in manifest["meals"]], ["dish_1", "dish_2"])
            self.assertTrue(all(r["components"] == [] and r["split"] == "development" for r in manifest["meals"]))
            self.assertFalse(any("dish_3/" in path for path in self.fetched))
            self.assertEqual(len(report["publisher_objects"]), 7)

    def test_truncated_inventory_cannot_choose_a_convenient_subset(self):
        raw = self.fetch("overhead-inventory.xml", 1024).replace(b"false", b"true")
        with self.assertRaises(ValueError):
            parse_inventory(raw)

    def test_terms_limit_and_existing_output_fail_before_network(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            for args in [(root / "new", 2, False), (root / "new", 101, True), (root / "new", True, True), (root / "new", 1.5, True), (root, 2, True)]:
                with self.assertRaises(ValueError):
                    prepare(*args, fetch=self.fetch)
            self.assertEqual(self.fetched, [])

    def test_publisher_empty_plate_records_are_recorded_before_selection(self):
        def fetch(relative, limit):
            raw = self.fetch(relative, limit)
            if "cafe1" in relative:
                return raw + b"dish_0,0,86,0,0,0,ingr_0423,plate only,86,0,0,0,0\n"
            if "train_ids" in relative:
                return raw + b"dish_0\n"
            if relative == "overhead-inventory.xml":
                return raw.replace(b"</ListBucketResult>", b"<CommonPrefixes><Prefix>nutrition5k_dataset/imagery/realsense_overhead/dish_0/</Prefix></CommonPrefixes></ListBucketResult>")
            return raw
        with tempfile.TemporaryDirectory() as directory:
            output = Path(directory) / "new"
            report = prepare(output, 2, True, fetch)
            self.assertEqual(report["excluded_publisher_empty_plate_ids"], ["dish_0"])
            self.assertFalse(any("dish_0/" in path for path in self.fetched))

    def test_missing_selected_metadata_aborts_without_substitution(self):
        def fetch(relative, limit):
            return b"dish_99\n" if "train_ids" in relative else self.fetch(relative, limit)
        with tempfile.TemporaryDirectory() as directory:
            output = Path(directory) / "new"
            with self.assertRaises(ValueError):
                prepare(output, 1, True, fetch)
            self.assertFalse(output.exists())

    def test_overlapping_publisher_splits_abort(self):
        def fetch(relative, limit):
            return b"dish_1\n" if "test_ids" in relative else self.fetch(relative, limit)
        with tempfile.TemporaryDirectory() as directory:
            with self.assertRaises(ValueError):
                prepare(Path(directory) / "new", 2, True, fetch)

    def test_partial_download_failure_leaves_no_published_dataset(self):
        def fetch(relative, limit):
            if "rgb.png" in relative:
                raise OSError("Simulated interruption")
            return self.fetch(relative, limit)
        with tempfile.TemporaryDirectory() as directory:
            output = Path(directory) / "new"
            with self.assertRaises(OSError):
                prepare(output, 2, True, fetch)
            self.assertFalse(output.exists())


if __name__ == "__main__":
    unittest.main()
