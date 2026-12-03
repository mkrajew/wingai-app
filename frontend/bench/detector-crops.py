"""Crops of the detections that differ between the two versions of the detector, to look at them.

    uv run --no-project --with opencv-python-headless --with numpy python -I bench/detector-crops.py <out folder of the run> [kind]

Reads <out>/cases.json (written by bench/detector-compare.mjs). kind is "gained" (default) or "lost". For every such detection it cuts
the photo around it (with a margin), draws the detection (green: new version, red: old version) and puts the crops on contact
sheets <out>/crops-<kind>-NN.jpg, 4 x 4 crops of 360 px, each with its number and confidence ("dup": a second box over an object that
both versions found); <out>/crops-<kind>.txt says which photo a number is.
"""
import json
import sys
from pathlib import Path

import cv2
import numpy as np

out = Path(sys.argv[1])
kind = sys.argv[2] if len(sys.argv) > 2 else "gained"
cases = json.loads((out / "cases.json").read_text(encoding="utf-8"))
data = Path(cases["data"])
CELL, COLS, ROWS = 360, 4, 4
color = (0, 200, 0) if kind == "gained" else (0, 0, 230)

tiles, index = [], []
for case in cases["cases"]:
    dets = case[kind]
    if not dets:
        continue
    # IMREAD_COLOR turns a JPEG by its EXIF orientation, as the browser does
    img = cv2.imdecode(np.fromfile(data / case["path"], dtype=np.uint8), cv2.IMREAD_COLOR)
    if img.shape[1] != case["w"] or img.shape[0] != case["h"]:
        print(f"{case['path']}: the browser saw {case['w']}x{case['h']}, OpenCV {img.shape[1]}x{img.shape[0]}")
    for d in dets:
        pts = np.array(d["corners"], dtype=np.float32)
        x1, y1 = pts.min(axis=0)
        x2, y2 = pts.max(axis=0)
        side = max(x2 - x1, y2 - y1) * 1.3
        cx, cy = (x1 + x2) / 2, (y1 + y2) / 2
        a, b = int(max(0, cx - side / 2)), int(max(0, cy - side / 2))
        c, e = int(min(img.shape[1], cx + side / 2)), int(min(img.shape[0], cy + side / 2))
        crop = img[b:e, a:c].copy()
        if crop.size == 0:
            continue
        scale = CELL / max(crop.shape[:2])
        crop = cv2.resize(crop, (max(1, round(crop.shape[1] * scale)), max(1, round(crop.shape[0] * scale))), interpolation=cv2.INTER_AREA)
        poly = ((pts - [a, b]) * scale).round().astype(np.int32)
        cv2.polylines(crop, [poly], True, color, 2)
        tile = np.full((CELL, CELL, 3), 255, np.uint8)
        tile[: crop.shape[0], : crop.shape[1]] = crop
        n = len(tiles)
        # a duplicate is a second box over an object that both versions found
        label = f"{n} {d['conf']:.2f}{' dup' if d.get('dup') else ''}"
        cv2.putText(tile, label, (6, CELL - 10), cv2.FONT_HERSHEY_SIMPLEX, 0.8, (0, 0, 0), 4)
        cv2.putText(tile, label, (6, CELL - 10), cv2.FONT_HERSHEY_SIMPLEX, 0.8, (255, 255, 255), 2)
        tiles.append(tile)
        index.append(f"{n}\t{d['conf']:.3f}{' dup' if d.get('dup') else ''}\t{case['path']}\t({round(d['cx'])}, {round(d['cy'])})")

for s in range(0, len(tiles), COLS * ROWS):
    chunk = tiles[s : s + COLS * ROWS]
    chunk += [np.full((CELL, CELL, 3), 255, np.uint8)] * (COLS * ROWS - len(chunk))
    rows = [np.hstack(chunk[r * COLS : (r + 1) * COLS]) for r in range(ROWS)]
    cv2.imwrite(str(out / f"crops-{kind}-{s // (COLS * ROWS):02d}.jpg"), np.vstack(rows), [cv2.IMWRITE_JPEG_QUALITY, 85])
(out / f"crops-{kind}.txt").write_text("\n".join(index) + "\n", encoding="utf-8")
print(f"{len(tiles)} crops of {kind} detections on {(len(tiles) + COLS * ROWS - 1) // (COLS * ROWS)} sheets in {out}")
