# Detector: bilinear vs area shrinking, regression over all photos

- old: `main` 86c75d15ed34 (bilinear, as Ultralytics); new: 90141ffc6999 (frontend/src tree 84435e1fa204; shrinking by areas)
- **variant: areas only when the photo is shrunk to less than 0.25 of its size; for the other photos "new" is the old result**
- model: `detector.onnx` sha256 ba453a597e59cf5f91855e854159bf7ea728e5c59f8ebc83630cd42f7d1c499d
- data: `bees/data/raw`, 27816 photos compared, 0 failed
- both versions are the app's own `utils/yoloDetector.ts`, run in Chrome without a window (bench/detector-regression.mjs); the detector keeps detections of 0.25 and more
- detections are paired by the IoU of the rotated rectangles (>= 0.5); "lost" = a detection of the old version without a pair and without any detection of the new version over it (under 0.25 now), "new" = the same the other way round; a box without a pair that lies over a paired one (IoU >= 0.5) is a duplicate: a second box on the same object
- main detection = the most confident (what Process crops): "same" IoU >= 0.9, "shifted" the same object with IoU < 0.9, "other" another object

## Summary per folder

| folder | photos | > 640 px | detections old → new | photos fewer / more | photos with lost / new | lost / new detections | duplicate boxes gone / new | main same / shifted / other / lost / gained | mean main conf old → new | paired: mean Δconf, drops > 0.05 / > 0.1, worst | ms old → new |
|---|---:|---:|---|---|---|---|---|---|---|---|---|
| pulawy | 1054 | 1054 | 1088 → 1584 | 0 / 42 | 0 / 42 | 0 / 496 | 0 / 0 | 1019 / 0 / 16 / 0 / 19 | 0.974 → 0.984 | +0.030, 0 / 0, 0.000 | 780 → 785 |
| skrzydełka 2026 świętokrzyskie (.dw.png) | 42 | 42 | 74 → 75 | 1 / 2 | 0 / 1 | 0 / 1 | 1 / 1 | 42 / 0 / 0 / 0 / 0 | 0.990 → 0.987 | -0.010, 6 / 3, -0.470 | 1325 → 1595 |
| skrzydełka 2026 świętokrzyskie (JPG) | 45 | 45 | 76 → 77 | 2 / 3 | 1 / 3 | 1 / 3 | 1 / 0 | 45 / 0 / 0 / 0 / 0 | 0.990 → 0.990 | -0.000, 4 / 3, -0.238 | 1335 → 1531 |
| skrzydła-BM (.dw.png) | 125 | 125 | 125 → 126 | 0 / 1 | 0 / 0 | 0 / 0 | 0 / 1 | 125 / 0 / 0 / 0 / 0 | 0.985 → 0.986 | +0.001, 1 / 0, -0.069 | 1272 → 1578 |
| skrzydła-BM (JPG) | 69 | 65 | 66 → 66 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 65 / 0 / 0 / 0 / 0 | 0.988 → 0.987 | +0.001, 0 / 0, -0.009 | 1070 → 1463 |
| AT-wing-images (.dw.png) | 198 | 198 | 198 → 198 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 198 / 0 / 0 / 0 / 0 | 0.990 → 0.990 | +0.000, 0 / 0, 0.000 | 713 → 713 |
| ES-wing-images (.dw.png) | 2563 | 2562 | 2579 → 2579 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 2563 / 0 / 0 / 0 / 0 | 0.987 → 0.987 | +0.000, 0 / 0, 0.000 | 745 → 745 |
| GR-wing-images (.dw.png) | 1444 | 1444 | 1457 → 1457 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 1437 / 0 / 0 / 0 / 0 | 0.956 → 0.956 | +0.000, 0 / 0, 0.000 | 1045 → 1045 |
| HR-wing-images (.dw.png) | 6103 | 6102 | 6131 → 6131 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 6102 / 0 / 0 / 0 / 0 | 0.986 → 0.986 | +0.000, 0 / 0, 0.000 | 1093 → 1093 |
| HU-wing-images (.dw.png) | 426 | 426 | 428 → 428 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 426 / 0 / 0 / 0 / 0 | 0.987 → 0.987 | +0.000, 0 / 0, 0.000 | 1099 → 1099 |
| MD-wing-images (.dw.png) | 263 | 263 | 263 → 263 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 263 / 0 / 0 / 0 / 0 | 0.988 → 0.988 | +0.000, 0 / 0, 0.000 | 1090 → 1090 |
| ME-wing-images (.dw.png) | 300 | 300 | 352 → 352 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 300 / 0 / 0 / 0 / 0 | 0.989 → 0.989 | +0.000, 0 / 0, 0.000 | 1122 → 1122 |
| PL-wing-images (.dw.png) | 5955 | 5922 | 6006 → 6006 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 5953 / 0 / 0 / 0 / 0 | 0.984 → 0.984 | +0.000, 0 / 0, 0.000 | 985 → 985 |
| PT-wing-images (.dw.png) | 960 | 960 | 962 → 962 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 960 / 0 / 0 / 0 / 0 | 0.988 → 0.988 | +0.000, 0 / 0, 0.000 | 794 → 794 |
| RO-wing-images (.dw.png) | 6498 | 6498 | 6546 → 6546 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 6495 / 0 / 0 / 0 / 0 | 0.986 → 0.986 | +0.000, 0 / 0, 0.000 | 704 → 704 |
| RS-wing-images (.dw.png) | 299 | 299 | 365 → 365 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 299 / 0 / 0 / 0 / 0 | 0.987 → 0.987 | +0.000, 0 / 0, 0.000 | 970 → 970 |
| SI-wing-images (.dw.png) | 835 | 834 | 839 → 839 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 835 / 0 / 0 / 0 / 0 | 0.983 → 0.983 | +0.000, 0 / 0, 0.000 | 964 → 964 |
| TR-wing-images (.dw.png) | 637 | 637 | 646 → 646 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 637 / 0 / 0 / 0 / 0 | 0.988 → 0.988 | +0.000, 0 / 0, 0.000 | 1106 → 1106 |
| **all *-wing-images** | 26481 | 26445 | 26772 → 26772 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 26468 / 0 / 0 / 0 / 0 | 0.984 → 0.984 | +0.000, 0 / 0, 0.000 | 919 → 919 |
| **all** | 27816 | 27776 | 28201 → 28700 | 3 / 48 | 1 / 46 | 1 / 500 | 2 / 2 | 27764 / 0 / 16 / 0 / 19 | 0.984 → 0.984 | +0.001, 11 / 6, -0.470 | 917 → 920 |

