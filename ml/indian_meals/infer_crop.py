"""Read-only, research-only inference with an exported fine-tuned encoder.

Explicit single-food crops only. This is not a thali/portion model or app provider.
Never reuses the old frozen feature cache and never qualifies a production model.
"""
import argparse
import json
from pathlib import Path

from benchmark import digest, file_digest, number, read_json
from train import BACKBONE, BACKBONE_REF, preprocess


class ResearchCropClassifier:
    def __init__(self, run_dir, encoder_factory=None):
        import torch
        root = Path(run_dir)
        report = read_json(root / "finetune-report.json")
        config = read_json(root / "config.json")
        calibration = read_json(root / "calibration.json")
        predictions = read_json(root / "validation-predictions.json")
        model_path = root / "candidate-encoder.pt"
        sha = file_digest(model_path)
        if (report.get("production_qualified") is not False
                or config != report.get("config")
                or sha != report.get("candidate_model_sha256") or sha != calibration.get("model_sha256")
                or digest(calibration) != report.get("calibration_sha256")
                or digest(predictions) != report.get("predictions_sha256")
                or calibration.get("manifest_sha256") != config.get("manifest_sha256")
                or calibration.get("scope") != "research" or calibration.get("selection_split") != "validation"):
            raise ValueError("Candidate/report/calibration identity differs")
        artifact = torch.load(model_path, map_location="cpu", weights_only=True)
        classes = artifact.get("classes")
        encoder_config = artifact.get("pretrained_encoder_config", {})
        if (artifact.get("format") != "satat-finetuned-dinov2-tail-v1"
                or artifact.get("production_qualified") is not False
                or artifact.get("feature_cache_reuse_allowed") is not False
                or artifact.get("config") != config or digest(artifact.get("plan")) != config.get("plan_sha256")
                or encoder_config.get("backbone") != BACKBONE or encoder_config.get("backbone_ref") != BACKBONE_REF
                or encoder_config.get("preprocessing") != "fit224_bicubic_imagenet_v1"
                or not isinstance(classes, list) or not 2 <= len(classes) <= 256
                or any(not isinstance(c, str) or not c.strip() for c in classes)
                or len(set(classes)) != len(classes) or classes != report.get("class_ids")):
            raise ValueError("Unsupported encoder artifact or taxonomy")
        temperature = number(calibration.get("temperature"), "temperature", .05, 20)
        threshold = number(calibration.get("threshold"), "threshold", 0, 1)
        for state in [artifact["encoder"], artifact["head"]]:
            if not state or any(not isinstance(value, torch.Tensor) or not torch.isfinite(value).all() for value in state.values()):
                raise ValueError("Invalid candidate weights")
        # Reconstruct only the reviewed, pinned architecture. Its fine-tuned
        # weights are already in the artifact; do not download pretrained weights.
        factory = encoder_factory or (lambda: torch.hub.load(BACKBONE_REF, BACKBONE, pretrained=False, trust_repo=True))
        encoder = factory()
        encoder.load_state_dict(artifact["encoder"], strict=True)
        head = torch.nn.Linear(encoder.num_features, len(classes))
        head.load_state_dict(artifact["head"], strict=True)
        self.encoder, self.head = encoder.cpu().eval().requires_grad_(False), head.eval().requires_grad_(False)
        self.classes, self.sha = classes, sha
        self.temperature, self.threshold = temperature, threshold
        self.operating_point_passed = calibration.get("validation_operating_point_passed") is True

    def predict(self, image_paths, *, input_kind):
        import torch
        from PIL import Image
        paths = list(map(Path, image_paths))
        if input_kind != "single_food_crop" or not 1 <= len(paths) <= 32:
            raise ValueError("Provide 1–32 explicitly identified single-food crops; whole meals require a detector")
        for path in paths:
            with Image.open(path) as image:
                if image.width * image.height > 16_000_000:
                    raise ValueError("Crop exceeds the research pixel limit")
        with torch.inference_mode():
            logits = self.head(self.encoder(torch.stack([preprocess(path) for path in paths])))
            if logits.shape != (len(paths), len(self.classes)) or not torch.isfinite(logits).all():
                raise ValueError("Invalid encoder prediction")
            probabilities = (logits / self.temperature).softmax(1)
            values, indices = probabilities.topk(min(3, len(self.classes)), dim=1)
        rows = []
        for i, path in enumerate(paths):
            accepted = self.operating_point_passed and self.threshold < 1 and float(values[i, 0]) >= self.threshold
            rows.append({"image": path.name, "ranking": [{"label": self.classes[int(index)], "probability": float(value)} for value, index in zip(values[i], indices[i])],
                         "diagnostic_acceptance": bool(accepted), "requires_api_fallback": True})
        return {"model_sha256": self.sha, "scope": "research", "input_kind": input_kind,
                "production_qualified": False, "validation_operating_point_passed": self.operating_point_passed,
                "limitations": "Single-food crop rankings only; no complete-meal recognition, portions or nutrition. Diagnostic acceptance never authorises deployment.",
                "predictions": rows}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--run", type=Path, required=True)
    parser.add_argument("--input-kind", choices=["single_food_crop"], required=True)
    parser.add_argument("--images", type=Path, nargs="+", required=True)
    parser.add_argument("--output", type=Path, required=True, help="A new output file; existing evidence is never overwritten")
    args = parser.parse_args()
    if args.output.exists() or args.output.resolve() in [path.resolve() for path in args.images]:
        raise ValueError("Choose a new output file outside the input images")
    result = ResearchCropClassifier(args.run).predict(args.images, input_kind=args.input_kind)
    with args.output.open("x", encoding="utf-8") as handle:
        handle.write(json.dumps(result, indent=2, allow_nan=False) + "\n")


if __name__ == "__main__":
    main()
