// Runs two versions of the app's wing detector (utils/yoloDetector.ts) on every photo of a data folder, in Chrome without a window,
// and writes what each of them found. The "new" version is the working tree, the "old" one is utils/ of a git revision (main by
// default), taken out with git archive. Both run the real TypeScript of the app, served by Vite, with the same model.
//
//   node bench/detector-regression.mjs [--data <folder>] [--out <folder>] [--old <rev>] [--workers 6] [--folders a,b] [--limit n]
//                                      [--old-fn <name>] [--new-fn <name>]
//
// --old worktree runs the working tree on both sides; --old-fn and --new-fn name the exported function of yoloDetector.ts that a
// side calls (detectFromUrl by default), e.g. --old worktree --new-fn detectPreciselyFromUrl compares Detect with "Detect more
// precisely".
//
// The results go to <out>/results.jsonl, one line a photo, written as they come; a run that is started again skips the photos that
// are done (a photo that failed is tried again). bench/detector-compare.mjs compares the two versions and writes the report.
// Needs the npm packages of the frontend (playwright-core included) and Google Chrome.
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { createReadStream, createWriteStream, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, extname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { createServer } from "vite";

const frontend = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const repo = resolve(frontend, "..");

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith("--") ? [...acc, [a.slice(2), all[i + 1]?.startsWith("--") ? "true" : all[i + 1]]] : acc), []),
);
const DATA = resolve(args.data ?? "C:/Users/X/projects/bees/data/raw");
const OUT = resolve(args.out ?? join(repo, "bench-results", "detector-downscale"));
const OLD_REV = args.old ?? "main";
const OLD_FN = args["old-fn"] ?? "detectFromUrl";
const NEW_FN = args["new-fn"] ?? "detectFromUrl";
const WORKERS = Number(args.workers ?? 6);
const LIMIT = args.limit ? Number(args.limit) : Infinity;
const MODEL = resolve(args.model ?? join(frontend, "public", "models", "detector.onnx"));
const MODEL_SHA256 = args.sha256 ?? "ba453a597e59cf5f91855e854159bf7ea728e5c59f8ebc83630cd42f7d1c499d";
// the folders of the photos: the default is the sheets of Pulawy, the 2026 photos, BM and every *-wing-images
const FOLDERS = args.folders
  ? args.folders.split(",")
  : ["pulawy", "skrzydełka 2026 świętokrzyskie", "skrzydła-BM", ...readdirSync(DATA).filter((d) => d.endsWith("-wing-images")).sort()];
const PICTURE = new Set([".png", ".jpg", ".jpeg"]);

const git = (...a) => {
  const r = spawnSync("git", ["-C", repo, ...a], { encoding: "buffer", maxBuffer: 1 << 28 });
  if (r.status !== 0) throw new Error(`git ${a.join(" ")}: ${r.stderr}`);
  return r.stdout;
};

// ─── the model, the versions, the photos ─────────────────────────────────────

const modelSha = createHash("sha256").update(readFileSync(MODEL)).digest("hex");
if (modelSha !== MODEL_SHA256) throw new Error(`the model ${MODEL} has sha256 ${modelSha}, expected ${MODEL_SHA256}`);

const WORKTREE = OLD_REV === "worktree";
const oldSha = WORKTREE ? "worktree" : git("rev-parse", OLD_REV).toString().trim();
const newSha = git("rev-parse", "HEAD").toString().trim();
// the tree of frontend/src: commits that change only the bench or the report keep it
const newSrc = git("rev-parse", "HEAD:frontend/src").toString().trim();
const dirty = git("status", "--porcelain", "--", "frontend/src").toString().trim() !== "";
const tree = join(frontend, "bench", ".trees", oldSha.slice(0, 12));
if (!WORKTREE && !existsSync(join(tree, "frontend", "src", "utils", "yoloDetector.ts"))) {
  mkdirSync(tree, { recursive: true });
  const tar = git("archive", "--format=tar", oldSha, "frontend/src/utils");
  const r = spawnSync("tar", ["-x", "-f", "-"], { input: tar, cwd: tree });
  if (r.status !== 0) throw new Error(`tar: ${r.stderr}`);
}
const versions = {
  old: {
    path: WORKTREE ? "/src/utils/yoloDetector.ts" : "/" + relative(frontend, join(tree, "frontend", "src", "utils", "yoloDetector.ts")).replaceAll("\\", "/"),
    fn: OLD_FN,
  },
  new: { path: "/src/utils/yoloDetector.ts", fn: NEW_FN },
};

function* walk(dir) {
  for (const e of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const p = join(dir, e.name);
    if (e.isDirectory()) yield* walk(p);
    else if (PICTURE.has(extname(e.name).toLowerCase())) yield p;
  }
}
const photos = FOLDERS.flatMap((f) => [...walk(join(DATA, f))].map((p) => ({ abs: p, path: relative(DATA, p).replaceAll("\\", "/"), folder: f })));

mkdirSync(OUT, { recursive: true });
const RESULTS = join(OUT, "results.jsonl");
const meta = {
  data: DATA,
  old: { rev: OLD_REV, sha: oldSha, fn: OLD_FN },
  new: { sha: newSha, srcTree: newSrc, dirtySrc: dirty, fn: NEW_FN },
  model: { path: MODEL, sha256: modelSha },
};
const metaFile = join(OUT, "meta.json");
if (existsSync(metaFile)) {
  const before = JSON.parse(readFileSync(metaFile, "utf8"));
  const fns = (m) => `${m.old.fn ?? "detectFromUrl"} ${m.new.fn ?? "detectFromUrl"}`;
  if (before.old.sha !== oldSha || fns(before) !== fns(meta) || before.new.srcTree !== newSrc || before.new.dirtySrc || dirty || before.model.sha256 !== modelSha) {
    throw new Error(`${OUT} holds results of other versions (${JSON.stringify(before)}); give another --out`);
  }
}
writeFileSync(metaFile, JSON.stringify({ ...meta, folders: FOLDERS }, null, 1));

