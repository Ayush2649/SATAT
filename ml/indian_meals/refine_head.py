"""Actually retrain research classifier heads from a bound frozen-feature cache.

Architecture/epoch selection uses grouped TRAIN-only folds. Original validation
is used once after refitting; test features/predictions are never loaded. This
does not train a portion/nutrition model or authorise production deployment.
"""
import argparse
import copy
import json
import random
from collections import defaultdict
from pathlib import Path

from benchmark import digest, file_digest, number, read_json
from train import BACKBONE, BACKBONE_REF, calibrate

PLAN = Path(__file__).with_name("refinement.v1.json")


def grouped_training_fold(rows, fraction, seed):
    if not 0 < fraction < .5 or any(r["split"] != "train" for r in rows):
        raise ValueError("Internal selection requires training rows only")
    groups, labels = defaultdict(list), {}
    for index, row in enumerate(rows):
        group = row["group_id"]
        if group in labels and labels[group] != row["label"]:
            raise ValueError("Capture group contains conflicting source labels")
        labels[group] = row["label"]
        groups[group].append(index)
    by_class = defaultdict(list)
    for group, label in labels.items():
        by_class[label].append(group)
    selected = set()
    for label, members in sorted(by_class.items()):
        if len(members) < 2:
            raise ValueError("Each class needs at least two training capture groups")
        members.sort()
        random.Random(f"{seed}:{label}").shuffle(members)
        selected.update(members[:max(1, min(len(members) - 1, int(len(members) * fraction)))])
    return ([i for i, r in enumerate(rows) if r["group_id"] not in selected],
            [i for i, r in enumerate(rows) if r["group_id"] in selected])


def validate_plan(plan):
    if plan.get("protocol") != "satat-crop-head-refinement-v1":
        raise ValueError("Unknown refinement protocol")
    for key, low, high in [("batch_size", 1, 1024), ("ensemble_size", 1, 5), ("bootstrap_repetitions", 100, 10000)]:
        value = plan.get(key)
        if isinstance(value, bool) or not isinstance(value, int) or not low <= value <= high:
            raise ValueError(f"Invalid {key}")
    if isinstance(plan.get("seed"), bool) or not isinstance(plan.get("seed"), int):
        raise ValueError("Invalid seed")
    number(plan.get("internal_validation_fraction"), "internal fold fraction", .05, .4)
    number(plan.get("min_validation_macro_f1_gain"), "promotion gain", .01, 1)
    number(plan.get("max_class_recall_drop"), "recall non-inferiority", 0, .05)
    candidates = plan.get("candidates")
    if not isinstance(candidates, list) or not 1 <= len(candidates) <= 5:
        raise ValueError("Require a bounded preregistered candidate list")
    names = set()
    for spec in candidates:
        if not isinstance(spec, dict) or not isinstance(spec.get("name"), str) or not spec["name"].replace("_", "").isalnum() or spec["name"] in names:
            raise ValueError("Candidate names must be unique simple identifiers")
        names.add(spec["name"])
        if spec.get("kind") not in {"linear", "mlp"} or not isinstance(spec.get("normalise"), bool):
            raise ValueError("Unsupported classifier architecture")
        if isinstance(spec.get("epochs"), bool) or not isinstance(spec.get("epochs"), int) or not 1 <= spec["epochs"] <= 200:
            raise ValueError("Invalid epoch budget")
        number(spec.get("learning_rate"), "learning rate", .00001, .1)
        number(spec.get("weight_decay"), "weight decay", 0, .2)
        number(spec.get("label_smoothing"), "label smoothing", 0, .2)
        if spec["kind"] == "mlp":
            if isinstance(spec.get("hidden"), bool) or not isinstance(spec.get("hidden"), int) or not 8 <= spec["hidden"] <= 256:
                raise ValueError("Invalid hidden width")
            number(spec.get("dropout"), "dropout", 0, .5)


def build_head(width, classes, spec):
    import torch
    if spec["kind"] == "linear":
        return torch.nn.Linear(width, classes)
    return torch.nn.Sequential(torch.nn.Linear(width, spec["hidden"]), torch.nn.GELU(),
                               torch.nn.Dropout(spec["dropout"]), torch.nn.Linear(spec["hidden"], classes))


def transform(features, spec):
    import torch
    return torch.nn.functional.normalize(features, dim=1) if spec["normalise"] else features


