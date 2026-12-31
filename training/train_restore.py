#!/usr/bin/env python3
"""Trains the tiny NAFNet low-frequency cover-restoration model.

The model sees a 64x96 downscale of the classic-normalised cover and predicts
the restored low-resolution cover. The app subtracts the input from the
prediction (a smooth residual), upsamples it and adds it to the full-resolution
crop, so glare/fade/colour/lighting are fixed while text stays sharp. Training
on 64x96 pairs is small enough to converge on CPU as well as CUDA.

Usage:
    training/.venv/bin/python training/train_restore.py --steps 30000 --batch 32
"""

from __future__ import annotations

import argparse
import json
import math
import os
import random
import time
from pathlib import Path

import torch
import torch.nn.functional as F
from PIL import Image
from torch.utils.data import DataLoader, Dataset

from restore_arch import NAFNetTiny, count_params

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "training/restore_data_low"
OUT = ROOT / "training/restore_runs"
LOW_W, LOW_H = 64, 96


def load_rgb(path: Path) -> torch.Tensor:
    with Image.open(path) as im:
        arr = torch.frombuffer(bytearray(im.convert("RGB").tobytes()), dtype=torch.uint8)
    return arr.float().div(255).view(LOW_H, LOW_W, 3).permute(2, 0, 1)


class PairDataset(Dataset):
    def __init__(self, names: list[str], train: bool) -> None:
        self.names = names
        self.train = train

    def __len__(self) -> int:
        return len(self.names)

    def __getitem__(self, idx: int) -> tuple[torch.Tensor, torch.Tensor]:
        name = self.names[idx]
        clean = load_rgb(DATA / "clean" / f"{name}.jpg")
        degraded = load_rgb(DATA / "degraded" / f"{name}.jpg")
        if self.train and random.random() < 0.5:
            clean = torch.flip(clean, dims=[2])
            degraded = torch.flip(degraded, dims=[2])
        return degraded, clean


def ssim_loss(pred: torch.Tensor, target: torch.Tensor) -> torch.Tensor:
    c1, c2 = 0.01**2, 0.03**2
    channels = pred.shape[1]
    kernel = torch.ones(channels, 1, 11, 11, device=pred.device) / 121.0
    mu1 = F.conv2d(pred, kernel, padding=5, groups=channels)
    mu2 = F.conv2d(target, kernel, padding=5, groups=channels)
    s1 = F.conv2d(pred * pred, kernel, padding=5, groups=channels) - mu1 * mu1
    s2 = F.conv2d(target * target, kernel, padding=5, groups=channels) - mu2 * mu2
    s12 = F.conv2d(pred * target, kernel, padding=5, groups=channels) - mu1 * mu2
    num = (2 * mu1 * mu2 + c1) * (2 * s12 + c2)
    den = (mu1 * mu1 + mu2 * mu2 + c1) * (s1 + s2 + c2)
    return 1.0 - (num / den).mean()


@torch.no_grad()
def evaluate(model: torch.nn.Module, loader, device: str) -> tuple[float, float]:
    model.eval()
    total, count, ssim_sum = 0.0, 0, 0.0
    for degraded, clean in loader:
        degraded = degraded.to(device)
        clean = clean.to(device)
        out = model(degraded).clamp(0, 1)
        mse = F.mse_loss(out, clean).item()
        total += 10.0 * math.log10(1.0 / max(mse, 1e-10)) * degraded.shape[0]
        ssim_sum += (1.0 - ssim_loss(out, clean).item()) * degraded.shape[0]
        count += degraded.shape[0]
    model.train()
    return total / max(1, count), ssim_sum / max(1, count)


