"""Local-only intake of supplied research meal photos; no labels or cloud upload."""
import argparse
import hashlib
import json
import tempfile
from pathlib import Path

from benchmark import digest, text
from component_data import load_plan, verify_pool
from prepare_khana import group_similar, image_bytes_and_hash


def prepare(images, output, *, permission_reference, research_only=False):
    if not research_only:
        raise ValueError("Supplied meal intake requires explicit research scope")
    text(permission_reference, "recorded permission reference")
    images, output = list(map(Path, images)), Path(output).resolve()
    if not 1 <= len(images) <= 100 or output.exists():
        raise ValueError("Provide 1–100 photos and a new output directory")
    for path in images:
        if not path.is_file() or not 0 < path.stat().st_size <= 12 * 1024**2 or path.resolve().is_relative_to(output):
            raise ValueError("Missing, oversized or unsafe photo input")
    plan, classes = load_plan()
    output.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="supplied-components-", dir=output.parent) as temp:
        stage, rows, seen = Path(temp), [], set()
        (stage / "images").mkdir()
        for path in images:
            raw = path.read_bytes()
            encoded, dhash, colour = image_bytes_and_hash(raw)
            sha = hashlib.sha256(encoded).hexdigest()
            if sha in seen:
                raise ValueError("Duplicate supplied image; no collection published")
            seen.add(sha)
            relative = f"images/{sha}.jpg"
            (stage / relative).write_bytes(encoded)
            rows.append({"id": "supplied-" + sha, "sha256": sha, "original_file_sha256": hashlib.sha256(raw).hexdigest(),
                         "image": relative, "source_id": "supplied_research", "source_label": None,
                         "label_hint": None, "unknown_kind_hint": None, "split": "unassigned",
                         "review_status": "pending", "components": None, "capture_group": None,
                         "dhash": dhash, "colour": colour})
        for cluster in group_similar(rows):
            proxy = "visual-proxy-" + min(r["sha256"] for r in cluster)
            for row in cluster:
                row["similarity_group"] = proxy
                row.pop("dhash"); row.pop("colour")
        pool = {"schema": "satat-component-candidates-v2", "dataset_id": "supplied-meal-development-v2",
                "research_only": True, "training_ready": False, "production_qualified": False,
                "exposed_development": True, "taxonomy": classes, "plan_sha256": digest(plan),
                "source": {"id": "supplied_research", "scope": "research", "permission_reference": permission_reference},
                "samples": sorted(rows, key=lambda r: r["id"])}
        report = {"status": "supplied_development_candidates_prepared", "collection_sha256": digest(pool),
                  "candidate_images": len(rows), "reviewed_samples": 0, "training_ready": False,
                  "production_qualified": False, "metadata_removed": True,
                  "limitations": "Supplied failure examples are exposed development data, never a fresh sealed holdout. No boxes, labels, counts, mass or nutrition were inferred."}
        for name, data in [("collection.json", pool), ("collection-report.json", report)]:
            (stage / name).write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")
        verify_pool(stage)
        stage.rename(output)
    return report


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--images", nargs="+", required=True)
    parser.add_argument("--output", required=True)
    parser.add_argument("--permission-reference", required=True)
    parser.add_argument("--research-only", action="store_true")
    args = parser.parse_args()
    print(json.dumps(prepare(args.images, args.output, permission_reference=args.permission_reference,
                             research_only=args.research_only), indent=2))
