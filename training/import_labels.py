#!/usr/bin/env python3
"""Converts labels exported by training/label.html into the real dataset.

    python training/import_labels.py --images ~/photos/books --json labels.json

Writes images and YOLO OBB labels into training/real/images and
training/real/labels, which make_dataset.py then mixes into train/val.
"""

from __future__ import annotations

import argparse
import json
import shutil
from pathlib import Path

import cv2
import numpy as np


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--images", type=Path, required=True)
    parser.add_argument("--json", type=Path, required=True)
    parser.add_argument("--out", type=Path, default=Path(__file__).resolve().parent / "real")
    args = parser.parse_args()

    data = json.loads(args.json.read_text())
    items = data.get("items", data) if isinstance(data, dict) else data
    src_img = args.out / "images"
    src_lbl = args.out / "labels"
    src_img.mkdir(parents=True, exist_ok=True)
    src_lbl.mkdir(parents=True, exist_ok=True)
    known = {p.name: p for p in args.images.rglob("*") if p.is_file()}
    imported = 0
    for item in items:
        name = item["name"]
        points = item.get("points") or []
        if len(points) < 4:
            continue
        src = known.get(Path(name).name)
        if src is None:
            print(f"skip {name}: not found in {args.images}")
            continue
        img = cv2.imread(str(src))
        if img is None:
            print(f"skip {name}: unreadable")
            continue
        h, w = img.shape[:2]
        pts = np.array(points, dtype=np.float32)
        # The labeler stores normalized clockwise corners; map to pixels and
        # turn the (possibly perspective) quad into an oriented box.
        if pts.max() <= 1.5:
            pts = np.stack([pts[:, 0] * w, pts[:, 1] * h], axis=1)
        rect = cv2.minAreaRect(pts.astype(np.float32))
        box = cv2.boxPoints(rect)
        center = box.mean(axis=0)
        order = np.argsort(np.arctan2(box[:, 1] - center[1], box[:, 0] - center[0]))
        box = box[order]
        coords = []
        for x, y in box:
            coords.append(f"{min(1.0, max(0.0, x / w)):.5f} {min(1.0, max(0.0, y / h)):.5f}")
        dest_img = src_img / f"{src.stem}{src.suffix.lower()}"
        shutil.copy2(src, dest_img)
        (src_lbl / f"{src.stem}.txt").write_text("0 " + " ".join(coords) + "\n")
        imported += 1
    print(f"Imported {imported} annotated photos into {args.out}")


if __name__ == "__main__":
    main()
