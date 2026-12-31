# Third-party notices

Sivu is MIT-licensed (see `LICENSE`). This file lists third-party software,
model weights and assets bundled with or used to build the app, together with
their licenses. Full license texts are in `public/licenses/` (and are bundled
into the built app under `licenses/`).

## Bundled model weights

### `public/models/sivu-rtmdet.onnx`

A single-class (`book`) rotated object detector fine-tuned for Sivu on the
synthetic + openly licensed Sivu dataset.

- Architecture and training toolbox: **RTMDet-R / Rotated RTMDet**
  (OpenMMLab MMRotate, MMDetection, MMCV, MMEngine) — Apache-2.0,
  Copyright (c) OpenMMLab.
- Backbone initialisation: **CSPNeXt-tiny** ImageNet-600e pretrained
  checkpoint from MMDetection (`cspnext-tiny_imagenet_600e.pth`) — Apache-2.0,
  Copyright (c) OpenMMLab.
- Trained weights are distributed under Apache-2.0 (see
  `public/licenses/Apache-2.0.txt`).

### `public/models/ppocrv6_tiny_det.onnx`,

`public/models/ppocrv6_tiny_rec_cyrillic.onnx`,
`public/models/ppocrv6_small_rec_cyrillic.onnx`,
`public/models/ppocrv6_tiny_rec_cyrillic_dict.json`

**PP-OCRv6** text detector and Cyrillic recognizers (tiny and small, sharing
one dictionary) from **PaddleOCR / Metrika Labs** — Apache-2.0, Copyright (c)
2020 PaddlePaddle Authors.

### `public/models/u2netp.onnx`

**U²-Net (U2NetP)** salient object detection model — Apache-2.0,
Copyright (c) 2020 Xuebin Qin, The University of Alberta.

### `public/models/sivu-cover-restore.onnx`

A tiny residual cover-restoration network (width 12 NAFNet variant, ~1.03M
parameters) trained by Sivu on synthetic photo degradations of clean book
covers. It works on a 64×96 downscale and predicts a smooth correction for
glare, faded print, lighting and colour cast that the app applies to the
full-resolution cover.

- Architecture: **NAFNet** (SimpleGate / NAFBlock / LayerNorm2d) from
  megvii-research/NAFNet — MIT, Copyright (c) 2022 megvii-model (see
  `public/licenses/MIT-NAFNet.txt`).
- Weights are Sivu's own (trained from scratch); they are distributed under
  MIT. The training covers fetched locally by `training/fetch_covers.py`
  (Open Library Covers) are not redistributed with the app.

## JavaScript / native dependencies

| Package                                                                                      | License | Copyright                                    |
| -------------------------------------------------------------------------------------------- | ------- | -------------------------------------------- |
| Vue                                                                                          | MIT     | Copyright (c) 2018-present, Yuxi (Evan) You  |
| vue-i18n                                                                                     | MIT     | Copyright (c) 2016-present, kazuya kawaguchi |
| three.js                                                                                     | MIT     | Copyright (c) 2010-2025 three.js authors     |
| onnxruntime-web                                                                              | MIT     | Copyright (c) Microsoft Corporation          |
| @capacitor/core, @capacitor/android, @capacitor/ios, @capacitor/filesystem, @capacitor/share | MIT     | Copyright (c) 2017-present Drifty Co.        |
| @capacitor-community/sqlite                                                                  | MIT     | Copyright (c) 2020-2024 Quéau Jean Pierre    |

Build-generated `wasm_exec.js` is part of the Go standard library —
BSD-3-Clause, Copyright (c) 2009 The Go Authors. `public/engine.wasm` is built
from Sivu's own Go sources (`engine/`).

Other dev-only packages (Vite, Vitest, TypeScript, Biome, vue-tsc) are used
only to build and test the app and are distributed under their respective
MIT/BSD/Apache-2.0 licenses.

## Training-only software (not bundled in the app)

- **MMRotate**, **MMDetection**, **MMCV**, **MMEngine** — Apache-2.0,
  Copyright (c) OpenMMLab.
- **RTMDet** (Lyu et al., "RTMDet: An Empirical Study of Designing Real-Time
  Object Detectors", arXiv:2212.07784) — Apache-2.0 implementation in
  OpenMMLab repositories.
- **PaddleOCR** — Apache-2.0.
- **NAFNet** (megvii-research/NAFNet, block design used by
  `training/restore_arch.py`) — MIT, Copyright (c) 2022 megvii-model.
- **PyTorch / torchvision** — BSD-3-Clause / BSD-2-Clause.
- **OpenCV**, **Pillow**, **NumPy**, **ONNX**, **onnxsim**, **onnxruntime** —
  Apache-2.0 / HPND / BSD-3-Clause / MIT respectively; see upstream packages
  for exact terms.

## Dataset and demo content

- Synthetic training images are generated locally from Sivu's own
  procedural spines and the demo covers in `public/demo/covers/`.
- Real training photos fetched by `training/fetch_wikimedia.py` and
  `training/fetch_photos.py` are stored locally (gitignored) with their
  attribution in `training/real/attribution.json`; they are **not**
  distributed with the app or repository. Licenses are CC0 / Public Domain /
  CC BY / CC BY-SA as recorded per file.
- Clean cover images fetched locally by `training/fetch_covers.py` from
  Open Library Covers for cover-restoration training are stored in
  `training/covers/` (gitignored); the downloaded images and their
  synthetic degraded pairs in `training/restore_data/` are **not**
  distributed with the app or repository.
- Demo book covers in `public/demo/covers/` are thumbnails downloaded from
  Open Library for the built-in demo library only; they are not part of the
  trained model's redistributed assets and should be replaced if the demo is
  ever shipped as a commercial product.
- UI wallpapers, app icon and placeholder covers in `src/assets/art/` are
  original Sivu artwork.

## Assets and naming

Sivu is an independent project; it is not affiliated with, endorsed by, or
derived from the code or assets of any other book-tracker app. The name
"Sivu", its icon and UI artwork are original.
