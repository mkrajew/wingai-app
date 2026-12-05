/**
 * Shrinking a plane of 8 bit values, or the RGB of RGBA pixels, by averaging areas.
 *
 * It does what OpenCV's `cv2.resize(plane, size, interpolation=cv2.INTER_AREA)` does, in the same float32 arithmetic and in the same
 * order, so that the result is the same byte for byte. The templates that read the pose of a wing (see poseFromPixels.ts) were made
 * from pictures shrunk by OpenCV, and a picture that is shrunk the same way gives the same reading. The vectors that the tests
 * compare with (tests/fixtures/pose-golden.json) were made by a Python reference that shrinks the pictures with OpenCV.
 * The wing detector (yoloDetector.ts) shrinks a big photo (more than 4 times) for the model with it too: every pixel of the result is the mean of all the
 * source pixels under it, so thin veins are not lost when a big photo is shrunk many times.
 */

type Plane = Uint8Array | Uint8ClampedArray;

/** How the target pixels are made of the source pixels along one axis: target pixel `dx` takes `alpha` of the source pixels `si`. */
type Weights = {
  /** For every target pixel, where its entries start (and `start[size]` is the number of entries). */
  start: Int32Array;
  si: Int32Array;
  alpha: Float32Array;
};

const fround = Math.fround;

// OpenCV's computeResizeAreaTab. `scale` is the number of source pixels under one target pixel.
function areaWeights(sourceSize: number, targetSize: number, scale: number): Weights {
  const start = new Int32Array(targetSize + 1);
  const si: number[] = [];
  const alpha: number[] = [];
  for (let dx = 0; dx < targetSize; dx += 1) {
    start[dx] = si.length;
    const from = dx * scale;
    const to = from + scale;
    const cell = Math.min(scale, sourceSize - from);
    const sx2 = Math.min(Math.floor(to), sourceSize - 1);
    const sx1 = Math.min(Math.ceil(from), sx2);
    if (sx1 - from > 1e-3) {
      si.push(sx1 - 1);
      alpha.push(fround((sx1 - from) / cell));
    }
    for (let sx = sx1; sx < sx2; sx += 1) {
      si.push(sx);
      alpha.push(fround(1.0 / cell));
    }
    if (to - sx2 > 1e-3) {
      si.push(sx2);
      alpha.push(fround(Math.min(Math.min(to - sx2, 1.0), cell) / cell));
    }
  }
  start[targetSize] = si.length;
  return { start, si: Int32Array.from(si), alpha: Float32Array.from(alpha) };
}

// cvRound of a float that is not negative: to the nearest integer, a tie goes to the even one; then saturated to a byte.
function toByte(v: number): number {
  let r = Math.round(v);
  if (r - v === 0.5 && r % 2 === 1) r -= 1;
  return r > 255 ? 255 : r;
}

/**
 * The plane `source` (w x h) shrunk to outW x outH, or null when it is smaller than that in either direction (OpenCV would
 * enlarge it by interpolation, which is not what is wanted here). A plane of the target size is copied.
 */
export function shrinkArea(source: Plane, w: number, h: number, outW: number, outH: number): Uint8Array | null {
  return shrink(source, w, h, outW, outH, 1, 1);
}

/**
 * The RGBA pixels `rgba` (w x h, 4 bytes a pixel, as a canvas gives them) shrunk to outW x outH as RGB (3 bytes a pixel, the
 * alpha is dropped), or null when the picture is smaller than that in either direction. Every channel is shrunk as
 * `shrinkArea` shrinks a plane, which is what `cv2.resize(rgb, size, interpolation=cv2.INTER_AREA)` does to every channel.
 */
export function shrinkAreaRGB(rgba: Plane, w: number, h: number, outW: number, outH: number): Uint8Array | null {
  return shrink(rgba, w, h, outW, outH, 4, 3);
}

// The first `channels` of every pixel of `source`, whose pixels are `stride` bytes apart, shrunk; the result has `channels` bytes a pixel.
function shrink(source: Plane, w: number, h: number, outW: number, outH: number, stride: number, channels: number): Uint8Array | null {
  if (w < outW || h < outH) return null;
  if (w === outW && h === outH) {
    if (stride === channels) return Uint8Array.from(source);
    const copy = new Uint8Array(w * h * channels);
    for (let p = 0; p < w * h; p += 1) for (let c = 0; c < channels; c += 1) copy[p * channels + c] = source[p * stride + c];
    return copy;
  }

  // OpenCV works out the scale from the ratio of the sizes, as a double
  const scaleX = 1 / (outW / w);
  const scaleY = 1 / (outH / h);
  const wholeX = Math.round(scaleX);
  const wholeY = Math.round(scaleY);
  if (Math.abs(scaleX - wholeX) < Number.EPSILON && Math.abs(scaleY - wholeY) < Number.EPSILON) {
    return shrinkWhole(source, w, outW, outH, wholeX, wholeY, stride, channels);
  }

  const xs = areaWeights(w, outW, scaleX);
  const ys = areaWeights(h, outH, scaleY);
  // where the source pixels of the entries of xs start in a row
  const xOffset = xs.si.map((sx) => sx * stride);
  const rowLength = outW * channels;
  const out = new Uint8Array(outH * rowLength);
  const row = new Float32Array(rowLength);
  const sum = new Float32Array(rowLength);
  for (let dy = 0; dy < outH; dy += 1) {
    sum.fill(0);
    for (let j = ys.start[dy]; j < ys.start[dy + 1]; j += 1) {
      const base = ys.si[j] * w * stride;
      const beta = ys.alpha[j];
      for (let dx = 0; dx < outW; dx += 1) {
        const from = xs.start[dx];
        const to = xs.start[dx + 1];
        for (let c = 0; c < channels; c += 1) {
          let acc = 0;
          for (let k = from; k < to; k += 1) acc = fround(acc + fround(source[base + xOffset[k] + c] * xs.alpha[k]));
          row[dx * channels + c] = acc;
        }
      }
      for (let i = 0; i < rowLength; i += 1) sum[i] = fround(sum[i] + fround(beta * row[i]));
    }
    const o = dy * rowLength;
    for (let i = 0; i < rowLength; i += 1) out[o + i] = toByte(sum[i]);
  }
  return out;
}

// OpenCV's resizeAreaFast: the sizes are whole multiples of the target size, so every target pixel is the mean of a block.
function shrinkWhole(
  source: Plane, w: number, outW: number, outH: number, kx: number, ky: number, stride: number, channels: number,
): Uint8Array {
  const out = new Uint8Array(outW * outH * channels);
  const scale = fround(1 / (kx * ky));
  for (let dy = 0; dy < outH; dy += 1) {
    for (let dx = 0; dx < outW; dx += 1) {
      for (let c = 0; c < channels; c += 1) {
        let sum = 0;
        for (let j = 0; j < ky; j += 1) {
          const base = ((dy * ky + j) * w + dx * kx) * stride + c;
          for (let i = 0; i < kx; i += 1) sum += source[base + i * stride];
        }
        // OpenCV has a vectorised version of the 2 x 2 case that rounds a tie up
        out[(dy * outW + dx) * channels + c] = kx === 2 && ky === 2 ? (sum + 2) >> 2 : toByte(fround(fround(sum) * scale));
      }
    }
  }
  return out;
}
