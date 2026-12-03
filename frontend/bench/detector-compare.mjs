// Compares the two versions of the detector in a run of bench/detector-regression.mjs and writes a report.
//
//   node bench/detector-compare.mjs [--out <folder of the run>] [--report <file.md>] [--area-below <scale>]
//
// --area-below s: what a detector would give that shrinks by areas only when the photo is shrunk to less than s of its size (the
// scale of the letterbox, min(640 / w, 640 / h)), and bilinearly otherwise: for the other photos its detections are the old ones.
//
// For every photo: the detections of each version (the detector keeps those of 0.25 and more) are paired by the overlap (IoU) of
// their rotated rectangles, the best pairs first, a pair needing IoU >= 0.5. A detection of the old version without a pair has
// disappeared (it fell under 0.25 or moved), one of the new version without a pair is new. The main detection is the most
// confident one (utils/mainDetection.ts with nothing selected): the one the preview draws in green and Process crops.
// Besides the report, <out>/cases.json lists the photos with a difference, for bench/detector-crops.py.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const frontend = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith("--") ? [...acc, [a.slice(2), all[i + 1]]] : acc), []),
);
const OUT = resolve(args.out ?? join(frontend, "..", "bench-results", "detector-downscale"));
const REPORT = resolve(args.report ?? join(OUT, "report.md"));
const MATCH_IOU = 0.5;
const AREA_BELOW = args["area-below"] ? Number(args["area-below"]) : null;
const INPUT = 640;

// ─── geometry ────────────────────────────────────────────────────────────────

