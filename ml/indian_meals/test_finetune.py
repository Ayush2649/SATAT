"""CPU/generated-image contracts for the GPU encoder job; no real model download."""
import copy
import ast
import base64
import hashlib
import importlib.util
import json
import os
import tempfile
import unittest
import zlib
import zipfile
from pathlib import Path
from unittest.mock import patch

from benchmark import read_json
from finetune import PLAN, augmented_tensor, cache_non_test, configure_tail, fit_phase, run, validate_plan

AVAILABLE = importlib.util.find_spec("torch") is not None and importlib.util.find_spec("numpy") is not None


class NotebookContracts(unittest.TestCase):
    def notebook(self):
        return read_json(Path(__file__).with_name("finetune_colab.ipynb"))

    def test_notebook_embeds_exact_reviewed_sources_and_no_saved_outputs(self):
        from build_finetune_notebook import SOURCE_FILES, build
        notebook = self.notebook()
        self.assertEqual(notebook, build())
        cells = {cell["id"]: cell for cell in notebook["cells"]}
        for cell in notebook["cells"]:
            if cell["cell_type"] == "code":
                compile("".join(cell["source"]), cell["id"], "exec")
                self.assertEqual(cell["outputs"], [])
                self.assertIsNone(cell["execution_count"])
        tree = ast.parse("".join(cells["source-bootstrap"]["source"]))
        values = {node.targets[0].id: ast.literal_eval(node.value) for node in tree.body
                  if isinstance(node, ast.Assign) and isinstance(node.targets[0], ast.Name) and node.targets[0].id in {"PAYLOAD", "SOURCE_SHA256"}}
        sources = json.loads(zlib.decompress(base64.b64decode(values["PAYLOAD"])))
        self.assertEqual(set(sources), set(SOURCE_FILES))
        for name, text in sources.items():
            self.assertEqual(text, Path(__file__).with_name(name).read_text(encoding="utf-8-sig"))
            self.assertEqual(hashlib.sha256(text.encode()).hexdigest(), values["SOURCE_SHA256"][name])

    def test_review_export_is_atomic_complete_and_preserves_existing_evidence(self):
        cell = next(c for c in self.notebook()["cells"] if c["id"] == "export-review")
        code = compile("".join(cell["source"]), "export-review", "exec")
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            with self.assertRaises(RuntimeError):
                exec(code, {"OUTPUT": root})
            self.assertFalse((root / "review-artifacts.zip").exists())
            names = ["config.json", "selection.json", "finetune-report.json", "calibration.json", "validation-predictions.json"]
            for name in names:
                (root / name).write_text(json.dumps({"generated_contract": name}))
            exec(code, {"OUTPUT": root})
            archive = root / "review-artifacts.zip"
            before = archive.read_bytes()
            with zipfile.ZipFile(archive) as bundle:
                self.assertEqual(set(bundle.namelist()), set(names))
            (root / "config.json").write_text("changed")
            with self.assertRaises(RuntimeError):
                exec(code, {"OUTPUT": root})
            self.assertEqual(archive.read_bytes(), before)