Paired detections: 28198, 0.0% lose more than 0.05 of confidence. Photos with fewer detections: 3 (0.0%); with more: 48 (0.2%).

## Photos where a detection disappeared (1)

- `skrzydełka 2026 świętokrzyskie/IMG_6488.JPG` (5184×3456, 3 → 2): 0.29 at (315, 3248) 705×386, best IoU with the other version 0.00

## Photos whose main detection moved or changed (35)

- `pulawy/01_00_01/01_00_22/01_00_574.png` (5782×3946, 0 → 12): main gained (conf 0.81)
- `pulawy/01_00_01/01_00_22/01_00_587.png` (5782×3946, 0 → 13): main gained (conf 0.87)
- `pulawy/01_00_01/01_00_23/01_00_602.png` (5782×3946, 0 → 9): main gained (conf 0.76)
- `pulawy/01_00_01/01_00_23/01_00_614.png` (5782×3946, 0 → 14): main gained (conf 0.72)
- `pulawy/01_00_01/01_00_24/01_00_629.png` (5782×3946, 3 → 14): other: IoU rotated 0.00, axis-aligned 0.00, conf 0.46 → 0.94, centre moved 2164 px; the old main detection is still found (conf 0.89)
- `pulawy/01_00_01/01_00_24/01_00_644.png` (5782×3946, 11 → 14): other: IoU rotated 0.00, axis-aligned 0.00, conf 0.78 → 0.95, centre moved 3120 px; the old main detection is still found (conf 0.94)
- `pulawy/01_00_01/01_00_25/01_00_660.png` (5782×3946, 0 → 15): main gained (conf 0.77)
- `pulawy/01_00_01/01_00_25/01_00_672.png` (5782×3946, 1 → 13): other: IoU rotated 0.00, axis-aligned 0.00, conf 0.28 → 0.82, centre moved 1309 px; the old main detection is still found (conf 0.57)
- `pulawy/01_00_01/01_00_26/01_00_692.png` (5782×3946, 0 → 15): main gained (conf 0.75)
- `pulawy/01_00_01/01_00_27/01_00_708.png` (5782×3946, 0 → 13): main gained (conf 0.91)
- `pulawy/01_00_01/01_00_27/01_00_718.png` (5782×3946, 0 → 14): main gained (conf 0.89)
- `pulawy/01_00_01/01_00_28/01_00_748.png` (5782×3946, 2 → 12): other: IoU rotated 0.00, axis-aligned 0.00, conf 0.39 → 0.91, centre moved 2208 px; the old main detection is still found (conf 0.87)
- `pulawy/01_00_01/01_00_29/01_00_773.png` (5782×3946, 1 → 14): other: IoU rotated 0.00, axis-aligned 0.00, conf 0.32 → 0.94, centre moved 1314 px; the old main detection is still found (conf 0.81)
- `pulawy/01_00_01/01_00_30/01_00_784.png` (5782×3946, 0 → 10): main gained (conf 0.91)
- `pulawy/01_00_01/01_00_30/01_00_794.png` (5782×3946, 0 → 15): main gained (conf 0.92)
- `pulawy/01_00_01/01_00_31/01_00_824.png` (5782×3946, 0 → 15): main gained (conf 0.86)
- `pulawy/01_00_01/01_00_32/01_00_838.png` (5782×3946, 0 → 11): main gained (conf 0.87)
- `pulawy/01_00_01/01_00_32/01_00_849.png` (5782×3946, 2 → 13): other: IoU rotated 0.00, axis-aligned 0.00, conf 0.29 → 0.92, centre moved 3975 px; the old main detection is still found (conf 0.82)
- `pulawy/01_00_01/01_00_33/01_00_862.png` (5782×3946, 0 → 15): main gained (conf 0.87)
- `pulawy/01_00_01/01_00_33/01_00_877.png` (5782×3946, 0 → 11): main gained (conf 0.90)
- `pulawy/01_00_01/01_00_34/01_00_892.png` (5782×3946, 0 → 8): main gained (conf 0.86)
- `pulawy/01_00_01/01_00_34/01_00_897.png` (5782×3946, 0 → 14): main gained (conf 0.88)
- `pulawy/01_00_01/01_00_35/01_00_913.png` (5782×3946, 3 → 15): other: IoU rotated 0.00, axis-aligned 0.00, conf 0.69 → 0.95, centre moved 2154 px; the old main detection is still found (conf 0.94)
- `pulawy/01_00_01/01_00_36/01_00_942.png` (5782×3946, 0 → 13): main gained (conf 0.83)
- `pulawy/01_00_01/01_00_36/01_00_954.png` (5782×3946, 0 → 13): main gained (conf 0.81)
- `pulawy/01_00_01/01_00_37/01_00_970.png` (5782×3946, 4 → 15): other: IoU rotated 0.00, axis-aligned 0.00, conf 0.45 → 0.92, centre moved 1689 px; the old main detection is still found (conf 0.79)
- `pulawy/01_00_01/01_00_37/01_00_986.png` (5782×3946, 8 → 13): other: IoU rotated 0.00, axis-aligned 0.00, conf 0.77 → 0.96, centre moved 2213 px; the old main detection is still found (conf 0.94)
- `pulawy/01_00_01/01_00_38/01_00_1000.png` (5782×3946, 0 → 15): main gained (conf 0.88)
- `pulawy/01_00_01/01_00_38/01_00_1014.png` (5782×3946, 1 → 14): other: IoU rotated 0.00, axis-aligned 0.00, conf 0.60 → 0.94, centre moved 1781 px; the old main detection is still found (conf 0.93)
- `pulawy/01_00_01/01_00_39/01_00_1027.png` (5782×3946, 1 → 15): other: IoU rotated 0.00, axis-aligned 0.00, conf 0.29 → 0.92, centre moved 2147 px; the old main detection is still found (conf 0.86)
- `pulawy/01_00_01/01_00_40/01_00_1054.png` (5782×3946, 2 → 14): other: IoU rotated 0.00, axis-aligned 0.00, conf 0.48 → 0.94, centre moved 1239 px; the old main detection is still found (conf 0.88)
- `pulawy/01_00_01/01_00_40/01_00_1065.png` (5782×3946, 1 → 15): other: IoU rotated 0.00, axis-aligned 0.00, conf 0.30 → 0.84, centre moved 1832 px; the old main detection is still found (conf 0.82)
- `pulawy/01_00_01/01_00_41/01_00_1081.png` (5782×3946, 1 → 15): other: IoU rotated 0.00, axis-aligned 0.00, conf 0.32 → 0.93, centre moved 2076 px; the old main detection is still found (conf 0.85)
- `pulawy/01_00_01/01_00_41/01_00_1097.png` (5782×3946, 5 → 15): other: IoU rotated 0.00, axis-aligned 0.00, conf 0.43 → 0.95, centre moved 1865 px; the old main detection is still found (conf 0.85)
- `pulawy/01_00_01/01_00_42/01_00_1112.png` (5782×3946, 2 → 15): other: IoU rotated 0.00, axis-aligned 0.00, conf 0.32 → 0.93, centre moved 1807 px; the old main detection is still found (conf 0.90)

