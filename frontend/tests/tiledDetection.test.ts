import assert from "node:assert/strict";
import { test } from "node:test";
import { canDetectPrecisely, cropRGBA, cutByTile, mergeDetections, sameWing, tileGrid, toPhoto } from "../src/utils/tiledDetection.ts";
import type { DetectionBox } from "../src/utils/tiledDetection.ts";

/** A detection with centre (cx, cy), sides w x h and an angle (radians), with its corners as utils/obb.ts obbCorners makes them. */
function det(cx: number, cy: number, w: number, h: number, confidence: number, angle = 0): DetectionBox {
  const [c, s] = [Math.cos(angle), Math.sin(angle)];
  const corners = ([[1, 1], [1, -1], [-1, -1], [-1, 1]] as const).map(
    ([p, q]) => [cx + p * (w / 2) * c - q * (h / 2) * s, cy + p * (w / 2) * s + q * (h / 2) * c] as [number, number],
  );
  const xs = corners.map((p) => p[0]);
  const ys = corners.map((p) => p[1]);
  return { x1: Math.min(...xs), y1: Math.min(...ys), x2: Math.max(...xs), y2: Math.max(...ys), confidence, cx, cy, corners };
}

test("only photos shrunk more than 4 times for the model are detected on tiles", () => {
  assert.equal(canDetectPrecisely(5782, 3946), true); // a sheet of 15 wings
  assert.equal(canDetectPrecisely(3456, 5184), true); // a photo of the 2026 series, upright
  assert.equal(canDetectPrecisely(2560, 1920), false); // shrunk exactly 4 times
  assert.equal(canDetectPrecisely(2561, 100), true);
  assert.equal(canDetectPrecisely(900, 320), false); // a crop of one wing
});

test("the 2 x 2 tiles cover the photo, overlap, and every wing of a sheet lies whole in one of them", () => {
  const [W, H] = [5782, 3946];
  const tiles = tileGrid(W, H);
  assert.equal(tiles.length, 4);
  for (const t of tiles) {
    assert.ok(t.x >= 0 && t.y >= 0 && t.x + t.width <= W && t.y + t.height <= H);
  }
  // the right tiles end at the right edge, the bottom ones at the bottom edge
  assert.deepEqual([...new Set(tiles.map((t) => t.x + t.width))].sort((a, b) => a - b), [tiles[0].width, W]);
  assert.deepEqual([...new Set(tiles.map((t) => t.y + t.height))].sort((a, b) => a - b), [tiles[0].height, H]);
  // the overlap (a quarter of the photo) is wider and higher than a wing of a sheet of 15 (about 1100 x 470 px)
  assert.ok(2 * tiles[0].width - W >= 1400);
  assert.ok(2 * tiles[0].height - H >= 980);
});

test("a photo one pixel wide or high has one tile position on that side", () => {
  assert.equal(tileGrid(1, 1).length, 1);
  assert.equal(tileGrid(1, 100).length, 2);
  assert.equal(tileGrid(100, 1).length, 2);
});

test("cropRGBA cuts the pixels of a tile out of the photo", () => {
  const [W, H] = [7, 5];
  const data = new Uint8ClampedArray(W * H * 4);
  for (let i = 0; i < data.length; i += 1) data[i] = i % 251;
  const tile = { x: 2, y: 1, width: 4, height: 3 };
  const out = cropRGBA(data, W, tile);
  assert.equal(out.length, 4 * 3 * 4);
  for (let y = 0; y < 3; y += 1) {
    for (let x = 0; x < 4; x += 1) {
      for (let c = 0; c < 4; c += 1) assert.equal(out[(y * 4 + x) * 4 + c], data[((y + 1) * W + x + 2) * 4 + c]);
    }
  }
});

test("a detection that reaches an edge of its tile inside the photo is cut; one at the edge of the photo is not", () => {
  const [W, H] = [2000, 1000];
  const topLeft = { x: 0, y: 0, width: 1250, height: 625 };
  const bottomRight = { x: 750, y: 375, width: 1250, height: 625 };
  // whole inside the tile
  assert.equal(cutByTile(det(600, 300, 400, 200, 0.9), topLeft, W, H), false);
  // reaches the right edge of the top left tile, which is inside the photo
  assert.equal(cutByTile(det(1150, 300, 400, 200, 0.9), topLeft, W, H), true);
  // reaches the bottom edge of the top left tile, inside the photo
  assert.equal(cutByTile(det(600, 560, 400, 200, 0.9), topLeft, W, H), true);
  // at the top and left edges of the top left tile, which are the edges of the photo
  assert.equal(cutByTile(det(150, 80, 400, 200, 0.9), topLeft, W, H), false);
  // at the left and top edges of the bottom right tile, inside the photo
  assert.equal(cutByTile(det(100, 300, 400, 200, 0.9), bottomRight, W, H), true);
  assert.equal(cutByTile(det(600, 50, 400, 200, 0.9), bottomRight, W, H), true);
  // at its right and bottom edges, the edges of the photo
  assert.equal(cutByTile(det(1100, 550, 400, 200, 0.9), bottomRight, W, H), false);
});

test("toPhoto moves a detection of a tile into the photo and clips its box to the photo", () => {
  const tile = { x: 750, y: 375, width: 1250, height: 625 };
  const d = toPhoto(det(1150, 580, 400, 200, 0.8), tile, 2000, 1000);
  assert.equal(d.cx, 1900);
  assert.equal(d.cy, 955);
  assert.equal(d.confidence, 0.8);
  assert.deepEqual(d.corners[0], [2100, 1055]);
  // the corners keep running beyond the photo, the box does not
  assert.deepEqual([d.x1, d.y1, d.x2, d.y2], [1700, 855, 2000, 1000]);
});

test("of two boxes on the same wing the more confident one is kept", () => {
  const strong = det(1000, 500, 1100, 470, 0.98, 0.05);
  const weak = det(1010, 505, 1080, 460, 0.31, 0.04);
  assert.equal(sameWing(strong, weak), true);
  assert.deepEqual(mergeDetections([weak, strong]), [strong]);
});

test("a box on a part of a wing goes, neighbouring wings stay", () => {
  const wing = det(1000, 500, 1100, 470, 0.9);
  const part = det(1300, 500, 400, 400, 0.3); // a box on the tip of the wing
  const below = det(1000, 1150, 1100, 470, 0.6); // the wing below: they do not overlap
  const right = det(2250, 500, 1100, 470, 0.4, 0.1); // the wing on the right, turned a little
  assert.deepEqual(mergeDetections([part, right, wing, below]), [wing, below, right]);
});

test("rotated boxes that only touch are two wings", () => {
  const a = det(500, 500, 1000, 400, 0.9, 0.3);
  const b = det(500, 950, 1000, 400, 0.8, 0.3);
  assert.equal(sameWing(a, b), false);
  assert.equal(mergeDetections([a, b]).length, 2);
});
