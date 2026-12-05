/**
 * Detecting wings on parts of a photo ("Detect more precisely" in the preview).
 *
 * The whole photo has to fit into the 640 px input of the model. On a sheet of 15 wings (5782 x 3946) a wing is then
 * about 110 x 50 px and the model is unsure: some wings stay under the confidence threshold. Run on the four quarters of
 * the sheet (with an overlap, so that every wing lies whole in one of them), the model sees each wing twice as big and
 * finds them all. The detections of the quarters and of the whole photo are put together here.
 *
 * Pure functions, no DOM and no ONNX runtime, so they can be tested on their own.
 */
type Point = [number, number];

/** What is used here of a detection (utils/yoloDetector.ts Detection): its rotated rectangle and its box. */
export type DetectionBox = {
  confidence: number;
  cx: number;
  cy: number;
  corners: Point[];
  x1: number;
  y1: number;
  x2: number;
  y2: number;
};

/** A part of the photo, in photo pixels. */
export type Tile = { x: number; y: number; width: number; height: number };

/**
 * Only a photo whose longer side is over this many pixels is detected on its tiles: it is shrunk more than 4 times
 * for the 640 px input of the model. On a smaller photo the model already sees a wing big, and the tiles, which see
 * only parts of a wing, give boxes on those parts.
 */
export const PRECISE_MIN_SIDE = 4 * 640;

/** Whether "Detect more precisely" can help with a photo of this size. */
export function canDetectPrecisely(width: number, height: number): boolean {
  return Math.max(width, height) > PRECISE_MIN_SIDE;
}

/** The part of the photo that one tile covers along each side: 5/8, so neighbouring tiles overlap by a quarter of the photo. */
export const TILE_FRACTION = 0.625;
/** A detection of a tile that comes this close to an edge of the tile inside the photo (a fraction of the tile) is cut by it. */
const EDGE_MARGIN = 0.01;
/** Two detections cover the same wing when their IoU is at least this... */
const SAME_IOU = 0.5;
/** ...or when this much of the less confident one lies inside the other (a part of a wing). */
const INSIDE_FRACTION = 0.7;

/** The 2 x 2 tiles of a photo: each covers TILE_FRACTION of the photo along each side, from the corners. */
export function tileGrid(width: number, height: number): Tile[] {
  const w = Math.min(width, Math.ceil(width * TILE_FRACTION));
  const h = Math.min(height, Math.ceil(height * TILE_FRACTION));
  const tiles: Tile[] = [];
  // a side of one pixel has a single tile position, not two
  for (const y of new Set([0, height - h])) for (const x of new Set([0, width - w])) tiles.push({ x, y, width: w, height: h });
  return tiles;
}

/** The RGBA pixels of a tile, cut out of the RGBA pixels of the photo (`width` pixels a row). */
export function cropRGBA(data: Uint8ClampedArray, width: number, tile: Tile): Uint8ClampedArray {
  const out = new Uint8ClampedArray(tile.width * tile.height * 4);
  for (let y = 0; y < tile.height; y += 1) {
    const from = ((tile.y + y) * width + tile.x) * 4;
    out.set(data.subarray(from, from + tile.width * 4), y * tile.width * 4);
  }
  return out;
}

/**
 * Whether a detection of a tile (in tile pixels) reaches an edge of the tile that lies inside the photo: then the
 * wing goes on beyond the tile, and the detection may cover only a part of it.
 */
export function cutByTile(d: DetectionBox, tile: Tile, photoWidth: number, photoHeight: number): boolean {
  const xs = d.corners.map((p) => p[0]);
  const ys = d.corners.map((p) => p[1]);
  const mx = tile.width * EDGE_MARGIN;
  const my = tile.height * EDGE_MARGIN;
  return (
    (tile.x > 0 && Math.min(...xs) <= mx) ||
    (tile.y > 0 && Math.min(...ys) <= my) ||
    (tile.x + tile.width < photoWidth && Math.max(...xs) >= tile.width - mx) ||
    (tile.y + tile.height < photoHeight && Math.max(...ys) >= tile.height - my)
  );
}

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));

