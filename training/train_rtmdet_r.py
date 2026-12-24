#!/usr/bin/env python3
"""Trains Sivu's RTMDet-R-tiny book detector with MMRotate (Apache-2.0).

MMRotate is installed separately (see training/README.md) and cloned into
training/third_party/mmrotate by training/setup_mmrotate.sh. This wrapper just
launches MMRotate's own tools/train.py with the Sivu config.

Example:
    training/.venv-mmrotate/bin/python training/train_rtmdet_r.py
    training/.venv-mmrotate/bin/python training/train_rtmdet_r.py --resume auto
"""

from __future__ import annotations

import argparse
import os
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument(
        '--config',
        type=Path,
        default=ROOT / 'training/rtmdet_r_tiny_sivu.py',
    )
    parser.add_argument(
        '--work-dir',
        type=Path,
        default=ROOT / 'training/runs/rtmdet-r-tiny-sivu',
    )
    parser.add_argument(
        '--mmrotate-dir',
        type=Path,
        default=Path(
            os.environ.get('MMROTATE_DIR', ROOT / 'training/third_party/mmrotate')
        ),
    )
    parser.add_argument(
        '--resume',
        nargs='?',
        const='auto',
        default=None,
        help='"auto" continues from latest.pth if present',
    )
    args = parser.parse_args()

    train_tool = args.mmrotate_dir / 'tools/train.py'
    if not train_tool.exists():
        raise SystemExit(
            f'MMRotate not found at {args.mmrotate_dir}; '
            'run training/setup_mmrotate.sh first or pass --mmrotate-dir'
        )

    cmd = [
        sys.executable,
        str(train_tool),
        str(args.config),
        '--work-dir',
        str(args.work_dir),
    ]
    if args.resume:
        latest = args.work_dir / 'latest.pth'
        if args.resume == 'auto':
            if latest.exists():
                cmd += ['--resume', '--cfg-options', f'load_from={latest}']
        else:
            cmd += ['--resume']
    raise SystemExit(subprocess.call(cmd, cwd=str(ROOT)))


if __name__ == '__main__':
    main()
