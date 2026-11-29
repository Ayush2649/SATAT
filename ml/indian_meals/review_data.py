"""Research annotation ledger. Never edits a manifest, model, split or image."""
import hashlib
import json
import os
import re
from collections import Counter, defaultdict
from datetime import datetime, timezone
from pathlib import Path


def digest(value):
    return hashlib.sha256(json.dumps(value, sort_keys=True, separators=(",", ":"),
                                     allow_nan=False).encode()).hexdigest()


def read_json(path):
    def reject(value):
        raise ValueError(f"Invalid JSON number: {value}")
    return json.loads(Path(path).read_text(encoding="utf-8-sig"), parse_constant=reject)


class ReviewSession:
    """One active writer per ledger. Reopen/reload after another session writes."""
    ACTIONS = {"confirm", "correct", "ambiguous", "multiple", "unknown", "unusable"}
    UNKNOWN_KINDS = {"unsupported_indian", "international", "non_food", "ambiguous"}

    def __init__(self, manifest, data_root, ledger, reviewer, candidate_labels=None):
        if not isinstance(reviewer, str) or not re.fullmatch(r"[A-Za-z0-9_-]{1,40}", reviewer):
            raise ValueError("Use a short reviewer alias containing letters, digits, _ or -; no email address")
        self.reviewer = reviewer
        self.root = Path(data_root).resolve()
        self.manifest = read_json(manifest)
        if self.manifest.get("research_only") is not True:
            raise ValueError("This pilot reviewer requires an explicitly research-only manifest")
        self.manifest_hash = digest(self.manifest)
        classes = self.manifest.get("classes", [])
        self.labels = sorted(set(classes + list(candidate_labels or [])))
        if not classes or any(not isinstance(c, str) or not c or c == "unknown" for c in self.labels):
            raise ValueError("Provide named candidate labels; unknown is a separate decision")
        self.samples = {}
        for row in self.manifest.get("samples", []):
            sid = row.get("id")
            if not isinstance(sid, str) or not sid or sid in self.samples:
                raise ValueError("Missing or duplicate sample ID")
            if row.get("split") not in {"train", "validation", "test"} or row.get("label") not in classes + ["unknown"]:
                raise ValueError("Invalid sample split/label")
            if not re.fullmatch(r"[0-9a-f]{64}", row.get("sha256", "")) or not row.get("group_id"):
                raise ValueError("Missing sample checksum/capture group")
            self.samples[sid] = row
        if not self.samples:
            raise ValueError("Empty manifest")
        self.ledger = Path(ledger).resolve()
        if self.ledger.is_relative_to(self.root) or self.ledger.suffix != ".jsonl":
            raise ValueError("Save the .jsonl ledger outside the original dataset directory")
        self.header = {"schema": "satat-research-review-v1", "manifest_sha256": self.manifest_hash,
                       "annotation_guidelines": "satat-crop-review-v1",
                       "candidate_labels": self.labels, "research_only": True,
                       "dataset_id": self.manifest.get("dataset_id")}
        self.ledger.parent.mkdir(parents=True, exist_ok=True)
        try:
            with self.ledger.open("x", encoding="utf-8", newline="\n") as stream:
                stream.write(json.dumps(self.header, sort_keys=True) + "\n")
        except FileExistsError:
            pass
        self.reload()

    def _validate_decision(self, row):
        sample = self.samples.get(row.get("sample_id"))
        if not sample:
            raise ValueError("Decision refers to an unknown sample")
        for key, source in (("image_sha256", "sha256"), ("original_label", "label"),
                            ("original_split", "split"), ("group_id", "group_id")):
            if row.get(key) != sample[source]:
                raise ValueError("Decision evidence differs from the bound manifest")
        action = row.get("action")
        if action not in self.ACTIONS:
            raise ValueError("Unknown review action")
        notes = row.get("notes")
        if not isinstance(notes, str) or len(notes) > 1000 or (action != "confirm" and not notes.strip()):
            raise ValueError("Add a short reason (up to 1000 characters) for this decision")
        label, kind = row.get("proposed_label"), row.get("unknown_kind")
        if action == "confirm":
            if label != sample["label"] or kind is not None:
                raise ValueError("Confirm must preserve the original label")
        elif action == "correct":
            if label not in self.labels or label == sample["label"] or kind is not None:
                raise ValueError("Choose a different candidate label for a correction")
        elif label is not None:
            raise ValueError("Ambiguous/multiple/unknown/unusable decisions cannot guess a replacement label")
        if action == "unknown" and kind not in self.UNKNOWN_KINDS:
            raise ValueError("Choose the unknown-food group")
        if action != "unknown" and kind is not None:
            raise ValueError("Unknown-food group applies only to Mark unknown")
        if sample["split"] == "test" and row.get("diagnostic_test_only") is not True:
            raise ValueError("Existing test images are diagnostic only, not a new release holdout")

    def reload(self):
        raw = self.ledger.read_bytes()
        if len(raw) > 30_000_000 or not raw.endswith(b"\n"):
            raise ValueError("Ledger is too large or has an incomplete write; preserve it and inspect before continuing")
        lines = raw.decode("utf-8").splitlines()
        if not lines or json.loads(lines[0]) != self.header:
            raise ValueError("Ledger is bound to another manifest or candidate-label version; use a new ledger path")
        self.events, self.latest = [], {}
        previous = digest(self.header)
        for line in lines[1:]:
            event = json.loads(line)
            body = {k: v for k, v in event.items() if k != "event_sha256"}
            if event.get("previous_sha256") != previous or digest(body) != event.get("event_sha256"):
                raise ValueError("Ledger history integrity check failed; do not overwrite it")
            if not re.fullmatch(r"[A-Za-z0-9_-]{1,40}", event.get("reviewer", "")):
                raise ValueError("Invalid reviewer alias in ledger")
            self._validate_decision(event)
            self.events.append(event)
            self.latest[(event["reviewer"], event["sample_id"])] = event
            previous = event["event_sha256"]
        self.raw_hash = hashlib.sha256(raw).hexdigest()
        self.last_hash = previous

    def image_bytes(self, sample_id):
        row = self.samples[sample_id]
        relative = row.get("image", "")
        path = Path(relative)
        if path.is_absolute() or ".." in path.parts or "\\" in relative or ":" in relative:
            raise ValueError("Unsafe relative image path")
        image = (self.root / path).resolve()
        if not image.is_relative_to(self.root) or not image.is_file() or image.stat().st_size > 12*1024*1024:
            raise ValueError("Missing/unsafe/oversized image")
        raw = image.read_bytes()
        if hashlib.sha256(raw).hexdigest() != row["sha256"]:
            raise ValueError("Image checksum changed; preserve the baseline and investigate")
        return raw

    def queue(self, split="train", label=None, pending=True, acknowledge_test=False):
        if split not in {"train", "validation", "test"}:
            raise ValueError("Choose train, validation or test")
        if split == "test" and not acknowledge_test:
            raise ValueError("Tick the diagnostic-test acknowledgement before viewing existing test images")
        if label is not None and label not in self.manifest["classes"] + ["unknown"]:
            raise ValueError("Unknown source-label filter")
        ids = [sid for sid, row in self.samples.items() if row["split"] == split
               and (label is None or row["label"] == label)
               and (not pending or (self.reviewer, sid) not in self.latest)]
        return sorted(ids, key=lambda sid: digest([self.manifest_hash, "review-order-v1", sid]))

    def record(self, sample_id, action, proposed_label=None, notes="", unknown_kind=None, acknowledge_test=False):
        if sample_id not in self.samples or not isinstance(notes, str):
            raise ValueError("Unknown sample or invalid notes")
        sample = self.samples[sample_id]
        if sample["split"] == "test" and not acknowledge_test:
            raise ValueError("Existing test review requires diagnostic acknowledgement")
        event = {"sample_id": sample_id, "image_sha256": sample["sha256"],
                 "original_label": sample["label"], "original_split": sample["split"],
                 "group_id": sample["group_id"], "action": action,
                 "proposed_label": sample["label"] if action == "confirm" else proposed_label,
                 "unknown_kind": unknown_kind, "notes": notes.strip(), "reviewer": self.reviewer,
                 "recorded_at": datetime.now(timezone.utc).isoformat(),
                 "diagnostic_test_only": sample["split"] == "test", "previous_sha256": self.last_hash}
        self._validate_decision(event)
        self.image_bytes(sample_id)  # Never annotate a changed source image.
        event["event_sha256"] = digest(event)
        lock = self.ledger.with_suffix(".lock")
        try:
            descriptor = os.open(lock, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
        except FileExistsError as error:
            raise RuntimeError("Ledger is in use. Keep one active review notebook; inspect a stale lock after disconnect") from error
        try:
            os.close(descriptor)
            if hashlib.sha256(self.ledger.read_bytes()).hexdigest() != self.raw_hash:
                raise RuntimeError("Another session changed the ledger. Reload the review tool before saving")
            with self.ledger.open("ab") as stream:
                stream.write((json.dumps(event, sort_keys=True, allow_nan=False) + "\n").encode())
                stream.flush()
                os.fsync(stream.fileno())
        finally:
            lock.unlink()
        self.reload()
        return event

    def summary(self):
        mine = [e for (who, _), e in self.latest.items() if who == self.reviewer]
        disagreements = defaultdict(set)
        for event in self.latest.values():
            disagreements[event["sample_id"]].add((event["action"], event["proposed_label"], event["unknown_kind"]))
        return {"reviewer": self.reviewer, "total_images": len(self.samples), "reviewed_by_you": len(mine),
                "your_actions": dict(Counter(e["action"] for e in mine)),
                "your_splits": dict(Counter(e["original_split"] for e in mine)),
                "reviewer_disagreements": sum(len(values) > 1 for values in disagreements.values()),
                "events": len(self.events), "research_only": True, "production_qualified": False,
                "independent_benchmark": False, "training_manifest_generated": False}

    def export(self):
        self.reload()
        return {"header": self.header, "summary": self.summary(), "history": self.events,
                "latest_decisions": list(self.latest.values()),
                "notice": "Review notes only. Corrections require adjudication; original data/splits/models are unchanged."}
