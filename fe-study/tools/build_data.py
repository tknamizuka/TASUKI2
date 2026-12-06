#!/usr/bin/env python3
"""Build the question data for the FE / AP study app from IPA's published PDFs.

    python3 fe-study/tools/build_data.py [--cache DIR]

Downloads the question / answer PDFs from www.ipa.go.jp (cached), cuts every
question out as an image, and writes
    fe-study/data/index.js          exam list, answers, categories, layout
    fe-study/data/img/<exam>-<k>.webp   sprite of 10 questions each

Requires: pypdfium2, pdfplumber, pillow, numpy, and `pdftotext` (poppler).
"""
import argparse
import json
import os
import re
import subprocess
import sys
import time
import urllib.request

import numpy as np
from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import segment as S  # noqa: E402

BASE = "https://www.ipa.go.jp/shiken/mondai-kaiotu/"
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PER_SPRITE = 10

# (id, label, attachment dir, file stem, page on ipa.go.jp)
AM = [
    ("2019r01a", "令和元年度 秋期", "gmcbt8000000dict-att", "2019h31"),
    ("2019h31h", "平成31年度 春期", "gmcbt8000000ddiw-att", "2019h31"),
    ("2018h30a", "平成30年度 秋期", "gmcbt8000000f01f-att", "2018h30"),
    ("2018h30h", "平成30年度 春期", "gmcbt8000000fabr-att", "2018h30"),
    ("2017h29a", "平成29年度 秋期", None, "2017h29"),
    ("2017h29h", "平成29年度 春期", None, "2017h29"),
    ("2016h28a", "平成28年度 秋期", None, "2016h28"),
    ("2016h28h", "平成28年度 春期", None, "2016h28"),
    ("2015h27a", "平成27年度 秋期", None, "2015h27"),
    ("2015h27h", "平成27年度 春期", None, "2015h27"),
    ("2014h26a", "平成26年度 秋期", None, "2014h26"),
    ("2014h26h", "平成26年度 春期", None, "2014h26"),
    ("2013h25a", "平成25年度 秋期", None, "2013h25"),
    ("2013h25h", "平成25年度 春期", None, "2013h25"),
    ("2012h24a", "平成24年度 秋期", None, "2012h24"),
    ("2012h24h", "平成24年度 春期", None, "2012h24"),
    ("2011h23a", "平成23年度 秋期", None, "2011h23"),
    ("2011h23tokubetsu", "平成23年度 特別", None, "2011h23"),
    ("2010h22a", "平成22年度 秋期", None, "2010h22"),
    ("2010h22h", "平成22年度 春期", None, "2010h22"),
    ("2009h21a", "平成21年度 秋期", None, "2009h21"),
    ("2009h21h", "平成21年度 春期", None, "2009h21"),
]
# Public questions since the move to CBT (20 questions of 科目A per year).
# cats: first question number of マネジメント系 and ストラテジ系.
KOUKAI = [
    ("2026r08", "令和8年度 公開問題", (13, 16)),
    ("2025r07", "令和7年度 公開問題", (14, 16)),
    ("2024r06", "令和6年度 公開問題", (13, 15)),
    ("2023r05", "令和5年度 公開問題", (13, 15)),
]
# 応用情報技術者試験 午前: the 20 most recent published exams.
# Exam ids in the app are prefixed "ap-" so they never collide with FE ids.
AP = [
    ("2025r07a", "令和7年度 秋期", "2025r07"),
    ("2025r07h", "令和7年度 春期", "2025r07"),
    ("2024r06a", "令和6年度 秋期", "2024r06"),
    ("2024r06h", "令和6年度 春期", "2024r06"),
    ("2023r05a", "令和5年度 秋期", "2023r05"),
    ("2023r05h", "令和5年度 春期", "2023r05"),
    ("2022r04a", "令和4年度 秋期", "2022r04"),
    ("2022r04h", "令和4年度 春期", "2022r04"),
    ("2021r03a", "令和3年度 秋期", "2021r03"),
    ("2021r03h", "令和3年度 春期", "2021r03"),
    ("2020r02o", "令和2年度 10月", "2020r02"),
    ("2019r01a", "令和元年度 秋期", "2019h31"),
    ("2019h31h", "平成31年度 春期", "2019h31"),
    ("2018h30a", "平成30年度 秋期", "2018h30"),
    ("2018h30h", "平成30年度 春期", "2018h30"),
    ("2017h29a", "平成29年度 秋期", "2017h29"),
    ("2017h29h", "平成29年度 春期", "2017h29"),
    ("2016h28a", "平成28年度 秋期", "2016h28"),
    ("2016h28h", "平成28年度 春期", "2016h28"),
    ("2015h27a", "平成27年度 秋期", "2015h27"),
]
# Answer sheets published as an image (no text layer), transcribed by hand:
# 80 answers, then the first question number of M and of S.
MANUAL_ANS = {
    "2022r04h_ap_am_ans.pdf": (
        "アアウアアエエエイエイウアアエウイウイエ"
        "ウウウウアウアウアアイウイアエエウエアイ"
        "エウイウウエイアエアエアウアウエイアイア"
        "アエイウアアウウエエウウアウイエエアウエ", 51, 61),
}