@unittest.skipUnless(AVAILABLE, "Requires pinned CPU training dependencies; no GPU or encoder download")
class FineTuneContracts(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        import torch
        torch.set_num_threads(2)

    def make_models(self, seed=17):
        import torch
        class TinyEncoder(torch.nn.Module):
            def __init__(self):
                super().__init__()
                self.blocks = torch.nn.ModuleList([torch.nn.Linear(4, 4) for _ in range(3)])
                self.norm = torch.nn.LayerNorm(4)
                self.num_features = 4
            def forward(self, value):
                for block in self.blocks:
                    value = torch.nn.functional.gelu(block(value))
                return self.norm(value)
        torch.manual_seed(seed)
        return TinyEncoder(), torch.nn.Linear(4, 2)

    def make_data(self, interrupt=False):
        import torch
        class GeneratedData:
            def __init__(self):
                self.epoch = 0
                self.fail = interrupt
                self.x = torch.arange(64).float().reshape(16, 4) / 64
            def __len__(self):
                return len(self.x)
            def __getitem__(self, index):
                if self.fail and self.epoch == 1:
                    raise RuntimeError("Simulated runtime disconnect")
                return self.x[index], index % 2
        return GeneratedData()

    def small_plan(self):
        plan = read_json(PLAN)
        plan.update(max_epochs=3, batch_size=4, bootstrap_repetitions=100)
        return plan

    def test_only_selected_encoder_tail_receives_updates(self):
        import torch
        encoder, head = self.make_models()
        prefix = copy.deepcopy(encoder.blocks[0].state_dict())
        tail = configure_tail(encoder, 2)
        optimiser = torch.optim.SGD(tail + list(head.parameters()), lr=.1)
        loss = torch.nn.functional.cross_entropy(head(encoder(torch.randn(8, 4))), torch.arange(8) % 2)
        loss.backward(); optimiser.step()
        self.assertTrue(all(parameter.grad is None for parameter in encoder.blocks[0].parameters()))
        self.assertTrue(any(parameter.grad is not None and parameter.grad.abs().sum() > 0 for parameter in tail))
        self.assertTrue(all(torch.equal(prefix[key], encoder.blocks[0].state_dict()[key]) for key in prefix))

    def test_checkpoint_resume_matches_uninterrupted_training(self):
        import torch
        plan = self.small_plan()
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            a, ah = self.make_models()
            original_tail = a.blocks[-1].weight.detach().clone()
            fit_phase(a, ah, self.make_data(), None, plan, 3, root / "full.pt", "same-config", "cpu", 42)
            self.assertFalse(torch.equal(original_tail, a.blocks[-1].weight))
            b, bh = self.make_models()
            data = self.make_data(True)
            with self.assertRaisesRegex(RuntimeError, "disconnect"):
                fit_phase(b, bh, data, None, plan, 3, root / "resume.pt", "same-config", "cpu", 42)
            self.assertEqual(torch.load(root / "resume.pt", weights_only=True)["epoch"], 1)
            c, ch = self.make_models(999)
            data.fail = False
            fit_phase(c, ch, data, None, plan, 3, root / "resume.pt", "same-config", "cpu", 42, True)
            self.assertTrue(all(torch.equal(a.state_dict()[key], c.state_dict()[key]) for key in a.state_dict()))
            self.assertTrue(all(torch.equal(ah.state_dict()[key], ch.state_dict()[key]) for key in ah.state_dict()))
            with self.assertRaises(ValueError):
                fit_phase(c, ch, data, None, plan, 3, root / "resume.pt", "different-config", "cpu", 42, True)

    def test_augmentation_is_repeatable_and_keeps_expected_tensor_shape(self):
        import torch
        from PIL import Image
        with tempfile.TemporaryDirectory() as directory:
            image = Path(directory) / "generated.png"
            Image.new("RGB", (32, 24), (80, 120, 160)).save(image)
            a = augmented_tensor(image, "same-image-epoch")
            self.assertTrue(torch.equal(a, augmented_tensor(image, "same-image-epoch")))
            self.assertEqual(tuple(a.shape), (3, 224, 224))
            self.assertTrue(torch.isfinite(a).all())
            self.assertFalse(torch.equal(a, augmented_tensor(image, "different-epoch")))

    def test_cache_excludes_test_images_and_never_overwrites_source_or_corrupt_cache(self):
        from PIL import Image
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            original = root / "original"; original.mkdir()
            image = original / "generated.jpg"
            Image.new("RGB", (12, 12), "green").save(image)
            raw = image.read_bytes()
            row = {"id": "generated", "split": "train", "image": "generated.jpg", "sha256": hashlib.sha256(raw).hexdigest()}
            cache = root / "cache"
            cache_non_test([row], original, cache)
            self.assertEqual((cache / "generated.jpg").read_bytes(), raw)
            with self.assertRaises(ValueError):
                cache_non_test([dict(row, split="test")], original, cache)
            (cache / "generated.jpg").write_bytes(b"different")
            with self.assertRaises(ValueError):
                cache_non_test([row], original, cache)
            self.assertEqual(image.read_bytes(), raw)

    def test_full_encoder_run_stops_before_data_access_without_gpu(self):
        with patch.dict(os.environ), patch("torch.cuda.is_available", return_value=False):
            with self.assertRaisesRegex(RuntimeError, "assigned GPU"):
                run("nonexistent-manifest", "nonexistent-data", "nonexistent-baseline", "no-output", "no-cache")

    def test_nonfinite_loss_does_not_publish_a_checkpoint(self):
        import torch
        encoder, head = self.make_models()
        with torch.no_grad():
            head.weight.fill_(float("nan"))
        with tempfile.TemporaryDirectory() as directory:
            output = Path(directory) / "last.pt"
            with self.assertRaisesRegex(ValueError, "Non-finite"):
                fit_phase(encoder, head, self.make_data(), None, self.small_plan(), 3, output, "config", "cpu", 42)
            self.assertFalse(output.exists())

    def test_plan_cannot_disable_warmup_or_relax_research_promotion(self):
        plan = read_json(PLAN); validate_plan(plan)
        for key, value in [("unfrozen_blocks", 12), ("warmup_epochs", 0), ("max_epochs", 1000), ("min_validation_macro_f1_gain", 0), ("seed", True)]:
            bad = copy.deepcopy(plan); bad[key] = value
            with self.assertRaises(ValueError):
                validate_plan(bad)


if __name__ == "__main__":
    unittest.main()
