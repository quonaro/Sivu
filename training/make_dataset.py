#!/usr/bin/env python3
"""Builds the Sivu book-box dataset (YOLO OBB) from synthetic photos.

Real photos of covers and spines are scarce, so the generator composites the
bundled demo covers and procedurally drawn spines onto varied room / shelf /
hand backgrounds with perspective, shadows and phone-camera degradations.
Any real photos placed in ``training/real/images`` with matching YOLO OBB
labels in ``training/real/labels`` are mixed in (as is).

Usage:
    python training/make_dataset.py --out training/data/sivu --train 2400 --val 240
"""

from __future__ import annotations

import argparse
import math
import random
import shutil
from pathlib import Path

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
COVERS = sorted((ROOT / "public/demo/covers").glob("*.webp"))
FONTS = [
    "/usr/share/fonts/noto/NotoSans-Bold.ttf",
    "/usr/share/fonts/noto/NotoSerif-Bold.ttf",
    "/usr/share/fonts/liberation/LiberationSans-Bold.ttf",
]
FALLBACK_FONT = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"

TITLES = [
    "Лучшая версия себя",
    "Идиот",
    "Мастер и Маргарита",
    "Преступление и наказание",
    "Тихий Дон",
    "Обломов",
    "Отцы и дети",
    "Война и мир",
    "Анна Каренина",
    "Доктор Живаго",
    "Солярис",
    "Пикник на обочине",
    "Трудно быть богом",
    "Дюна",
    "1984",
    "Гарри Поттер",
    "Три товарища",
    "Атлант расправил плечи",
    "Игра престолов",
    "Тень горы",
    "Шантарам",
    "Алхимик",
    "Маленький принц",
    "Портрет Дориана Грея",
    "Граф Монте-Кристо",
    "Три мушкетёра",
    "Повесть о настоящем человеке",
    "Сто лет одиночества",
    "Над пропастью во ржи",
    "Цветы для Элджернона",
]
AUTHORS = [
    "М. Булгаков",
    "Ф. Достоевский",
    "Л. Толстой",
    "А. Чехов",
    "И. Тургенев",
    "Б. Пастернак",
    "А. и Б. Стругацкие",
    "Д. Лондон",
    "Р. Брэдбери",
    "Дж. Оруэлл",
]

SPINE_PALETTE = [
    (208, 84, 42),
    (160, 42, 52),
    (44, 74, 128),
    (32, 112, 96),
    (218, 176, 62),
    (230, 224, 210),
    (36, 36, 40),
    (112, 64, 128),
    (200, 120, 130),
    (78, 132, 86),
    (232, 150, 66),
    (92, 156, 196),
    (150, 150, 160),
    (120, 78, 48),
    (244, 232, 196),
]
TEXT_LIGHT = (246, 240, 228)
TEXT_DARK = (32, 28, 26)
SKIN = [(196, 146, 116), (172, 124, 98), (214, 168, 138), (150, 106, 82)]


def font(size: int) -> ImageFont.FreeTypeFont:
    for path in FONTS + [FALLBACK_FONT]:
        if Path(path).exists():
            try:
                return ImageFont.truetype(path, size)
            except OSError:
                continue
    return ImageFont.load_default()


def load_cover(path: Path, rng: random.Random) -> np.ndarray:
    img = Image.open(path).convert("RGB")
    arr = np.asarray(img)
    # Slight random colour cast so the covers do not all look identical.
    gain = np.array([rng.uniform(0.9, 1.1) for _ in range(3)], dtype=np.float32)
    arr = np.clip(arr.astype(np.float32) * gain, 0, 255).astype(np.uint8)
    return arr


# --- backgrounds -----------------------------------------------------------


