"""Research RBF kernel-ridge classifier; parameters selected on grouped TRAIN CV.

Uses only existing frozen image features. Original validation is diagnostic and
never selects a kernel/penalty. Test features, images and predictions are unused.
"""
import argparse
import json
import random
from collections import defaultdict
from pathlib import Path

from benchmark import digest, file_digest, number, read_json
from refine_head import load_evidence, paired_interval, score
from train import calibrate

PLAN = Path(__file__).with_name("kernel_refinement.v1.json")


def grouped_folds(rows, count, seed):
    groups, labels = {}, defaultdict(list)
    for index, row in enumerate(rows):
        if row["split"] != "train":
            raise ValueError("Kernel selection accepts training rows only")
        group = row["group_id"]
        if group not in groups:
            groups[group] = {"label": row["label"], "indices": []}
            labels[row["label"]].append(group)
        if groups[group]["label"] != row["label"]:
            raise ValueError("Capture group contains conflicting labels")
        groups[group]["indices"].append(index)
    folds = [[] for _ in range(count)]
    for label, members in sorted(labels.items()):
        if len(members) < count:
            raise ValueError("Each class needs enough capture groups for every fold")
        members.sort()
        random.Random(f"{seed}:{label}").shuffle(members)
        for index, group in enumerate(members):
            folds[index % count].extend(groups[group]["indices"])
    return [sorted(fold) for fold in folds]


def validate_plan(plan):
    if plan.get("protocol") != "satat-kernel-refinement-v1":
        raise ValueError("Unknown kernel protocol")
    for key, low, high in [("folds", 2, 5), ("bootstrap_repetitions", 100, 10000)]:
        if isinstance(plan.get(key), bool) or not isinstance(plan.get(key), int) or not low <= plan[key] <= high:
            raise ValueError(f"Invalid {key}")
    if isinstance(plan.get("seed"), bool) or not isinstance(plan.get("seed"), int):
        raise ValueError("Invalid seed")
    for key, low, high in [("gammas", .01, 100), ("ridge_penalties", .0001, 100)]:
        values = plan.get(key)
        if not isinstance(values, list) or not 1 <= len(values) <= 5 or len(set(values)) != len(values):
            raise ValueError("Require a bounded unique kernel grid")
        for value in values:
            number(value, key, low, high)
    number(plan.get("logit_scale"), "logit scale", 1, 100)
    number(plan.get("min_validation_macro_f1_gain"), "promotion gain", .01, 1)
    number(plan.get("max_class_recall_drop"), "recall non-inferiority", 0, .05)


def distances(left, right):
    return (2 - 2 * (left @ right.T)).clamp_min(0)


def solve(kernel, targets, classes, penalty):
    import torch
    matrix = kernel.clone()
    matrix.diagonal().add_(penalty)
    factor = torch.linalg.cholesky(matrix)
    return torch.cholesky_solve(torch.nn.functional.one_hot(targets, classes).float(), factor)


