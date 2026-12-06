"""Split IPA FE exam PDFs into one image per question.

Scanned exams (2009-2019) have no text layer, so question starts are found by
matching the bold "問" glyph at the left margin of each text line.
"""
import numpy as np
import pypdfium2 as pdfium
from PIL import Image

DPI = 150
INK = 150          # pixel values below this are ink
EDGE = 0.045       # ignore this fraction of the page on every side (scan marks)
N = 24             # glyph template size


def render(page):
    return page.render(scale=DPI / 72, grayscale=True).to_pil().convert("L")


def runs(mask, min_gap):
    """Return [start, end) runs of True in a 1-D mask, merging gaps < min_gap."""
    out = []
    start = None
    for i, v in enumerate(mask):
        if v and start is None:
            start = i
        elif not v and start is not None:
            if out and start - out[-1][1] < min_gap:
                out[-1][1] = i
            else:
                out.append([start, i])
            start = None
    if start is not None:
        if out and start - out[-1][1] < min_gap:
            out[-1][1] = len(mask)
        else:
            out.append([start, len(mask)])
    return out


def page_bands(im):
    a = np.asarray(im)
    h, w = a.shape
    ink = a < INK
    ink[: int(h * EDGE)] = False
    ink[int(h * (1 - EDGE)):] = False
    ink[:, : int(w * EDGE)] = False
    ink[:, int(w * (1 - EDGE)):] = False
    rows = ink.sum(axis=1) >= 2
    bands = []
    for y0, y1 in runs(rows, 3):
        if y1 - y0 < 6:
            continue  # specks
        cr = runs(ink[y0:y1].sum(axis=0) >= 2, 3)
        big = [r for r in cr if r[1] - r[0] >= 5] or cr   # skip scan specks
        if not big:
            continue
        bands.append(dict(y0=y0, y1=y1, x0=big[0][0], x1=big[-1][1]))
    return ink, bands


def first_glyph(ink, b):
    """Normalised bitmap of the first glyph on a text line, or None.

    Sizes are in pixels at DPI=150, where a body-text character is ~21px.
    """
    y0, y1 = b["y0"], b["y1"]
    seg = ink[y0:y1, b["x0"]: b["x0"] + 40]
    cr = runs(seg.sum(axis=0) >= 1, 1)
    if not cr:
        return None
    c0, c1 = cr[0]
    if c1 - c0 < 13:
        return None
    rr = runs(seg[:, c0:min(c1, c0 + 20)].sum(axis=1) >= 1, 3)
    r0, r1 = rr[0]                  # top line only, if lines were merged
    if not 13 <= r1 - r0 <= 30:
        return None
    if c1 - c0 > 24:                # "問" touching the following digit:
        c1 = c0 + (r1 - r0)         # the glyph is square
    g = seg[r0:r1, c0:c1]
    g = Image.fromarray((g * 255).astype("uint8")).resize((N, N), Image.BILINEAR)
    return np.asarray(g, dtype=float) / 255


def similarity(g, tpl):
    a = g - g.mean()
    b = tpl - tpl.mean()
    d = np.sqrt((a * a).sum() * (b * b).sum())
    return float((a * b).sum() / d) if d else 0.0


def is_footer(b, w, h):
    cx = (b["x0"] + b["x1"]) / 2
    return b["y0"] > h * 0.86 and b["x1"] - b["x0"] < w * 0.2 and abs(cx - w / 2) < w * 0.08


def segment_scanned(pdf_path, tpl, thresh=0.3, sure_thresh=0.5, debug=None):
    """Return (questions, sections).

    questions: one PIL image per question, in order.
    sections: 0-based indexes of the questions that follow a boxed section
    header such as 「問51から問60までは，マネジメント系の問題です。」
    """
    pdf = pdfium.PdfDocument(pdf_path)
    pages = []
    for pi in range(len(pdf)):
        im = render(pdf[pi])
        w, h = im.size
        ink, bands = page_bands(im)
        bands = [b for b in bands if not is_footer(b, w, h)]
        glyphs = [first_glyph(ink, b) for b in bands]
        pages.append((im, bands, glyphs))

    # Scans differ in weight and sharpness, so refine the template per exam.
    good = [g for _, _, glyphs in pages for g in glyphs
            if g is not None and similarity(g, tpl) >= 0.55]
    if len(good) >= 20:
        tpl = np.mean(good, axis=0)

    questions, sections = [], []
    for pi, (im, bands, glyphs) in enumerate(pages):
        w, h = im.size
        sims = [similarity(g, tpl) if g is not None else 0.0 for g in glyphs]
        sure = [b["x0"] for b, s in zip(bands, sims) if s >= sure_thresh]
        if not sure or min(sure) > w * 0.2:
            continue  # cover / notes / blank pages
        # "問" always sits on the left margin; everything else is indented.
        left = min(sure)
        starts = [i for i, (b, s) in enumerate(zip(bands, sims))
                  if s >= thresh and b["x0"] <= left + 15]
        if debug is not None:
            debug.append((pi, len(starts), [(b["x0"] - left, b["y0"], round(s, 2))
                                            for b, s in zip(bands, sims) if b["x0"] <= left + 30]))
        head = bands[: starts[0]]
        if any(b["x1"] - b["x0"] > w * 0.6 and 40 <= b["y1"] - b["y0"] <= 60 for b in head):
            sections.append(len(questions))
        questions += crop_questions(im, bands, starts, left)
    return questions, sections


def crop_questions(im, bands, starts, left, pad=14):
    w, h = im.size
    right = max(b["x1"] for b in bands[starts[0]:])
    out = []
    # A thin band just above a question's first line is ruby (furigana) on that
    # line, so it belongs to that question, not to the end of the previous one.
    def ruby(i):
        return (i > 0 and bands[i - 1]["y1"] - bands[i - 1]["y0"] < 14
                and bands[i]["y0"] - bands[i - 1]["y1"] < 10)
    for k, si in enumerate(starts):
        ei = starts[k + 1] if k + 1 < len(starts) else len(bands)
        if ei < len(bands) and ei - 1 > si and ruby(ei):
            ei -= 1
        y0, y1 = bands[si - 1 if ruby(si) else si]["y0"], bands[ei - 1]["y1"]
        box = (max(left - pad, 0), max(y0 - pad, 0), min(right + pad, w), min(y1 + pad, h))
        out.append(im.crop(box))
    return out


def segment_text(pdf_path):
    """Same as segment_scanned, for PDFs with a text layer (2023-)."""
    import re
    import pdfplumber
    pdf = pdfium.PdfDocument(pdf_path)
    questions = []
    with pdfplumber.open(pdf_path) as pl:
        for pi, pg in enumerate(pl.pages):
            tops = [wd["top"] * DPI / 72 for wd in pg.extract_words()
                    if re.match(r"^問[0-9０-９]+$", wd["text"]) and wd["x0"] < 80]
            if not tops:
                continue
            im = render(pdf[pi])
            w, h = im.size
            _, bands = page_bands(im)
            bands = [b for b in bands if not is_footer(b, w, h)]
            starts = [min(i for i, b in enumerate(bands) if b["y1"] > t + 4) for t in tops]
            left = min(bands[i]["x0"] for i in starts)
            questions += crop_questions(im, bands, starts, left)
    return questions


def make_template(pdf_path, page_index):
    pdf = pdfium.PdfDocument(pdf_path)
    im = render(pdf[page_index])
    ink, bands = page_bands(im)
    return first_glyph(ink, bands[0])
