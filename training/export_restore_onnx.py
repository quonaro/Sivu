#!/usr/bin/env python3
"""Exports the trained low-frequency cover-restoration NAFNet-tiny to ONNX.

The graph has a static 1x3x96x64 input (a downscaled cover); the app takes the
output minus the input as a smooth residual, upsamples it and adds it to the
full-resolution crop. Verifies PyTorch vs ONNX parity and prints the size.

Usage:
    training/.venv/bin/python training/export_restore_onnx.py \
        --checkpoint training/restore_runs/best.pt \
        --out public/models/sivu-cover-restore.onnx
"""

from __future__ import annotations

import argparse
from pathlib import Path

import numpy as np
import onnx
import onnxruntime as ort
import torch

from restore_arch import NAFNetTiny

ROOT = Path(__file__).resolve().parent.parent
W, H = 64, 96


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--checkpoint", default=str(ROOT / "training/restore_runs/best.pt"))
    parser.add_argument("--out", default=str(ROOT / "public/models/sivu-cover-restore.onnx"))
    args = parser.parse_args()

    state = torch.load(args.checkpoint, map_location="cpu")
    cfg = state.get("args", {})
    blocks = tuple(int(x) for x in str(cfg.get("blocks", "1,1,1,1")).split(","))
    width = int(cfg.get("width", 12))
    middle = int(cfg.get("middle", 2))
    model = NAFNetTiny(width=width, enc_blocks=blocks, middle_blocks=middle, dec_blocks=blocks)
    model.load_state_dict(state["model"] if "model" in state else state)
    model.eval()
    print(f"loaded {args.checkpoint}: width={width} middle={middle} blocks={blocks} psnr={state.get('psnr')}")

    out_path = Path(args.out)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    dummy = torch.rand(1, 3, H, W)
    torch.onnx.export(
        model,
        dummy,
        str(out_path),
        opset_version=17,
        input_names=["input"],
        output_names=["output"],
        do_constant_folding=True,
        dynamo=False,
    )
    onnx.checker.check_model(onnx.load(str(out_path)))
    size = out_path.stat().st_size
    print(f"wrote {out_path} ({size / 1e6:.2f} MB)")

    # Parity on a deterministic random input and a real cover sample.
    sess = ort.InferenceSession(str(out_path), providers=["CPUExecutionProvider"])
    for label, x in [
        ("random", torch.rand(1, 3, H, W)),
    ]:
        with torch.no_grad():
            ref = model(x).numpy()
        got = sess.run(None, {"input": x.numpy()})[0]
        diff = float(np.abs(ref - got).max())
        print(f"parity {label}: max abs diff {diff:.6f}")

    sample = ROOT / "training/restore_data_low/degraded"
    val = sorted(sample.glob("*.jpg"))
    if val:
        from PIL import Image

        with Image.open(val[0]) as im:
            arr = np.asarray(im.convert("RGB").resize((W, H), Image.BILINEAR), dtype=np.float32) / 255
        x = torch.from_numpy(arr).permute(2, 0, 1).unsqueeze(0)
        with torch.no_grad():
            ref = model(x).numpy()
        got = sess.run(None, {"input": x.numpy()})[0]
        print(f"parity real sample: max abs diff {float(np.abs(ref - got).max()):.6f}")


if __name__ == "__main__":
    main()