def score(actual, predicted, classes):
    import numpy as np
    actual, predicted = np.asarray(actual), np.asarray(predicted)
    confusion = np.bincount(actual * classes + predicted, minlength=classes * classes).reshape(classes, classes)
    true = np.diag(confusion)
    support, assigned = confusion.sum(1), confusion.sum(0)
    recalls = np.divide(true, support, out=np.zeros(classes, dtype=float), where=support > 0)
    f1 = np.divide(2 * true, support + assigned, out=np.zeros(classes, dtype=float), where=support + assigned > 0)
    return {"accuracy": float(true.sum() / len(actual)), "macro_f1": float(f1.mean()), "class_recall": recalls.tolist()}


def fit(features, targets, spec, plan, seed, validation=None, epochs=None):
    import torch
    torch.manual_seed(seed)
    head = build_head(features.shape[1], int(targets.max()) + 1, spec)
    x = transform(features, spec)
    val_x = transform(validation[0], spec) if validation else None
    counts = torch.bincount(targets, minlength=head.out_features if isinstance(head, torch.nn.Linear) else head[-1].out_features).float()
    if (counts == 0).any():
        raise ValueError("Training fold omits a class")
    objective = torch.nn.CrossEntropyLoss(weight=1 / counts, label_smoothing=spec["label_smoothing"])
    optimiser = torch.optim.AdamW(head.parameters(), lr=spec["learning_rate"], weight_decay=spec["weight_decay"])
    history, best, best_state, best_epoch = [], (-1., float("-inf")), None, 0
    for epoch in range(epochs or spec["epochs"]):
        head.train()
        order = torch.randperm(len(targets), generator=torch.Generator().manual_seed(seed + epoch))
        for start in range(0, len(order), plan["batch_size"]):
            batch = order[start:start + plan["batch_size"]]
            optimiser.zero_grad()
            objective(head(x[batch]), targets[batch]).backward()
            optimiser.step()
        head.eval()
        if validation:
            with torch.no_grad():
                logits = head(val_x)
                result = score(validation[1].numpy(), logits.argmax(1).numpy(), len(counts))
                nll = float(torch.nn.functional.cross_entropy(logits, validation[1]))
            key = (result["macro_f1"], -nll)
            history.append({"epoch": epoch + 1, **result, "nll": nll})
            if key > best:
                best, best_state, best_epoch = key, copy.deepcopy(head.state_dict()), epoch + 1
        else:
            best_state, best_epoch = head.state_dict(), epoch + 1
    head.load_state_dict(best_state)
    return head.eval(), {"best_epoch": best_epoch, "selection_macro_f1": best[0] if validation else None,
                         "selection_nll": -best[1] if validation else None, "history": history}


def paired_interval(targets, baseline, candidate, groups, classes, repeats, seed):
    import numpy as np
    members = defaultdict(list)
    for index, group in enumerate(groups):
        members[group].append(index)
    names = sorted(members)
    rng = np.random.default_rng(seed)
    deltas = []
    for _ in range(repeats):
        sampled = np.concatenate([members[names[i]] for i in rng.integers(0, len(names), len(names))])
        deltas.append(score(targets[sampled], candidate[sampled], classes)["macro_f1"] - score(targets[sampled], baseline[sampled], classes)["macro_f1"])
    return [float(v) for v in np.quantile(deltas, [.025, .975])]


