# Detector: shrinking photos by averaging areas instead of bilinearly

A sheet of 15 wings (`pulawy/01_00_01/01_00_28/01_00_732.png`, 5782×3946) gave 5 detections. The photo is shrunk about 9 times
for the model, and bilinear shrinking (`cv2.INTER_LINEAR`, as Ultralytics does) reads only 2×2 source pixels for every pixel of
the model input: the thin veins break up and the noise stays. Shrinking by averaging areas (`cv2.INTER_AREA`) finds all 15.

**Decision**: the detector shrinks by averaging areas only when the photo is shrunk more than 4 times (scale < 0.25,
`AREA_SHRINK_BELOW` in `utils/yoloDetector.ts`), bilinearly otherwise: variant B below. Shrinking by areas at every scale
(variant A, commit 037aa0a) brought no gain at milder scales, and some photos of single wings lost their only detection.

Variant B was computed from the run of variant A. The code of variant B was then run on 3 079 of the photos (`pulawy`, the 2026
photos, BM, GR and ME, the last at scale 0.28, just above the threshold): the 319 photos shrunk more than 4 times gave exactly the
detections of variant A, the other 2 760 exactly those of `main`. `01_00_732.png`: 5 → 15.

## What was run

- **Code**: `utils/areaResize.ts` `shrinkAreaRGB` (the same float32 arithmetic as OpenCV; byte for byte equal to `cv2.INTER_AREA`
  on every case of `tests/detectorShrink.test.ts`), used by `utils/yoloDetector.ts` whenever the photo was shrunk (scale < 1) in commit 037aa0a.
- **Regression**: `bench/detector-regression.mjs` ran the app's own `utils/yoloDetector.ts` of `main` (86c75d1, bilinear) and of
  commit 037aa0a (variant A) side by side, in Chrome without a window, with `detector.onnx` sha256 `ba453a59…1c499d`, on **all 27 816 photos** of
  `bees/data/raw`: `pulawy`, `skrzydełka 2026 świętokrzyskie`, `skrzydła-BM` and every `*-wing-images`; 0 failures.
  `*.dw.png` are copies saved by IdentiFly (gray, often turned by 90°); they are counted, but shown apart in the reports.
- **Comparison**: `bench/detector-compare.mjs`; detections paired by the IoU of their rotated rectangles; the main detection is the
  most confident one, the one Process crops. Every lost and every new detection outside the Pulawy sheets was looked at
  (`bench/detector-crops.py`), and about 60 of the 496 new detections on the Pulawy sheets.
- **In the app** (dev server, the real upload and Detect): `01_00_732.png` shows 15 detections, one box on every wing (main: 5).

## Result: the gain is only where the photo is shrunk a lot

Main detection (the most confident) per photo, old → new, by the scale of the letterbox (min(640 / w, 640 / h)):

| scale | photos | where | mean Δ conf | better / worse by > 0.1 | photos without a detection old → new |
|---|---:|---|---:|---|---|
| < 0.2 | 319 | Pulawy sheets, 2026 photos, BM | **+0.082** | **43 / 0** | **19 → 0** |
| 0.2 – 0.35 | 1 171 | ME, RS, TR | 0.000 | 8 / 6 | 0 → 0 |
| 0.35 – 0.5 | 2 194 | ES, PT, TR | −0.000 | 9 / 13 | 0 → 0 |
| 0.5 – 0.7 | 1 841 | single wings | +0.001 | 15 / 12 | 1 → 0 |
| 0.7 – 1 | 22 251 | single wings, Pulawy crops | +0.000 | 122 / 95 | 12 → 13 |
| ≥ 1 (enlarged, unchanged) | 40 | | 0 | 0 / 0 | 4 → 4 |

Below 0.2 every change is a gain. From 0.2 up the changes go both ways and cancel out: the model sees a slightly different
picture, and detections near the threshold of 0.25 move over it in both directions.

### Variant A: areas whenever the photo is shrunk (commit 037aa0a)

Full report: [detector-downscale-all.md](detector-downscale-all.md).

- Pulawy: 1 088 → 1 582 detections, 496 new, all real wings; no wing lost (3 duplicate boxes on one wing disappeared).
- **GR-wing-images (768×576, scale 0.83): 7 photos lose their only detection**, all real wings that run out of the frame
  (old confidence 0.25 – 0.70); 4 other such photos get one.
- ME and RS (microscope circle, 2272×1704): 26 false boxes on the empty background disappear, 12 new false boxes appear.
- 185 paired detections lose more than 0.1 of confidence (worst 0.99 → 0.32), about as many gain as much; the box stays.

### Variant B: areas only when the photo is shrunk more than 4 times (scale < 0.25), bilinear otherwise (the code now)

Full report: [detector-downscale-below-0.25.md](detector-downscale-below-0.25.md). Computed from the same run: for a photo of scale
≥ 0.25 the detector does exactly what `main` does.

- Pulawy: the same 496 new wings, nothing lost, no confidence drop.
- 2026 photos (5184×3456): the main detection (0.99) is the same on every photo; second detections move both ways
  (6 fall by more than 0.1, e.g. 0.77 → 0.30, others rise, e.g. 0.29 → 0.46); one fragment of a wing at a corner is lost (0.29),
  four fragments at the edges are new.
- BM: one more duplicate box on a wing that is found anyway.
- Every photo of every `*-wing-images` folder (26 481) is unchanged.

[detector-downscale-below-0.5.md](detector-downscale-below-0.5.md) is the same with 0.5 (ES, PT, ME, RS also change).

## Notes on the bench

- One Chrome per worker: pages of one Chrome on one site share a renderer process and do not run in parallel.
- A worker restarts its Chrome every 200 photos: a page grows by about 1 GB an hour.
- The photos are served by Vite: `page.route` stalled for seconds with a dozen Chrome instances.
- The results are written through one open stream: `appendFileSync` closes the file after every line, and the virus scanner then
  reads the whole file again, which stalled the run once the results were 10 MB.
