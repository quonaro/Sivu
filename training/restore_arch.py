"""Tiny NAFNet for book-cover restoration (for ONNX export).

The block design follows NAFNet (megvii-research/NAFNet, MIT License):
LayerNorm2d, SimpleGate and the channel attention block are adapted from the
official PyTorch implementation so the deployed network has a permissive
lineage. The down/up-sampling uses plain Conv2d/nearest+Conv2d instead of
PixelUnshuffle/PixelShuffle to keep the ONNX graph friendly to
onnxruntime-web (WebGPU + WASM).
"""

from __future__ import annotations

import torch
import torch.nn as nn
import torch.nn.functional as F


class LayerNorm2d(nn.Module):
    """Channel-wise LayerNorm at every pixel (official NAFNet LayerNorm2d)."""

    def __init__(self, channels: int, eps: float = 1e-6) -> None:
        super().__init__()
        self.weight = nn.Parameter(torch.ones(1, channels, 1, 1))
        self.bias = nn.Parameter(torch.zeros(1, channels, 1, 1))
        self.eps = eps

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        mean = x.mean(dim=1, keepdim=True)
        var = (x - mean).pow(2).mean(dim=1, keepdim=True)
        return (x - mean) / torch.sqrt(var + self.eps) * self.weight + self.bias


class SimpleGate(nn.Module):
    def forward(self, x: torch.Tensor) -> torch.Tensor:
        x1, x2 = x.chunk(2, dim=1)
        return x1 * x2


class NAFBlock(nn.Module):
    """NAFNet block: depthwise spatial mixing + SimpleGate + channel attention + FFN."""

    def __init__(self, c: int, dw_expand: int = 2, ffn_expand: int = 2) -> None:
        super().__init__()
        dw_channels = c * dw_expand
        self.norm1 = LayerNorm2d(c)
        self.conv1 = nn.Conv2d(c, dw_channels, 1)
        self.conv2 = nn.Conv2d(dw_channels, dw_channels, 3, padding=1, groups=dw_channels)
        self.sg = SimpleGate()
        self.sca = nn.Sequential(
            nn.AdaptiveAvgPool2d(1),
            nn.Conv2d(dw_channels // 2, dw_channels // 2, 1),
        )
        self.conv3 = nn.Conv2d(dw_channels // 2, c, 1)
        self.beta = nn.Parameter(torch.zeros(1, c, 1, 1))

        self.norm2 = LayerNorm2d(c)
        ffn_channels = c * ffn_expand
        self.conv4 = nn.Conv2d(c, ffn_channels, 1)
        self.conv5 = nn.Conv2d(ffn_channels // 2, c, 1)
        self.gamma = nn.Parameter(torch.zeros(1, c, 1, 1))

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        y = self.norm1(x)
        y = self.conv1(y)
        y = self.conv2(y)
        y = self.sg(y)
        y = y * self.sca(y)
        y = self.conv3(y)
        y = x + y * self.beta

        z = self.norm2(y)
        z = self.conv4(z)
        z = self.sg(z)
        z = self.conv5(z)
        return y + z * self.gamma


class Downsample(nn.Module):
    def __init__(self, c: int) -> None:
        super().__init__()
        self.conv = nn.Conv2d(c, c * 2, kernel_size=2, stride=2)

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        return self.conv(x)


class Upsample(nn.Module):
    def __init__(self, c: int) -> None:
        super().__init__()
        self.conv = nn.Conv2d(c, c // 2, kernel_size=3, padding=1)

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        return self.conv(F.interpolate(x, scale_factor=2.0, mode="nearest"))


def _blocks(c: int, n: int) -> nn.Sequential:
    return nn.Sequential(*[NAFBlock(c) for _ in range(n)])


class NAFNetTiny(nn.Module):
    """Residual cover restoration network: output = input + correction.

    Input/output are RGB in [0, 1], shape [N, 3, H, W]; H and W must be
    multiples of 2**(levels).
    """

    def __init__(
        self,
        width: int = 16,
        enc_blocks: tuple[int, ...] = (1, 1, 1, 1),
        middle_blocks: int = 2,
        dec_blocks: tuple[int, ...] = (1, 1, 1, 1),
    ) -> None:
        super().__init__()
        assert len(enc_blocks) == len(dec_blocks) >= 2
        levels = len(enc_blocks)
        channels = [width * (2**i) for i in range(levels)]
        self.intro = nn.Conv2d(3, channels[0], 3, padding=1)
        self.encoders = nn.ModuleList()
        for i in range(levels):
            self.encoders.append(_blocks(channels[i], enc_blocks[i]))
            self.encoders.append(Downsample(channels[i]))
        self.middle = _blocks(channels[-1] * 2, middle_blocks)
        self.decoders = nn.ModuleList()
        for i in reversed(range(levels)):
            self.decoders.append(Upsample(channels[i] * 2))
            self.decoders.append(_blocks(channels[i], dec_blocks[i]))
        self.ending = nn.Conv2d(channels[0], 3, 3, padding=1)

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        residual = x
        y = self.intro(x)
        for layer in self.encoders:
            y = layer(y)
        y = self.middle(y)
        for layer in self.decoders:
            y = layer(y)
        y = self.ending(y)
        return y + residual


def count_params(model: nn.Module) -> int:
    return sum(p.numel() for p in model.parameters())


if __name__ == "__main__":
    for cfg in [
        dict(width=16, enc_blocks=(1, 1, 1, 1), middle_blocks=1, dec_blocks=(1, 1, 1, 1)),
        dict(width=16, enc_blocks=(1, 1, 1, 1), middle_blocks=2, dec_blocks=(1, 1, 1, 1)),
        dict(width=12, enc_blocks=(1, 1, 1, 1), middle_blocks=2, dec_blocks=(1, 1, 1, 1)),
        dict(width=16, enc_blocks=(2, 2, 2, 2), middle_blocks=2, dec_blocks=(2, 2, 2, 2)),
    ]:
        m = NAFNetTiny(**cfg)
        n = count_params(m)
        x = torch.zeros(1, 3, 576, 384)
        out = m(x)
        print(cfg, f"{n/1e6:.2f}M params, fp32 {n*4/1e6:.1f} MB, out {tuple(out.shape)}")
