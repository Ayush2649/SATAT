"""Resumable research-only DINOv2 tail fine-tuning, with train-only epoch selection.

GPU run requires the original prepared data/baseline cache. Test images are not
copied, encoded or used for fitting. No application deployment or macro model.
"""
import argparse
import copy
import json
import math
import os
import random
import shutil
from pathlib import Path

from benchmark import digest, file_digest, image_path, number, read_json
from refine_head import grouped_training_fold, load_evidence, paired_interval, score
from train import calibrate, load_backbone, preprocess

PLAN = Path(__file__).with_name("finetune.v1.json")


def validate_plan(plan):
    if plan.get("protocol") != "satat-dinov2-tail-finetune-v1":
        raise ValueError("Unknown encoder refinement protocol")
    for key, low, high in [("unfrozen_blocks", 1, 2), ("max_epochs", 2, 20), ("warmup_epochs", 1, 2),
                           ("batch_size", 1, 32), ("bootstrap_repetitions", 100, 10000)]:
        if isinstance(plan.get(key), bool) or not isinstance(plan.get(key), int) or not low <= plan[key] <= high:
            raise ValueError(f"Invalid {key}")
    if plan["warmup_epochs"] >= plan["max_epochs"] or isinstance(plan.get("seed"), bool) or not isinstance(plan.get("seed"), int):
        raise ValueError("Invalid epoch/seed configuration")
    for key, low, high in [("encoder_learning_rate", 1e-7, 1e-4), ("head_learning_rate", 1e-5, .01),
                           ("weight_decay", 0, .2), ("label_smoothing", 0, .2), ("internal_validation_fraction", .05, .4),
                           ("min_validation_macro_f1_gain", .01, 1), ("max_class_recall_drop", 0, .05)]:
        number(plan.get(key), key, low, high)


def configure_tail(encoder, blocks):
    if getattr(encoder, "chunked_blocks", False) or not hasattr(encoder, "blocks") or len(encoder.blocks) < blocks:
        raise ValueError("Encoder must expose the pinned unchunked transformer blocks")
    encoder.requires_grad_(False)
    for block in encoder.blocks[-blocks:]:
        block.requires_grad_(True)
    encoder.norm.requires_grad_(True)
    return [parameter for parameter in encoder.parameters() if parameter.requires_grad]


def augmented_tensor(path, seed):
    import numpy as np
    import torch
    from PIL import Image, ImageEnhance, ImageOps
    rng = random.Random(seed)
    with Image.open(path) as original:
        image = ImageOps.exif_transpose(original).convert("RGB")
        width, height = image.size
        fraction = rng.uniform(.85, 1.)
        crop_width, crop_height = max(1, int(width * fraction)), max(1, int(height * fraction))
        left, top = rng.randrange(width - crop_width + 1), rng.randrange(height - crop_height + 1)
        image = image.crop((left, top, left + crop_width, top + crop_height))
        image = ImageOps.fit(image, (224, 224), method=Image.Resampling.BICUBIC)
        if rng.random() < .5:
            image = ImageOps.mirror(image)
        image = ImageEnhance.Brightness(image).enhance(rng.uniform(.9, 1.1))
        image = ImageEnhance.Contrast(image).enhance(rng.uniform(.9, 1.1))
        tensor = torch.from_numpy(np.asarray(image).copy()).permute(2, 0, 1).float() / 255
    return (tensor - tensor.new_tensor([.485, .456, .406])[:, None, None]) / tensor.new_tensor([.229, .224, .225])[:, None, None]


class MealImages:
    def __init__(self, rows, root, classes, training=False, seed=0):
        self.rows, self.root, self.classes, self.training, self.seed = rows, root, classes, training, seed
        self.epoch = 0

    def __len__(self):
        return len(self.rows)

    def __getitem__(self, index):
        row = self.rows[index]
        path = image_path(self.root, row["image"])
        tensor = augmented_tensor(path, f"{self.seed}:{self.epoch}:{row['id']}") if self.training else preprocess(path)
        return tensor, self.classes.index(row["label"]) if row["label"] in self.classes else -1