def fetch(url, path):
    if os.path.exists(path) and os.path.getsize(path) > 0:
        return
    for attempt in range(4):
        try:
            with urllib.request.urlopen(url, timeout=60) as r, open(path, "wb") as f:
                f.write(r.read())
            time.sleep(0.3)
            return
        except Exception as e:  # noqa: BLE001
            if attempt == 3:
                raise
            print("retry", url, e)
            time.sleep(2 ** (attempt + 1))


def pdf_links(page_url, cache):
    """Map file name -> absolute URL for every PDF linked from an IPA page."""
    path = os.path.join(cache, "page_" + re.sub(r"\W", "_", page_url) + ".html")
    fetch(page_url, path)
    html = open(path, encoding="utf-8").read()
    return {m.rsplit("/", 1)[-1]: "https://www.ipa.go.jp" + m
            for m in re.findall(r'href="([^"]+\.pdf)"', html)}


def answers(pdf_path):
    manual = MANUAL_ANS.get(os.path.basename(pdf_path))
    if manual:
        letters, m, st = manual
        return {n: ("アイウエ".index(c), 0 if n < m else 1 if n < st else 2)
                for n, c in enumerate(letters, 1)}
    text = subprocess.run(["pdftotext", "-layout", pdf_path, "-"],
                          capture_output=True, text=True, check=True).stdout
    out = {}
    for n, a, c in re.findall(r"問\s*(\d+)\s+([アイウエ])(?:[ \t]+([ＴＭＳ]))?", text):
        out[int(n)] = ("アイウエ".index(a), "ＴＭＳ".index(c) if c else None)
    return out


def quantise(im):
    """Reduce to 4 grey levels. The light-grey band keeps figure shading
    (scanned at roughly 215-230) distinct from the white of the paper."""
    a = np.asarray(im)
    out = np.full(a.shape, 255, dtype="uint8")
    out[a < 238] = 200
    out[a < 175] = 85
    out[a < 95] = 0
    return Image.fromarray(out)


