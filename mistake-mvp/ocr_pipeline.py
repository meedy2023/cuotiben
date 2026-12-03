"""版面切题管线（离线，本地运行）——只做定位，不对手写体下结论

用法：
    python ocr_pipeline.py <图片路径> [--out result.json] [--band 300]

输出结构：
    { "image": ..., "size": [w,h], "sections": [...], "items": [...] }
每项 item 含题号、y 区间、印刷题干、低置信手写行、红笔连通域标记、原始 OCR 行。

职责边界（参考语文生字拍照识错方案的实测结论）：
    本地 RapidOCR 对印刷体行定位有效，但对小学生手写英文几乎不可用（会把整行并成一团，
    "schllobag" / "Issit a pencil?" 这类连写无法逐字母还原）。因此本脚本只负责：
      (1) 找出大题与小题的 y 区间，供前端按块裁图；
      (2) 抽出红笔连通域，标记「哪些题被批改过」；
      (3) 给出印刷题干的粗略文本，作为视觉模型提示词的上下文。
    真正的手写识别、红笔语义判别（红勾=对 / 红叉红圈=错）、错因分类由 ocr.js 调用
    视觉大模型完成，结果经词表校正后进入只读核对页，家长勾选确认才入库。

设计要点：
1. 分带平铺 OCR：整页直接识别时手写体容易被并成一行，按 300px 横带切分后定位粒度更细。
2. 红笔连通域：细笔画的 -2/-4 数字识别不可靠，改为「红色连通域 + 题块归属」，
   只把「该题被批改过」当结构化信号，扣分数字仅作参考，不进产品、不参与掌握度计算。
3. 题号切块：用行首编号正则把行聚合成小题，不依赖固定模板，换一张卷子也能用。
4. 所有结果都是「候选」，必须由人确认后才进错题库——任何 OCR 都不直接下结论。

本次两页作业的最终逐题真值见 ocr_recognized.json（视觉识别 + 红笔语义复核），
并已同步进 data.js 的 SEED_MISTAKES。
"""
import argparse
import json
import re
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageEnhance

try:
    from rapidocr_onnxruntime import RapidOCR
except ImportError:
    print("缺少依赖：python -m pip install rapidocr_onnxruntime", file=sys.stderr)
    raise

ENGINE = None


def engine():
    global ENGINE
    if ENGINE is None:
        ENGINE = RapidOCR()
    return ENGINE


def box_xy(box):
    xs = [float(p[0]) for p in box]
    ys = [float(p[1]) for p in box]
    return min(xs), min(ys), max(xs), max(ys)


def ocr_array(arr):
    res, _ = engine()(arr)
    out = []
    for box, text, score in res or []:
        x0, y0, x1, y1 = box_xy(box)
        out.append({
            "text": str(text).strip(),
            "score": round(float(score), 3),
            "x0": round(x0, 1), "y0": round(y0, 1),
            "x1": round(x1, 1), "y1": round(y1, 1)
        })
    return out


def ocr_tiled(im, band_h=300, overlap=45):
    """按横带平铺识别，坐标还原到原图，并按 y 位置去重。"""
    W, H = im.size
    base = np.asarray(im.convert("RGB"))
    lines = []
    y = 0
    while y < H:
        top = max(0, y - overlap)
        bottom = min(H, y + band_h + overlap)
        band = base[top:bottom, 0:W]
        for ln in ocr_array(band):
            ln["y0"] += top
            ln["y1"] += top
            lines.append(ln)
        if bottom >= H:
            break
        y += band_h
    lines.sort(key=lambda l: (l["y0"], l["x0"]))
    merged = []
    for ln in lines:
        dup = False
        for prev in merged:
            same_row = abs(((ln["y0"] + ln["y1"]) / 2) - ((prev["y0"] + prev["y1"]) / 2)) < 11
            x_overlap = min(ln["x1"], prev["x1"]) - max(ln["x0"], prev["x0"]) > 8
            similar = ln["text"] == prev["text"] or (
                ln["text"] in prev["text"] or prev["text"] in ln["text"])
            if same_row and x_overlap and similar:
                if ln["score"] > prev["score"]:
                    prev.update(ln)
                dup = True
                break
        if not dup:
            merged.append(ln)
    merged.sort(key=lambda l: (l["y0"], l["x0"]))
    return merged


