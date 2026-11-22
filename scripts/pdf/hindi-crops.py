"""PDF-003 — crop each Devanagari probe word out of a rendered hi PDF for visual review.

    python scripts/pdf/hindi-crops.py <pdf> <out-dir> <word> [<word> ...]

Needs PyMuPDF (pip install pymupdf) — evidence tooling only, never used by the
app, the build or npm test. Words are located through the PDF text layer, whose
Devanagari order is visual (a pre-base vowel sign such as ि comes out before its
consonant), so matching uses a consonant skeleton on both sides. For every word
it writes <out-dir>/<n>-<word>.png (300 dpi, small margin) and prints JSON with
the page, the bbox and the text-layer spelling it matched.
"""
import json
import re
import sys
import unicodedata
from collections import Counter

import pymupdf as fitz

DEVANAGARI_CONSONANT = re.compile(r"[ऄ-हक़-ॡॲ-ॿ]")


def skeleton(s):
    """Sorted consonants + independent vowels (order-free: reph and ि move visually)."""
    s = unicodedata.normalize("NFD", s)
    return "".join(sorted(DEVANAGARI_CONSONANT.findall(s)))


def overlap(a, b):
    """Shared minus unshared Devanagari code points (multisets) — ranks candidates with equal skeletons."""
    ca = Counter(c for c in unicodedata.normalize("NFD", a) if "ऀ" <= c <= "ॿ")
    cb = Counter(c for c in unicodedata.normalize("NFD", b) if "ऀ" <= c <= "ॿ")
    return sum((ca & cb).values()) - sum(((ca - cb) + (cb - ca)).values())


def main():
    sys.stdout.reconfigure(encoding="utf-8")  # Windows consoles default to a legacy code page
    pdf, out, words = sys.argv[1], sys.argv[2], sys.argv[3:]
    doc = fitz.open(pdf)
    results = []
    for n, word in enumerate(words, 1):
        target = skeleton(word)
        best = None  # (score, pno, rect, text) — equal skeleton, most shared code points
        for pno, page in enumerate(doc):
            for x0, y0, x1, y1, text, *_ in page.get_text("words"):
                core = re.sub(r"[^ऀ-ॿ]", "", text)
                if not core or skeleton(core) != target:
                    continue
                score = overlap(word, core)
                if best is None or score > best[0]:
                    best = (score, pno, fitz.Rect(x0, y0, x1, y1), text)
        hit = best[1:] if best else None
        rec = {"n": n, "word": word, "found": bool(hit)}
        if hit:
            pno, rect, text = hit
            clip = fitz.Rect(rect.x0 - 6, rect.y0 - 4, rect.x1 + 6, rect.y1 + 4)
            path = f"{out}/{n:02d}-{word}.png"
            doc[pno].get_pixmap(dpi=300, clip=clip).save(path)
            rec.update({"page": pno + 1, "bbox": [round(v, 1) for v in rect], "textLayer": text, "png": path})
        results.append(rec)
    print(json.dumps(results, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    main()
