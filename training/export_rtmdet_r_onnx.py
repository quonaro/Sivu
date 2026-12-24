#!/usr/bin/env python3
"""Exports a trained Sivu RTMDet-R-tiny checkpoint to ONNX for onnxruntime-web.

The exported graph takes a 1x3x640x640 float32 tensor already normalised in
BGR order and returns a single ``[1, 8400, 6]`` tensor with anchors in feature
map order (80x80, 40x40, 20x20):

    [cls_logit, d_left, d_top, d_right, d_bottom, angle_rad]

Decoding (sigmoid, distance->box, angle regularisation, rotated NMS) happens in
``src/engine/rtmdet.ts`` so the ONNX graph has no custom MMRotate/mmcv
operators and stays compatible with onnxruntime-web (WebGPU and WASM).
"""

from __future__ import annotations

import argparse
import shutil
from pathlib import Path

import torch
from torch import nn

ROOT = Path(__file__).resolve().parent.parent


class RtmdetREncoder(nn.Module):
    """Wraps backbone + neck + head into one flat tensor, no NMS."""

    def __init__(self, detector: nn.Module) -> None:
        super().__init__()
        self.detector = detector

    def forward(self, images: torch.Tensor) -> torch.Tensor:
        feats = self.detector.extract_feat(images)
        cls_scores, bbox_preds, angle_preds = self.detector.bbox_head(feats)
        outputs = []
        for cls_score, bbox_pred, angle_pred in zip(
            cls_scores, bbox_preds, angle_preds
        ):
            batch, _, h, w = cls_score.shape
            cls_score = cls_score.permute(0, 2, 3, 1).reshape(batch, h * w, 1)
            bbox_pred = bbox_pred.permute(0, 2, 3, 1).reshape(batch, h * w, 4)
            angle_pred = angle_pred.permute(0, 2, 3, 1).reshape(batch, h * w, 1)
            outputs.append(torch.cat([cls_score, bbox_pred, angle_pred], dim=-1))
        return torch.cat(outputs, dim=1)


def load_detector(config_path: Path, checkpoint_path: Path):
    from mmengine.config import Config
    from mmengine.registry import init_default_scope
    import mmrotate  # noqa: F401  (registers mmrotate modules)

    cfg = Config.fromfile(str(config_path))
    # Skip downloading the ImageNet backbone: the trained checkpoint supplies
    # every parameter.
    cfg.model.backbone.init_cfg = None
    init_default_scope(cfg.get('default_scope', 'mmrotate'))
    from mmdet.registry import MODELS

    model = MODELS.build(cfg.model)
    checkpoint = torch.load(str(checkpoint_path), map_location='cpu')
    state = checkpoint.get('state_dict', checkpoint)
    cleaned = {}
    for key, value in state.items():
        if key.startswith('module.'):
            key = key[len('module.') :]
        if key.startswith('ema.') or key.startswith('ema_model.'):
            key = key.split('.', 1)[1]
        cleaned[key] = value
    missing, unexpected = model.load_state_dict(cleaned, strict=False)
    if missing or unexpected:
        print(f'load_state_dict: missing={missing[:5]} unexpected={unexpected[:5]}')
    return model


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument(
        '--config',
        type=Path,
        default=ROOT / 'training/rtmdet_r_tiny_sivu.py',
    )
    parser.add_argument(
        '--checkpoint',
        type=Path,
        default=ROOT / 'training/runs/rtmdet-r-tiny-sivu/best.pth',
        help='checkpoint path (best.pth, or an epoch_N.pth from the run)',
    )
    parser.add_argument(
        '--out',
        type=Path,
        default=ROOT / 'public/models/sivu-rtmdet.onnx',
    )
    parser.add_argument('--imgsz', type=int, default=640)
    parser.add_argument('--opset', type=int, default=17)
    args = parser.parse_args()

    import onnx
    import onnxruntime as ort
    import onnxsim

    model = load_detector(args.config, args.checkpoint)
    model.eval()
    wrapper = RtmdetREncoder(model).eval().cuda()
    dummy = torch.randn(1, 3, args.imgsz, args.imgsz, device='cuda')

    raw_out = ROOT / 'training/runs/sivu-rtmdet-raw.onnx'
    raw_out.parent.mkdir(parents=True, exist_ok=True)
    torch.onnx.export(
        wrapper,
        dummy,
        str(raw_out),
        opset_version=args.opset,
        input_names=['input'],
        output_names=['output'],
        do_constant_folding=True,
    )
    proto = onnx.load(str(raw_out))
    onnx.checker.check_model(proto)
    simplified, ok = onnxsim.simplify(proto)
    if ok:
        proto = simplified
    args.out.parent.mkdir(parents=True, exist_ok=True)
    onnx.save(proto, str(args.out))

    # Numerical parity check: PyTorch wrapper vs exported ONNX on CPU.
    with torch.no_grad():
        sample = torch.randn(1, 3, args.imgsz, args.imgsz)
        ref = wrapper.cpu()(sample).numpy()
    session = ort.InferenceSession(str(args.out), providers=['CPUExecutionProvider'])
    got = session.run(None, {session.get_inputs()[0].name: sample.numpy()})[0]
    max_diff = float(abs(ref - got).max())
    print(
        f'Exported {args.out} ({args.out.stat().st_size / 1e6:.1f} MB), '
        f'output={got.shape}, max_abs_diff={max_diff:.3e}'
    )
    if max_diff > 1e-2:
        raise SystemExit(f'ONNX parity check failed: max diff {max_diff}')
    shutil.copy2(args.out, ROOT / 'public/models/sivu-rtmdet.onnx')


if __name__ == '__main__':
    main()
