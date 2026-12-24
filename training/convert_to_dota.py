#!/usr/bin/env python3
"""Converts the Sivu YOLO-OBB dataset into the DOTA text layout MMRotate reads.

MMRotate's ``DOTADataset`` expects one ``<stem>.txt`` per image with lines::

    x1 y1 x2 y2 x3 y3 x4 y4 class_name difficult

while the Sivu generator stores normalised YOLO-OBB labels
(``class x1 y1 x2 y2 x3 y3 x4 y4`` with coordinates in 0..1) under
``images/<split>/`` and ``labels/<split>/``. This script copies (or links) the
images and writes absolute-pixel DOTA annotations:

    training/data/sivu-dota/
      train/{images,annfiles}/
      val/{images,annfiles}/

Usage:
    python training/convert_to_dota.py
"""

from __future__ import annotations

import argparse
import os
import shutil
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
CLASS_NAMES = {0: 'book'}
IMAGE_EXTS = ('.jpg', '.jpeg', '.png')


def convert_split(src: Path, split: str, dst: Path, mode: str) -> int:
    img_dir = dst / 'images'
    ann_dir = dst / 'annfiles'
    if dst.exists():
        shutil.rmtree(dst)
    img_dir.mkdir(parents=True)
    ann_dir.mkdir(parents=True)

    count = 0
    for label in sorted((src / 'labels' / split).glob('*.txt')):
        stem = label.stem
        src_img = next(
            (src / 'images' / split / f'{stem}{ext}' for ext in IMAGE_EXTS
             if (src / 'images' / split / f'{stem}{ext}').exists()),
            None,
        )
        if src_img is None:
            raise FileNotFoundError(f'image for {label} not found')
        dst_img = img_dir / f'{stem}.jpg'
        if mode == 'symlink':
            os.symlink(src_img.resolve(), dst_img)
        elif mode == 'copy':
            shutil.copy2(src_img, dst_img)
        else:
            os.link(src_img, dst_img)

        with Image.open(src_img) as im:
            width, height = im.size
        lines: list[str] = []
        for raw in label.read_text().splitlines():
            parts = raw.split()
            if not parts:
                continue
            cls_id = int(float(parts[0]))
            coords = [float(v) for v in parts[1:9]]
            if len(coords) != 8:
                raise ValueError(f'bad label in {label}: {raw}')
            abs_coords = [
                value * (width if i % 2 == 0 else height)
                for i, value in enumerate(coords)
            ]
            lines.append(
                ' '.join(f'{v:.2f}' for v in abs_coords)
                + f' {CLASS_NAMES[cls_id]} 0'
            )
        (ann_dir / f'{stem}.txt').write_text(
            '\n'.join(lines) + ('\n' if lines else '')
        )
        count += 1
    return count


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument('--src', type=Path, default=ROOT / 'training/data/sivu')
    parser.add_argument('--out', type=Path, default=ROOT / 'training/data/sivu-dota')
    parser.add_argument(
        '--mode',
        choices=['symlink', 'hardlink', 'copy'],
        default='symlink',
        help='how to place images in the converted tree (default: symlink)',
    )
    args = parser.parse_args()

    for split in ('train', 'val'):
        n = convert_split(args.src, split, args.out / split, args.mode)
        print(f'{split}: {n} images')


if __name__ == '__main__':
    main()
