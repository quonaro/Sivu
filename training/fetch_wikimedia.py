#!/usr/bin/env python3
"""Fetches real book photos from Wikimedia Commons for the Sivu dataset.

Only freely licensed photos (CC0 / Public domain / CC BY / CC BY-SA) with a
commercial+modification compatible licence are downloaded. Thumbnails are
sized for training (1280 px max) and metadata with attribution is kept in
meta.json. Everything stays under training/ (gitignored) and is used only for
local fine-tuning / evaluation.

Usage:
    python training/fetch_wikimedia.py --out training/real_raw
"""

from __future__ import annotations

import argparse
import hashlib
import html
import json
import re
import time
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from PIL import Image, ImageOps

ROOT = Path(__file__).resolve().parent.parent
UA = "SivuBookDataset/1.0 (local offline book app; training only)"
API = "https://commons.wikimedia.org/w/api.php"

# (category, max files) — picked for covers/spines in real hands and rooms.
CATEGORIES: list[tuple[str, int]] = [
    ("Category:Authors holding their book", 90),
    ("Category:People holding books", 45),
    ("Category:People holding books in the United States", 60),
    ("Category:People holding books in Ukraine", 20),
    ("Category:People holding books in China", 20),
    ("Category:People holding books in Taiwan", 20),
    ("Category:Smiling people holding books", 10),
    ("Category:Children holding books", 10),
    ("Category:Human hands holding books", 20),
    ("Category:People reading while holding books", 10),
    ("Category:Book spines", 130),
    ("Category:English-language book spines", 130),
    ("Category:Dutch-language book spines", 30),
    ("Category:Spines of paperbacks (bookbinding)", 70),
    ("Category:Spines of hardcovers (bookbinding)", 100),
    ("Category:Details of bookshelves", 80),
]

SKIP_TITLE = re.compile(
    r"(logo|sign|poster|painting|statue|sculpture|drawing|engraving|etching|manuscript|"
    r"qur|quran|bible|map|diagram|chart|illustration|cartoon|comic|stamp|coin|"
    r"bookplate|ex.?libris|screenshot|cover art|movie|film|game)",
    re.IGNORECASE,
)
ALLOWED_LICENSE = re.compile(r"^(CC0|Public domain|CC BY(-SA)?( \d\.\d)?$)", re.IGNORECASE)


def api(params: dict) -> dict:
    url = API + "?" + urllib.parse.urlencode(params)
    for attempt in range(5):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=35) as res:
                return json.load(res)
        except Exception as exc:  # noqa: BLE001
            wait = 4 + attempt * 4
            print(f"api retry in {wait}s: {exc}")
            time.sleep(wait)
    return {}


def clean(value: str | None) -> str:
    if not value:
        return ""
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", value))).strip()


def download(job: tuple[dict, Path], max_side: int) -> tuple[str, dict] | None:
    item, out = job
    dest = out / "candidates" / f"{item['id']}.jpg"
    tmp = out / "candidates" / f"{item['id']}.src"
    if dest.exists():
        return item["id"], item
    try:
        req = urllib.request.Request(item["thumb"], headers={"User-Agent": UA})
        with urllib.request.urlopen(req, timeout=20) as res:
            tmp.write_bytes(res.read(8_000_000))
        with Image.open(tmp) as im:
            im = ImageOps.exif_transpose(im).convert("RGB")
            im.thumbnail((max_side, max_side), Image.Resampling.LANCZOS)
            im.save(dest, "JPEG", quality=92)
        tmp.unlink(missing_ok=True)
        return item["id"], item
    except Exception as exc:  # noqa: BLE001
        print(f"skip {item['title']}: {exc}")
        tmp.unlink(missing_ok=True)
        dest.unlink(missing_ok=True)
        return None


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", type=Path, default=ROOT / "training/real_raw")
    parser.add_argument("--max-side", type=int, default=1280)
    parser.add_argument("--workers", type=int, default=6)
    args = parser.parse_args()
    (args.out / "candidates").mkdir(parents=True, exist_ok=True)
    meta_path = args.out / "wikimedia.json"
    existing: dict[str, dict] = json.loads(meta_path.read_text()) if meta_path.exists() else {}

    candidates: dict[str, dict] = {}
    for category, limit in CATEGORIES:
        got = 0
        cont: dict = {}
        while got < limit:
            params = {
                "action": "query",
                "format": "json",
                "generator": "categorymembers",
                "gcmtitle": category,
                "gcmtype": "file",
                "gcmlimit": "50",
                "prop": "imageinfo",
                "iiprop": "url|size|mime|extmetadata",
                "iiurlwidth": "1024",
                "iiextmetadatafilter": "LicenseShortName|Artist|ImageDescription",
            }
            params.update(cont)
            data = api(params)
            pages = data.get("query", {}).get("pages", {})
            if not pages:
                break
            for page in sorted(pages.values(), key=lambda p: p.get("index", 0)):
                if got >= limit:
                    break
                title = page.get("title", "")
                if SKIP_TITLE.search(title):
                    continue
                info = (page.get("imageinfo") or [{}])[0]
                if info.get("mime") not in {"image/jpeg", "image/png", "image/webp"}:
                    continue
                width, height = info.get("width") or 0, info.get("height") or 0
                if min(width, height) < 450 or max(width, height) > 12000:
                    continue
                if width and height and not (0.4 <= width / height <= 2.2):
                    continue
                md = info.get("extmetadata") or {}
                lic = clean(md.get("LicenseShortName", {}).get("value"))
                if not ALLOWED_LICENSE.match(lic) or re.search(r"\b(NC|ND)\b", lic):
                    continue
                thumb = info.get("thumburl") or info.get("url")
                if not thumb:
                    continue
                pid = hashlib.sha1(title.encode()).hexdigest()[:16]
                candidates[pid] = {
                    "id": pid,
                    "title": title,
                    "thumb": thumb,
                    "descriptionurl": info.get("descriptionurl"),
                    "width": width,
                    "height": height,
                    "license": lic,
                    "artist": clean(md.get("Artist", {}).get("value"))[:200],
                    "description": clean(md.get("ImageDescription", {}).get("value"))[:300],
                    "category": category,
                }
                got += 1
            if "continue" in data and got < limit:
                cont = data["continue"]
            else:
                break
            time.sleep(1.2)
        print(f"queued {category}: {got} (total {len(candidates)})", flush=True)
        time.sleep(1.0)

    jobs = []
    for pid, item in candidates.items():
        if pid in existing and (args.out / "candidates" / f"{pid}.jpg").exists():
            continue
        jobs.append((item, args.out))
    print(f"downloading {len(jobs)} new thumbnails", flush=True)
    done = 0
    with ThreadPoolExecutor(max_workers=args.workers) as pool:
        for res in pool.map(lambda job: download(job, args.max_side), jobs):
            if not res:
                continue
            pid, item = res
            existing[pid] = {k: v for k, v in item.items() if k != "thumb"}
            done += 1
            if done % 25 == 0:
                meta_path.write_text(json.dumps(existing, ensure_ascii=False, indent=1))
                print(f"downloaded {done}/{len(jobs)}", flush=True)
    meta_path.write_text(json.dumps(existing, ensure_ascii=False, indent=1))
    print(f"done: {done} new, {len(existing)} total in {args.out / 'candidates'}")


if __name__ == "__main__":
    main()
