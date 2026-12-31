#!/usr/bin/env python3
"""Builds paired clean/degraded covers for the restoration model.

Clean targets come from ``training/covers/`` (Open Library, local only) and
``public/demo/covers/``. Each pair keeps the clean 384x576 cover and a
synthetic "photo" of it with the defects we see in scans: uneven light and
shadows, white specular blobs (the faded circle), faded-print colour casts,
defocus/smear, noise and JPEG compression. Pairs are saved as JPEG under
``training/restore_data/{clean,degraded}/``.

Usage:
    python training/restore_dataset.py --count 6200 --val 400
"""

from __future__ import annotations

import argparse
import json
import math
import random
from concurrent.futures import ThreadPoolExecutor
from io import BytesIO
from pathlib import Path

import numpy as np
import torch
import torch.nn.functional as F
import torchvision.transforms.functional as TF
from PIL import Image, ImageOps

ROOT = Path(__file__).resolve().parent.parent
COVERS = ROOT / "training/covers"
DEMO = ROOT / "public/demo/covers"
OUT = ROOT / "training/restore_data"
W, H = 384, 576


def load_candidates() -> list[Path]:
    paths: list[Path] = []
    indexed: set[str] = set()
    index = COVERS / "attribution.json"
    if index.exists():
        ids = [int(k) for k in json.loads(index.read_text())]
        for cid in ids:
            path = COVERS / f"{cid}.jpg"
            if path.exists():
                paths.append(path)
                indexed.add(f"{cid}.jpg")
    # Extra covers downloaded in the same pass beyond the indexed limit.
    for path in sorted(COVERS.glob("*.jpg")):
        if path.name not in indexed:
            paths.append(path)
    paths.extend(sorted(DEMO.glob("*.webp")))
    return paths


def load_cover(path: Path) -> Image.Image | None:
    try:
        with Image.open(path) as im:
            im = ImageOps.exif_transpose(im).convert("RGB")
            return im.resize((W, H), Image.LANCZOS)
    except Exception:
        return None


def to_tensor(im: Image.Image) -> torch.Tensor:
    arr = np.asarray(im, dtype=np.float32) / 255.0
    return torch.from_numpy(arr).permute(2, 0, 1)


def to_image(t: torch.Tensor) -> Image.Image:
    arr = (t.clamp(0, 1).permute(1, 2, 0).cpu().numpy() * 255.0 + 0.5).astype(np.uint8)
    return Image.fromarray(arr)


def save_jpeg(img: Image.Image, path: Path, quality: int) -> None:
    img.save(path, "JPEG", quality=quality, subsampling=1, optimize=False)