## Photos with a new detection (46)

- `pulawy/01_00_01/01_00_22/01_00_574.png` (5782×3946, 0 → 12): 12 new: 0.81, 0.70, 0.68, 0.66, 0.61, 0.58, 0.57, 0.44, 0.41, 0.41, 0.27, 0.26
- `pulawy/01_00_01/01_00_22/01_00_587.png` (5782×3946, 0 → 13): 13 new: 0.87, 0.77, 0.76, 0.75, 0.72, 0.70, 0.67, 0.67, 0.63, 0.63, 0.60, 0.56, 0.35
- `pulawy/01_00_01/01_00_23/01_00_602.png` (5782×3946, 0 → 9): 9 new: 0.76, 0.75, 0.68, 0.60, 0.59, 0.51, 0.50, 0.48, 0.34
- `pulawy/01_00_01/01_00_23/01_00_614.png` (5782×3946, 0 → 14): 14 new: 0.72, 0.72, 0.72, 0.66, 0.60, 0.60, 0.58, 0.55, 0.52, 0.52, 0.45, 0.40, 0.35, 0.26
- `pulawy/01_00_01/01_00_24/01_00_629.png` (5782×3946, 3 → 14): 11 new: 0.94, 0.93, 0.92, 0.92, 0.90, 0.88, 0.85, 0.84, 0.78, 0.77, 0.75
- `pulawy/01_00_01/01_00_24/01_00_644.png` (5782×3946, 11 → 14): 3 new: 0.89, 0.81, 0.73
- `pulawy/01_00_01/01_00_25/01_00_660.png` (5782×3946, 0 → 15): 15 new: 0.77, 0.77, 0.74, 0.73, 0.70, 0.67, 0.55, 0.54, 0.50, 0.50, 0.49, 0.47, 0.47, 0.41, 0.29
- `pulawy/01_00_01/01_00_25/01_00_672.png` (5782×3946, 1 → 13): 12 new: 0.82, 0.79, 0.78, 0.73, 0.73, 0.64, 0.59, 0.52, 0.52, 0.47, 0.34, 0.34
- `pulawy/01_00_01/01_00_26/01_00_682.png` (5782×3946, 3 → 14): 11 new: 0.88, 0.86, 0.86, 0.84, 0.82, 0.82, 0.81, 0.75, 0.63, 0.47, 0.37
- `pulawy/01_00_01/01_00_26/01_00_692.png` (5782×3946, 0 → 15): 15 new: 0.75, 0.74, 0.74, 0.74, 0.73, 0.70, 0.70, 0.69, 0.66, 0.61, 0.60, 0.46, 0.42, 0.42, 0.28
- `pulawy/01_00_01/01_00_27/01_00_708.png` (5782×3946, 0 → 13): 13 new: 0.91, 0.89, 0.87, 0.83, 0.79, 0.77, 0.76, 0.67, 0.66, 0.65, 0.63, 0.60, 0.46
- `pulawy/01_00_01/01_00_27/01_00_718.png` (5782×3946, 0 → 14): 14 new: 0.89, 0.80, 0.78, 0.77, 0.76, 0.75, 0.73, 0.69, 0.68, 0.66, 0.61, 0.52, 0.49, 0.26
- `pulawy/01_00_01/01_00_28/01_00_732.png` (5782×3946, 5 → 15): 10 new: 0.94, 0.91, 0.82, 0.82, 0.80, 0.73, 0.72, 0.65, 0.51, 0.51
- `pulawy/01_00_01/01_00_28/01_00_748.png` (5782×3946, 2 → 12): 10 new: 0.91, 0.80, 0.74, 0.74, 0.73, 0.71, 0.69, 0.58, 0.51, 0.38
- `pulawy/01_00_01/01_00_29/01_00_760.png` (5782×3946, 2 → 13): 11 new: 0.92, 0.90, 0.86, 0.85, 0.83, 0.83, 0.73, 0.73, 0.69, 0.26, 0.25
- `pulawy/01_00_01/01_00_29/01_00_773.png` (5782×3946, 1 → 14): 13 new: 0.94, 0.93, 0.88, 0.87, 0.86, 0.85, 0.77, 0.70, 0.69, 0.64, 0.52, 0.47, 0.33
- `pulawy/01_00_01/01_00_30/01_00_784.png` (5782×3946, 0 → 10): 10 new: 0.91, 0.84, 0.71, 0.70, 0.69, 0.68, 0.51, 0.49, 0.36, 0.27
- `pulawy/01_00_01/01_00_30/01_00_794.png` (5782×3946, 0 → 15): 15 new: 0.92, 0.91, 0.87, 0.84, 0.80, 0.79, 0.78, 0.65, 0.64, 0.60, 0.57, 0.56, 0.49, 0.46, 0.45
- `pulawy/01_00_01/01_00_31/01_00_810.png` (5782×3946, 2 → 14): 12 new: 0.91, 0.90, 0.89, 0.84, 0.72, 0.70, 0.68, 0.68, 0.67, 0.40, 0.40, 0.35
- `pulawy/01_00_01/01_00_31/01_00_824.png` (5782×3946, 0 → 15): 15 new: 0.86, 0.86, 0.84, 0.83, 0.77, 0.74, 0.69, 0.68, 0.64, 0.63, 0.63, 0.61, 0.53, 0.49, 0.49
- `pulawy/01_00_01/01_00_32/01_00_838.png` (5782×3946, 0 → 11): 11 new: 0.87, 0.74, 0.73, 0.70, 0.60, 0.58, 0.56, 0.54, 0.52, 0.44, 0.30
- `pulawy/01_00_01/01_00_32/01_00_849.png` (5782×3946, 2 → 13): 11 new: 0.92, 0.86, 0.85, 0.81, 0.78, 0.72, 0.64, 0.57, 0.56, 0.56, 0.44
- `pulawy/01_00_01/01_00_33/01_00_862.png` (5782×3946, 0 → 15): 15 new: 0.87, 0.87, 0.80, 0.76, 0.68, 0.66, 0.64, 0.62, 0.61, 0.53, 0.50, 0.49, 0.44, 0.41, 0.34
- `pulawy/01_00_01/01_00_33/01_00_877.png` (5782×3946, 0 → 11): 11 new: 0.90, 0.85, 0.79, 0.77, 0.73, 0.72, 0.67, 0.66, 0.66, 0.40, 0.31
- `pulawy/01_00_01/01_00_34/01_00_892.png` (5782×3946, 0 → 8): 8 new: 0.86, 0.83, 0.77, 0.74, 0.65, 0.58, 0.42, 0.26
- `pulawy/01_00_01/01_00_34/01_00_897.png` (5782×3946, 0 → 14): 14 new: 0.88, 0.87, 0.86, 0.83, 0.80, 0.76, 0.75, 0.69, 0.56, 0.49, 0.48, 0.39, 0.39, 0.35
- `pulawy/01_00_01/01_00_35/01_00_913.png` (5782×3946, 3 → 15): 12 new: 0.95, 0.91, 0.90, 0.89, 0.88, 0.86, 0.85, 0.83, 0.80, 0.72, 0.60, 0.56
- `pulawy/01_00_01/01_00_35/01_00_928.png` (5782×3946, 6 → 14): 8 new: 0.85, 0.83, 0.81, 0.78, 0.75, 0.61, 0.58, 0.51
- `pulawy/01_00_01/01_00_36/01_00_942.png` (5782×3946, 0 → 13): 13 new: 0.83, 0.78, 0.77, 0.74, 0.74, 0.72, 0.72, 0.69, 0.63, 0.53, 0.52, 0.50, 0.31
- `pulawy/01_00_01/01_00_36/01_00_954.png` (5782×3946, 0 → 13): 13 new: 0.81, 0.73, 0.68, 0.68, 0.67, 0.66, 0.66, 0.59, 0.58, 0.57, 0.43, 0.38, 0.29
- `pulawy/01_00_01/01_00_37/01_00_970.png` (5782×3946, 4 → 15): 11 new: 0.92, 0.91, 0.90, 0.86, 0.85, 0.82, 0.80, 0.75, 0.74, 0.55, 0.50
- `pulawy/01_00_01/01_00_37/01_00_986.png` (5782×3946, 8 → 13): 5 new: 0.91, 0.86, 0.85, 0.77, 0.36
- `pulawy/01_00_01/01_00_38/01_00_1000.png` (5782×3946, 0 → 15): 15 new: 0.88, 0.88, 0.83, 0.80, 0.79, 0.78, 0.77, 0.75, 0.67, 0.67, 0.65, 0.64, 0.61, 0.54, 0.34
- `pulawy/01_00_01/01_00_38/01_00_1014.png` (5782×3946, 1 → 14): 13 new: 0.94, 0.92, 0.91, 0.88, 0.86, 0.84, 0.83, 0.83, 0.78, 0.77, 0.73, 0.35, 0.29
- `pulawy/01_00_01/01_00_39/01_00_1027.png` (5782×3946, 1 → 15): 14 new: 0.92, 0.87, 0.84, 0.82, 0.82, 0.81, 0.73, 0.72, 0.69, 0.58, 0.57, 0.56, 0.49, 0.27
- `pulawy/01_00_01/01_00_39/01_00_1041.png` (5782×3946, 4 → 13): 9 new: 0.93, 0.81, 0.80, 0.78, 0.72, 0.66, 0.65, 0.62, 0.38
- `pulawy/01_00_01/01_00_40/01_00_1054.png` (5782×3946, 2 → 14): 12 new: 0.85, 0.83, 0.79, 0.78, 0.71, 0.70, 0.68, 0.62, 0.58, 0.56, 0.52, 0.40
- `pulawy/01_00_01/01_00_40/01_00_1065.png` (5782×3946, 1 → 15): 14 new: 0.84, 0.82, 0.79, 0.78, 0.74, 0.74, 0.70, 0.70, 0.69, 0.65, 0.57, 0.54, 0.52, 0.31
- `pulawy/01_00_01/01_00_41/01_00_1081.png` (5782×3946, 1 → 15): 14 new: 0.93, 0.91, 0.88, 0.83, 0.75, 0.74, 0.74, 0.74, 0.70, 0.70, 0.69, 0.69, 0.64, 0.49
- `pulawy/01_00_01/01_00_41/01_00_1097.png` (5782×3946, 5 → 15): 10 new: 0.90, 0.89, 0.80, 0.73, 0.73, 0.67, 0.60, 0.53, 0.52, 0.25
- `pulawy/01_00_01/01_00_42/01_00_1112.png` (5782×3946, 2 → 15): 13 new: 0.93, 0.79, 0.78, 0.77, 0.73, 0.66, 0.63, 0.62, 0.56, 0.55, 0.54, 0.41, 0.35
- `pulawy/01_00_01/01_00_42/01_00_1128.png` (5782×3946, 1 → 13): 12 new: 0.80, 0.77, 0.76, 0.76, 0.66, 0.62, 0.61, 0.56, 0.53, 0.49, 0.33, 0.25
- `skrzydełka 2026 świętokrzyskie/IMG_6470.JPG` (5184×3456, 1 → 2): 1 new: 0.29
- `skrzydełka 2026 świętokrzyskie/IMG_6471.JPG` (5184×3456, 2 → 3): 1 new: 0.25
- `skrzydełka 2026 świętokrzyskie/IMG_6518.JPG` (5184×3456, 1 → 2): 1 new: 0.45
- `skrzydełka 2026 świętokrzyskie/IMG_6518.dw.png` (5184×3456, 1 → 2): 1 new: 0.30

