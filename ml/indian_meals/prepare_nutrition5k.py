"""Bounded official-training-split Nutrition5k development import, never a release set.

Ingredient masses and composition-derived nutrients are publisher references,
not lab assays, cooked-food region annotations or Indian household evidence.
"""
import argparse
import csv
import hashlib
import io
import json
import re
import tempfile
import urllib.request
import xml.etree.ElementTree as ET
from pathlib import Path

from benchmark import digest
from meal_benchmark import validate_references
from prepare_khana import image_bytes_and_hash

BASE = "https://storage.googleapis.com/nutrition5k_dataset/nutrition5k_dataset/"
INVENTORY_URL = "https://storage.googleapis.com/nutrition5k_dataset?prefix=nutrition5k_dataset/imagery/realsense_overhead/&delimiter=/&max-keys=10000"
SOURCE = "https://github.com/google-research-datasets/Nutrition5k"
ATTRIBUTION = "Thames et al., Nutrition5k: Towards Automatic Nutritional Understanding of Generic Food, CVPR 2021. CC BY 4.0."


def download(relative, limit):
    if not re.fullmatch(r"[a-zA-Z0-9_./-]+", relative) or ".." in relative.split("/") or relative.startswith("/"):
        raise ValueError("Unsafe publisher object path")
    url = INVENTORY_URL if relative == "overhead-inventory.xml" else BASE + relative
    request = urllib.request.Request(url, headers={"User-Agent": "SATAT-research/1.0"})
    with urllib.request.urlopen(request, timeout=30) as response:
        if response.geturl() != url:
            raise ValueError("Unexpected publisher redirect")
        if int(response.headers.get("Content-Length", "0")) > limit:
            raise ValueError("Publisher object exceeds the download limit")
        body = response.read(limit + 1)
    if len(body) > limit:
        raise ValueError("Publisher object exceeds the download limit")
    return body


def parse_inventory(raw):
    if b"<!DOCTYPE" in raw.upper():
        raise ValueError("Unexpected publisher XML declaration")
    root = ET.fromstring(raw)
    ns = {"s": "http://doc.s3.amazonaws.com/2006-03-01"}
    if root.findtext("s:IsTruncated", namespaces=ns) != "false":
        raise ValueError("Publisher overhead inventory is incomplete")
    ids = set()
    for node in root.findall("s:CommonPrefixes/s:Prefix", ns):
        match = re.fullmatch(r"nutrition5k_dataset/imagery/realsense_overhead/(dish_[0-9]+)/", node.text or "")
        if not match:
            raise ValueError("Unexpected publisher overhead directory")
        ids.add(match.group(1))
    if not ids:
        raise ValueError("No overhead imagery in publisher inventory")
    return ids


def parse_metadata(raw):
    result = {}
    for fields in csv.reader(io.StringIO(raw.decode("utf-8-sig"))):
        if not fields:
            continue
        sid = fields[0]
        if not re.fullmatch(r"dish_[0-9]+", sid) or sid in result:
            raise ValueError("Invalid or duplicate publisher dish ID")
        # Publisher documentation mentions num_ingrs; released CSVs can omit it.
        if (len(fields) - 6) % 7 == 0:
            start, width = 6, 7
        elif (len(fields) - 7) % 7 == 0 and fields[6].isdigit():
            start, width = 7, 7
            if int(fields[6]) != (len(fields) - start) // width:
                raise ValueError("Ingredient count differs from the publisher row")
        else:
            raise ValueError("Unexpected publisher metadata layout")
        try:
            calories, mass, fat, carbs, protein = map(float, fields[1:6])
            ingredients = []
            for offset in range(start, len(fields), width):
                item = fields[offset:offset + width]
                if not re.fullmatch(r"ingr_[0-9]+", item[0]):
                    raise ValueError("Invalid publisher ingredient")
                grams, kcal, ifat, icarbs, iprotein = map(float, item[2:])
                # Some source rows omit an ingredient name. Preserve the omission;
                # its ID/numbers are still source evidence, not an invented recipe.
                ingredients.append({"id": item[0], "name": item[1], "grams": grams,
                                    "calories": kcal, "fatG": ifat, "carbsG": icarbs, "proteinG": iprotein})
        except (ValueError, IndexError) as exc:
            raise ValueError(f"Invalid publisher metadata for {sid}") from exc
        import math
        numeric = [calories, mass, fat, carbs, protein] + [v for item in ingredients for v in item.values() if isinstance(v, float)]
        if not all(math.isfinite(v) and v >= 0 for v in numeric):
            raise ValueError("Non-finite/negative publisher reference")
        result[sid] = {"mass_g": mass, "nutrition": {"calories": calories, "fatG": fat, "carbsG": carbs, "proteinG": protein},
                       "ingredients": ingredients}
    if not result:
        raise ValueError("Empty publisher metadata")
    return result


def parse_ids(raw):
    ids = raw.decode("utf-8-sig").split()
    if not ids or len(set(ids)) != len(ids) or any(not re.fullmatch(r"dish_[0-9]+", sid) for sid in ids):
        raise ValueError("Invalid publisher split IDs")
    return set(ids)


