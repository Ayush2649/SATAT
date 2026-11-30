"""Build the self-contained Colab notebook from reviewed repository sources."""
import base64
import hashlib
import json
import zlib
from pathlib import Path

SOURCE_FILES = ["benchmark.py", "train.py", "refine_head.py", "refinement.v1.json", "finetune.py", "finetune.v1.json", "acceptance.v1.json"]


def build():
    root = Path(__file__).parent
    sources = {name: (root / name).read_text(encoding="utf-8-sig") for name in SOURCE_FILES}
    payload = base64.b64encode(zlib.compress(json.dumps(sources, sort_keys=True).encode())).decode()
    checksums = {name: hashlib.sha256(text.encode()).hexdigest() for name, text in sources.items()}
    def cell(kind, sid, text, collapsed=False):
        result = {"cell_type": kind, "id": sid, "metadata": {"id": sid}, "source": text.splitlines(keepends=True)}
        if kind == "code":
            result.update(execution_count=None, outputs=[])
            if collapsed:
                result["metadata"].update(cellView="form")
        return result
    bootstrap = f'''#@title Load the reviewed training sources
import base64, hashlib, json, sys, zlib
from pathlib import Path
PAYLOAD = {payload!r}
SOURCE_SHA256 = {checksums!r}
sources = json.loads(zlib.decompress(base64.b64decode(PAYLOAD)))
revision = hashlib.sha256(PAYLOAD.encode()).hexdigest()[:12]
workspace = Path('/content/satat-finetune-src-' + revision)
workspace.mkdir(exist_ok=True)
for name, text in sources.items():
    raw = text.encode()
    if Path(name).name != name or hashlib.sha256(raw).hexdigest() != SOURCE_SHA256[name]:
        raise ValueError('Training source identity differs')
    target = workspace / name
    if target.exists() and target.read_bytes() != raw:
        raise ValueError('Existing training source differs; preserve it and use a fresh runtime')
    if not target.exists():
        target.write_bytes(raw)
for name in ['benchmark', 'train', 'refine_head', 'finetune']:
    module = sys.modules.get(name)
    if module is not None and Path(module.__file__).resolve().parent != workspace.resolve():
        raise RuntimeError('A different training module is already loaded; restart the runtime before this version')
sys.path.insert(0, str(workspace))
print('Verified source revision:', revision)
'''
    return {"nbformat": 4, "nbformat_minor": 5,
            "metadata": {"accelerator": "GPU", "colab": {"name": "finetune_colab.ipynb", "gpuType": "T4", "provenance": []},
                         "kernelspec": {"name": "python3", "display_name": "Python 3", "language": "python"}},
            "cells": [
                cell("markdown", "intro", """# SATAT: refine the image encoder

Research only. This experiment fine-tunes the last two DINOv2 blocks and a classifier head. It **does not train portions, macros or thali detection**. Original source labels remain unadjudicated; validation results are diagnostic, not release accuracy.

Use a standard T4 GPU if available. No paid upgrade is selected by this notebook. The GPU check stops before data access when no accelerator is assigned. Run the cells in order; the Google Drive permission prompt needs your own approval.

Reads only the existing SATAT research dataset and baseline run. Saves resumable checkpoints in a new SATAT research run. Source photos, labels, splits and the previous model are preserved; no test images enter training or model selection.
"""),
                cell("code", "gpu-check", """import os
os.environ['CUBLAS_WORKSPACE_CONFIG'] = ':4096:8'
os.environ['XFORMERS_DISABLED'] = '1'
import torch, numpy, PIL
if not torch.cuda.is_available():
    raise RuntimeError('Assign a standard GPU in Runtime → Change runtime type; do not buy an upgrade for this notebook.')
print({'gpu': torch.cuda.get_device_name(), 'torch': str(torch.__version__), 'numpy': numpy.__version__, 'pillow': PIL.__version__})
"""),
                cell("code", "drive-mount", """from google.colab import drive
drive.mount('/content/drive')
"""),
                cell("code", "source-bootstrap", bootstrap, True),
                cell("markdown", "run-notes", """## Train and save

The first phase selects an epoch using a grouped fold of training images only. The second resets to the pinned pretrained encoder and fits all training images for that fixed number of epochs. The original validation set is scored afterward; test images are never copied or encoded. At most 12 selection epochs plus 12 refit epochs run.

Checkpoints save every epoch. Reconnecting and rerunning these cells resumes only when the exact source/configuration/data hashes match. Changed sources require a new run name. Missing unknown-food groups and independent Indian meal references still prevent production qualification.
"""),
                cell("code", "train-encoder", """from pathlib import Path
from finetune import run
DATA_ROOT = Path('/content/drive/MyDrive/SATAT/research/khana-10-v1')
BASELINE = Path('/content/drive/MyDrive/SATAT/research/meal-runs/khana-10-001')
OUTPUT = Path('/content/drive/MyDrive/SATAT/research/meal-runs/finetune-tail-v1-001')
report = run(DATA_ROOT / 'manifest.json', DATA_ROOT, BASELINE, OUTPUT,
             Path('/content/satat-finetune-images-v1'), resume=True)
print({'status': report['status'], 'baseline': report['baseline'], 'candidate': report['candidate'],
       'production_qualified': report['production_qualified']})
"""),
                cell("code", "export-review", """import zipfile
archive = OUTPUT / 'review-artifacts.zip'
names = ['config.json', 'selection.json', 'finetune-report.json', 'calibration.json', 'validation-predictions.json']
if not all((OUTPUT / name).is_file() for name in names):
    raise RuntimeError('Training has not produced a complete review report; no final archive is published.')
if not archive.exists():
    temporary = OUTPUT / 'review-artifacts.tmp'
    with zipfile.ZipFile(temporary, 'w', zipfile.ZIP_DEFLATED) as bundle:
        for name in names:
            bundle.write(OUTPUT / name, name)
    temporary.replace(archive)
with zipfile.ZipFile(archive) as bundle:
    if bundle.testzip() is not None or set(bundle.namelist()) != set(names) or any(bundle.read(name) != (OUTPUT / name).read_bytes() for name in names):
        raise RuntimeError('Review archive differs; preserve it for inspection.')
print('Saved small review artifacts:', str(archive))
print('Candidate encoder and resumable checkpoints remain in the same Drive folder.')
"""),
                cell("markdown", "finish", """Training artifacts are saved in Drive. Disconnect the GPU runtime after completion. A candidate that fails the research promotion rule remains a recorded experiment; it does not replace the application model. Even a better validation score does not establish accurate portions or macros.
""")
            ]}


if __name__ == "__main__":
    output = Path(__file__).with_name("finetune_colab.ipynb")
    output.write_text(json.dumps(build(), indent=1) + "\n", encoding="utf-8")
    print(output)
