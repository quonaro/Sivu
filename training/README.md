# Sivu — своя ONNX-модель для обложек и корешков

Здесь лежит пайплайн обучения и разметки модели, которая используется в
профиле **«Sivu»** (модель определения). Всё локально: данные и веса не
покидают машину.

Модель — **RTMDet-R-tiny** (OpenMMLab MMRotate, Apache-2.0), один класс
`book`, вход 640×640 letterboxed. Веса и скрипты обучения не используют
Ultralytics/AGPL; экспортированный ONNX распространяется под Apache-2.0.

## Что внутри

- `make_dataset.py` — синтетический датасет YOLO OBB из обложек
  `public/demo/covers` и процедурных корешков: фоны (обои, дерево, стол,
  комната), рука рядом, перспектива, наклон, тени, свет, шум, JPEG.
  Реальные размеченные фото из `training/real/` подмешиваются автоматически.
- `convert_to_dota.py` — конвертирует YOLO-OBB датасет в DOTA-формат
  (`annfiles/*.txt` + `images/*.jpg`), который читает `DOTADataset` из
  MMRotate.
- `fetch_wikimedia.py` / `fetch_photos.py` — загрузка реальных фото с
  открытыми лицензиями (Wikimedia Commons категории «People holding books»,
  «Book spines», «Bookshelves» и др.; Openverse API) в `training/real_raw/`
  вместе с атрибуцией. Фото не покидают машину и не входят в git.
- `label.html` — офлайн-разметчик в браузере: выбрать фото, перетащить 4 угла,
  экспортировать JSON (`sivu-labels.json`).
- `import_labels.py` — переносит JSON + исходники в `training/real/images` и
  `training/real/labels` в формате YOLO OBB.
- `prepare_real.py` + `real_exclude.txt` — перенос проверенных реальных фото
  и меток в `training/real/` (исключая открытые книги/рукописи и мусор).
- `setup_mmrotate.sh` — создаёт `training/.venv-mmrotate` (Python 3.11,
  torch 2.1 cu121, mmcv 2.1.0, mmdet 3.2.0) и клонирует MMRotate `dev-1.x` в
  `training/third_party/mmrotate`.
- `rtmdet_r_tiny_sivu.py` — конфиг RTMDet-R-tiny для Sivu (640×640, один класс
  `book`, backbone CSPNeXt-tiny ImageNet-600e, Apache-2.0).
- `train_rtmdet_r.py` — обёртка над `MMRotate/tools/train.py`.
- `export_rtmdet_r_onnx.py` — экспорт `latest.pth` в
  `public/models/sivu-rtmdet.onnx` (opset 17, simplify, вход 1×3×640×640,
  выход 1×8400×6: `cls_logit, d_left, d_top, d_right, d_bottom, angle`) с
  проверкой паритета PyTorch vs ONNX по максимальной ошибке.
- `requirements` больше не содержит `ultralytics`.

## Установка

```sh
training/setup_mmrotate.sh
```

## Данные и обучение

```sh
# 1) пересобрать датасет (если нужно): синтетика + training/real
training/.venv/bin/python training/make_dataset.py --train 2400 --val 260
training/.venv-mmrotate/bin/python training/convert_to_dota.py

# 2) обучение RTMDet-R-tiny (40 эпох, ~40 минут на RTX 4060)
training/.venv-mmrotate/bin/python training/train_rtmdet_r.py

# 3) экспорт ONNX в public/models/sivu-rtmdet.onnx
training/.venv-mmrotate/bin/python training/export_rtmdet_r_onnx.py \
  --checkpoint training/runs/rtmdet-r-tiny-sivu/latest.pth
```

Лог обучения — `training/rtmdet_train.log`, чекпоинты и `vis_data` —
`training/runs/rtmdet-r-tiny-sivu/` (в git не попадают).

Препроцессинг в приложении (`src/ocr.ts`): letterbox 640×640 с серым
padding `114`, BGR-порядок каналов и нормализация
`(pixel - [103.53, 116.28, 123.675]) / [57.375, 57.12, 58.395]`.
Постпроцессинг — `src/engine/rtmdet.ts` (sigmoid, decode distance/angle,
le90, polygon NMS), тесты — `src/engine/rtmdet.test.ts`.

## Реальные фото из интернета

