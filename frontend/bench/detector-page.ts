// The page of the detector regression (bench/detector-regression.mjs). It loads several versions of the app's own
// utils/yoloDetector.ts (the one of the working tree and ones taken from git) and runs a function of each of them
// (detectFromUrl, or another one with the same signature) on the same photo.
import { CACHE_NAME, MODEL_URL } from "../src/utils/modelCache";

type Detector = (url: string) => Promise<DetectionLike[]>;
type DetectionLike = {
  confidence: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  cx: number;
  cy: number;
  w: number;
  h: number;
  angle: number;
  corners: [number, number][];
};

const detectors = new Map<string, Detector>();
const r2 = (v: number) => Math.round(v * 100) / 100;

async function init(modelUrl: string, versions: Record<string, { path: string; fn: string }>): Promise<string[]> {
  // the detector reads the model from the cache, where the model panel of the app puts it
  const cache = await caches.open(CACHE_NAME);
  await cache.put(MODEL_URL, await fetch(modelUrl, { cache: "no-store" }));
  for (const [name, { path, fn }] of Object.entries(versions)) {
    const detector = ((await import(/* @vite-ignore */ path)) as Record<string, unknown>)[fn];
    if (typeof detector !== "function") throw new Error(`${path} has no function ${fn}`);
    detectors.set(name, detector as Detector);
  }
  return [...detectors.keys()];
}

/** Runs every detector on the photo at `url` and gives its detections (the detector keeps those of 0.25 and more). */
async function run(url: string) {
  const t0 = performance.now();
  const blob = await (await fetch(url)).blob();
  const fetched = performance.now();
  const objectUrl = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.src = objectUrl;
    await img.decode();
    const out: Record<string, unknown> = {
      w: img.naturalWidth,
      h: img.naturalHeight,
      fetchMs: Math.round(fetched - t0),
      decodeMs: Math.round(performance.now() - fetched),
    };
    for (const [name, detector] of detectors) {
      const t0 = performance.now();
      const dets = await detector(objectUrl);
      out[name] = {
        ms: Math.round(performance.now() - t0),
        dets: dets.map((d) => ({
          conf: Math.round(d.confidence * 10000) / 10000,
          cx: r2(d.cx),
          cy: r2(d.cy),
          w: r2(d.w),
          h: r2(d.h),
          angle: Math.round(d.angle * 10000) / 10000,
          box: [r2(d.x1), r2(d.y1), r2(d.x2), r2(d.y2)],
          corners: d.corners.map(([x, y]) => [r2(x), r2(y)]),
        })),
      };
    }
    return out;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

Object.assign(window, { bench: { init, run } });