def write_exam(exam_id, images, out_dir):
    """Write sprites; return (width, [[sprite_y, height], ...])."""
    width = max(im.size[0] for im in images)
    layout = []
    for k in range(0, len(images), PER_SPRITE):
        group = images[k:k + PER_SPRITE]
        sheet = Image.new("L", (width, sum(im.size[1] for im in group)), 255)
        y = 0
        for im in group:
            sheet.paste(im, (0, y))
            layout.append([y, im.size[1]])
            y += im.size[1]
        quantise(sheet).save(os.path.join(out_dir, f"{exam_id}-{k // PER_SPRITE}.webp"),
                             "WEBP", lossless=True, method=6)
    return width, layout


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--cache", default=os.path.join(ROOT, ".cache"))
    ap.add_argument("--png", help="also write every question as DIR/<exam>/<NN>.png")
    args = ap.parse_args()
    os.makedirs(args.cache, exist_ok=True)
    out_dir = os.path.join(ROOT, "data", "img")
    os.makedirs(out_dir, exist_ok=True)

    jobs = []
    for exam_id, label, _, page in AM:
        links = pdf_links(f"{BASE}{page}.html", args.cache)
        jobs.append((exam_id, label, "am", links[f"{exam_id}_fe_am_qs.pdf"],
                     links[f"{exam_id}_fe_am_ans.pdf"], None, "fe"))
    for exam_id, label, cats in KOUKAI:
        links = pdf_links(f"{BASE}sg_fe/koukai/{exam_id}.html", args.cache)
        jobs.append((exam_id, label, "koukai", links[f"{exam_id}_fe_kamoku_a_qs.pdf"],
                     links[f"{exam_id}_fe_kamoku_a_ans.pdf"], cats, "fe"))
    for exam_id, label, page in AP:
        links = pdf_links(f"{BASE}{page}.html", args.cache)
        jobs.append((exam_id, label, "am", links[f"{exam_id}_ap_am_qs.pdf"],
                     links[f"{exam_id}_ap_am_ans.pdf"], None, "ap"))
    # newest first; within a year autumn (a) is later than spring (h) / 特別
    jobs.sort(key=lambda j: (j[6] == "fe", j[0][:4], j[0].endswith("a")), reverse=True)

    tpl = np.load(os.path.join(os.path.dirname(os.path.abspath(__file__)), "toi_template.npy"))
    exams = []
    for exam_id, label, kind, q_url, a_url, cats, fam in jobs:
        q_pdf = os.path.join(args.cache, q_url.rsplit("/", 1)[-1])
        a_pdf = os.path.join(args.cache, a_url.rsplit("/", 1)[-1])
        fetch(q_url, q_pdf)
        fetch(a_url, a_pdf)
        ans = answers(a_pdf)
        if kind == "am":
            images, sections = S.segment_scanned(q_pdf, tpl)
            expect = 80
            if all(ans[n][1] is not None for n in ans):
                cat = [ans[n][1] for n in range(1, expect + 1)]
            else:
                assert len(sections) == 3 and sections[0] == 0, (exam_id, sections)
                cat = [0 if i < sections[1] else 1 if i < sections[2] else 2 for i in range(expect)]
        else:
            images = S.segment_text(q_pdf)
            expect = 20
            cat = [0 if n < cats[0] else 1 if n < cats[1] else 2 for n in range(1, expect + 1)]
        assert len(images) == expect, (exam_id, len(images))
        assert sorted(ans) == list(range(1, expect + 1)), (exam_id, len(ans))
        if fam != "fe":
            exam_id = f"{fam}-{exam_id}"
        width, layout = write_exam(exam_id, images, out_dir)
        exams.append({
            "id": exam_id, "fam": fam, "label": label, "kind": kind, "w": width, "pdf": q_url,
            "q": [[ans[i + 1][0], cat[i], layout[i][0], layout[i][1]] for i in range(expect)],
        })
        if args.png:
            d = os.path.join(args.png, exam_id)
            os.makedirs(d, exist_ok=True)
            for i, im in enumerate(images, 1):
                im.save(os.path.join(d, f"{i:02d}.png"))
        print(exam_id, label, len(images), "questions",
              "T/M/S =", [cat.count(c) for c in range(3)], flush=True)

    with open(os.path.join(ROOT, "data", "index.js"), "w", encoding="utf-8") as f:
        f.write("// Generated by tools/build_data.py — do not edit.\n")
        f.write("// Each question: [answer 0-3 (ア-エ), field 0-2 (T/M/S), sprite y, height]\n")
        f.write("window.FE_DATA = ")
        json.dump({"perSprite": PER_SPRITE, "exams": exams}, f, ensure_ascii=False, separators=(",", ":"))
        f.write(";\n")
    print("total", sum(len(e["q"]) for e in exams), "questions")


if __name__ == "__main__":
    main()