def run(manifest, features, baseline_dir, output, plan_path=PLAN):
    import torch
    import numpy as np
    torch.set_num_threads(2)
    torch.use_deterministic_algorithms(True)
    plan = read_json(plan_path)
    validate_plan(plan)
    data, rows, x, baseline, _, baseline_sha = load_evidence(manifest, features, baseline_dir)
    classes = data["classes"]
    train_idx = [i for i, row in enumerate(rows) if row["split"] == "train"]
    val_idx = [i for i, row in enumerate(rows) if row["split"] == "validation"]
    train_rows = [rows[i] for i in train_idx]
    if len(train_rows) > 5000:
        raise ValueError("This exact-kernel CPU research protocol is bounded to 5000 training samples; no rows are silently dropped")
    y = torch.tensor([classes.index(row["label"]) for row in train_rows])
    folds = grouped_folds(train_rows, plan["folds"], plan["seed"])
    output = Path(output).resolve()
    if output.exists():
        raise ValueError("Use a new run directory; never overwrite experiment evidence")
    output.mkdir(parents=True)
    def save(name, value):
        (output / name).write_text(json.dumps(value, indent=2, allow_nan=False) + "\n", encoding="utf-8")
    inputs = {"manifest_sha256": digest(data), "feature_file_sha256": file_digest(features), "baseline_model_sha256": baseline_sha,
              "plan_sha256": digest(plan), "fold_ids": [[train_rows[i]["id"] for i in fold] for fold in folds],
              "final_validation_ids_sha256": digest(sorted(rows[i]["id"] for i in val_idx)), "test_features_used": 0, "research_only": True}
    save("experiment-plan.json", {"plan": plan, "inputs": inputs})
    support = torch.nn.functional.normalize(x[train_idx], dim=1)
    pairwise = distances(support, support)
    indices = torch.arange(len(train_rows))
    trials = []
    for gamma in plan["gammas"]:
        kernel = torch.exp(-gamma * pairwise)
        for penalty in plan["ridge_penalties"]:
            print(f"Training CV kernel gamma={gamma}, ridge={penalty}", flush=True)
            oof = torch.empty((len(train_rows), len(classes)))
            for fold in folds:
                valid = torch.tensor(fold)
                mask = torch.ones(len(train_rows), dtype=torch.bool)
                mask[valid] = False
                fit_idx = indices[mask]
                coefficients = solve(kernel[fit_idx][:, fit_idx], y[fit_idx], len(classes), penalty)
                oof[valid] = plan["logit_scale"] * (kernel[valid][:, fit_idx] @ coefficients)
            result = score(y.numpy(), oof.argmax(1).numpy(), len(classes))
            result.update(gamma=gamma, ridge_penalty=penalty, nll=float(torch.nn.functional.cross_entropy(oof, y)))
            trials.append(result)
    chosen = max(trials, key=lambda row: (row["macro_f1"], -row["nll"]))
    save("training-cv-selection.json", {"trials": trials, "selected": chosen})
    gamma, penalty = chosen["gamma"], chosen["ridge_penalty"]
    coefficients = solve(torch.exp(-gamma * pairwise), y, len(classes), penalty)
    model_path = output / "candidate-kernel.pt"
    torch.save({"format": "satat-frozen-feature-rbf-v1", "support": support, "coefficients": coefficients,
                "gamma": gamma, "ridge_penalty": penalty, "logit_scale": plan["logit_scale"], "classes": classes,
                "inputs": inputs, "production_qualified": False}, model_path)
    val_rows = [rows[i] for i in val_idx]
    with torch.inference_mode():
        logits = plan["logit_scale"] * (torch.exp(-gamma * distances(torch.nn.functional.normalize(x[val_idx], dim=1), support)) @ coefficients)
        previous = baseline(x[val_idx])
    known = [i for i, row in enumerate(val_rows) if row["label"] in classes]
    targets = np.array([classes.index(val_rows[i]["label"]) for i in known])
    old, new = previous.argmax(1).numpy(), logits.argmax(1).numpy()
    before, after = score(targets, old[known], len(classes)), score(targets, new[known], len(classes))
    interval = paired_interval(targets, old[known], new[known], [val_rows[i]["group_id"] for i in known],
                               len(classes), plan["bootstrap_repetitions"], plan["seed"])
    gain = after["macro_f1"] - before["macro_f1"]
    improved = (gain >= plan["min_validation_macro_f1_gain"] and interval[0] > 0
                and all(new_recall >= max(.7, old_recall - plan["max_class_recall_drop"]) for new_recall, old_recall in zip(after["class_recall"], before["class_recall"])))
    calibration = calibrate(logits, val_rows, classes, read_json(Path(__file__).with_name("acceptance.v1.json")))
    calibration.update(manifest_sha256=digest(data), model_sha256=file_digest(model_path), scope="research")
    save("calibration.json", calibration)
    report = {"status": "research_candidate_improved" if improved else "research_baseline_retained", "inputs": inputs,
              "selected_kernel": chosen, "baseline": before, "candidate": after, "macro_f1_gain": gain,
              "paired_group_bootstrap_95": interval, "class_ids": classes, "validation_known_count": len(known),
              "validation_unknown_count": len(val_rows) - len(known), "candidate_model_sha256": file_digest(model_path),
              "validation_operating_point_passed": calibration["validation_operating_point_passed"], "production_qualified": False,
              "limitations": ["All scores measure source-label agreement, not independently adjudicated food accuracy.",
                              "Original validation is exposed diagnostic data; this is a second research experiment, not a fresh release holdout.",
                              "Perceptual groups do not establish household independence. Missing unknown groups prevent qualification.",
                              "No test features/predictions or changed labels were used. No portion/nutrient model or application replacement."]}
    save("refinement-report.json", report)
    save("validation-predictions.json", {"rows": [{"id": row["id"], "source_label": row["label"], "baseline": classes[int(old[i])],
                                                  "candidate": classes[int(new[i])]} for i, row in enumerate(val_rows)]})
    print(json.dumps({"status": report["status"], "baseline_macro_f1": before["macro_f1"], "candidate_macro_f1": after["macro_f1"],
                      "gain": gain, "paired_95": interval, "production_qualified": False}), flush=True)
    return report


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--manifest", required=True)
    parser.add_argument("--features", required=True)
    parser.add_argument("--baseline-run", required=True)
    parser.add_argument("--output", required=True)
    parser.add_argument("--plan", default=str(PLAN))
    args = parser.parse_args()
    run(args.manifest, args.features, args.baseline_run, args.output, args.plan)
