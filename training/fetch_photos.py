#!/usr/bin/env python3
"""Fetches openly licensed real book photos for the Sivu dataset.

Uses the Openverse API (Flickr / Wikimedia / etc., commercial + modification
licences only) and stores images plus attribution metadata under
training/real_raw/ (gitignored). These photos are only used for local model
evaluation/fine-tuning and are never redistributed with the app.

Usage:
    python training/fetch_photos.py --out training/real_raw --per-query 36
"""

from __future__ import annotations

import argparse
import json
import time
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from PIL import Image, ImageOps

ROOT = Path(__file__).resolve().parent.parent
UA = "SivuTrainingDataset/1.0 (local training; offline book app)"

QUERIES = [
    "book in hand",
    "holding book",
    "person holding book",
    "book cover",
    "book spine",
    "bookshelf",
    "bookstore shelves",
    "library shelves books",
    "hardcover book",
    "paperback book",
    "book on table",
    "book stack",
    "bookshop",
    "reading a book hand",
]


def get(url: str, timeout: float = 15) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=timeout) as res:
        return res.read()


def fetch_json(url: str, attempts: int = 3) -> dict | None:
    for attempt in range(attempts):
        try:
            return json.loads(get(url, timeout=25))
        except (urllib.error.HTTPError, urllib.error.URLError, TimeoutError, json.JSONDecodeError):
            time.sleep(2 + attempt * 3)
    return None


def download(item: dict, out: Path, max_side: int) -> dict | None:
    uid = item["id"]
    dest = out / f"{uid}.jpg"
    tmp = out / f"{uid}.src"
    try:
        raw = get(item["url"])
        tmp.write_bytes(raw)
        with Image.open(tmp) as im:
            im = ImageOps.exif_transpose(im).convert("RGB")
            im.thumbnail((max_side, max_side), Image.Resampling.LANCZOS)
            im.save(dest, "JPEG", quality=91)
        tmp.unlink(missing_ok=True)
        return {
            "file": dest.name,
            "title": item.get("title"),
            "creator": item.get("creator"),
            "license": item.get("license"),
            "license_version": item.get("license_version"),
            "license_url": item.get("license_url"),
            "source": item.get("source"),
            "foreign_landing_url": item.get("foreign_landing_url"),
            "query": item.get("_query"),
            "width": item.get("width"),
            "height": item.get("height"),
            "attribution": item.get("attribution"),
        }
    except Exception as exc:  # noqa: BLE001 - skip broken / slow remote images
        print(f"skip {uid}: {exc}")
        tmp.unlink(missing_ok=True)
        dest.unlink(missing_ok=True)
        return None


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", type=Path, default=ROOT / "training/real_raw")
    parser.add_argument("--per-query", type=int, default=40)
    parser.add_argument("--max-side", type=int, default=1280)
    parser.add_argument("--pages", type=int, default=3)
    parser.add_argument("--workers", type=int, default=8)
    args = parser.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)
    meta_path = args.out / "meta.json"
    meta: dict[str, dict] = {}
    if meta_path.exists():
        meta = json.loads(meta_path.read_text())

    seen: set[str] = set(meta.keys())
    pending: list[dict] = []
    for query in QUERIES:
        got = 0
        for page in range(1, args.pages + 1):
            params = {
                "q": query,
                "license_type": "commercial,modification",
                "page_size": "20",
                "page": str(page),
            }
            data = fetch_json(
                "https://api.openverse.org/v1/images/?" + urllib.parse.urlencode(params)
            )
            if not data:
                break
            results = data.get("results", [])
            if not results:
                break
            for item in results:
                if got >= args.per_query:
                    break
                uid = item["id"]
                if uid in seen or item.get("mature"):
                    continue
                width, height = item.get("width") or 0, item.get("height") or 0
                if min(width, height) < 420 or max(width, height) > 12000:
                    continue
                if width and height and not (0.45 <= width / height <= 2.2):
                    continue
                seen.add(uid)
                item["_query"] = query
                pending.append(item)
                got += 1
            time.sleep(0.4)
            if got >= args.per_query:
                break
        print(f"queued {query}: {got} (total pending {len(pending)})", flush=True)

    fetched = 0
    with ThreadPoolExecutor(max_workers=args.workers) as pool:
        futures = [pool.submit(download, item, args.out, args.max_side) for item in pending]
        for future in futures:
            uid_meta = future.result()
            if uid_meta:
                meta[uid_meta["file"].removesuffix(".jpg")] = uid_meta
                fetched += 1
                if fetched % 25 == 0:
                    meta_path.write_text(json.dumps(meta, ensure_ascii=False, indent=1))
                    print(f"downloaded {fetched}/{len(pending)}", flush=True)
    meta_path.write_text(json.dumps(meta, ensure_ascii=False, indent=1))
    print(f"done: {fetched} new photos, {len(meta)} total in {args.out}")


if __name__ == "__main__":
    main()
