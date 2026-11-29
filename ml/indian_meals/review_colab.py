"""Colab callback adapter; no GPU, network download or model inference."""
import base64
import io
import json
import uuid

from review_data import ReviewSession


def handle_request(session, request):
    """Shared endpoint for the real Colab UI and isolated interaction tests."""
    if not isinstance(request, dict) or request.get("op") not in {"view", "reload", "save", "export"}:
        raise ValueError("Unknown review request")
    if request["op"] == "export":
        return {"export": session.export()}
    if request["op"] == "reload":
        session.reload()
    filters = request.get("filters", {})
    split, label = filters.get("split", "train"), filters.get("label") or None
    pending, acknowledge = filters.get("pending", True) is True, filters.get("acknowledge_test", False) is True
    index = request.get("index", 0)
    if not isinstance(index, int) or isinstance(index, bool):
        raise ValueError("Invalid image index")
    saved = False
    if request["op"] == "save":
        sid = request.get("sample_id")
        if sid not in session.queue(split, label, pending, acknowledge):
            raise ValueError("This image is no longer in your queue; reload before saving")
        session.record(sid, request.get("action"), request.get("proposed_label"),
                       request.get("notes", ""), request.get("unknown_kind"), acknowledge)
        saved = True
        if not pending:
            index += 1
    ids = session.queue(split, label, pending, acknowledge)
    result = {"summary": session.summary(), "remaining": len(ids), "saved": saved,
              "labels": session.labels, "source_labels": session.manifest["classes"],
              "index": max(0, min(index, len(ids)-1))}
    if not ids:
        result["image"] = None
        return result
    sid = ids[result["index"]]
    sample = session.samples[sid]
    try:
        from PIL import Image, ImageOps
        with Image.open(io.BytesIO(session.image_bytes(sid))) as original:
            if original.width * original.height > 16_000_000:
                raise ValueError("Image exceeds review pixel limit")
            image = ImageOps.exif_transpose(original).convert("RGB")
            image.thumbnail((800, 600))
            output = io.BytesIO()
            image.save(output, format="JPEG", quality=85)
        result["image"] = {"id": sid, "label": sample["label"], "split": sample["split"],
                           "image_sha256": sample["sha256"], "group_id": sample["group_id"],
                           "data": base64.b64encode(output.getvalue()).decode(),
                           "previous": session.latest.get((session.reviewer, sid))}
    except (OSError, ValueError) as error:
        # A saved decision remains saved even if the next source image is invalid.
        result["image"] = None
        result["error"] = f"Source image could not be loaded: {error}"
    return result


def open_review(session, template):
    from google.colab import output
    from IPython.display import HTML, JSON, display
    callback = "satat.review_" + uuid.uuid4().hex

    def dispatch(request):
        try:
            return JSON(handle_request(session, request))
        except (ValueError, OSError, KeyError, RuntimeError) as error:
            return JSON({"error": str(error), "saved": False})

    output.register_callback(callback, dispatch)
    markup = template.replace("__ROOT_ID__", callback.replace(".", "_"))
    markup = markup.replace("__CALLBACK__", callback)
    display(HTML(markup))
    return callback