def red_mask_image(im):
    """抽取红笔像素，生成白底黑字图，便于单独识别 -2 / -4 之类扣分。"""
    a = np.asarray(im.convert("RGB")).astype(np.int16)
    r, g, b = a[:, :, 0], a[:, :, 1], a[:, :, 2]
    mask = (r > 105) & (r > g * 1.30) & (r > b * 1.30) & ((r - g) > 30)
    out = np.full((a.shape[0], a.shape[1], 3), 255, dtype=np.uint8)
    out[mask] = [20, 20, 20]
    return Image.fromarray(out), mask


def dilate(mask, k=1, radius=2):
    d = mask.copy()
    for _ in range(k):
        acc = np.zeros_like(d)
        for dy in range(-radius, radius + 1):
            for dx in range(-radius, radius + 1):
                acc |= np.roll(np.roll(d, dy, 0), dx, 1)
        d = acc
    return d


def red_components(mask, scale=4, min_area=12):
    """在缩小图上做连通域，定位红笔笔画（叉、勾、圈、扣分数字）的位置。"""
    from collections import deque
    small = dilate(mask, k=1, radius=1)[::scale, ::scale]
    H, W = small.shape
    seen = np.zeros_like(small, dtype=bool)
    comps = []
    for y in range(H):
        for x in range(W):
            if not small[y, x] or seen[y, x]:
                continue
            q = deque([(y, x)])
            seen[y, x] = True
            pts = []
            while q:
                cy, cx = q.popleft()
                pts.append((cy, cx))
                for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1), (1, 1), (-1, -1), (1, -1), (-1, 1)):
                    ny, nx = cy + dy, cx + dx
                    if 0 <= ny < H and 0 <= nx < W and small[ny, nx] and not seen[ny, nx]:
                        seen[ny, nx] = True
                        q.append((ny, nx))
            if len(pts) < min_area:
                continue
            ys = [p[0] for p in pts]
            xs = [p[1] for p in pts]
            comps.append({
                "x0": min(xs) * scale, "y0": min(ys) * scale,
                "x1": (max(xs) + 1) * scale, "y1": (max(ys) + 1) * scale,
                "area": len(pts) * scale * scale
            })
    comps.sort(key=lambda c: (c["y0"], c["x0"]))
    return comps


def red_stats(im, y0, y1, x0=0, x1=None):
    _, mask = RED_CACHE
    if x1 is None:
        x1 = mask.shape[1]
    a, b = max(0, int(y0)), min(mask.shape[0], int(y1))
    c, d = max(0, int(x0)), min(mask.shape[1], int(x1))
    if b <= a or d <= c:
        return 0, 0.0
    region = mask[a:b, c:d]
    return int(region.sum()), float(region.mean())


RED_CACHE = (None, None)

SECTION_RE = re.compile(r"^\s*(\d{1,2})\s*[.、]\s*(Look|Read|Guess|根据|选词|Read\s+and|Guess\s+and)", re.I)
ITEM_RE = re.compile(r"^\s*(?:[（(]?(\d{1,2})[)）]?\s*[.、]?|(\d{1,2})\s*[.、])\s*(.*)$")
DEDUCTION_RE = re.compile(r"[-—–~]\s*(\d{1,2})|(\d{1,2})\s*[-—–~]")