const done = new Set();
if (existsSync(RESULTS)) {
  const text = readFileSync(RESULTS, "utf8");
  // a run that was stopped can leave half a line: it is skipped, and the next line starts on a line of its own
  if (text && !text.endsWith("\n")) writeFileSync(RESULTS, "\n", { flag: "a" });
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    let r;
    try {
      r = JSON.parse(line);
    } catch {
      continue;
    }
    if (!r.error) done.add(r.path);
  }
}
const queue = photos.filter((p) => !done.has(p.path)).slice(0, LIMIT);
console.log(`old ${OLD_REV} ${oldSha.slice(0, 12)}, new HEAD ${newSha.slice(0, 12)}${dirty ? " + changes in frontend/src" : ""}, model sha256 ${modelSha.slice(0, 12)}`);
console.log(`${photos.length} photos in ${FOLDERS.length} folders, ${done.size} done, ${queue.length} to go, ${WORKERS} workers`);
if (!queue.length) process.exit(0);
// One stream, open for the whole run. appendFileSync closes the file after every line, and the virus scanner then reads the
// whole file again: once the results were 10 MB, that blocked the process for seconds on every photo.
const results = createWriteStream(RESULTS, { flags: "a" });
const write = (record) => results.write(JSON.stringify(record) + "\n");

// ─── Vite and Chrome ─────────────────────────────────────────────────────────

process.chdir(frontend); // vite.config.ts finds the ONNX runtime files from the working directory
const byIndex = new Map(queue.map((p, i) => [String(i), p]));
const TYPES = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg" };
// The photos and the model are served by Vite itself, ahead of its own middlewares. Requests intercepted by Playwright
// (page.route) stalled for up to 20 s once a dozen Chrome instances ran at once, and the run slowed down to a tenth while the CPU idled.
function send(res, file, type) {
  res.setHeader("Content-Type", type);
  res.setHeader("Cache-Control", "no-store");
  createReadStream(file).on("error", () => res.writeHead(500).end()).pipe(res);
}
const servePhotos = {
  name: "detector-regression-files",
  configureServer(s) {
    s.middlewares.use("/__model", (_req, res) => send(res, MODEL, "application/octet-stream"));
    s.middlewares.use("/__img", (req, res) => {
      const p = byIndex.get((req.url ?? "").split("?")[0].replace(/^\//, ""));
      if (!p) return res.writeHead(404).end();
      send(res, p.abs, TYPES[extname(p.abs).toLowerCase()]);
    });
  },
};
const server = await createServer({
  root: frontend,
  configFile: join(frontend, "vite.config.ts"),
  plugins: [servePhotos],
  logLevel: "error",
  server: { port: 5299, strictPort: false },
});
await server.listen();
const base = server.resolvedUrls.local[0].replace(/\/$/, "");

// every worker has a Chrome of its own: the pages of one Chrome on one site share a renderer process, so they would not run in parallel
async function openPage() {
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(`${base}/bench/detector.html`);
  await page.waitForFunction(() => "bench" in window, null, { timeout: 120000 });
  const names = await page.evaluate(([m, v]) => window.bench.init(m, v), ["/__model", versions]);
  if (names.join() !== "old,new") throw new Error(`the page loaded ${names}`);
  return page;
}

function withTimeout(promise, ms) {
  let timer;
  const timeout = new Promise((_, reject) => (timer = setTimeout(() => reject(new Error(`timed out after ${ms} ms`)), ms)));
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

let finished = 0;
let failed = 0;
const started = Date.now();
function progress() {
  const s = (Date.now() - started) / 1000;
  const rate = finished / s;
  const eta = rate > 0 ? Math.round((queue.length - finished) / rate / 60) : "?";
  console.log(`${new Date().toISOString().slice(11, 19)} ${finished}/${queue.length} (${failed} failed), ${rate.toFixed(2)}/s, about ${eta} min left`);
}

// a page that has run many photos grows (about 1 GB in an hour) and gets slow, so a worker starts a new Chrome now and then
const RECYCLE = 200;

async function worker(id) {
  let page = await openPage();
  for (let n = 1; ; n += 1) {
    if (n % RECYCLE === 0) {
      await page.context().browser().close().catch(() => {});
      page = await openPage();
    }
    const i = queue.length - remaining.length;
    const p = remaining.shift();
    if (!p) break;
    try {
      const t0 = Date.now();
      const r = await withTimeout(page.evaluate((u) => window.bench.run(u), `/__img/${i}`), 600000);
      write({ path: p.path, folder: p.folder, ...r, wallMs: Date.now() - t0 });
    } catch (e) {
      failed += 1;
      write({ path: p.path, folder: p.folder, error: String(e?.message ?? e).slice(0, 500) });
      console.log(`worker ${id}: ${p.path}: ${String(e?.message ?? e).split("\n")[0]}`);
      await page.context().browser().close().catch(() => {});
      page = await openPage();
    }
    finished += 1;
    if (finished % 50 === 0) progress();
  }
  await page.context().browser().close();
}

const remaining = [...queue];
await Promise.all(Array.from({ length: WORKERS }, (_, id) => worker(id)));
progress();
await server.close();
await new Promise((resolve) => results.end(resolve));
console.log(`done: ${RESULTS}`);
process.exit(0);