/** A detection of a tile moved into photo pixels; its axis-aligned box is clipped to the photo. */
export function toPhoto<D extends DetectionBox>(d: D, tile: Tile, photoWidth: number, photoHeight: number): D {
  const corners = d.corners.map(([x, y]) => [x + tile.x, y + tile.y] as Point);
  const xs = corners.map((p) => p[0]);
  const ys = corners.map((p) => p[1]);
  return {
    ...d,
    cx: d.cx + tile.x,
    cy: d.cy + tile.y,
    corners,
    x1: clamp(Math.min(...xs), 0, photoWidth),
    y1: clamp(Math.min(...ys), 0, photoHeight),
    x2: clamp(Math.max(...xs), 0, photoWidth),
    y2: clamp(Math.max(...ys), 0, photoHeight),
  };
}

function area(poly: Point[]): number {
  let s = 0;
  for (let i = 0; i < poly.length; i += 1) {
    const [x1, y1] = poly[i];
    const [x2, y2] = poly[(i + 1) % poly.length];
    s += x1 * y2 - x2 * y1;
  }
  return Math.abs(s) / 2;
}

// The corners in the order that the clipping below wants (positive signed area).
function oriented(poly: Point[]): Point[] {
  let s = 0;
  for (let i = 0; i < poly.length; i += 1) {
    const [x1, y1] = poly[i];
    const [x2, y2] = poly[(i + 1) % poly.length];
    s += x1 * y2 - x2 * y1;
  }
  return s < 0 ? [...poly].reverse() : poly;
}

// The area of the intersection of two convex polygons (Sutherland-Hodgman).
function intersectionArea(a: Point[], b: Point[]): number {
  let out = oriented(a);
  const clip = oriented(b);
  for (let i = 0; i < clip.length && out.length > 0; i += 1) {
    const [ax, ay] = clip[i];
    const [bx, by] = clip[(i + 1) % clip.length];
    const inside = ([x, y]: Point) => (bx - ax) * (y - ay) - (by - ay) * (x - ax) >= 0;
    const cross = ([px, py]: Point, [qx, qy]: Point): Point => {
      const a1 = by - ay;
      const b1 = ax - bx;
      const c1 = a1 * ax + b1 * ay;
      const a2 = qy - py;
      const b2 = px - qx;
      const c2 = a2 * px + b2 * py;
      const det = a1 * b2 - a2 * b1;
      return [(b2 * c1 - b1 * c2) / det, (a1 * c2 - a2 * c1) / det];
    };
    const input = out;
    out = [];
    for (let j = 0; j < input.length; j += 1) {
      const p = input[j];
      const q = input[(j + 1) % input.length];
      if (inside(q)) {
        if (!inside(p)) out.push(cross(p, q));
        out.push(q);
      } else if (inside(p)) out.push(cross(p, q));
    }
  }
  return out.length >= 3 ? area(out) : 0;
}

/** Whether `weaker` covers the same wing as `stronger`, or only a part of it. */
export function sameWing(stronger: DetectionBox, weaker: DetectionBox): boolean {
  const inter = intersectionArea(stronger.corners, weaker.corners);
  if (inter <= 0) return false;
  const a = area(stronger.corners);
  const b = area(weaker.corners);
  return inter / (a + b - inter) >= SAME_IOU || (b > 0 && inter / b >= INSIDE_FRACTION);
}

/**
 * The detections of the whole photo and of its tiles (already in photo pixels, without those cut by their tile) put
 * together: of the detections that cover the same wing only the most confident one is kept. Sorted by confidence.
 */
export function mergeDetections<D extends DetectionBox>(detections: D[]): D[] {
  const sorted = [...detections].sort((a, b) => b.confidence - a.confidence);
  const kept: D[] = [];
  for (const d of sorted) if (!kept.some((k) => sameWing(k, d))) kept.push(d);
  return kept;
}
