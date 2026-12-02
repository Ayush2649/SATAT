"""Stage research component candidates and validate independent annotation evidence.

No downloads, training labels, synthetic food truth, automatic splits or release
approval. Old data is read only; all staged images require review. Standard library
plus the existing Pillow importer. A valid annotation is an attestation, not proof
that a reviewer, source permission or household identity is genuine.
"""
import argparse
import hashlib
import json
import tarfile
import tempfile
from collections import Counter
from pathlib import Path, PurePosixPath

from benchmark import POLICY, UNKNOWN_KINDS, digest, file_digest, image_path, number, read_json, text
from prepare_khana import group_similar, image_bytes_and_hash, normalized

PLAN = Path(__file__).with_name("component_collection.v2.json")


def load_plan(path=PLAN):
    plan = read_json(path)
    if (plan.get("schema") != "satat-component-collection-plan-v2"
            or plan.get("purpose") != "research_candidate_collection"
            or plan.get("base_policy_sha256") != digest(read_json(POLICY))
            or plan.get("additional_classes") != ["whole_boiled_egg", "khaman_dhokla"]
            or set(plan.get("unknown_kinds", [])) != UNKNOWN_KINDS
            or plan.get("publication_rules") != {
                "source_labels_are_hints": True, "assign_splits_automatically": False,
                "derive_boxes_counts_mass_or_nutrition": False,
                "production_qualified": False, "independent_release_benchmark": False}):
        raise ValueError("Unreviewed collection plan or changed original release policy")
    classes = read_json(POLICY)["classes"] + plan["additional_classes"]
    for name, rule in plan["source_rules"].items():
        if (normalized(name) != name or rule["label_hint"] not in classes + ["unknown", None]
                or rule["unknown_kind_hint"] not in UNKNOWN_KINDS | {None}
                or (rule["label_hint"] == "unknown") != (rule["unknown_kind_hint"] is not None)
                or type(rule["limit"]) is not int or not 1 <= rule["limit"] <= 300):
            raise ValueError("Invalid source collection rule")
    return plan, classes


def member_label(name, rules):
    path = PurePosixPath(name)
    if path.is_absolute() or ".." in path.parts or "\\" in name or ":" in name:
        raise ValueError("Unsafe archive path")
    labels = {normalized(p) for p in path.parts[:-1]} & set(rules)
    if len(labels) > 1:
        raise ValueError("Conflicting source directories")
    return next(iter(labels), None)


def verify_pool(root):
    root = Path(root).resolve()
    pool, report = read_json(root / "collection.json"), read_json(root / "collection-report.json")
    if (pool.get("schema") != "satat-component-candidates-v2" or pool.get("research_only") is not True
            or pool.get("training_ready") is not False or pool.get("production_qualified") is not False
            or digest(pool) != report.get("collection_sha256")):
        raise ValueError("Candidate collection identity differs")
    ids = set()
    for row in pool["samples"]:
        if (row["id"] in ids or row["split"] != "unassigned" or row["review_status"] != "pending"
                or row["components"] is not None or row["capture_group"] is not None
                or file_digest(image_path(root, row["image"])) != row["sha256"]):
            raise ValueError("Candidate evidence differs; never silently reuse it")
        ids.add(row["id"])
    return pool, report


