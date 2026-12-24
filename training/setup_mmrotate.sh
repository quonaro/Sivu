#!/usr/bin/env bash
# Sets up the Apache-2.0 RTMDet-R/MMRotate training environment for Sivu.
#
# Creates training/.venv-mmrotate (Python 3.11, torch 2.1 cu121, mmcv 2.1.0,
# mmdet 3.2.0), clones MMRotate dev-1.x into training/third_party/mmrotate and
# installs the training-only dependencies. Nothing here is bundled in the app;
# only the exported ONNX weights (Apache-2.0) are.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
VENV="${MMROTATE_VENV:-$ROOT/training/.venv-mmrotate}"
MMROTATE_DIR="${MMROTATE_DIR:-$ROOT/training/third_party/mmrotate}"
PYTHON="${PYTHON:-python3.11}"

echo "==> venv: $VENV"
uv venv "$VENV" --python "$PYTHON"

echo "==> torch 2.1.0+cu121 / torchvision 0.16.0"
uv pip install --python "$VENV/bin/python" \
  torch==2.1.0 torchvision==0.16.0 \
  --index-url https://download.pytorch.org/whl/cu121

echo "==> numpy 1.26.4 + mmcv 2.1.0 (prebuilt cu121/torch2.1)"
uv pip install --python "$VENV/bin/python" "numpy==1.26.4" "mmcv==2.1.0" \
  --find-links https://download.openmmlab.com/mmcv/dist/cu121/torch2.1/index.html

echo "==> mmengine / mmdet / training tools"
uv pip install --python "$VENV/bin/python" \
  "mmengine==0.10.7" "mmdet==3.2.0" "setuptools==69.5.1" \
  timm terminaltables scipy matplotlib pycocotools onnx onnxsim \
  onnxruntime opencv-python-headless pillow tqdm six

if [ ! -d "$MMROTATE_DIR/.git" ]; then
  echo "==> MMRotate dev-1.x -> $MMROTATE_DIR"
  git clone --depth 1 -b dev-1.x \
    https://github.com/open-mmlab/mmrotate.git "$MMROTATE_DIR"
fi
echo "==> mmrotate (editable, no deps)"
uv pip install --python "$VENV/bin/python" --no-deps -e "$MMROTATE_DIR"

echo "Done. Next:"
echo "  $VENV/bin/python training/convert_to_dota.py"
echo "  $VENV/bin/python training/train_rtmdet_r.py"