const area = (poly) => {
  let s = 0;
  for (let i = 0; i < poly.length; i += 1) {
    const [x1, y1] = poly[i];
    const [x2, y2] = poly[(i + 1) % poly.length];
    s += x1 * y2 - x2 * y1;
  }
  return Math.abs(s) / 2;
};
// the corners counter-clockwise (in a frame whose y points up), as the clipping below wants them
const ccw = (poly) => {
  let s = 0;
  for (let i = 0; i < poly.length; i += 1) s += poly[i][0] * poly[(i + 1) % poly.length][1] - poly[(i + 1) % poly.length][0] * poly[i][1];
  return s < 0 ? [...poly].reverse() : poly;
};
// Sutherland-Hodgman: the part of the convex polygon `subject` inside the convex polygon `clip`
function clipPolygon(subject, clip) {
  let out = subject;
  for (let i = 0; i < clip.length && out.length; i += 1) {
    const [ax, ay] = clip[i];
    const [bx, by] = clip[(i + 1) % clip.length];
    const inside = ([x, y]) => (bx - ax) * (y - ay) - (by - ay) * (x - ax) >= 0;
    const cross = ([px, py], [qx, qy]) => {
      const a1 = by - ay, b1 = ax - bx, c1 = a1 * ax + b1 * ay;
      const a2 = qy - py, b2 = px - qx, c2 = a2 * px + b2 * py;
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
  return out;
}
function rotatedIou(a, b) {
  const pa = ccw(a.corners), pb = ccw(b.corners);
  const inter = clipPolygon(pa, pb);
  const i = inter.length >= 3 ? area(inter) : 0;
  const u = area(pa) + area(pb) - i;
  return u > 0 ? i / u : 0;
}
function boxIou(a, b) {
  const [ax1, ay1, ax2, ay2] = a.box, [bx1, by1, bx2, by2] = b.box;
  const i = Math.max(0, Math.min(ax2, bx2) - Math.max(ax1, bx1)) * Math.max(0, Math.min(ay2, by2) - Math.max(ay1, by1));
  const u = (ax2 - ax1) * (ay2 - ay1) + (bx2 - bx1) * (by2 - by1) - i;
  return u > 0 ? i / u : 0;
}
// as utils/mainDetection.ts with nothing selected and nothing excluded: the most confident, the first of equals
const mainIndex = (dets) => dets.reduce((best, d, i) => (best === null || d.conf > dets[best].conf ? i : best), null);

// ─── one photo ───────────────────────────────────────────────────────────────

function comparePhoto(r) {
  const olds = r.old.dets, news = r.new.dets;
  const pairs = [];
  for (let i = 0; i < olds.length; i += 1) for (let j = 0; j < news.length; j += 1) pairs.push([rotatedIou(olds[i], news[j]), i, j]);
  pairs.sort((p, q) => q[0] - p[0]);
  const oldPair = new Map(), newPair = new Map();
  for (const [iou, i, j] of pairs) {
    if (iou < MATCH_IOU) break;
    if (oldPair.has(i) || newPair.has(j)) continue;
    oldPair.set(i, { j, iou });
    newPair.set(j, { i, iou });
  }
  const bestIou = (d, others) => others.reduce((m, o) => Math.max(m, rotatedIou(d, o)), 0);
  // a detection without a pair that still covers a detection of the other version (IoU >= 0.5, which is paired with another one) is a
  // second box on the same object: a duplicate that the other version does not have
  const unpaired = (d, others) => {
    const iou = bestIou(d, others);
    return { conf: d.conf, bestIou: iou, dup: iou >= MATCH_IOU, det: d };
  };
  const lost = olds.flatMap((d, i) => (oldPair.has(i) ? [] : [unpaired(d, news)]));
  const gained = news.flatMap((d, j) => (newPair.has(j) ? [] : [unpaired(d, olds)]));
  const deltas = [...oldPair].map(([i, { j, iou }]) => ({ i, j, iou, old: olds[i].conf, new: news[j].conf, delta: news[j].conf - olds[i].conf }));

  const mo = mainIndex(olds), mn = mainIndex(news);
  let main;
  if (mo === null && mn === null) main = { kind: "none" };
  else if (mo === null) main = { kind: "gained", newConf: news[mn].conf };
  else if (mn === null) main = { kind: "lost", oldConf: olds[mo].conf };
  else {
    const iou = rotatedIou(olds[mo], news[mn]);
    const aiou = boxIou(olds[mo], news[mn]);
    // the same object: the main detections are a pair (or overlap as much as a pair would)
    const samePair = oldPair.get(mo)?.j === mn;
    const kind = iou >= 0.9 ? "same" : samePair || iou >= MATCH_IOU ? "shifted" : "other";
    // when the main detection is another object: is the old main one still found, and how sure
    const oldMainNow = oldPair.has(mo) ? news[oldPair.get(mo).j].conf : null;
    main = { kind, iou, aiou, oldConf: olds[mo].conf, newConf: news[mn].conf, old: olds[mo], new: news[mn], oldMainNow };
  }
  return { path: r.path, folder: r.folder, w: r.w, h: r.h, nOld: olds.length, nNew: news.length, lost, gained, deltas, main, ms: [r.old.ms, r.new.ms] };
}

// ─── all photos ──────────────────────────────────────────────────────────────

const meta = JSON.parse(readFileSync(join(OUT, "meta.json"), "utf8"));
const latest = new Map();
for (const line of readFileSync(join(OUT, "results.jsonl"), "utf8").split("\n")) {
  if (!line.trim()) continue;
  let r;
  try {
    r = JSON.parse(line);
  } catch {
    continue; // half a line left by a run that was stopped
  }
  if (!r.error || !latest.has(r.path) || latest.get(r.path).error) latest.set(r.path, r);
}
if (AREA_BELOW !== null) {
  for (const r of latest.values()) if (!r.error && Math.min(INPUT / r.w, INPUT / r.h) >= AREA_BELOW) r.new = r.old;
}
const errors = [...latest.values()].filter((r) => r.error);
const photos = [...latest.values()].filter((r) => !r.error).map(comparePhoto);

// a group of the summary: the top folder, and in the folders with photos of IdentiFly (*.dw.png, gray) those apart
const groupOf = (p) => (/\.dw\.png$/i.test(p.path) ? `${p.folder} (.dw.png)` : /^(skrzydełka|skrzydła)/.test(p.folder) ? `${p.folder} (JPG)` : p.folder);
const groups = new Map();
for (const p of photos) {
  const g = groupOf(p);
  if (!groups.has(g)) groups.set(g, []);
  groups.get(g).push(p);
}

function summarize(list) {
  const s = {
    photos: list.length, old: 0, new: 0, fewer: 0, more: 0, lostPhotos: 0, lost: 0, lostDup: 0, gainedPhotos: 0, gained: 0, gainedDup: 0,
    main: { same: 0, shifted: 0, other: 0, lost: 0, gained: 0, none: 0 }, pairs: 0, sumDelta: 0, drop05: 0, drop10: 0, maxDrop: 0,
    mainOld: 0, mainNew: 0, mainBoth: 0, msOld: 0, msNew: 0, big: 0,
  };
  for (const p of list) {
    s.old += p.nOld;
    s.new += p.nNew;
    if (p.nNew < p.nOld) s.fewer += 1;
    if (p.nNew > p.nOld) s.more += 1;
    if (p.lost.some((d) => !d.dup)) s.lostPhotos += 1;
    s.lost += p.lost.filter((d) => !d.dup).length;
    s.lostDup += p.lost.filter((d) => d.dup).length;
    if (p.gained.some((d) => !d.dup)) s.gainedPhotos += 1;
    s.gained += p.gained.filter((d) => !d.dup).length;
    s.gainedDup += p.gained.filter((d) => d.dup).length;
    s.main[p.main.kind] += 1;
    if (p.main.oldConf !== undefined && p.main.newConf !== undefined) {
      s.mainOld += p.main.oldConf;
      s.mainNew += p.main.newConf;
      s.mainBoth += 1;
    }
    for (const d of p.deltas) {
      s.pairs += 1;
      s.sumDelta += d.delta;
      if (d.delta < -0.05) s.drop05 += 1;
      if (d.delta < -0.1) s.drop10 += 1;
      s.maxDrop = Math.min(s.maxDrop, d.delta);
    }
    s.msOld += p.ms[0];
    s.msNew += p.ms[1];
    if (Math.max(p.w, p.h) > 640) s.big += 1;
  }
  return s;
}

const f2 = (v) => v.toFixed(2);
const f3 = (v) => v.toFixed(3);
const pct = (a, b) => (b ? `${((100 * a) / b).toFixed(1)}%` : "-");
const lines = [];
const out = (...l) => lines.push(...l);

out(
  "# Detector: bilinear vs area shrinking, regression over all photos",
  "",
  `- old: \`${meta.old.rev}\` ${meta.old.sha.slice(0, 12)} (bilinear, as Ultralytics); new: ${meta.new.sha.slice(0, 12)} (frontend/src tree ${meta.new.srcTree?.slice(0, 12)}; shrinking by areas)`,
  ...(AREA_BELOW !== null ? [`- **variant: areas only when the photo is shrunk to less than ${AREA_BELOW} of its size; for the other photos "new" is the old result**`] : []),
  `- model: \`detector.onnx\` sha256 ${meta.model.sha256}`,
  `- data: \`${meta.data}\`, ${photos.length} photos compared, ${errors.length} failed`,
  `- both versions are the app's own \`utils/yoloDetector.ts\`, run in Chrome without a window (bench/detector-regression.mjs); the detector keeps detections of 0.25 and more`,
  `- detections are paired by the IoU of the rotated rectangles (>= ${MATCH_IOU}); "lost" = a detection of the old version without a pair and without any detection of the new version over it (under 0.25 now), "new" = the same the other way round; a box without a pair that lies over a paired one (IoU >= ${MATCH_IOU}) is a duplicate: a second box on the same object`,
  `- main detection = the most confident (what Process crops): "same" IoU >= 0.9, "shifted" the same object with IoU < 0.9, "other" another object`,
  "",
  "## Summary per folder",
  "",
  "| folder | photos | > 640 px | detections old → new | photos fewer / more | photos with lost / new | lost / new detections | duplicate boxes gone / new | main same / shifted / other / lost / gained | mean main conf old → new | paired: mean Δconf, drops > 0.05 / > 0.1, worst | ms old → new |",
  "|---|---:|---:|---|---|---|---|---|---|---|---|---|",
);
const rows = [...groups.keys()].sort((a, b) => {
  const rank = (g) => (g.startsWith("pulawy") ? 0 : g.startsWith("skrzydełka") ? 1 : g.startsWith("skrzydła") ? 2 : 3);
  return rank(a) - rank(b) || a.localeCompare(b);
});
const row = (name, s) =>
  `| ${name} | ${s.photos} | ${s.big} | ${s.old} → ${s.new} | ${s.fewer} / ${s.more} | ${s.lostPhotos} / ${s.gainedPhotos} | ${s.lost} / ${s.gained} | ${s.lostDup} / ${s.gainedDup} | ${s.main.same} / ${s.main.shifted} / ${s.main.other} / ${s.main.lost} / ${s.main.gained} | ${s.mainBoth ? `${f3(s.mainOld / s.mainBoth)} → ${f3(s.mainNew / s.mainBoth)}` : "-"} | ${s.pairs ? `${s.sumDelta / s.pairs >= 0 ? "+" : ""}${f3(s.sumDelta / s.pairs)}, ${s.drop05} / ${s.drop10}, ${f3(s.maxDrop)}` : "-"} | ${s.photos ? `${Math.round(s.msOld / s.photos)} → ${Math.round(s.msNew / s.photos)}` : "-"} |`;
for (const g of rows) out(row(g, summarize(groups.get(g))));
const wingFolders = photos.filter((p) => p.folder.endsWith("-wing-images"));
out(row("**all *-wing-images**", summarize(wingFolders)), row("**all**", summarize(photos)), "");

const all = summarize(photos);
out(
  `Paired detections: ${all.pairs}, ${pct(all.drop05, all.pairs)} lose more than 0.05 of confidence. Photos with fewer detections: ${all.fewer} (${pct(all.fewer, all.photos)}); with more: ${all.more} (${pct(all.more, all.photos)}).`,
  "",
);

const det = (d) => `${f2(d.conf)} at (${Math.round(d.det.cx)}, ${Math.round(d.det.cy)}) ${Math.round(d.det.w)}×${Math.round(d.det.h)}, best IoU with the other version ${f2(d.bestIou)}`;
const section = (title, list, describe) => {
  out(`## ${title} (${list.length})`, "");
  if (!list.length) out("None.", "");
  else {
    for (const p of list) out(`- \`${p.path}\` (${p.w}×${p.h}, ${p.nOld} → ${p.nNew}): ${describe(p)}`);
    out("");
  }
};
section("Photos where a detection disappeared", photos.filter((p) => p.lost.some((d) => !d.dup)), (p) => p.lost.filter((d) => !d.dup).map(det).join("; "));
section(
  "Photos whose main detection moved or changed",
  photos.filter((p) => ["shifted", "other", "lost", "gained"].includes(p.main.kind)),
  (p) =>
    p.main.kind === "lost" || p.main.kind === "gained"
      ? `main ${p.main.kind} (conf ${f2(p.main.oldConf ?? p.main.newConf)})`
      : `${p.main.kind}: IoU rotated ${f2(p.main.iou)}, axis-aligned ${f2(p.main.aiou)}, conf ${f2(p.main.oldConf)} → ${f2(p.main.newConf)}, centre moved ${Math.round(Math.hypot(p.main.old.cx - p.main.new.cx, p.main.old.cy - p.main.new.cy))} px` +
        (p.main.kind === "other" ? (p.main.oldMainNow === null ? "; the old main detection is not found any more" : `; the old main detection is still found (conf ${f2(p.main.oldMainNow)})`) : ""),
);
section("Photos with a new detection", photos.filter((p) => p.gained.some((d) => !d.dup)), (p) => `${p.gained.filter((d) => !d.dup).length} new: ` + p.gained.filter((d) => !d.dup).map((d) => f2(d.conf)).join(", "));
section("Photos where a duplicate box disappeared or appeared", photos.filter((p) => p.lost.some((d) => d.dup) || p.gained.some((d) => d.dup)), (p) =>
  [...p.lost.filter((d) => d.dup).map((d) => `gone: ${det(d)}`), ...p.gained.filter((d) => d.dup).map((d) => `new: ${det(d)}`)].join("; "));
const drops = photos.flatMap((p) => p.deltas.filter((d) => d.delta < -0.1).map((d) => ({ p, d }))).sort((a, b) => a.d.delta - b.d.delta);
out(`## Paired detections whose confidence fell by more than 0.1 (${drops.length})`, "");
if (!drops.length) out("None.", "");
for (const { p, d } of drops) out(`- \`${p.path}\`: ${f3(d.old)} → ${f3(d.new)} (IoU ${f2(d.iou)})`);
out("");
if (errors.length) {
  out(`## Photos that failed (${errors.length})`, "");
  for (const e of errors) out(`- \`${e.path}\`: ${e.error.split("\n")[0]}`);
  out("");
}

writeFileSync(REPORT, lines.join("\n"));
const cases = photos
  .filter((p) => p.lost.length || p.gained.length || p.main.kind !== "same" && p.main.kind !== "none" || p.deltas.some((d) => d.delta < -0.1))
  .map((p) => ({ path: p.path, w: p.w, h: p.h, lost: p.lost.map((l) => ({ ...l.det, dup: l.dup })), gained: p.gained.map((g) => ({ ...g.det, dup: g.dup })), main: p.main.kind }));
writeFileSync(join(OUT, "cases.json"), JSON.stringify({ data: meta.data, cases }, null, 1));
console.log(`${photos.length} photos, ${errors.length} failed; report: ${REPORT}; ${cases.length} cases in ${join(OUT, "cases.json")}`);
if (!existsSync(REPORT)) process.exit(1);
