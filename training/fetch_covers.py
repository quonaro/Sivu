#!/usr/bin/env python3
"""Downloads clean digital book covers from Open Library for cover restoration training.

Saves large covers into ``training/covers/`` (gitignored) with a JSON index of
title/author attribution. Covers stay local: dataset and weights never leave the
machine. Internet Archive / Open Library cover images are used only as training
targets, not redistributed with the app.

Usage:
    python training/fetch_covers.py --count 4000
"""

from __future__ import annotations

import argparse
import json
import random
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

import requests
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "training/covers"
SEARCH = "https://openlibrary.org/search.json"
COVER = "https://covers.openlibrary.org/b/id/{id}-L.jpg"

SUBJECTS = [
    "fiction",
    "fantasy",
    "science_fiction",
    "mystery",
    "romance",
    "classics",
    "history",
    "biography",
    "poetry",
    "adventure",
    "thriller",
    "horror",
    "philosophy",
    "psychology",
    "drama",
    "children's_fiction",
    "short_stories",
    "literary_criticism",
    "science",
    "travel",
]


def collect_ids(limit: int) -> list[dict]:
    """Collects unique cover ids over several subjects and pages, newest first."""
    session = requests.Session()
    session.headers["User-Agent"] = "SivuCoverResearch/1.0 (local training)"
    docs: dict[int, dict] = {}
    page = 1
    while len(docs) < limit and page <= 40:
        for subject in SUBJECTS:
            if len(docs) >= limit:
                break
            params = {
                "q": f"subject:{subject}",
                "fields": "cover_i,title,author_name,language",
                "limit": 100,
                "page": page,
            }
            try:
                res = session.get(SEARCH, params=params, timeout=20)
                res.raise_for_status()
                found = res.json().get("docs", [])
            except Exception as exc:  # network hiccup: move on to the next subject
                print(f"search failed ({subject} p{page}): {exc}")
                continue
            for doc in found:
                cover = doc.get("cover_i")
                if cover and cover not in docs:
                    docs[cover] = {
                        "title": doc.get("title", ""),
                        "author": ", ".join((doc.get("author_name") or [])[:2]),
                        "language": (doc.get("language") or [])[:2],
                        "subject": subject,
                    }
            time.sleep(0.15)
        page += 1
        print(f"page {page}: {len(docs)} unique cover ids")
    return [{"id": cid, **meta} for cid, meta in docs.items()]


def download_one(entry: dict, folder: Path) -> bool:
    cid = entry["id"]
    path = folder / f"{cid}.jpg"
    if path.exists() and path.stat().st_size > 4000:
        return True
    try:
        res = requests.get(
            COVER.format(id=cid),
            headers={"User-Agent": "SivuCoverResearch/1.0 (local training)"},
            timeout=25,
            allow_redirects=True,
        )
        if res.status_code != 200 or len(res.content) < 4000:
            return False
        data = res.content
        with Image.open(__import__("io").BytesIO(data)) as im:
            w, h = im.size
            # Need enough detail for a 384x576 training target.
            if w < 240 or h < 320 or h < w:
                return False
        path.write_bytes(data)
        return True
    except Exception:
        return False


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--count", type=int, default=4000)
    parser.add_argument("--scan", type=int, default=6500)
    args = parser.parse_args()
    OUT.mkdir(parents=True, exist_ok=True)

    entries = collect_ids(args.scan)
    random.Random(7).shuffle(entries)
    print(f"collected {len(entries)} candidates, downloading up to {args.count}")

    ok: dict[int, dict] = {}
    with ThreadPoolExecutor(max_workers=16) as pool:
        futures = {pool.submit(download_one, entry, OUT): entry for entry in entries}
        for i, future in enumerate(as_completed(futures), 1):
            entry = futures[future]
            try:
                if future.result():
                    ok[entry["id"]] = entry
            except Exception:
                pass
            if i % 500 == 0:
                print(f"checked {i}, kept {len(ok)}")
            if len(ok) >= args.count:
                break

    index_path = OUT / "attribution.json"
    existing = {}
    if index_path.exists():
        try:
            existing = json.loads(index_path.read_text())
        except Exception:
            existing = {}
    existing.update({str(k): v for k, v in ok.items()})
    index_path.write_text(json.dumps(existing, ensure_ascii=False, indent=1))
    print(f"kept {len(ok)} covers in {OUT}")


if __name__ == "__main__":
    main()
