"""Offline P1/N1 evidence gates. No model calls, fabricated truth or product approval."""
import argparse
import math
from collections import defaultdict
from pathlib import Path

from benchmark import digest, image_path, file_digest, number, read_json, text

POLICY = Path(__file__).with_name("meal_acceptance.v1.json")
NUTRIENTS = ("calories", "proteinG", "carbsG", "fatG")


def positive(value, name):
    value = number(value, name, 0, 1e8)
    if value <= 0:
        raise ValueError(f"{name} must be positive")
    return value


def checksum(value, name):
    if not isinstance(value, str) or len(value) != 64 or any(c not in "0123456789abcdef" for c in value):
        raise ValueError(f"Invalid {name}")
    return value


def validate_references(data, root):
    if not isinstance(data, dict):
        raise ValueError("Measured references must be an object")
    if data.get("schema") != "satat-measured-meals-v1" or data.get("purpose") not in {"development", "release"}:
        raise ValueError("Require a versioned measured-meal manifest and explicit purpose")
    text(data.get("dataset_id"), "dataset_id")
    text(data.get("version"), "version")
    if data.get("scope") not in {"research", "production"}:
        raise ValueError("Invalid scope")
    sources = {}
    source_rows = data.get("sources", [])
    if not isinstance(source_rows, list) or any(not isinstance(s, dict) for s in source_rows):
        raise ValueError("Sources must be objects in a list")
    review = data.get("independence_review", {})
    if not isinstance(review, dict) or not isinstance(review.get("reference", ""), str):
        raise ValueError("Independent review evidence must be an object with a text reference")
    for source in source_rows:
        sid = text(source.get("id"), "source id")
        if sid in sources or source.get("approved_scope") not in {"research", "production"}:
            raise ValueError("Duplicate or unreviewed source")
        text(source.get("url"), "source URL")
        text(source.get("permission_reference"), "source permission reference")
        if data["scope"] == "production" and source["approved_scope"] != "production":
            raise ValueError("Research source cannot enter production scope")
        sources[sid] = source
    rows = data.get("meals")
    if not isinstance(rows, list) or not rows:
        raise ValueError("Measured references are empty")
    ids, hashes, groups = set(), set(), {}
    for row in rows:
        if not isinstance(row, dict):
            raise ValueError("Meals must be objects")
        sid = text(row.get("id"), "meal id")
        group = text(row.get("group_id"), "capture family")
        if sid in ids or row.get("split") not in {"development", "held-out"} or row.get("source_id") not in sources:
            raise ValueError("Duplicate meal, invalid split or unregistered source")
        ids.add(sid)
        if group in groups and groups[group] != row["split"]:
            raise ValueError("Capture family leaks across splits")
        groups[group] = row["split"]
        if row.get("domain") not in {"indian", "other", "not_recorded"}:
            raise ValueError("Record the reference domain")
        sha = checksum(row.get("sha256"), "image checksum")
        if sha in hashes or file_digest(image_path(root, row.get("image"))) != sha:
            raise ValueError("Duplicate image or checksum mismatch")
        hashes.add(sha)
        positive(row.get("mass_g"), "weighed meal mass")
        text(row.get("mass_reference"), "mass provenance")
        nutrition = row.get("nutrition", {})
        if not isinstance(nutrition, dict):
            raise ValueError("Reference nutrients must be an object")
        for key in NUTRIENTS:
            number(nutrition.get(key), key, 0, 1e8)
        positive(nutrition["calories"], "reference calories")
        evidence = row.get("nutrition_reference", {})
        if not isinstance(evidence, dict):
            raise ValueError("Nutrition provenance must be an object")
        text(evidence.get("reference"), "nutrition provenance")
        if evidence.get("method") not in {"weighed_ingredients_composition", "laboratory"}:
            raise ValueError("Nutrition truth cannot be an AI/photo estimate")
        if evidence.get("oil_accounting") not in {"documented", "not_recorded"}:
            raise ValueError("Record oil provenance explicitly")
        if evidence.get("yield_basis") not in {"cooked_recipe", "plate_total", "not_recorded"}:
            raise ValueError("Record cooked-yield basis explicitly")
        if evidence["oil_accounting"] == "documented":
            text(evidence.get("oil_reference"), "oil accounting evidence")
        if evidence["yield_basis"] == "cooked_recipe":
            positive(evidence.get("cooked_yield_g"), "measured cooked recipe yield")
            text(evidence.get("yield_reference"), "cooked yield evidence")
        components = row.get("components")
        if not isinstance(components, list) or not isinstance(row.get("components_complete"), bool):
            raise ValueError("Components must be a list; empty means no component reference")
        component_ids = set()
        for component in components:
            if not isinstance(component, dict):
                raise ValueError("Reference components must be objects")
            cid = text(component.get("id"), "component id")
            if cid in component_ids:
                raise ValueError("Duplicate component id")
            component_ids.add(cid)
            text(component.get("food_id"), "food identity")
            positive(component.get("grams"), "weighed component grams")
            text(component.get("mass_reference"), "component mass provenance")
        component_mass = sum(c["grams"] for c in components)
        tolerance = max(1., row["mass_g"] * .01)
        if component_mass > row["mass_g"] + tolerance or (row["components_complete"] and (not components or abs(component_mass - row["mass_g"]) > tolerance)):
            raise ValueError("Component masses do not support the recorded completeness/meal mass")
    return {"manifest_sha256": digest(data), "meals": len(rows)}