def cache_non_test(rows, original_root, local_root):
    local_root = Path(local_root).resolve()
    local_root.mkdir(parents=True, exist_ok=True)
    for index, row in enumerate(rows):
        if row["split"] == "test":
            raise ValueError("Test images must not enter the fine-tuning image cache")
        source = image_path(original_root, row["image"])
        target = (local_root / row["image"]).resolve()
        if not target.is_relative_to(local_root):
            raise ValueError("Unsafe local image target")
        target.parent.mkdir(parents=True, exist_ok=True)
        if target.exists():
            if file_digest(target) != row["sha256"]:
                raise ValueError("Existing local image cache differs; preserve it and use a new cache")
        else:
            if file_digest(source) != row["sha256"]:
                raise ValueError("Original image checksum differs from the frozen manifest")
            temporary = target.with_suffix(target.suffix + ".copying")
            shutil.copyfile(source, temporary)
            if file_digest(temporary) != row["sha256"]:
                raise ValueError("Copied image checksum differs; no final cache image is published")
            temporary.replace(target)
        if index % 250 == 0:
            print(f"Prepared {index + 1}/{len(rows)} train/validation images", flush=True)
    return local_root


def predict(encoder, head, dataset, batch_size, device):
    import torch
    encoder.eval(); head.eval()
    output = []
    with torch.inference_mode():
        for images, _ in torch.utils.data.DataLoader(dataset, batch_size=batch_size, shuffle=False, num_workers=0):
            logits = head(encoder(images.to(device))).float().cpu()
            if not torch.isfinite(logits).all():
                raise ValueError("Non-finite encoder predictions; no valid experiment report can be produced")
            output.append(logits)
    return torch.cat(output)


def fit_phase(encoder, head, training, validation, plan, epochs, path, config_sha, device, seed, resume=False):
    import torch
    torch.manual_seed(seed)
    if device == "cuda":
        torch.cuda.manual_seed_all(seed)
    tail = configure_tail(encoder, plan["unfrozen_blocks"])
    groups = []
    for role, parameters in [("encoder", tail), ("head", list(head.parameters()))]:
        for decay in [True, False]:
            selected = [p for p in parameters if (p.ndim > 1) == decay]
            if selected:
                groups.append({"params": selected, "lr": plan[role + "_learning_rate"], "role": role,
                               "weight_decay": plan["weight_decay"] if decay else 0.})
    optimiser = torch.optim.AdamW(groups)
    class_weights = None
    if hasattr(training, "rows"):
        counts = torch.bincount(torch.tensor([training.classes.index(row["label"]) for row in training.rows]), minlength=len(training.classes)).float()
        if (counts == 0).any():
            raise ValueError("Training fold omits a class")
        class_weights = (1 / counts).to(device)
    objective = torch.nn.CrossEntropyLoss(weight=class_weights, label_smoothing=plan["label_smoothing"])
    start, best_epoch, best_key, history = 0, 0, (-1., float("-inf")), []
    if resume and path.exists():
        saved = torch.load(path, map_location="cpu", weights_only=True)
        if saved["config_sha256"] != config_sha or saved["epochs"] != epochs:
            raise ValueError("Resume source/configuration/phase differs; use a new run")
        encoder.load_state_dict(saved["encoder"]); head.load_state_dict(saved["head"])
        optimiser.load_state_dict(saved["optimiser"])
        start, best_epoch, best_key, history = saved["epoch"], saved["best_epoch"], tuple(saved["best_key"]), saved["history"]
        torch.set_rng_state(saved["rng_cpu"])
        if device == "cuda":
            torch.cuda.set_rng_state_all(saved["rng_cuda"])
    for epoch in range(start, epochs):
        encoder.train(); head.train()
        for parameter in tail:
            parameter.requires_grad_(epoch >= plan["warmup_epochs"])
        factor = .5 * (1 + math.cos(math.pi * epoch / plan["max_epochs"]))
        for group in optimiser.param_groups:
            group["lr"] = plan[group["role"] + "_learning_rate"] * factor
        training.epoch = epoch
        loader = torch.utils.data.DataLoader(training, batch_size=plan["batch_size"], shuffle=True, num_workers=0,
                                             generator=torch.Generator().manual_seed(seed + epoch))
        total_loss = 0.
        for images, targets in loader:
            optimiser.zero_grad()
            loss = objective(head(encoder(images.to(device))), targets.to(device))
            if not torch.isfinite(loss):
                raise ValueError("Non-finite training loss; previous checkpoint is preserved")
            loss.backward()
            torch.nn.utils.clip_grad_norm_([p for p in list(encoder.parameters()) + list(head.parameters()) if p.requires_grad], 1., error_if_nonfinite=True)
            optimiser.step()
            total_loss += float(loss.detach()) * len(targets)
        entry = {"epoch": epoch + 1, "training_loss": total_loss / len(training)}
        if validation is not None:
            logits = predict(encoder, head, validation, plan["batch_size"], device)
            targets = torch.tensor([validation.classes.index(r["label"]) for r in validation.rows])
            result = score(targets.numpy(), logits.argmax(1).numpy(), len(validation.classes))
            nll = float(torch.nn.functional.cross_entropy(logits, targets))
            entry.update(result, nll=nll)
            key = (result["macro_f1"], -nll)
            if epoch >= plan["warmup_epochs"] and key > best_key:
                best_epoch, best_key = epoch + 1, key
        else:
            best_epoch = epoch + 1
        history.append(entry)
        payload = {"encoder": encoder.state_dict(), "head": head.state_dict(), "optimiser": optimiser.state_dict(),
                   "epoch": epoch + 1, "epochs": epochs, "best_epoch": best_epoch, "best_key": list(best_key) if validation is not None else [0., 0.],
                   "history": history, "config_sha256": config_sha, "rng_cpu": torch.get_rng_state(),
                   "rng_cuda": torch.cuda.get_rng_state_all() if device == "cuda" else []}
        temporary = path.with_suffix(".tmp")
        torch.save(payload, temporary); temporary.replace(path)
        print(json.dumps(entry), flush=True)
    return best_epoch, history