def segment_items(lines, im):
    """按行首题号把 OCR 行聚合成小题块，并附上红笔统计。"""
    sections, items = [], []
    cur = None
    for ln in lines:
        txt = ln["text"]
        if SECTION_RE.match(txt):
            sections.append({"y": ln["y0"], "title": txt})
            cur = None
            continue
        m = ITEM_RE.match(txt)
        is_new = False
        no = None
        if m:
            no = int(m.group(1) or m.group(2))
            rest = (m.group(3) or "").strip()
            # 行首编号 + 后面还有内容，才认为是新小题；单独一个数字也接受
            is_new = True
        elif re.match(r"^\s*(?:[（(]\d{1,2}[)）]|\d{1,2}\s*[.、])", txt):
            is_new = True
            mm = re.search(r"\d{1,2}", txt)
            no = int(mm.group()) if mm else None
        if is_new:
            cur = {
                "no": no, "y0": ln["y0"], "y1": ln["y1"],
                "lines": [], "section": sections[-1]["title"] if sections else ""
            }
            items.append(cur)
        if cur is None:
            cur = {"no": None, "y0": ln["y0"], "y1": ln["y1"], "lines": [], "section": ""}
            items.append(cur)
        cur["lines"].append(ln)
        cur["y1"] = max(cur["y1"], ln["y1"])

    for it in items:
        red_px, red_ratio = red_stats(im, it["y0"] - 6, it["y1"] + 6)
        it["red_pixels"] = red_px
        it["red_ratio"] = round(red_ratio, 4)
        printed, handwriting = [], []
        for ln in it["lines"]:
            (printed if ln["score"] >= 0.75 else handwriting).append(ln["text"])
        it["printed"] = " ".join(printed).strip()
        it["low_confidence"] = " ".join(handwriting).strip()
        it["raw"] = [{"t": l["text"], "s": l["score"], "y": l["y0"]} for l in it["lines"]]
        del it["lines"]
    return sections, items


def extract(path, band=300):
    global RED_CACHE
    im = Image.open(path).convert("RGB")
    im = ImageEnhance.Contrast(im).enhance(1.1)
    red_img, mask = red_mask_image(im)
    RED_CACHE = (red_img, mask)
    lines = ocr_tiled(im, band_h=band)

    # 红笔笔画细，先膨胀加粗再识别；扣分数字属低置信参考，不进业务指标
    thick = dilate(mask, k=2, radius=2)
    thick_img_arr = np.full((*thick.shape, 3), 255, dtype=np.uint8)
    thick_img_arr[thick] = [0, 0, 0]
    red_lines = ocr_tiled(Image.fromarray(thick_img_arr), band_h=band)
    deductions = []
    for ln in red_lines:
        for m in DEDUCTION_RE.finditer(ln["text"]):
            value = int(m.group(1) or m.group(2))
            deductions.append({"value": value, "y": ln["y0"], "x": ln["x0"], "raw": ln["text"]})

    comps = red_components(mask)
    sections, items = segment_items(lines, im)
    for it in items:
        y0, y1 = it["y0"] - 12, it["y1"] + 12
        it["deductions"] = [d["value"] for d in deductions if y0 <= d["y"] <= y1]
        it["red_marks"] = [c for c in comps if y0 <= (c["y0"] + c["y1"]) / 2 <= y1]
        it["red_text"] = [ln["text"] for ln in red_lines if y0 <= ln["y0"] <= y1]
    return {
        "image": str(path),
        "size": [im.width, im.height],
        "ocr_lines": len(lines),
        "red_lines": len(red_lines),
        "red_components": len(comps),
        "sections": sections,
        "deductions": deductions,
        "red_components_detail": comps,
        "items": items
    }


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("images", nargs="+")
    ap.add_argument("--out", default=None)
    ap.add_argument("--band", type=int, default=300)
    args = ap.parse_args()
    results = [extract(Path(p), args.band) for p in args.images]
    payload = {"pages": results, "note": "OCR 结果均为候选，须人工确认后方可入库"}
    text = json.dumps(payload, ensure_ascii=False, indent=2)
    if args.out:
        Path(args.out).write_text(text, encoding="utf-8")
        print("written:", args.out)
    else:
        print(text)


if __name__ == "__main__":
    main()