def prediction_rows(artifact, rows, manifest_sha):
    if not isinstance(artifact, dict) or not isinstance(artifact.get("predictions"), list):
        raise ValueError("Prediction artifact must contain a list of prediction objects")
    if artifact.get("manifest_sha256") != manifest_sha:
        raise ValueError("Prediction/reference manifest mismatch")
    checksum(artifact.get("model_sha256"), "model checksum")
    expected = {r["id"]: r for r in rows}
    result = {}
    for row in artifact.get("predictions", []):
        if not isinstance(row, dict) or not isinstance(row.get("nutrition", {}), dict):
            raise ValueError("Prediction rows and nutrients must be objects")
        sid = row.get("id")
        if sid not in expected or sid in result or row.get("status") not in {"ok", "abstained", "error"}:
            raise ValueError("Duplicate/extra prediction or invalid status")
        components = row.get("components", [])
        if not isinstance(components, list):
            raise ValueError("Predicted components must be a list")
        known = {c["id"] for c in expected[sid]["components"]}
        seen = set()
        for component in components:
            if not isinstance(component, dict):
                raise ValueError("Predicted components must be objects")
            cid = component.get("id")
            if cid not in known or cid in seen:
                raise ValueError("Component alignment must be unique and reference-bound")
            seen.add(cid)
            number(component.get("grams"), "predicted grams", 0, 1e8)
        for key in NUTRIENTS:
            if key in row.get("nutrition", {}):
                number(row["nutrition"][key], f"predicted {key}", 0, 1e8)
        if "mass_g" in row:
            number(row["mass_g"], "predicted plate mass", 0, 1e8)
        result[sid] = row
    if set(result) != set(expected):
        raise ValueError("Predictions must include every selected meal, including errors/abstentions")
    return result


def average(values):
    return sum(values) / len(values) if values and all(math.isfinite(v) for v in values) else None


def percentile(values, proportion):
    if not values:
        return None
    values = sorted(values)
    index = (len(values) - 1) * proportion
    lower, upper = math.floor(index), math.ceil(index)
    if not math.isfinite(values[upper]):
        return None
    return values[lower] + (values[upper] - values[lower]) * (index - lower)