## Photos where a duplicate box disappeared or appeared (4)

- `skrzydełka 2026 świętokrzyskie/IMG_6472.JPG` (5184×3456, 3 → 2): gone: 0.28 at (355, 2829) 833×1605, best IoU with the other version 0.89
- `skrzydełka 2026 świętokrzyskie/IMG_6472.dw.png` (3456×5184, 4 → 3): gone: 0.52 at (2879, 359) 1720×831, best IoU with the other version 0.97
- `skrzydełka 2026 świętokrzyskie/IMG_6509.dw.png` (3456×5184, 2 → 3): new: 0.67 at (569, 437) 1455×779, best IoU with the other version 0.95
- `skrzydła-BM/augustów wiosna 2022/IMG_3068.dw.png` (5184×3456, 1 → 2): new: 0.29 at (1954, 2308) 3367×1399, best IoU with the other version 0.99

## Paired detections whose confidence fell by more than 0.1 (6)

- `skrzydełka 2026 świętokrzyskie/IMG_6509.dw.png`: 0.773 → 0.303 (IoU 0.99)
- `skrzydełka 2026 świętokrzyskie/IMG_6469.JPG`: 0.497 → 0.259 (IoU 0.95)
- `skrzydełka 2026 świętokrzyskie/IMG_6472.dw.png`: 0.855 → 0.650 (IoU 0.99)
- `skrzydełka 2026 świętokrzyskie/IMG_6517.dw.png`: 0.986 → 0.862 (IoU 0.99)
- `skrzydełka 2026 świętokrzyskie/IMG_6473.JPG`: 0.586 → 0.463 (IoU 0.94)
- `skrzydełka 2026 świętokrzyskie/IMG_6482.JPG`: 0.860 → 0.757 (IoU 0.97)