def make_background(size: int, rng: random.Random) -> np.ndarray:
    r = random.Random(rng.getrandbits(63))
    kind = r.choices(
        ["wallpaper", "wood", "desk", "room", "plain"],
        weights=[34, 24, 18, 16, 8],
    )[0]
    h = w = size
    if kind == "wallpaper":
        base = np.array([r.randint(28, 120), r.randint(26, 110), r.randint(24, 100)], np.float32)
        img = np.ones((h, w, 3), np.float32) * base
        # Soft vertical light falloff.
        yy = np.linspace(0, 1, h, dtype=np.float32)[:, None, None]
        img += (yy - 0.5) * r.uniform(-30, 40)
        motif = np.array([r.randint(40, 150), r.randint(40, 130), r.randint(40, 120)], np.float32)
        step = r.randint(42, 78)
        for oy in range(-step, h + step, step):
            for ox in range(-step, w + step, step):
                cx = ox + (step // 2 if (oy // step) % 2 else 0) + r.randint(-7, 7)
                cy = oy + r.randint(-7, 7)
                if r.random() < 0.72:
                    rad = r.randint(4, 12)
                    cv2.circle(img, (cx, cy), rad, tuple(float(v) for v in motif), -1, cv2.LINE_AA)
                    for ang in range(0, 360, 90):
                        ax = int(cx + math.cos(math.radians(ang)) * rad * 1.7)
                        ay = int(cy + math.sin(math.radians(ang)) * rad * 1.7)
                        cv2.ellipse(
                            img,
                            (ax, ay),
                            (rad, max(2, rad // 2)),
                            ang,
                            0,
                            360,
                            tuple(float(v) for v in motif * 0.85),
                            -1,
                            cv2.LINE_AA,
                        )
                else:
                    cv2.line(
                        img,
                        (cx - step // 3, cy),
                        (cx + step // 3, cy + r.randint(-5, 5)),
                        tuple(float(v) for v in motif * 0.7),
                        1,
                        cv2.LINE_AA,
                    )
        img = cv2.GaussianBlur(img, (3, 3), 0)
    elif kind == "wood":
        base = np.array(
            [r.randint(92, 158), r.randint(60, 108), r.randint(32, 66)], np.float32
        )
        img = np.ones((h, w, 3), np.float32) * base
        xs = np.arange(w, dtype=np.float32)[None, :]
        grain = (
            np.sin(xs * r.uniform(0.04, 0.12) + np.arange(h)[:, None] * 0.008) * r.uniform(4, 12)
        )
        img += grain[:, :, None]
        plank = r.randint(90, 170)
        for y in range(plank, h, plank):
            cv2.line(img, (0, y), (w, y), (int(base[0] * 0.45), int(base[1] * 0.42), int(base[2] * 0.4)), 2)
    elif kind == "desk":
        base = np.array([r.randint(120, 180), r.randint(122, 176), r.randint(118, 170)], np.float32)
        img = np.ones((h, w, 3), np.float32) * base
        noise = np.random.default_rng(r.getrandbits(32)).normal(0, 7, (h, w, 1))
        img += noise
    elif kind == "room":
        img = np.zeros((h, w, 3), np.float32)
        for _ in range(r.randint(4, 9)):
            color = np.array([r.randint(20, 210) for _ in range(3)], np.float32)
            center = (r.randint(-40, w + 40), r.randint(-40, h + 40))
            rad = r.randint(50, 220)
            layer = np.zeros_like(img)
            cv2.circle(layer, center, rad, tuple(float(v) for v in color), -1)
            img = np.maximum(img, layer * r.uniform(0.35, 0.9))
        img = cv2.GaussianBlur(img, (0, 0), r.uniform(25, 70))
    else:
        base = np.array([r.randint(60, 190) for _ in range(3)], np.float32)
        img = np.ones((h, w, 3), np.float32) * base
    # Vignette and grain.
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    dist = np.sqrt((xx - w / 2) ** 2 + (yy - h / 2) ** 2) / (0.7 * max(w, h))
    img *= (1.0 - 0.28 * dist * r.uniform(0.6, 1.2))[:, :, None]
    img += np.random.default_rng(r.getrandbits(32)).normal(0, 4.5, (h, w, 1))
    return np.clip(img, 0, 255).astype(np.uint8)


def draw_hand(img: np.ndarray, box: tuple[float, float, float, float], side: str, rng: random.Random):
    """Paints a simplified hand / fingers behind or over the book edge."""
    h, w = img.shape[:2]
    x0, y0, x1, y1 = box
    skin = SKIN[rng.randrange(len(SKIN))]
    layer = img.copy()
    # Working arrays are RGB, so pass colours in RGB order.
    cv2_colors = (skin[0], skin[1], skin[2])
    thumb = int(max(18, min(70, (x1 - x0) * 0.32)))
    if side in ("left", "right"):
        edge = int(x0 if side == "left" else x1)
        cy = int(y0 + (y1 - y0) * rng.uniform(0.35, 0.85))
        cx = edge + int(thumb * (0.65 if side == "left" else -0.65))
        cv2.ellipse(layer, (cx, cy), (int(thumb * 1.6), int(thumb * 2.5)), 0, 0, 360, cv2_colors, -1, cv2.LINE_AA)
        cv2.ellipse(
            layer,
            (cx, cy - int(thumb * 1.2)),
            (int(thumb * 0.8), int(thumb * 1.4)),
            -15 if side == "left" else 15,
            0,
            360,
            cv2_colors,
            -1,
            cv2.LINE_AA,
        )
        # Arm leading out of the frame.
        arm_y = cy + int(thumb * 1.8)
        cv2.ellipse(layer, (cx + (-1 if side == "left" else 1) * int(thumb * 3), arm_y),
                    (int(thumb * 5), int(thumb * 2.2)), 0, 0, 360, cv2_colors, -1, cv2.LINE_AA)
    else:
        cy = int(y1)
        cx = int(x0 + (x1 - x0) * rng.uniform(0.3, 0.7))
        for dx in (-1, 0, 1):
            cv2.ellipse(
                layer,
                (cx + dx * thumb, cy - int(thumb * 0.25)),
                (int(thumb * 0.55), int(thumb * 1.3)),
                dx * 8,
                0,
                360,
                cv2_colors,
                -1,
                cv2.LINE_AA,
            )
        cv2.rectangle(layer, (0, cy + int(thumb * 0.6)), (w, h), cv2_colors, -1)
    # Soften and slightly darken the hand so it reads like skin in shadow.
    layer = cv2.GaussianBlur(layer, (5, 5), 0)
    np.copyto(img, layer)


def make_spine(width: int, height: int, rng: random.Random, cover: np.ndarray | None) -> np.ndarray:
    r = random.Random(rng.getrandbits(63))
    base = np.array(SPINE_PALETTE[r.randrange(len(SPINE_PALETTE))], np.float32)
    if cover is not None and r.random() < 0.5:
        # Sample a dominating colour from the cover to link it to a book.
        flat = cover.reshape(-1, 3)
        pick = flat[r.randrange(len(flat))].astype(np.float32)
        base = base * 0.45 + pick * 0.55
    img = np.ones((height, width, 3), np.float32) * base
    # Lighting along the spine edge (cylinder-ish shading).
    xs = np.linspace(0, 1, width, dtype=np.float32)[None, :, None]
    img *= 0.78 + 0.36 * np.cos((xs - 0.42) * math.pi)
    # Contrasting text colour.
    luma = 0.299 * base[0] + 0.587 * base[1] + 0.114 * base[2]
    text = np.array(TEXT_DARK if luma > 150 else TEXT_LIGHT, np.float32)
    # Bands and blocks.
    if r.random() < 0.65:
        band_h = r.randint(8, max(10, height // 10))
        for _ in range(r.randint(1, 3)):
            y = r.randint(0, max(0, height - band_h))
            col = text * r.uniform(0.7, 1.0) if r.random() < 0.5 else text * 0.3
            img[y : y + band_h, :] = img[y : y + band_h, :] * 0.4 + col * 0.6
    if r.random() < 0.35:
        block_h = r.randint(height // 7, height // 3)
        y = r.randint(0, max(0, height - block_h))
        col = np.array(SPINE_PALETTE[r.randrange(len(SPINE_PALETTE))], np.float32)
        img[y : y + block_h, :] = img[y : y + block_h, :] * 0.3 + col * 0.7

    spine = Image.fromarray(np.clip(img, 0, 255).astype(np.uint8))
    draw = ImageDraw.Draw(spine)
    # Vertical title text, rotated a quarter turn like a real spine.
    if r.random() < 0.78 and width >= 22:
        title = TITLES[r.randrange(len(TITLES))]
        author = AUTHORS[r.randrange(len(AUTHORS))]
        font_size = min(int(width * r.uniform(0.36, 0.56)), max(10, height // 16))
        fnt = font(font_size)
        rotated = Image.new("RGBA", (height, width), (0, 0, 0, 0))
        rd = ImageDraw.Draw(rotated)
        color = tuple(int(v) for v in text) + (r.randint(205, 250),)
        # One or two title lines along the height, plus a small author mark.
        lines = [title]
        if r.random() < 0.4 and " " in title:
            cut = title.rfind(" ", 0, len(title) // 2 + 4)
            if cut > 0:
                lines = [title[:cut], title[cut + 1 :]]
        step = font_size + max(2, font_size // 5)
        total = step * len(lines)
        start = int(height * r.uniform(0.08, 0.2 if len(lines) > 1 else 0.35))
        ty = start
        for line in lines:
            rd.text((int((height - rd.textlength(line, font=fnt)) / 2) if len(lines) > 1 else 0, ty), line, font=fnt, fill=color)
            ty += step
        if ty < height - font_size * 2 and r.random() < 0.6:
            small = font(max(8, int(font_size * 0.7)))
            rd.text((max(0, height - int(font_size * 3.5)), max(0, (width - font_size) // 2)), author, font=small, fill=color)
        rotated = rotated.rotate(90, expand=True)  # (width, height) after rotate
        rotated = rotated.resize((width, height), Image.Resampling.LANCZOS)
        rot_inner = rotated.transpose(Image.FLIP_LEFT_RIGHT) if r.random() < 0.5 else rotated
        spine.paste(rot_inner, (0, 0), rot_inner)
    # Fine print / logo near bottom.
    if r.random() < 0.5 and width >= 18:
        yy = int(height * r.uniform(0.82, 0.95))
        x0 = r.randint(2, max(3, width // 3))
        x1 = r.randint(max(x0 + 2, width // 2), max(x0 + 4, width - 2))
        draw.rectangle((x0, yy, x1, min(height - 1, yy + max(2, width // 14))), fill=tuple(int(v) for v in text))
    return np.asarray(spine)


# --- compositing -----------------------------------------------------------


def warp_rect(
    canvas: np.ndarray,
    texture: np.ndarray,
    quad: np.ndarray,
    rng: random.Random,
    shadow: bool = True,
    lighting: bool = True,
) -> np.ndarray:
    """Warps texture onto quad (4 points clockwise) over canvas, returns mask."""
    h, w = canvas.shape[:2]
    th, tw = texture.shape[:2]
    src = np.array([[0, 0], [tw - 1, 0], [tw - 1, th - 1], [0, th - 1]], dtype=np.float32)
    dst = quad.astype(np.float32)
    mat = cv2.getPerspectiveTransform(src, dst)
    warped = cv2.warpPerspective(texture, mat, (w, h), flags=cv2.INTER_LINEAR, borderValue=0)
    mask = cv2.warpPerspective(
        np.full((th, tw), 255, np.uint8), mat, (w, h), flags=cv2.INTER_LINEAR, borderValue=0
    )
    if shadow:
        offset = rng.uniform(-10, 10), rng.uniform(6, 18)
        smat = np.array([[1, 0, offset[0]], [0, 1, offset[1]]], dtype=np.float32)
        smask = cv2.warpAffine(mask, smat, (w, h))
        smask = cv2.GaussianBlur(smask, (0, 0), rng.uniform(5, 13)).astype(np.float32) / 255.0
        canvas[:] = (canvas.astype(np.float32) * (1.0 - 0.42 * smask[:, :, None])).astype(np.uint8)
    if lighting:
        # Directional light across the book plus occasional warm/cool cast.
        yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
        ang = rng.uniform(0, 2 * math.pi)
        grad = (math.cos(ang) * (xx - w / 2) + math.sin(ang) * (yy - h / 2)) / max(w, h)
        gain = 1.0 + grad * rng.uniform(-0.22, 0.22)
        warped = np.clip(warped.astype(np.float32) * gain[:, :, None], 0, 255).astype(np.uint8)
    alpha = (mask.astype(np.float32) / 255.0)[:, :, None]
    canvas[:] = (canvas.astype(np.float32) * (1 - alpha) + warped.astype(np.float32) * alpha).astype(
        np.uint8
    )
    # Cast shadows: a phone or hand can darken up to a third of the book, so
    # the detector must keep the whole object even across a strong brightness
    # step (the real-world "shadowed top margin" case).
    if rng.random() < 0.62:
        apply_cast_shadow(canvas, mask, quad, rng, planes=2 if rng.random() < 0.2 else 1)
    return mask


def apply_cast_shadow(
    canvas: np.ndarray,
    mask: np.ndarray,
    quad: np.ndarray,
    rng: random.Random,
    planes: int = 1,
) -> None:
    """Darkens a soft band along one or two sides of the book mask."""
    h, w = canvas.shape[:2]
    tl, tr, br, bl = [np.asarray(p, np.float32) for p in quad]
    lerp = lambda a, b, t: a + (b - a) * t
    for _ in range(planes):
        side = rng.choice(["top", "bottom", "left", "right"])
        f = rng.uniform(0.08, 0.4)
        if side == "top":
            poly = [tl, tr, lerp(tr, br, f), lerp(tl, bl, f)]
        elif side == "bottom":
            poly = [lerp(bl, tl, f), lerp(br, tr, f), br, bl]
        elif side == "left":
            poly = [tl, lerp(tl, tr, f), lerp(bl, br, f), bl]
        else:
            poly = [lerp(tr, tl, f), tr, br, lerp(br, bl, f)]
        poly = np.asarray(poly, np.float32)
        shadow = np.zeros((h, w), np.uint8)
        cv2.fillConvexPoly(shadow, np.int32(np.round(poly)), 255)
        shadow = cv2.GaussianBlur(shadow, (0, 0), rng.uniform(1.0, 4.0)).astype(np.float32) / 255.0
        shadow *= mask.astype(np.float32) / 255.0
        strength = rng.uniform(0.35, 0.62)
        canvas[:] = (canvas.astype(np.float32) * (1.0 - strength * shadow[:, :, None])).astype(
            np.uint8
        )


def deformed_quad(
    cx: float,
    cy: float,
    bw: float,
    bh: float,
    angle: float,
    perspective: float,
    rng: random.Random,
) -> np.ndarray:
    # Corners in local coordinates, clockwise from top-left.
    pts = np.array([[-bw / 2, -bh / 2], [bw / 2, -bh / 2], [bw / 2, bh / 2], [-bw / 2, bh / 2]], np.float32)
    for i in range(4):
        pts[i, 0] += rng.uniform(-perspective, perspective) * bw
        pts[i, 1] += rng.uniform(-perspective, perspective) * bh
    ca, sa = math.cos(angle), math.sin(angle)
    rot = np.array([[ca, -sa], [sa, ca]], np.float32)
    out = pts @ rot.T
    out[:, 0] += cx
    out[:, 1] += cy
    return out


def min_area_corners(quad: np.ndarray) -> np.ndarray:
    rect = cv2.minAreaRect(quad.astype(np.float32))
    pts = cv2.boxPoints(rect)
    # Rotate the free ordering from cv2 so the quad starts near the top-left.
    center = pts.mean(axis=0)
    angles = np.arctan2(pts[:, 1] - center[1], pts[:, 0] - center[0])
    order = np.argsort(angles)
    pts = pts[order]
    # angles ascending in image coords starts top-left going clockwise? Image y
    # points down, so ascending angle goes clockwise starting from top-left.
    return pts


def label_line(quad: np.ndarray, size: int) -> str:
    pts = min_area_corners(quad)
    coords = []
    for x, y in pts:
        coords.append(f"{min(1.0, max(0.0, x / size)):.5f} {min(1.0, max(0.0, y / size)):.5f}")
    return "0 " + " ".join(coords)


def make_sample(size: int, rng: random.Random) -> tuple[np.ndarray, list[str]]:
    canvas = make_background(size, rng)
    r = random.Random(rng.getrandbits(63))
    kind = r.choices(["cover", "spine", "cover", "spine", "two"], weights=[42, 42, 4, 4, 8])[0]
    labels: list[str] = []

    def place_cover(cx, cy, bw, skip_label=False):
        cover = load_cover(COVERS[r.randrange(len(COVERS))], r)
        aspect = cover.shape[0] / cover.shape[1]
        bh = bw * aspect * r.uniform(0.94, 1.04)
        angle = math.radians(r.uniform(-22, 22))
        persp = r.uniform(0.015, 0.055)
        quad = deformed_quad(cx, cy, bw, bh, angle, persp, r)
        box = (quad[:, 0].min(), quad[:, 1].min(), quad[:, 0].max(), quad[:, 1].max())
        if r.random() < 0.45:
            draw_hand(canvas, box, r.choice(["left", "left", "right", "bottom"]), r)
        mask = warp_rect(canvas, cover, quad, r)
        if not skip_label and mask.sum() > 255 * 60:
            labels.append(label_line(quad, size))

    def place_spine(cx, cy, sh, skip_label=False, bw_ratio=None):
        cover = load_cover(COVERS[r.randrange(len(COVERS))], r) if r.random() < 0.5 else None
        ratio = bw_ratio if bw_ratio is not None else r.uniform(0.11, 0.46)
        sw = max(18.0, sh * ratio)
        texture = make_spine(max(16, int(sw)), max(120, int(sh)), r, cover)
        angle = math.radians(r.uniform(-16, 16))
        persp = r.uniform(0.01, 0.04)
        quad = deformed_quad(cx, cy, sw, sh, angle, persp, r)
        box = (quad[:, 0].min(), quad[:, 1].min(), quad[:, 0].max(), quad[:, 1].max())
        if r.random() < 0.5:
            draw_hand(canvas, box, r.choice(["left", "left", "right", "bottom"]), r)
        mask = warp_rect(canvas, texture, quad, r)
        if not skip_label and mask.sum() > 255 * 80:
            labels.append(label_line(quad, size))

    if kind == "cover":
        place_cover(
            size * r.uniform(0.38, 0.62),
            size * r.uniform(0.4, 0.6),
            size * r.uniform(0.42, 0.68),
        )
    elif kind == "spine":
        sh = size * r.uniform(0.55, 0.9)
        place_spine(
            size * r.uniform(0.32, 0.68),
            size * r.uniform(0.44, 0.56),
            sh,
        )
    else:
        # Two books side by side on a shelf, or one behind the other.
        if r.random() < 0.6:
            ph = size * r.uniform(0.55, 0.7)
            place_spine(size * r.uniform(0.28, 0.38), size * 0.55, ph, bw_ratio=r.uniform(0.12, 0.28))
            place_spine(size * r.uniform(0.6, 0.74), size * 0.55, ph * r.uniform(0.85, 1.0), bw_ratio=r.uniform(0.12, 0.28))
        else:
            place_cover(size * r.uniform(0.36, 0.44), size * 0.56, size * r.uniform(0.35, 0.45))
            place_spine(size * r.uniform(0.6, 0.72), size * 0.56, size * r.uniform(0.5, 0.65))
    # Shadows and lighting already applied per object; finish with camera-ish
    # colour cast, brightness, blur, noise and JPEG-ish softening.
    img = canvas.astype(np.float32)
    exposure = r.uniform(0.55, 0.82) if r.random() < 0.35 else r.uniform(0.85, 1.12)
    img *= exposure
    cast = np.array([r.uniform(0.96, 1.06), r.uniform(0.97, 1.04), r.uniform(0.92, 1.06)], np.float32)
    img *= cast[None, None, :]
    if r.random() < 0.25:
        img = cv2.GaussianBlur(img, (0, 0), r.uniform(0.6, 1.6))
    img += np.random.default_rng(r.getrandbits(32)).normal(0, r.uniform(2, 6), img.shape)
    img = np.clip(img, 0, 255).astype(np.uint8)
    if r.random() < 0.4:
        ok, buf = cv2.imencode(".jpg", cv2.cvtColor(img, cv2.COLOR_RGB2BGR), [cv2.IMWRITE_JPEG_QUALITY, r.randint(62, 88)])
        if ok:
            img = cv2.cvtColor(cv2.imdecode(buf, cv2.IMREAD_COLOR), cv2.COLOR_BGR2RGB)
    return img, labels


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", type=Path, default=ROOT / "training/data/sivu")
    parser.add_argument("--train", type=int, default=2400)
    parser.add_argument("--val", type=int, default=240)
    parser.add_argument("--size", type=int, default=640)
    parser.add_argument("--seed", type=int, default=42)
    parser.add_argument("--real", type=Path, default=ROOT / "training/real")
    parser.add_argument("--real-repeat", type=int, default=2)
    args = parser.parse_args()

    if not COVERS:
        raise SystemExit("No demo covers found in public/demo/covers")
    out = args.out
    if out.exists():
        shutil.rmtree(out)
    for split in ("train", "val"):
        (out / "images" / split).mkdir(parents=True, exist_ok=True)
        (out / "labels" / split).mkdir(parents=True, exist_ok=True)
        count = args.train if split == "train" else args.val
        start = args.seed if split == "train" else args.seed + 10_000
        for i in range(count):
            rng = random.Random(start + i)
            img, labels = make_sample(args.size, rng)
            if not labels:
                # Regenerate deterministically until a book lands in the frame.
                img, labels = make_sample(args.size, random.Random(start + i + 500_000))
            if not labels:
                continue
            name = f"{split}_{i:05d}"
            Image.fromarray(img).save(out / "images" / split / f"{name}.jpg", quality=90)
            (out / "labels" / split / f"{name}.txt").write_text("\n".join(labels) + "\n")
    # Mix in real annotated photos when available.
    real_images = args.real / "images"
    real_labels = args.real / "labels"
    real_count = 0
    if real_images.exists():
        files = sorted(p for p in real_images.iterdir() if p.suffix.lower() in {".jpg", ".jpeg", ".png", ".webp"})
        for idx, src in enumerate(files):
            lbl = real_labels / f"{src.stem}.txt"
            if not lbl.exists() or not lbl.read_text().strip():
                continue
            split = "val" if idx % 7 == 0 else "train"
            if src.stem.startswith("zz_"):
                split = "train"
            copies = 1 if split == "val" else max(1, args.real_repeat)
            for copy in range(copies):
                prefix = "real" if copy == 0 else f"real{copy + 1}"
                dst_img = out / "images" / split / f"{prefix}_{src.stem}{src.suffix.lower()}"
                shutil.copy2(src, dst_img)
                shutil.copy2(lbl, out / "labels" / split / f"{prefix}_{src.stem}.txt")
            real_count += 1
    (out / "data.yaml").write_text(
        "path: " + str(out.resolve()) + "\n"
        "train: images/train\n"
        "val: images/val\n"
        "names:\n"
        "  0: book\n"
    )
    print(f"Dataset written to {out}: {args.train} train, {args.val} val, {real_count} real")


if __name__ == "__main__":
    main()