def evaluate(data, predictions, baseline, split="held-out", policy=None):
    policy = policy or read_json(POLICY)
    rows = [r for r in data["meals"] if r["split"] == split]
    if not rows:
        raise ValueError("No reference meals in the requested split")
    manifest_sha = digest(data)
    predicted = prediction_rows(predictions, rows, manifest_sha)
    fixed = prediction_rows(baseline, rows, manifest_sha)
    if baseline.get("method") != "fixed_portion" or baseline.get("selection_split") != "train":
        raise ValueError("Require a pinned fixed-portion baseline selected on training data")
    text(baseline.get("configuration_reference"), "baseline configuration")
    mass_errors, relative, base_errors, calorie_relative = [], [], [], []
    macro_errors = defaultdict(list)
    dish_errors = defaultdict(list)
    valid_components = valid_nutrition = missing_components = catastrophic = 0
    for row in rows:
        pred = predicted[row["id"]]
        component_map = {c["id"]: c["grams"] for c in pred.get("components", [])} if pred["status"] == "ok" else {}
        base = fixed[row["id"]]
        base_map = {c["id"]: c["grams"] for c in base.get("components", [])} if base["status"] == "ok" else {}
        for component in row["components"]:
            cid, grams = component["id"], component["grams"]
            # Zero mass is an invalid estimate for a positive reference component.
            valid = component_map.get(cid, 0) > 0
            # An omitted component contributes zero estimated mass, not a dropped
            # error row. Coverage separately enforces the >=95% valid-estimate gate.
            error = abs(component_map[cid] - grams) if valid else grams
            valid_components += valid
            missing_components += not valid
            mass_errors.append(error)
            relative.append(error / grams)
            dish_errors[component["food_id"]].append(error)
            base_errors.append(abs(base_map[cid] - grams) if base_map.get(cid, 0) > 0 else math.inf)
        nutrients = pred.get("nutrition", {}) if pred["status"] == "ok" else {}
        complete = all(key in nutrients for key in NUTRIENTS)
        valid_nutrition += complete
        calories = nutrients.get("calories")
        calorie_relative.append(abs(calories - row["nutrition"]["calories"]) / row["nutrition"]["calories"] if calories is not None else math.inf)
        catastrophic += calories is None or calories < row["nutrition"]["calories"] * .5
        for key in NUTRIENTS[1:]:
            macro_errors[key].append(abs(nutrients[key] - row["nutrition"][key]) if key in nutrients else math.inf)
    count = len(mass_errors)
    mae, baseline_mae = average(mass_errors), average(base_errors)
    improvement = 1 - mae / baseline_mae if mae is not None and baseline_mae is not None and baseline_mae > 0 else None
    metrics = {"meal_count": len(rows), "independent_group_count": len({r["group_id"] for r in rows}),
               "component_count": count, "missing_component_estimates": missing_components,
               "component_coverage": valid_components / count if count else 0,
               "grams_mae": mae, "baseline_grams_mae": baseline_mae, "grams_mae_relative_improvement": improvement,
               "median_mass_relative_error": percentile(relative, .5), "p90_mass_relative_error": percentile(relative, .9),
               "nutrition_coverage": valid_nutrition / len(rows),
               "median_calorie_relative_error": percentile(calorie_relative, .5), "p90_calorie_relative_error": percentile(calorie_relative, .9),
               "catastrophic_undercount_rate": catastrophic / len(rows),
               "macro_mae_g": {k: average(v) for k, v in macro_errors.items()},
               "per_food_grams_mae": {k: average(v) for k, v in dish_errors.items()}}
    failures = []
    def require(condition, name):
        if not condition:
            failures.append(name)
    require(data["purpose"] == "release" and split == "held-out", "independent_release_split")
    review = data.get("independence_review", {})
    require(review.get("status") == "reviewed" and bool(review.get("reference", "").strip()), "independent_data_review")
    require(metrics["independent_group_count"] >= policy["min_independent_meals"], "independent_meal_count")
    require(metrics["independent_group_count"] == len(rows), "one_meal_per_capture_family")
    require(all(r["domain"] == "indian" for r in rows), "indian_meal_domain")
    require(all(r["components"] and r["components_complete"] for r in rows), "weighed_component_references")
    require(all(r["nutrition_reference"]["oil_accounting"] == "documented" and r["nutrition_reference"]["yield_basis"] == "cooked_recipe" for r in rows), "recipe_oil_yield_provenance")
    for key, limit in [("component_coverage", "min_component_coverage"), ("grams_mae_relative_improvement", "min_mass_mae_improvement")]:
        require(metrics[key] is not None and metrics[key] >= policy[limit], key)
    require(metrics["nutrition_coverage"] == 1, "nutrition_coverage")
    for key in ["median_mass_relative_error", "p90_mass_relative_error", "median_calorie_relative_error", "p90_calorie_relative_error", "catastrophic_undercount_rate"]:
        require(metrics[key] is not None and metrics[key] <= policy["max_" + key], key)
    for key, limit in [("proteinG", "max_protein_mae_g"), ("carbsG", "max_carbs_mae_g"), ("fatG", "max_fat_mae_g")]:
        value = metrics["macro_mae_g"][key]
        require(value is not None and value <= policy[limit], key + "_mae")
    return {"protocol": policy["protocol"], "manifest_sha256": manifest_sha, "model_sha256": predictions["model_sha256"],
            "predictions_sha256": digest(predictions), "baseline_sha256": digest(baseline), "policy_sha256": digest(policy),
            "split": split, "scope": data["scope"], "metrics": metrics, "failures": failures,
            "status": "failed" if failures else "portion_nutrient_candidate_passed", "production_qualified": False,
            "limitations": ["Reference provenance is recorded, not independently certified by this program.",
                            "Component IDs require frozen external alignment; this does not evaluate thali detection.",
                            "Missing component estimates contribute zero estimated grams and count against coverage.",
                            "Missing nutrient errors remain in denominators; null errors cannot pass gates."]}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--manifest", required=True)
    parser.add_argument("--data-root", required=True)
    parser.add_argument("--predictions", required=True)
    parser.add_argument("--baseline", required=True)
    parser.add_argument("--split", choices=["development", "held-out"], default="held-out")
    parser.add_argument("--output", required=True)
    args = parser.parse_args()
    try:
        data = read_json(args.manifest)
        validate_references(data, args.data_root)
        report = evaluate(data, read_json(args.predictions), read_json(args.baseline), args.split)
        output = Path(args.output).resolve()
        inputs = {Path(p).resolve() for p in [args.manifest, args.predictions, args.baseline]}
        if output in inputs or output.exists() or output.is_relative_to(Path(args.data_root).resolve()):
            raise ValueError("Use a new report path; never overwrite source evidence")
        output.parent.mkdir(parents=True, exist_ok=True)
        with output.open("x", encoding="utf-8") as stream:
            import json
            json.dump(report, stream, indent=2, allow_nan=False)
        print(report["status"] + ": " + ", ".join(report["failures"]))
        return 1 if report["failures"] else 0
    except (ValueError, OSError, TypeError, KeyError) as exc:
        print(f"Invalid measured evidence: {exc}")
        return 2


if __name__ == "__main__":
    raise SystemExit(main())
