#!/usr/bin/env python3
"""Copies reviewed seed labels into training/real/{images,labels}.

The exclude list holds seeds whose SAM mask or COCO box was visibly wrong
(open books, manuscripts, cluttered groups). make_dataset.py then splits them
between train and val automatically.

Usage:
    python training/prepare_real.py --seed training/seed \
        --source training/real_raw/candidates --out training/real
"""

from __future__ import annotations

import argparse
import json
import shutil
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--seed", type=Path, default=ROOT / "training/seed")
    parser.add_argument("--source", type=Path, default=ROOT / "training/real_raw/candidates")
    parser.add_argument("--out", type=Path, default=ROOT / "training/real")
    parser.add_argument("--exclude", type=Path, default=ROOT / "training/real_exclude.txt")
    args = parser.parse_args()

    exclude = set()
    if args.exclude.exists():
        exclude = {
            line.strip()
            for line in args.exclude.read_text().splitlines()
            if line.strip() and not line.startswith("#")
        }
    img_dir = args.out / "images"
    lbl_dir = args.out / "labels"
    if args.out.exists():
        shutil.rmtree(args.out)
    img_dir.mkdir(parents=True)
    lbl_dir.mkdir(parents=True)
    meta_all = {}
    meta_path = args.source.parent / "wikimedia.json"
    if meta_path.exists():
        meta_all = json.loads(meta_path.read_text())
    attribution = {}
    copied = 0
    skipped = 0
    for label in sorted((args.seed / "labels").glob("*.txt")):
        stem = label.stem
        if any(stem.startswith(prefix) for prefix in exclude):
            skipped += 1
            continue
        images = [
            p
            for p in args.source.glob(f"{stem}.*")
            if p.suffix.lower() in {".jpg", ".jpeg", ".png", ".webp"}
        ]
        if not images:
            skipped += 1
            continue
        src = images[0]
        shutil.copy2(src, img_dir / f"{stem}{src.suffix.lower()}")
        shutil.copy2(label, lbl_dir / f"{stem}.txt")
        if stem in meta_all:
            attribution[stem] = meta_all[stem]
        copied += 1
    (args.out / "attribution.json").write_text(
        json.dumps(attribution, ensure_ascii=False, indent=1)
    )
    print(f"selected {copied} real photos, skipped {skipped}")


if __name__ == "__main__":
    main()