def prepare(archive, prior_manifest, output, *, research_only=False, acknowledge_terms=False, plan_path=PLAN):
    if not research_only or not acknowledge_terms:
        raise ValueError("Explicit research-only/source-terms acknowledgement required")
    archive, prior_manifest, output = map(lambda p: Path(p).resolve(), (archive, prior_manifest, output))
    if output.exists():
        raise ValueError("Use a new output path; prior evidence is never overwritten")
    if output.is_relative_to(prior_manifest.parent) or archive.is_relative_to(output):
        raise ValueError("Collection must be outside prior data and the archive")
    plan, classes = load_plan(plan_path)
    prior = read_json(prior_manifest)
    if prior.get("research_only") is not True or not prior.get("samples"):
        raise ValueError("Require the original research manifest for exposure exclusion")
    excluded = {r["sha256"] for r in prior["samples"]}
    excluded_members = {r.get("source_member") for r in prior["samples"]}
    # Source identity checked against the previously prepared pilot's receipt,
    # never an archive name/size alone. The caller records this complete digest.
    archive_sha = file_digest(archive)
    old_report = prior_manifest.with_name("preparation-report.json")
    if not old_report.is_file() or read_json(old_report).get("archive_sha256") != archive_sha:
        raise ValueError("Source archive differs from the preserved pilot receipt")
    output.parent.mkdir(parents=True, exist_ok=True)
    counts, skipped, inventory, rows, seen = Counter(), Counter(), Counter(), [], {}
    with tempfile.TemporaryDirectory(prefix="component-candidates-", dir=output.parent) as temp:
        stage = Path(temp)
        (stage / "images").mkdir()
        total_bytes = 0
        with tarfile.open(archive, "r|gz") as source:
            for visited, member in enumerate(source):
                if visited > 500_000:
                    raise ValueError("Archive entry bound exceeded")
                total_bytes += member.size
                if total_bytes > 64 * 1024**3:
                    raise ValueError("Archive expanded-size bound exceeded")
                label = member_label(member.name, plan["source_rules"])
                name = PurePosixPath(member.name)
                if not member.isfile() or name.name.startswith(".") or name.suffix.lower() not in {"", ".jpg", ".jpeg", ".png", ".webp"}:
                    continue
                if not label:
                    continue
                inventory[label] += 1
                if member.name in excluded_members:
                    skipped["prior_exposed_source_member"] += 1
                    continue
                rule = plan["source_rules"][label]
                if counts[label] >= rule["limit"]:
                    continue
                if not 0 < member.size <= 12 * 1024**2:
                    skipped["image_byte_limit"] += 1
                    continue
                try:
                    with source.extractfile(member) as stream:
                        encoded, dhash, colour = image_bytes_and_hash(stream.read(12 * 1024**2 + 1))
                except (OSError, ValueError):
                    skipped["unreadable_image"] += 1
                    continue
                sha = hashlib.sha256(encoded).hexdigest()
                if sha in excluded:
                    skipped["prior_exposed_image"] += 1
                    continue
                if sha in seen:
                    skipped["exact_duplicate"] += 1
                    if seen[sha]["source_label"] != label:
                        seen[sha]["conflicting_source_labels"] = True
                    continue
                relative = f"images/{sha}.jpg"
                (stage / relative).write_bytes(encoded)
                row = {"id": "component-" + sha, "sha256": sha, "image": relative,
                       "source_id": "khana", "source_member": member.name, "source_label": label,
                       "label_hint": rule["label_hint"], "unknown_kind_hint": rule["unknown_kind_hint"],
                       "split": "unassigned", "review_status": "pending", "components": None,
                       "capture_group": None, "dhash": dhash, "colour": colour}
                rows.append(row); seen[sha] = row; counts[label] += 1
                if len(rows) % 100 == 0:
                    print(f"Staged {len(rows)} unreviewed component candidates", flush=True)
        for cluster in group_similar(rows):
            proxy = "visual-proxy-" + min(r["sha256"] for r in cluster)
            for row in cluster:
                row["similarity_group"] = proxy
                row.pop("dhash"); row.pop("colour")
        if not rows:
            raise ValueError("No new candidates; inspect the source layout")
        pool = {"schema": "satat-component-candidates-v2", "dataset_id": "khana-component-collection-v2",
                "research_only": True, "training_ready": False, "production_qualified": False,
                "taxonomy": classes, "plan_sha256": digest(plan), "archive_sha256": archive_sha,
                "prior_manifest_sha256": digest(prior),
                "source": {"id": "khana", "url": plan["source_page"], "scope": "research",
                           "permission_reference": "User authorised non-commercial research prototype; publisher terms apply"},
                "samples": sorted(rows, key=lambda r: r["id"])}
        report = {"status": "candidate_collection_prepared", "collection_sha256": digest(pool),
                  "counts_by_source_label": dict(counts), "source_inventory": dict(inventory), "skipped": dict(skipped),
                  "missing_focus_classes": [c for c in plan["focus_classes"] if not any(r["label_hint"] == c for r in rows)],
                  "unknown_groups_without_candidates": sorted(UNKNOWN_KINDS - {r["unknown_kind_hint"] for r in rows}),
                  "reviewed_samples": 0, "training_ready": False, "production_qualified": False,
                  "limitations": ["Source labels are hints; no reviewed boxes/counts or household identities.",
                                  "No automatic train/test splits, corrected labels, grams or nutrient references.",
                                  "Exact old-image exclusion is not perceptual/household independence.",
                                  "Thali source images require component annotation; they are not automatically unknown."]}
        for name, data in [("collection.json", pool), ("collection-report.json", report)]:
            (stage / name).write_text(json.dumps(data, indent=2, allow_nan=False) + "\n", encoding="utf-8")
        verify_pool(stage)
        stage.rename(output)
    return report