@torch.no_grad()
def save_samples(model: torch.nn.Module, names: list[str], step: int, device: str) -> None:
    model.eval()
    rows = []
    for name in names[:4]:
        clean = load_rgb(DATA / "clean" / f"{name}.jpg")
        degraded = load_rgb(DATA / "degraded" / f"{name}.jpg")
        out = model(degraded.unsqueeze(0).to(device)).squeeze(0).cpu().clamp(0, 1)
        rows.append(torch.cat([clean, degraded, out], dim=2))
    strip = torch.cat(rows, dim=1).permute(1, 2, 0).numpy()
    img = (strip * 255.0 + 0.5).astype("uint8")
    image = Image.fromarray(img).resize((LOW_W * 12, LOW_H * 4), Image.NEAREST)
    image.save(OUT / "samples" / f"step_{step:05d}.png")
    model.train()


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--steps", type=int, default=12000)
    parser.add_argument("--batch", type=int, default=8)
    parser.add_argument("--lr", type=float, default=1e-3)
    parser.add_argument("--width", type=int, default=12)
    parser.add_argument("--middle", type=int, default=2)
    parser.add_argument("--blocks", type=str, default="1,1,1,1")
    parser.add_argument("--val-every", type=int, default=1000)
    parser.add_argument("--val-count", type=int, default=32)
    parser.add_argument("--log-every", type=int, default=200)
    parser.add_argument("--seed", type=int, default=5)
    parser.add_argument("--resume", type=str, default="")
    args = parser.parse_args()

    device = "cuda" if torch.cuda.is_available() else "cpu"
    if device == "cpu":
        torch.set_num_threads(min(6, os.cpu_count() or 4))
    torch.manual_seed(args.seed)
    random.seed(args.seed)
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / "samples").mkdir(exist_ok=True)

    split = json.loads((DATA / "split.json").read_text())
    train_names = split["train"]
    val_names = split["val"][: args.val_count]
    blocks = tuple(int(x) for x in args.blocks.split(","))
    model = NAFNetTiny(
        width=args.width, enc_blocks=blocks, middle_blocks=args.middle, dec_blocks=blocks
    )
    print(
        f"device={device} params={count_params(model) / 1e6:.2f}M "
        f"train={len(train_names)} val={len(val_names)}",
        flush=True,
    )
    if args.resume:
        state = torch.load(args.resume, map_location="cpu", weights_only=False)
        model.load_state_dict(state["model"] if "model" in state else state)
    model.to(device)

    train_loader = DataLoader(
        PairDataset(train_names, True),
        batch_size=args.batch,
        shuffle=True,
        num_workers=2,
        persistent_workers=True,
    )
    val_loader = DataLoader(
        PairDataset(val_names, False), batch_size=args.batch, shuffle=False, num_workers=0
    )

    optimizer = torch.optim.AdamW(model.parameters(), lr=args.lr, weight_decay=0.0)
    warmup = max(1, min(200, args.steps // 20))
    min_ratio = 0.01
    scheduler = torch.optim.lr_scheduler.LambdaLR(
        optimizer,
        lambda s: (s + 1) / warmup
        if s < warmup
        else min_ratio
        + (1 - min_ratio)
        * 0.5
        * (1 + math.cos(math.pi * (s - warmup) / max(1, args.steps - warmup))),
    )

    model.train()
    data_iter = iter(train_loader)
    best = -1.0
    start = time.time()
    use_amp = device == "cuda"
    for step in range(1, args.steps + 1):
        try:
            degraded, clean = next(data_iter)
        except StopIteration:
            data_iter = iter(train_loader)
            degraded, clean = next(data_iter)
        degraded = degraded.to(device)
        clean = clean.to(device)
        if use_amp:
            with torch.autocast(device_type="cuda", dtype=torch.bfloat16):
                out = model(degraded)
                loss = F.l1_loss(out, clean) + 0.2 * ssim_loss(out.float(), clean)
        else:
            out = model(degraded)
            loss = F.l1_loss(out, clean) + 0.2 * ssim_loss(out, clean)
        optimizer.zero_grad(set_to_none=True)
        loss.backward()
        torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0)
        optimizer.step()
        scheduler.step()

        if step % args.log_every == 0:
            print(
                f"step {step} loss {loss.item():.4f} lr {scheduler.get_last_lr()[0]:.2e} "
                f"{time.time() - start:.0f}s",
                flush=True,
            )
        if step % args.val_every == 0 or step == args.steps:
            val_psnr, val_ssim = evaluate(model, val_loader, device)
            state = {
                "model": model.state_dict(),
                "psnr": val_psnr,
                "ssim": val_ssim,
                "step": step,
                "args": vars(args),
            }
            torch.save(state, OUT / "latest.pt")
            print(f"step {step} val PSNR {val_psnr:.2f} dB SSIM {val_ssim:.4f}", flush=True)
            if val_psnr > best:
                best = val_psnr
                torch.save(state, OUT / "best.pt")
            save_samples(model, val_names, step, device)


if __name__ == "__main__":
    main()