def prepare(output, count=24, acknowledge_terms=False, fetch=download):
    if not acknowledge_terms or isinstance(count, bool) or not isinstance(count, int) or not 1 <= count <= 100:
        raise ValueError("Acknowledge the publisher terms and select 1–100 development plates")
    output = Path(output).resolve()
    if output.exists():
        raise ValueError("Use a new output directory; existing data is never overwritten")
    output.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="nutrition5k-", dir=output.parent) as temporary:
        stage = Path(temporary) / "dataset"
        (stage / "crops").mkdir(parents=True)
        (stage / "metadata").mkdir()
        metadata, sources = {}, []
        for name in ["dish_metadata_cafe1.csv", "dish_metadata_cafe2.csv"]:
            relative = "metadata/" + name
            raw = fetch(relative, 16 * 1024 * 1024)
            parsed = parse_metadata(raw)
            if set(metadata) & set(parsed):
                raise ValueError("Duplicate dish IDs across publisher metadata files")
            metadata.update({sid: {**row, "source_file": relative} for sid, row in parsed.items()})
            (stage / "metadata" / name).write_bytes(raw)
            sources.append({"object": relative, "sha256": hashlib.sha256(raw).hexdigest(), "bytes": len(raw)})
        splits = {}
        for split in ["train", "test"]:
            relative = f"dish_ids/splits/rgb_{split}_ids.txt"
            raw = fetch(relative, 1024 * 1024)
            splits[split] = parse_ids(raw)
            (stage / "metadata" / f"rgb_{split}_ids.txt").write_bytes(raw)
            sources.append({"object": relative, "sha256": hashlib.sha256(raw).hexdigest(), "bytes": len(raw)})
        if splits["train"] & splits["test"]:
            raise ValueError("Publisher train/test IDs overlap")
        inventory_raw = fetch("overhead-inventory.xml", 2 * 1024 * 1024)
        overhead_ids = parse_inventory(inventory_raw)
        (stage / "metadata" / "overhead-inventory.xml").write_bytes(inventory_raw)
        sources.append({"object": INVENTORY_URL, "sha256": hashlib.sha256(inventory_raw).hexdigest(), "bytes": len(inventory_raw)})
        available = sorted(splits["train"] & overhead_ids)
        if any(sid not in metadata for sid in available):
            raise ValueError("Publisher image IDs lack reference metadata")
        # The publisher includes tare/empty-plate records. They are not weighed
        # food portions. Declare this eligibility rule before selecting any
        # predictions; retain excluded IDs rather than silently replacing failures.
        empty_plate_ids = [sid for sid in available if metadata[sid]["ingredients"]
                           and all(item["name"].strip().lower() == "plate only" for item in metadata[sid]["ingredients"])]
        empty_plate_set = set(empty_plate_ids)
        eligible = [sid for sid in available if sid not in empty_plate_set]
        selected = eligible[:count]
        if len(selected) != count or any(sid not in metadata for sid in selected):
            raise ValueError("Insufficient training IDs or missing metadata")
        meals = []
        for sid in selected:
            row = metadata[sid]
            relative = f"imagery/realsense_overhead/{sid}/rgb.png"
            raw = fetch(relative, 8 * 1024 * 1024)
            encoded, _, _ = image_bytes_and_hash(raw)
            sha = hashlib.sha256(encoded).hexdigest()
            image = f"crops/{sid}.jpg"
            (stage / image).write_bytes(encoded)
            sources.append({"object": relative, "sha256": hashlib.sha256(raw).hexdigest(), "bytes": len(raw)})
            reference = BASE + row.pop("source_file") + "#" + sid
            meals.append({"id": sid, "group_id": "publisher-plate-" + sid, "split": "development",
                          "domain": "not_recorded", "source_id": "nutrition5k", "image": image, "sha256": sha,
                          **row, "mass_reference": reference,
                          "nutrition_reference": {"reference": reference, "method": "weighed_ingredients_composition",
                                                  "oil_accounting": "not_recorded", "yield_basis": "plate_total"},
                          "components": [], "components_complete": False, "publisher_split": "train"})
        manifest = {"schema": "satat-measured-meals-v1", "dataset_id": "nutrition5k-development", "version": "1",
                    "purpose": "development", "scope": "research",
                    "independence_review": {"status": "pending", "reference": "Publisher splits preserved; no SATAT independent Indian-meal review"},
                    "sources": [{"id": "nutrition5k", "url": SOURCE, "approved_scope": "research",
                                 "permission_reference": SOURCE + "#license--contact", "attribution": ATTRIBUTION}], "meals": meals}
        validate_references(manifest, stage)
        (stage / "manifest.json").write_text(json.dumps(manifest, indent=2, allow_nan=False) + "\n", encoding="utf-8")
        report = {"status": "development_references_prepared", "manifest_sha256": digest(manifest), "meal_count": len(meals),
                  "selection": "first sorted official RGB training IDs with overhead imagery, excluding publisher-labelled plate-only/tare records before any prediction",
                  "excluded_publisher_empty_plate_ids": empty_plate_ids,
                  "official_train_ids_without_overhead_directory": len(splits["train"] - overhead_ids),
                  "publisher_objects": sources, "attribution": ATTRIBUTION, "production_qualified": False,
                  "limitations": ["Ingredients are not annotated visible cooked-food regions; components intentionally empty.",
                                  "Publisher nutrition is composition-derived, not a laboratory assay.",
                                  "Oil/cooked yield and Indian domain are not independently established.",
                                  "This development subset cannot pass P1/N1 release gates."]}
        (stage / "preparation-report.json").write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
        stage.rename(output)
    return report


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", required=True)
    parser.add_argument("--count", type=int, default=24)
    parser.add_argument("--acknowledge-source-terms", action="store_true")
    args = parser.parse_args()
    try:
        report = prepare(args.output, args.count, args.acknowledge_source_terms)
        print(json.dumps({key: report[key] for key in ["status", "meal_count", "manifest_sha256", "production_qualified"]}, indent=2))
        return 0
    except (OSError, ValueError, ET.ParseError) as exc:
        print(f"Preparation failed; no dataset published: {exc}")
        return 2


if __name__ == "__main__":
    raise SystemExit(main())