def load_evidence(manifest_path, features_path, baseline_dir):
    import torch
    data = read_json(manifest_path)
    if data.get("research_only") is not True or len(data.get("classes", [])) < 2:
        raise ValueError("Refinement is restricted to a named research-only classifier dataset")
    classes = data["classes"]
    if len(set(classes)) != len(classes):
        raise ValueError("Duplicate classes")
    ids, splits = set(), {}
    for row in data["samples"]:
        if not isinstance(row.get("region"), str) or not row["region"].strip():
            raise ValueError("Source region metadata is required for calibration")
        if row["id"] in ids or row["split"] not in {"train", "validation", "test"} or row["label"] not in classes + ["unknown"]:
            raise ValueError("Invalid or duplicate source sample")
        ids.add(row["id"])
        if row["group_id"] in splits and splits[row["group_id"]] != row["split"]:
            raise ValueError("Source capture group crosses dataset splits")
        splits[row["group_id"]] = row["split"]
        if row["split"] == "train" and row["label"] not in classes:
            raise ValueError("Unknowns are validation inputs, not trained classes")
    rows = [r for r in data["samples"] if r["split"] != "test"]
    baseline_dir = Path(baseline_dir)
    metadata = read_json(baseline_dir / "metadata.json")
    calibration = read_json(baseline_dir / "calibration.json")
    checkpoint = torch.load(baseline_dir / "head.pt", map_location="cpu", weights_only=True)
    config = metadata["config"]
    model_sha = file_digest(baseline_dir / "head.pt")
    if metadata["model_sha256"] != model_sha or calibration["model_sha256"] != model_sha or metadata["calibration_sha256"] != digest(calibration):
        raise ValueError("Baseline checkpoint/calibration hashes differ")
    if checkpoint["classes"] != classes or config != checkpoint["config"] or config["manifest_sha256"] != digest(data):
        raise ValueError("Baseline taxonomy/configuration differs from the original manifest")
    if config["backbone"] != BACKBONE or config["backbone_ref"] != BACKBONE_REF or config["preprocessing"] != "fit224_bicubic_imagenet_v1":
        raise ValueError("Unexpected feature encoder or preprocessing")
    cache = torch.load(features_path, map_location="cpu", weights_only=True)
    expected = digest({"manifest": digest(data), "backbone": config["backbone_weights_sha256"],
                       "preprocessing": config["preprocessing"], "ids": [r["id"] for r in rows]})
    x = cache["features"]
    if cache["cache_sha256"] != expected or x.shape != (len(rows), 384) or not x.is_floating_point() or not torch.isfinite(x).all() or (x.norm(dim=1) == 0).any():
        raise ValueError("Feature cache identity, shape or values differ")
    baseline = torch.nn.Linear(384, len(classes))
    baseline.load_state_dict(checkpoint["head"])
    if not all(torch.isfinite(p).all() for p in baseline.parameters()):
        raise ValueError("Invalid baseline weights")
    return data, rows, x.float(), baseline.eval(), calibration, model_sha


