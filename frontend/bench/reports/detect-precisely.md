# "Detect more precisely": detecting a big photo on its quarters

On a sheet of 15 wings (5782×3946) the whole photo has to fit into the 640 px input of the model: a wing is about 110×50 px
there, and Detect finds 13 of the 15 wings of `pulawy/01_00_01/01_00_42/01_00_1128.png`. The two missed wings look like the
others; the model gives them a confidence of 0.10 and 0.09, under the threshold of 0.25. Shrinking by areas
([detector-downscale.md](detector-downscale.md)) does not help any more there.

"Detect more precisely", a button in the preview, detects such a photo again on the whole photo and on its four
overlapping quarters (each 5/8 of the photo along each side), where every wing is twice as big
(`utils/tiledDetection.ts`, `detectPreciselyFromUrl` in `utils/yoloDetector.ts`):

- a detection of a quarter that reaches an edge of the quarter inside the photo is dropped (the wing goes on beyond it);
- of the detections that cover the same wing (rotated IoU ≥ 0.5, or 70 % of the weaker one inside the stronger) the most
  confident one is kept;
- the new detections replace those of the photo; its selection and exclusions are reset.

The button is shown only for a photo whose longer side is over 2560 px (shrunk more than 4 times for the model). On a
smaller photo the model already sees a wing big, and in a first version the quarters of photos of single wings (about
900 px) gave boxes on halves of a wing, up to 0.93 confident. Detect itself is unchanged.

## Regression

`bench/detector-regression.mjs --old worktree --new-fn detectPreciselyFromUrl` ran Detect and "Detect more precisely" of
this branch side by side in Chrome on 2 779 photos of the bees `data/raw` folder: `pulawy`, `skrzydełka 2026 świętokrzyskie`,
`skrzydła-BM` and `GR-wing-images`. A second run checked that Detect of this branch gives, photo for photo, exactly the
detections of `main` with #17 (the run of [detector-downscale.md](detector-downscale.md)): 2 779 of 2 779 equal.

| photos | count | Detect → more precisely | per photo, ms |
|---|---:|---|---|
| Pulawy sheets (5782×3946, 15 wings each) | 42 | 567 → **630**: every sheet 15 of 15 (Detect: 14 sheets of 42) | 1 401 → 4 005 |
| 2026 photos (5184×3456, 1 – 3 wings) | 87 | 152 → 157 | 1 250 → 3 683 |
| BM (5184×3456, 1 wing) | 190 | 192 → 192 | 1 345 → 4 157 |
| photos up to 2560 px (Pulawy crops, GR, BM) | 2 460 | identical to Detect | unchanged |

- Pulawy sheets: 63 new detections, all looked at: real wings (0.96 – 0.99); nothing lost, no confidence falls.
- 2026 photos and BM: 7 more boxes in 277 photos, none of them a whole wing: a pen line (0.39 and 0.75), the background (0.42)
  and parts of wings that run out of the photo; 2 duplicate boxes on a wing are gone. The main detection (0.99) is the same
  wing everywhere except on `IMG_6501` (JPG and `.dw.png`), where the other of its two wings (also 0.99) is now the most
  confident. The extra boxes can be unticked in the preview.
- In the app (dev server): `01_00_1128.png` gives 13 boxes with Detect and 15, one on every wing (0.78 – 0.99), with
  "Detect more precisely"; an exclusion is reset; "Extract wings" makes 15 wings; the button is not shown for a photo of
  862×308.