def validate_annotations(pool_root, annotations):
    """Check an external review file, leaving the pending collection unchanged."""
    pool, _ = verify_pool(pool_root)
    if (annotations.get("schema") != "satat-component-annotations-v2"
            or annotations.get("collection_sha256") != digest(pool)):
        raise ValueError("Annotation version/collection identity differs")
    samples = {r["id"]: r for r in pool["samples"]}
    seen, groups, proxies, counts = set(), {}, {}, Counter()
    records = annotations.get("records")
    if not isinstance(records, list):
        raise ValueError("Annotation records must be a list")
    for row in records:
        sid = row.get("sample_id")
        if sid not in samples or sid in seen or row.get("image_sha256") != samples[sid]["sha256"]:
            raise ValueError("Annotation sample/hash differs")
        seen.add(sid)
        reviewers = row.get("reviewers", [])
        if (len(reviewers) != 2 or any(r.get("kind") != "human" for r in reviewers)
                or reviewers[0].get("alias") == reviewers[1].get("alias")):
            raise ValueError("Two distinct human review attestations required; AI proposals are not adjudication")
        for reviewer in reviewers:
            text(reviewer.get("alias"), "reviewer alias")
            text(reviewer.get("reference"), "review evidence")
        group = text(row.get("capture_group"), "reviewed household/capture group")
        text(row.get("capture_reference"), "capture provenance")
        split = row.get("split")
        if pool.get("exposed_development") is True and split == "sealed_holdout":
            raise ValueError("Exposed development photos cannot become a fresh sealed holdout")
        if split not in {"train", "validation", "sealed_holdout"} or group.startswith("visual-proxy-"):
            raise ValueError("Explicit reviewed split and capture identity required")
        if group in groups and groups[group] != split:
            raise ValueError("Capture identity leaks across splits")
        groups[group] = split
        proxy = samples[sid]["similarity_group"]
        if proxy in proxies and proxies[proxy] != split:
            raise ValueError("Similar images leak across splits")
        proxies[proxy] = split
        text(row.get("prior_overlap_review"), "perceptual/prior-exposure review")
        if row.get("components_complete") is not True or row.get("scene_kind") not in {"single_food", "multi_food", "non_food", "ambiguous"}:
            raise ValueError("Record complete visible component evidence and scene kind")
        components = row.get("components")
        if not isinstance(components, list) or len(components) > 50:
            raise ValueError("Invalid component list")
        if not components and row["scene_kind"] not in {"non_food", "ambiguous"}:
            raise ValueError("Food scenes need component boxes")
        if components and row["scene_kind"] == "non_food":
            raise ValueError("Non-food scenes cannot contain food components")
        if row["scene_kind"] == "multi_food" and len(components) < 2:
            raise ValueError("Multi-food scenes require at least two components")
        boxes = set()
        for component in components:
            label, kind = component.get("label"), component.get("unknown_kind")
            if label not in pool["taxonomy"] + ["unknown"] or (label == "unknown" and kind not in UNKNOWN_KINDS) or (label != "unknown" and kind is not None):
                raise ValueError("Invalid component identity/unknown group")
            box = component.get("bbox_xywh")
            if not isinstance(box, list) or len(box) != 4:
                raise ValueError("Provide normalized component boxes")
            x, y, w, h = [number(v, "box coordinate") for v in box]
            if w <= 0 or h <= 0 or x + w > 1.000001 or y + h > 1.000001:
                raise ValueError("Component box is outside the image")
            if (x, y, w, h) in boxes:
                raise ValueError("Duplicate component box would double-count a region")
            boxes.add((x, y, w, h))
            count = component.get("visible_count")
            if count is not None and (type(count) is not int or not 1 <= count <= 50):
                raise ValueError("Visible count must be measured/reviewed or null")
            counts[(split, label if label != "unknown" else kind)] += 1
    return {"status": "annotation_contract_valid", "reviewed_records": len(seen),
            "pending_records": len(samples) - len(seen), "training_ready": False,
            "production_qualified": False, "counts": {f"{s}:{c}": n for (s, c), n in counts.items()},
            "limitations": "Attestations checked structurally only; release coverage, duplicate regions and actual review/rights still need independent verification."}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--archive", required=True)
    parser.add_argument("--prior-manifest", required=True)
    parser.add_argument("--output", required=True)
    parser.add_argument("--research-only", action="store_true")
    parser.add_argument("--acknowledge-source-terms", action="store_true")
    args = parser.parse_args()
    report = prepare(args.archive, args.prior_manifest, args.output,
                     research_only=args.research_only, acknowledge_terms=args.acknowledge_source_terms)
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
