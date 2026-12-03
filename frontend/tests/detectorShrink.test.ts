// The wing detector shrinks a photo for the model by averaging areas (yoloDetector.ts, shrinkAreaRGB). The expected pictures in
// fixtures/detector-area-golden.json were made by OpenCV: cv2.resize(rgb, (outW, outH), interpolation=cv2.INTER_AREA) of the RGB of
// the picture below (the script is in the comment at the end of this file).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { shrinkArea, shrinkAreaRGB } from "../src/utils/areaResize.ts";

type Case = { w: number; h: number; outW: number; outH: number; rgb: string };
const golden = JSON.parse(readFileSync(new URL("./fixtures/detector-area-golden.json", import.meta.url), "utf8")) as { cases: Case[] };

/** An RGBA picture (4 bytes a pixel) made by the same integer formula as the Python script. */
function picture(w: number, h: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      for (let c = 0; c < 4; c += 1) {
        const v =
          (x + 1) * (y + 3) * (c * 7 + 11) + x * x * (c + 1) * 3 + y * y * 5 + c * 41 + Math.floor((x * 2654435761 + y * 40503 + c * 977) / 128);
        out[(y * w + x) * 4 + c] = v % 256;
      }
    }
  }
  return out;
}

test("shrinkAreaRGB gives what cv2.INTER_AREA gives, within 1 on every channel", () => {
  assert.ok(golden.cases.length >= 8);
  const kinds = new Set<string>();
  for (const c of golden.cases) {
    const expected = Buffer.from(c.rgb, "base64");
    const out = shrinkAreaRGB(picture(c.w, c.h), c.w, c.h, c.outW, c.outH);
    assert.ok(out, `${c.w}x${c.h} is big enough`);
    assert.equal(out.length, c.outW * c.outH * 3);
    let worst = 0;
    for (let i = 0; i < out.length; i += 1) worst = Math.max(worst, Math.abs(out[i] - expected[i]));
    assert.ok(worst <= 1, `${c.w}x${c.h} -> ${c.outW}x${c.outH}: a channel differs by ${worst}`);
    const whole = c.w % c.outW === 0 && c.h % c.outH === 0;
    kinds.add(whole ? "whole" : "fraction");
  }
  // both ways of OpenCV are covered: whole multiples (blocks) and fractions (weights at the edges)
  assert.deepEqual([...kinds].sort(), ["fraction", "whole"]);
});

test("every channel is shrunk as a plane of its own, and the alpha is dropped", () => {
  const [w, h, outW, outH] = [57, 31, 10, 6];
  const rgba = picture(w, h);
  const rgb = shrinkAreaRGB(rgba, w, h, outW, outH);
  assert.ok(rgb);
  for (let c = 0; c < 3; c += 1) {
    const plane = new Uint8Array(w * h);
    for (let p = 0; p < w * h; p += 1) plane[p] = rgba[p * 4 + c];
    const shrunk = shrinkArea(plane, w, h, outW, outH);
    assert.ok(shrunk);
    for (let p = 0; p < outW * outH; p += 1) assert.equal(rgb[p * 3 + c], shrunk[p]);
  }
  // another alpha changes nothing
  const opaque = rgba.slice();
  for (let p = 3; p < opaque.length; p += 4) opaque[p] = 255;
  assert.deepEqual(shrinkAreaRGB(opaque, w, h, outW, outH), rgb);
});

test("a thin dark line survives a big shrink (it does not with 2 x 2 bilinear sampling)", () => {
  // a white picture 900 x 90 with a dark line 1 px wide every 9 px, shrunk 9 times: every pixel of the result covers one line
  const [w, h, outW, outH] = [900, 90, 100, 10];
  const rgba = new Uint8ClampedArray(w * h * 4).fill(255);
  for (let y = 0; y < h; y += 1) for (let x = 4; x < w; x += 9) rgba.fill(0, (y * w + x) * 4, (y * w + x) * 4 + 3);
  const out = shrinkAreaRGB(rgba, w, h, outW, outH);
  assert.ok(out);
  // the mean of 8 white and 1 black pixel: 255 * 8 / 9 = 226.7
  assert.ok(out.every((v) => v === 227), "every pixel keeps a ninth of the line");
});

test("a picture that is not shrunk in either direction is refused, one of the target size is copied", () => {
  assert.equal(shrinkAreaRGB(picture(10, 10), 10, 10, 11, 10), null);
  assert.equal(shrinkAreaRGB(picture(10, 10), 10, 10, 10, 11), null);
  const rgba = picture(6, 4);
  const same = shrinkAreaRGB(rgba, 6, 4, 6, 4);
  assert.ok(same);
  for (let p = 0; p < 24; p += 1) for (let c = 0; c < 3; c += 1) assert.equal(same[p * 3 + c], rgba[p * 4 + c]);
});

/* The script that made fixtures/detector-area-golden.json (OpenCV 5.1.0):

import base64, json, sys
import cv2, numpy as np

def picture(w, h):
    y, x = np.mgrid[0:h, 0:w].astype(np.int64)
    ch = []
    for c in range(4):
        v = ((x + 1) * (y + 3) * (c * 7 + 11) + x * x * (c + 1) * 3 + y * y * 5 + c * 41 + ((x * 2654435761 + y * 40503 + c * 977) >> 7)) % 256
        ch.append(v)
    return np.stack(ch, axis=-1).astype(np.uint8)  # h x w x 4, RGBA

cases = [(13, 7, 5, 3), (12, 8, 6, 4), (12, 9, 4, 3), (8, 6, 4, 2), (17, 5, 16, 5), (23, 11, 7, 4), (10, 10, 3, 3), (579, 395, 64, 44),
         (97, 61, 96, 60), (40, 7, 3, 7)]
out = {"opencv": cv2.__version__, "cases": []}
for w, h, ow, oh in cases:
    rgb = np.ascontiguousarray(picture(w, h)[:, :, :3])
    res = cv2.resize(rgb, (ow, oh), interpolation=cv2.INTER_AREA)
    out["cases"].append({"w": w, "h": h, "outW": ow, "outH": oh, "rgb": base64.b64encode(res.tobytes()).decode()})
json.dump(out, open(sys.argv[1], "w"), indent=1)
*/