def degrade(batch: torch.Tensor, gen: torch.Generator, device: str) -> torch.Tensor:
    """Applies randomized camera/photo degradations to a [B,3,H,W] batch in [0,1]."""
    B, _, h, w = batch.shape
    dev = batch.device
    rnd = lambda *shape: torch.rand((*shape,), generator=gen, device=dev)

    def maybe(p: float, shape: tuple[int, ...]) -> torch.Tensor:
        return (rnd(*shape) < p).float()

    x = batch.clone()
    yy, xx = torch.meshgrid(
        torch.linspace(-1, 1, h, device=dev),
        torch.linspace(-1, 1, w, device=dev),
        indexing="ij",
    )
    xx = xx.unsqueeze(0).unsqueeze(0)
    yy = yy.unsqueeze(0).unsqueeze(0)

    # --- illumination: low-frequency field + linear gradient + occasional shadow
    grid = (rnd(B, 1, 3, 4) * 2 - 1) * 0.16
    field = F.interpolate(grid, size=(h, w), mode="bicubic", align_corners=False) + 1.0
    gx = (rnd(B, 1, 1, 1) * 2 - 1) * 0.28
    gy = (rnd(B, 1, 1, 1) * 2 - 1) * 0.22
    field = field + gx * xx + gy * yy
    # radial vignette sometimes
    vig = 1.0 - 0.18 * (xx * xx + yy * yy) * (rnd(B, 1, 1, 1) < 0.4).float()
    field = field * vig
    # soft shadow blob
    shadow_mask = (rnd(B, 1, 1, 1) < 0.45).float()
    scx = (rnd(B, 1, 1, 1) * 2 - 1) * 0.8
    scy = (rnd(B, 1, 1, 1) * 2 - 1) * 0.8
    srx = 0.35 + rnd(B, 1, 1, 1) * 0.35
    sry = 0.35 + rnd(B, 1, 1, 1) * 0.35
    sd = ((xx - scx) / srx) ** 2 + ((yy - scy) / sry) ** 2
    shadow = torch.exp(-sd * 2.2) * (0.12 + rnd(B, 1, 1, 1) * 0.24)
    field = field * (1.0 - shadow * shadow_mask)
    field = field.clamp(0.5, 1.4)
    x = x * field

    # --- faded print: saturation loss, gamma/contrast shifts, colour cast
    sat = 1.0 - rnd(B, 1, 1, 1) * 0.35 * maybe(0.55, (B, 1, 1, 1))
    luma = (x[:, 0:1] * 0.299 + x[:, 1:2] * 0.587 + x[:, 2:3] * 0.114)
    x = luma + (x - luma) * sat
    gamma = 1.0 + (rnd(B, 1, 1, 1) * 2 - 1) * 0.16 * maybe(0.45, (B, 1, 1, 1))
    x = x.clamp(0, 1) ** gamma
    contrast = 1.0 + (rnd(B, 1, 1, 1) * 2 - 1) * 0.12 * maybe(0.45, (B, 1, 1, 1))
    x = (x - 0.5) * contrast + 0.5
    cast = 1.0 + (rnd(B, 3, 1, 1) * 2 - 1) * 0.10 * maybe(0.5, (B, 1, 1, 1))
    lift = rnd(B, 3, 1, 1) * 0.05 * maybe(0.35, (B, 1, 1, 1))
    x = x * cast + lift

    # --- specular glare blobs: soft white circles / ellipses (the faded circle)
    glare = torch.zeros_like(x)
    count = (rnd(B, 1, 1, 1) * 2.99).int().float()  # 0, 1 or 2
    count = count + ((rnd(B, 1, 1, 1) < 0.18).float())  # occasional 3rd
    for _ in range(3):
        active = (count > 0).float()
        count = count - 1
        cx = (rnd(B, 1, 1, 1) * 2 - 1) * 0.72
        cy = (rnd(B, 1, 1, 1) * 2 - 1) * 0.72
        rx = 0.10 + rnd(B, 1, 1, 1) * 0.26
        ry = rx * (0.75 + rnd(B, 1, 1, 1) * 0.6)
        d = torch.sqrt(((xx - cx) / rx) ** 2 + ((yy - cy) / ry) ** 2)
        # soft-edged disc with a faint outer halo
        disc = torch.clamp((1.0 - d) / 0.22, 0.0, 1.0)
        disc = disc * disc * (3.0 - 2.0 * disc)
        halo = torch.exp(-(d * d) * 1.6) * 0.35
        mask = (disc + halo).clamp(0.0, 1.0) * active
        strength = 0.25 + rnd(B, 1, 1, 1) * 0.7
        tint = 0.94 + rnd(B, 3, 1, 1) * 0.06
        glare = glare + mask * strength * tint * (1.0 - glare * 0.25)
    # broad veiling haze, sometimes
    haze = (rnd(B, 1, 1, 1) * 0.14 * maybe(0.4, (B, 1, 1, 1)))
    x = x + glare + haze

    # --- optical blur / smear
    sigma = 0.3 + rnd(B, 1, 1, 1) * 1.0
    blur_on = maybe(0.55, (B, 1, 1, 1))
    blurred = torch.empty_like(x)
    for i in range(B):
        s = float(sigma[i].view(-1)[0])
        blurred[i] = TF.gaussian_blur(x[i], kernel_size=[5, 5], sigma=float(s))
    x = x * (1 - blur_on) + blurred * blur_on

    # directional smear (camera shake)
    smear_on = maybe(0.22, (B, 1, 1, 1))
    k = 3
    horiz = F.avg_pool2d(F.pad(x, (1, 1, 0, 0), mode="replicate"), (1, k), stride=1)
    vert = F.avg_pool2d(F.pad(x, (0, 0, 1, 1), mode="replicate"), (k, 1), stride=1)
    dir_h = (rnd(B, 1, 1, 1) < 0.5).float()
    smear = horiz * dir_h + vert * (1 - dir_h)
    x = x * (1 - smear_on) + smear * smear_on

    # --- sensor noise
    noise_on = maybe(0.65, (B, 1, 1, 1))
    sigma_n = (0.006 + rnd(B, 1, 1, 1) * 0.028) * noise_on
    x = x + torch.randn(x.shape, generator=gen, device=dev) * sigma_n

    # keep a few clean-ish samples so the model never learns to overprocess
    identity = (rnd(B, 1, 1, 1) < 0.08).float()
    return (x.clamp(0, 1) * (1 - identity) + batch * identity).clamp(0, 1)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--count", type=int, default=6200)
    parser.add_argument("--val", type=int, default=400)
    parser.add_argument("--seed", type=int, default=11)
    args = parser.parse_args()

    device = "cuda" if torch.cuda.is_available() else "cpu"
    torch.manual_seed(args.seed)
    random.seed(args.seed)
    gen = torch.Generator(device=device)
    gen.manual_seed(args.seed)

    clean_dir = OUT / "clean"
    deg_dir = OUT / "degraded"
    clean_dir.mkdir(parents=True, exist_ok=True)
    deg_dir.mkdir(parents=True, exist_ok=True)

    paths = load_candidates()
    random.shuffle(paths)
    if len(paths) > args.count:
        paths = paths[: args.count]
    print(f"{len(paths)} candidate covers -> {args.count} pairs, device={device}")

    # deterministic split: every N-th sample reserved for validation
    stride = max(1, len(paths) // max(1, args.val))
    split: dict[str, list[str]] = {"train": [], "val": []}
    done = 0
    batch_paths: list[tuple[str, Path, Image.Image]] = []
    pool = ThreadPoolExecutor(max_workers=8)
    pending = []
    batch_size = 16

    def flush() -> None:
        nonlocal batch_paths, done
        if not batch_paths:
            return
        clean_imgs = [item[2] for item in batch_paths]
        clean = torch.stack([to_tensor(im) for im in clean_imgs]).to(device)
        degraded = degrade(clean, gen, device)
        deg_imgs = [to_image(t) for t in degraded]
        for (name, _, cim), dim in zip(batch_paths, deg_imgs):
            q = random.Random(name).randint(68, 90)
            pending.append(pool.submit(save_jpeg, cim, clean_dir / f"{name}.jpg", 95))
            pending.append(pool.submit(save_jpeg, dim, deg_dir / f"{name}.jpg", q))
            split["val" if done % stride == 0 else "train"].append(name)
            done += 1
        batch_paths = []
        if len(pending) > 64:
            for fut in pending[:64]:
                fut.result()
            del pending[:64]

    for i, path in enumerate(paths):
        im = load_cover(path)
        if im is None:
            continue
        name = f"{i:05d}"
        batch_paths.append((name, path, im))
        if len(batch_paths) >= batch_size:
            flush()
            if done % 800 == 0:
                print(f"generated {done} pairs")
    flush()
    for fut in pending:
        fut.result()
    pool.shutdown(wait=True)
    (OUT / "split.json").write_text(json.dumps(split, indent=0))
    print(f"done: {done} pairs, train={len(split['train'])}, val={len(split['val'])}")


if __name__ == "__main__":
    main()