def run(manifest, data_root, baseline_dir, output, local_cache, plan_path=PLAN, resume=False):
    os.environ.setdefault("CUBLAS_WORKSPACE_CONFIG", ":4096:8")
    os.environ["XFORMERS_DISABLED"] = "1"
    import torch
    import numpy as np
    if not torch.cuda.is_available():
        raise RuntimeError("This full image-encoder experiment requires an assigned GPU; no CPU fallback is started")
    torch.use_deterministic_algorithms(True)
    torch.backends.cuda.matmul.allow_tf32 = False
    torch.backends.cudnn.benchmark = False
    plan = read_json(plan_path); validate_plan(plan)
    data, rows, frozen_features, baseline, _, baseline_sha = load_evidence(manifest, Path(baseline_dir) / "features.pt", baseline_dir)
    train_rows = [row for row in rows if row["split"] == "train"]
    val_rows = [row for row in rows if row["split"] == "validation"]
    internal_train, internal_val = grouped_training_fold(train_rows, plan["internal_validation_fraction"], plan["seed"])
    output = Path(output).resolve()
    if output.is_relative_to(Path(data_root).resolve()) or output.is_relative_to(Path(baseline_dir).resolve()):
        raise ValueError("Save fine-tuning output outside the original dataset and baseline run")
    config = {"manifest_sha256": digest(data), "plan_sha256": digest(plan), "source_sha256": file_digest(__file__),
              "helper_sha256": {name: file_digest(Path(__file__).with_name(name)) for name in ["train.py", "benchmark.py", "refine_head.py"]},
              "baseline_model_sha256": baseline_sha, "feature_cache_sha256": file_digest(Path(baseline_dir) / "features.pt"),
              "internal_train_ids": [train_rows[i]["id"] for i in internal_train], "internal_validation_ids": [train_rows[i]["id"] for i in internal_val],
              "original_validation_ids_sha256": digest(sorted(r["id"] for r in val_rows)), "test_features_used": 0}
    if output.exists() and (not resume or read_json(output / "config.json") != config):
        raise ValueError("Existing experiment differs or requires explicit resume; nothing is overwritten")
    output.mkdir(parents=True, exist_ok=True)
    def save(name, value):
        (output / name).write_text(json.dumps(value, indent=2, allow_nan=False) + "\n", encoding="utf-8")
    save("config.json", config)
    if (output / "finetune-report.json").exists():
        report = read_json(output / "finetune-report.json")
        if (report["candidate_model_sha256"] != file_digest(output / "candidate-encoder.pt")
                or report["calibration_sha256"] != digest(read_json(output / "calibration.json"))
                or report["predictions_sha256"] != digest(read_json(output / "validation-predictions.json"))):
            raise ValueError("Completed model artifact differs")
        return report
    root = cache_non_test(rows, data_root, local_cache)
    encoder, original_sha = load_backbone("cuda")
    metadata = read_json(Path(baseline_dir) / "metadata.json")
    if original_sha != metadata["config"]["backbone_weights_sha256"]:
        raise ValueError("Pinned pretrained encoder differs from the baseline")
    initial_state = {key: value.detach().cpu().clone() for key, value in encoder.state_dict().items()}
    classes = data["classes"]
    torch.manual_seed(plan["seed"])
    head = torch.nn.Linear(encoder.num_features, len(classes)).cuda()
    train_set = MealImages([train_rows[i] for i in internal_train], root, classes, True, plan["seed"])
    selection_set = MealImages([train_rows[i] for i in internal_val], root, classes)
    selected_epoch, selection_history = fit_phase(encoder, head, train_set, selection_set, plan, plan["max_epochs"],
                                                  output / "selection-last.pt", digest(config), "cuda", plan["seed"], resume)
    save("selection.json", {"fixed_refit_epochs": selected_epoch, "history": selection_history, "selection_split": "training_internal_only"})
    encoder.load_state_dict(initial_state)
    torch.manual_seed(plan["seed"] + 10000)
    head = torch.nn.Linear(encoder.num_features, len(classes)).cuda()
    all_train = MealImages(train_rows, root, classes, True, plan["seed"] + 10000)
    fit_phase(encoder, head, all_train, None, plan, selected_epoch, output / "refit-last.pt", digest(config), "cuda", plan["seed"] + 10000, resume)
    model_path = output / "candidate-encoder.pt"
    torch.save({"format": "satat-finetuned-dinov2-tail-v1", "encoder": encoder.state_dict(), "head": head.state_dict(),
                "classes": classes, "config": config, "plan": plan, "pretrained_encoder_config": metadata["config"],
                "feature_cache_reuse_allowed": False,
                "original_encoder_sha256": original_sha, "production_qualified": False}, model_path)
    logits = predict(encoder, head, MealImages(val_rows, root, classes), plan["batch_size"], "cuda")
    val_indices = [i for i, row in enumerate(rows) if row["split"] == "validation"]
    with torch.inference_mode():
        previous = baseline(frozen_features[val_indices])
    known = [i for i, row in enumerate(val_rows) if row["label"] in classes]
    target = np.array([classes.index(val_rows[i]["label"]) for i in known])
    old, new = previous.argmax(1).numpy(), logits.argmax(1).numpy()
    before, after = score(target, old[known], len(classes)), score(target, new[known], len(classes))
    interval = paired_interval(target, old[known], new[known], [val_rows[i]["group_id"] for i in known], len(classes), plan["bootstrap_repetitions"], plan["seed"])
    gain = after["macro_f1"] - before["macro_f1"]
    improved = gain >= plan["min_validation_macro_f1_gain"] and interval[0] > 0 and all(n >= max(.7, o - plan["max_class_recall_drop"]) for n, o in zip(after["class_recall"], before["class_recall"]))
    calibration = calibrate(logits, val_rows, classes, read_json(Path(__file__).with_name("acceptance.v1.json")))
    calibration.update(manifest_sha256=digest(data), model_sha256=file_digest(model_path), scope="research")
    save("calibration.json", calibration)
    prediction_artifact = {"rows": [{"id": row["id"], "source_label": row["label"], "baseline": classes[int(old[i])], "candidate": classes[int(new[i])]} for i, row in enumerate(val_rows)]}
    report = {"status": "research_candidate_improved" if improved else "research_baseline_retained", "config": config,
              "baseline": before, "candidate": after, "macro_f1_gain": gain, "paired_group_bootstrap_95": interval,
              "fixed_refit_epochs": selected_epoch, "trained_encoder_epochs": selected_epoch - plan["warmup_epochs"],
              "candidate_model_sha256": file_digest(model_path), "class_ids": classes,
              "device": torch.cuda.get_device_name(), "torch": str(torch.__version__), "numpy": str(np.__version__),
              "validation_operating_point_passed": calibration["validation_operating_point_passed"], "production_qualified": False,
              "calibration_sha256": digest(calibration), "predictions_sha256": digest(prediction_artifact),
              "limitations": ["Original validation is exposed research data, not a fresh independent release holdout.",
                              "Source labels, unknown groups and household independence remain unqualified.",
                              "This changes dish recognition only; portions/macros and thali detection are not trained.",
                              "No application replacement or automatic production approval."]}
    save("validation-predictions.json", prediction_artifact)
    save("finetune-report.json", report)
    print(json.dumps(report, indent=2), flush=True)
    return report


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--manifest", required=True)
    parser.add_argument("--data-root", required=True)
    parser.add_argument("--baseline-run", required=True)
    parser.add_argument("--output", required=True)
    parser.add_argument("--local-cache", required=True)
    parser.add_argument("--plan", default=str(PLAN))
    parser.add_argument("--resume", action="store_true")
    args = parser.parse_args()
    run(args.manifest, args.data_root, args.baseline_run, args.output, args.local_cache, args.plan, args.resume)
