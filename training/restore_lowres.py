#!/usr/bin/env python3
"""Builds the low-resolution training set for the cover-restoration model.

The deployed network predicts a smooth low-frequency restoration (glare,
lighting, colour cast, fade) at 96x64; the app applies that residual to the
full-resolution classic-normalised crop so text and detail stay sharp. This
script downsamples the full pair dataset into ``training/restore_data_low`` and
applies the classic normalization pass (mirroring ``src/engine/enhance.ts``)
to the degraded side, matching what the app feeds the model.

Usage:
    python training/restore_lowres.py
"""

from __future__ import annotations

import json
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "training/restore_data"
OUT = ROOT / "training/restore_data_low"
LOW_W, LOW_H = 64, 96


def _percentile(hist: np.ndarray, count: int, percent: int) -> int:
    target = count * percent // 100
    cumulative = np.cumsum(hist)
    return int(np.searchsorted(cumulative, target, side="right"))


def _trunc_div(num: np.ndarray, den: np.ndarray | int) -> np.ndarray:
    return np.trunc(num / den).astype(np.int32)


def enhance_rgb(rgb: np.ndarray) -> np.ndarray:
    """Vectorized mirror of the classic enhanceImage pass (src/engine/enhance.ts)."""
    a = rgb.astype(np.int32)
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    y = (r * 77 + g * 150 + b * 29) // 256
    hist = np.bincount(y.ravel(), minlength=256)
    n = y.size
    lo = _percentile(hist, n, 2)
    hi = _percentile(hist, n, 98)
    mid = (lo + hi) // 2
    spread = max(1, hi - lo)
    scale = min(320, max(256, int(224 * 256 / spread)))
    yc = np.clip(mid + _trunc_div((y - mid) * scale, 256), 0, 255)

    def rescale(ch: np.ndarray) -> np.ndarray:
        safe = np.where(y > 0, y, 1)
        scaled = np.where(y > 0, _trunc_div(ch * yc, safe), yc)
        return np.clip(scaled, 0, 255)

    r2, g2, b2 = rescale(r), rescale(g), rescale(b)
    y1 = (r2 * 77 + g2 * 150 + b2 * 29) // 256

    def saturate(ch: np.ndarray) -> np.ndarray:
        return np.clip(ch + _trunc_div((ch - y1) * 10, 100), 0, 255)

    r3, g3, b3 = saturate(r2), saturate(g2), saturate(b2)
    y2 = (r3 * 77 + g3 * 150 + b3 * 29) // 256
    padded = np.pad(y2, ((0, 0), (2, 2)), mode="edge")
    horiz = (
        padded[:, 0:-4] + 4 * padded[:, 1:-3] + 6 * padded[:, 2:-2] + 4 * padded[:, 3:-1] + padded[:, 4:]
        + 8
    ) // 16
    padded = np.pad(horiz, ((2, 2), (0, 0)), mode="edge")
    blur = (
        padded[0:-4, :] + 4 * padded[1:-3, :] + 6 * padded[2:-2, :] + 4 * padded[3:-1, :] + padded[4:, :]
        + 8
    ) // 16
    detail = np.clip(_trunc_div((y2 - blur) * 30, 100), -10, 10)
    out = np.stack([r3 + detail, g3 + detail, b3 + detail], axis=-1)
    return np.clip(out, 0, 255).astype(np.uint8)


def process(name: str) -> None:
    clean = Image.open(SRC / "clean" / f"{name}.jpg").convert("RGB")
    degraded = Image.open(SRC / "degraded" / f"{name}.jpg").convert("RGB")
    deg_arr = enhance_rgb(np.asarray(degraded, dtype=np.uint8))
    deg_img = Image.fromarray(deg_arr, "RGB")
    clean.resize((LOW_W, LOW_H), Image.LANCZOS).save(
        OUT / "clean" / f"{name}.jpg", "JPEG", quality=95
    )
    deg_img.resize((LOW_W, LOW_H), Image.LANCZOS).save(
        OUT / "degraded" / f"{name}.jpg", "JPEG", quality=95
    )


def main() -> None:
    (OUT / "clean").mkdir(parents=True, exist_ok=True)
    (OUT / "degraded").mkdir(parents=True, exist_ok=True)
    split = json.loads((SRC / "split.json").read_text())
    (OUT / "split.json").write_text(json.dumps(split, indent=0))
    names = split["train"] + split["val"]
    with ThreadPoolExecutor(max_workers=8) as pool:
        for i, _ in enumerate(pool.map(process, names), 1):
            if i % 1000 == 0:
                print(f"prepared {i}/{len(names)}")
    print(f"done: {len(names)} low-res pairs in {OUT}")


if __name__ == "__main__":
    main()
