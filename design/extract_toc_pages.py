"""Derive heading page numbers from the rendered PDF for the manual TOC."""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

from pypdf import PdfReader


ROOT = Path(__file__).resolve().parent


def norm(text: str) -> str:
    text = text.replace("\u00ad", "")
    return re.sub(r"[\s\u3000\u00a0]+", "", text)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("pdf")
    ap.add_argument("--out", default=str(ROOT / "toc_pages.json"))
    ap.add_argument("--compare", default=None, help="Existing page map to verify against")
    args = ap.parse_args()

    headings = json.loads((ROOT / "headings.json").read_text(encoding="utf-8"))
    reader = PdfReader(args.pdf)
    pages = [norm(page.extract_text() or "") for page in reader.pages]
    print(f"PDF pages: {len(pages)}")

    anchor = "它的核心命题不是"
    body_start = None
    for i, txt in enumerate(pages):
        if anchor in txt:
            body_start = i
            break
    if body_start is None:
        print("ERROR: body anchor not found")
        sys.exit(1)
    print(f"Body starts at PDF page {body_start + 1}")

    page_map = {}
    prev = body_start
    missing = []
    for level, heading in headings:
        h = norm(heading)
        found = None
        for i in range(prev, len(pages)):
            if h in pages[i]:
                found = i
                break
        if found is None:
            missing.append(heading)
            page_map[heading] = None
            print(f"  MISSING: {heading}")
            continue
        page_map[heading] = found + 1
        prev = found

    Path(args.out).write_text(json.dumps(page_map, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"Wrote {args.out}; found {len(headings) - len(missing)}/{len(headings)} headings")
    for level, heading in headings:
        print(f"  {'  ' if level == 2 else ''}{page_map.get(heading)}  {heading}")

    if args.compare:
        expected = json.loads(Path(args.compare).read_text(encoding="utf-8"))
        diffs = []
        for _, heading in headings:
            if expected.get(heading) != page_map.get(heading):
                diffs.append((heading, expected.get(heading), page_map.get(heading)))
        if diffs:
            print("DIFFS vs expected:")
            for h, a, b in diffs:
                print(f"  {h}: {a} -> {b}")
            sys.exit(2)
        print("Page map verified: no diffs.")


if __name__ == "__main__":
    main()