def run(manifest, features, baseline_dir, output, plan_path=PLAN):
    import torch
    import numpy as np
    torch.set_num_threads(2)
    torch.use_deterministic_algorithms(True)
    plan = read_json(plan_path)
    validate_plan(plan)
    data, rows, x, baseline, baseline_calibration, baseline_sha = load_evidence(manifest, features, baseline_dir)
    classes = data["classes"]
    train_index = [i for i, row in enumerate(rows) if row["split"] == "train"]
    val_index = [i for i, row in enumerate(rows) if row["split"] == "validation"]
    train_rows = [rows[i] for i in train_index]
    y = torch.tensor([classes.index(r["label"]) for r in train_rows])
    internal_train, internal_val = grouped_training_fold(train_rows, plan["internal_validation_fraction"], plan["seed"])
    output = Path(output).resolve()
    if output.exists():
        raise ValueError("Use a new run directory; prior experiments are never overwritten")
    output.mkdir(parents=True)
    def save_json(name, value):
        (output / name).write_text(json.dumps(value, indent=2, allow_nan=False) + "\n", encoding="utf-8")
    inputs = {"manifest_sha256": digest(data), "feature_file_sha256": file_digest(features),
              "baseline_model_sha256": baseline_sha, "plan_sha256": digest(plan),
              "internal_train_ids": [train_rows[i]["id"] for i in internal_train],
              "internal_validation_ids": [train_rows[i]["id"] for i in internal_val],
              "final_validation_ids_sha256": digest(sorted(rows[i]["id"] for i in val_index)),
              "test_features_used": 0, "research_only": True}
    save_json("experiment-plan.json", {"plan": plan, "inputs": inputs})
    trials = []
    train_x = x[train_index]
    for spec in plan["candidates"]:
        print("Training internal candidate: " + spec["name"], flush=True)
        head, result = fit(train_x[internal_train], y[internal_train], spec, plan, plan["seed"],
                           (train_x[internal_val], y[internal_val]))
        torch.save({"head": head.state_dict(), "spec": spec, "result": result}, output / (spec["name"] + ".pt"))
        trials.append({"spec": spec, **result})
    chosen = max(trials, key=lambda t: (t["selection_macro_f1"], -t["selection_nll"]))
    spec, epochs = chosen["spec"], chosen["best_epoch"]
    save_json("internal-selection.json", {"trials": trials, "selected": spec["name"], "fixed_refit_epochs": epochs})
    ensemble = []
    for index in range(plan["ensemble_size"]):
        print(f"Refitting {spec['name']}, member {index + 1}/{plan['ensemble_size']}, {epochs} epochs", flush=True)
        head, _ = fit(train_x, y, spec, plan, plan["seed"] + 10000 + index, epochs=epochs)
        ensemble.append(head)
    artifact = {"format": "satat-frozen-feature-ensemble-v1", "heads": [h.state_dict() for h in ensemble],
                "spec": spec, "classes": classes, "inputs": inputs, "encoder_config": read_json(Path(baseline_dir) / "metadata.json")["config"],
                "refit_epochs": epochs, "production_qualified": False}
    model_path = output / "candidate-head.pt"
    torch.save(artifact, model_path)
    # No original-validation scores were used to choose a family, epoch or seed.
    val_rows = [rows[i] for i in val_index]
    with torch.inference_mode():
        candidate_logits = torch.stack([h(transform(x[val_index], spec)) for h in ensemble]).mean(0)
        baseline_logits = baseline(x[val_index])
    known = [i for i, row in enumerate(val_rows) if row["label"] in classes]
    target = np.array([classes.index(val_rows[i]["label"]) for i in known])
    candidate_labels = candidate_logits.argmax(1).numpy()
    baseline_labels = baseline_logits.argmax(1).numpy()
    before = score(target, baseline_labels[known], len(classes))
    after = score(target, candidate_labels[known], len(classes))
    interval = paired_interval(target, baseline_labels[known], candidate_labels[known],
                               [val_rows[i]["group_id"] for i in known], len(classes), plan["bootstrap_repetitions"], plan["seed"])
    gain = after["macro_f1"] - before["macro_f1"]
    improved = (gain >= plan["min_validation_macro_f1_gain"] and interval[0] > 0
                and all(new >= max(.7, old - plan["max_class_recall_drop"]) for new, old in zip(after["class_recall"], before["class_recall"])))
    calibration = calibrate(candidate_logits, val_rows, classes, read_json(Path(__file__).with_name("acceptance.v1.json")))
    calibration.update(manifest_sha256=digest(data), model_sha256=file_digest(model_path), scope="research")
    save_json("calibration.json", calibration)
    report = {"status": "research_candidate_improved" if improved else "research_baseline_retained", "inputs": inputs,
              "selected_family": spec["name"], "fixed_refit_epochs": epochs, "ensemble_size": len(ensemble),
              "validation_known_count": len(known), "validation_unknown_count": len(val_rows) - len(known),
              "baseline": before, "candidate": after, "macro_f1_gain": gain, "paired_group_bootstrap_95": interval,
              "class_ids": classes, "candidate_model_sha256": file_digest(model_path),
              "validation_operating_point_passed": calibration["validation_operating_point_passed"],
              "production_qualified": False, "calibration_sha256": digest(calibration),
              "limitations": ["Scores are agreement with original unadjudicated source labels, not independent food accuracy.",
                              "Validation capture groups are perceptual proxies; unseen household independence is not established.",
                              "No test features or predictions were loaded; no labels/images/splits were changed.",
                              "This trains dish recognition only, not portions, nutrients or thali detection.",
                              "No application model was replaced. Missing unknown groups prevent release qualification."]}
    save_json("refinement-report.json", report)
    save_json("validation-predictions.json", {"manifest_sha256": digest(data), "model_sha256": file_digest(model_path),
              "rows": [{"id": r["id"], "source_label": r["label"], "baseline": classes[int(baseline_labels[i])],
                        "candidate": classes[int(candidate_labels[i])]} for i, r in enumerate(val_rows)]})
    print(json.dumps({"status": report["status"], "baseline_macro_f1": before["macro_f1"], "candidate_macro_f1": after["macro_f1"],
                      "gain": gain, "paired_95": interval, "production_qualified": False}), flush=True)
    return report


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--manifest", required=True)
    parser.add_argument("--features", required=True)
    parser.add_argument("--baseline-run", required=True)
    parser.add_argument("--output", required=True)
    parser.add_argument("--plan", default=str(PLAN))
    args = parser.parse_args()
    run(args.manifest, args.features, args.baseline_run, args.output, args.plan)


if __name__ == "__main__":
    main()