```sh
# открытые лицензии (CC0/PD/CC BY/CC BY-SA), атрибуция в training/real_raw/
training/.venv/bin/python training/fetch_wikimedia.py --out training/real_raw
# после визуальной проверки листов training/seed/sheets → training/real/
training/.venv/bin/python training/prepare_real.py
```

`real_exclude.txt` содержит id-префиксы отбракованных кадров (открытые книги,
рукописи, мусорные рамки). Фото не распространяются вместе с приложением;
атрибуция сохранена в `training/real/attribution.json`.

## Ручная разметка своих фото

1. Откройте `training/label.html` в браузере (можно через `pnpm exec vite` или
   просто `xdg-open training/label.html`).
2. Выберите 150–300 своих фото обложек/корешков, аккуратно поставьте 4 угла на
   сам объект (не на внутренний блок с текстом), нажмите «Скачать JSON».
3. Импортируйте и пересоберите датасет:

```sh
training/.venv/bin/python training/import_labels.py --images ~/photos/books --json ~/Downloads/sivu-labels.json
training/.venv/bin/python training/make_dataset.py --train 2400 --val 260
training/.venv-mmrotate/bin/python training/convert_to_dota.py
training/.venv-mmrotate/bin/python training/train_rtmdet_r.py
```

## Формат и лицензии

- Метки: YOLO OBB (`class x1 y1 x2 y2 x3 y3 x4 y4`, нормализовано 0..1), в
  DOTA при конвертации пересчитываются в абсолютные пиксели.
- RTMDet-R / MMRotate / MMDetection / MMCV / MMEngine — Apache-2.0
  (Copyright (c) OpenMMLab); backbone checkpoint CSPNeXt-tiny ImageNet — тоже
  Apache-2.0. Атрибуция — в `THIRD_PARTY_NOTICES.md`.
- Датасет и веса трекинга (`training/data/`, `training/runs/`,
  `training/real/`, `training/real_raw/`, `training/seed/`,
  `training/third_party/`, `training/.venv*/`) в git не попадают.

## Реставрация обложек (`sivu-cover-restore.onnx`)

Модель для экрана подтверждения: чистит блики/выцветание, выравнивает
освещение, цвет, шум и размытие у сфотографированных обложек. Архитектура —
маленький NAFNet (MIT, megvii-research/NAFNet) на ~1.03M параметров. Модель
работает с уменьшенной копией 64×96 и предсказывает гладкую поправку, которую
приложение билинейно растягивает и добавляет к полноразмерному кропу, так что
блики/свет/цвет исправляются, а мелкий текст остаётся резким. Вход модели —
кроп после классической нормализации (`enhance.ts`), цель — чистая обложка.

```sh
# 1) чистые обложки Open Library (локально, в git не попадают)
training/.venv/bin/python training/fetch_covers.py --count 4500 --scan 7500

# 2) пары clean/degraded: свет, тени, белые блики-круги, выцветание, каст,
#    дефокус/смаз, шум, JPEG (полное разрешение 384x576)
training/.venv/bin/python training/restore_dataset.py --count 6200 --val 400

# 3) 64x96-пары для модели: degraded прогоняется через классическую
#    нормализацию (как в приложении) и уменьшается
training/.venv/bin/python training/restore_lowres.py

# 4) обучение (CUDA автоматически, иначе CPU; ~16 мин на RTX 4060)
training/.venv/bin/python training/train_restore.py \
  --width 12 --middle 2 --steps 30000 --batch 32 --val-every 1000 --val-count 64

# 5) экспорт и проверка паритета PyTorch ↔ ONNX
training/.venv/bin/python training/export_restore_onnx.py \
  --checkpoint training/restore_runs/best.pt \
  --out public/models/sivu-cover-restore.onnx
```

- `training/restore_arch.py` — NAFNet-tiny (MIT); `training/restore_runs/`,
  `training/covers/`, `training/restore_data/`, `training/restore_data_low/` —
  gitignored.
- Инференс в приложении: `src/restore.ts` + `src/restoreWorker.ts`
  (onnxruntime-web WebGPU→WASM, фиксированный вход 384×576); при любой
  ошибке возвращается `null` и остаётся классическая нормализация
  `src/engine/enhance.ts`.
- Лицензии: NAFNet — MIT (`public/licenses/MIT-NAFNet.txt`), веса — MIT;
  обучающие обложки Open Library в поставку не входят.
