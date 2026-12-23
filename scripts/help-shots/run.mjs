#!/usr/bin/env node
// Help screenshots from the real app (help rebuild, 22 Dec 2026).
//
//   node scripts/help-shots/run.mjs                 every article
//   node scripts/help-shots/run.mjs invite-a-guest  one article (or several, space-separated)
//
// Starts the client with Vite, opens it in Chrome (playwright-core, the installed Google Chrome), and answers every
// /api call from fixtures.mjs: one made-up show, "The Demo Show". Nothing reaches a server, nothing is saved or sent,
// and no real host's data is ever on screen. Each step clicks through the real screens, draws a box round the button
// the step names, crops to the part that matters and writes client/public/help/shots/<slug>-<n>.webp, 1600px wide,
// light mode. A UI change to a screen in an article's `screens` list (client/src/lib/helpGuides.ts) means re-run it.
import { chromium } from "playwright-core";
import { createServer } from "vite";
import sharp from "sharp";
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { routes as baseRoutes } from "./fixtures.mjs";
import { ARTICLES } from "./articles.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "../..");
const OUT = join(root, "client/public/help/shots");
const ASSETS = join(tmpdir(), "mv-help-shots");
mkdirSync(OUT, { recursive: true });
mkdirSync(ASSETS, { recursive: true });

// ---- Demo pictures and video, made here so nothing real is used -------------------------------------------------
const NAVY = "#053877", GOLD = "#F0A71F";
async function makeAssets() {
  const covers = [[NAVY, GOLD], ["#0f172a", "#e2e8f0"], ["#7c2d12", "#fde68a"],
    // The second demo show's, for "Put all your shows in one account".
    ["#0f172a", "#e2e8f0", "SECOND DEMO"], ["#14532d", "#fde68a", "SECOND DEMO"], ["#7c2d12", "#fde68a", "SECOND DEMO"]];
  for (const [i, [bg, fg, name = "THE DEMO"]] of covers.entries()) {
    const f = join(ASSETS, `cover${i + 1}.png`);
    if (existsSync(f)) continue;
    const bars = Array.from({ length: 13 }, (_, k) => { const h = 40 + Math.round(120 * Math.abs(Math.sin(k * 1.7 + i))); return `<rect x="${130 + k * 28}" y="${380 - h / 2}" width="14" height="${h}" rx="7" fill="${fg}"/>`; }).join("");
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="600"><rect width="600" height="600" fill="${bg}"/>${bars}<text x="300" y="190" font-family="Arial" font-weight="700" font-size="60" fill="${fg}" text-anchor="middle">${name}</text><text x="300" y="260" font-family="Arial" font-weight="700" font-size="60" fill="${fg}" text-anchor="middle">SHOW</text></svg>`;
    await sharp(Buffer.from(svg)).png().toFile(f);
  }
  const font = "/System/Library/Fonts/Supplemental/Arial Bold.ttf";
  const vid = (name, size, text, secs) => {
    const f = join(ASSETS, name);
    if (existsSync(f)) return;
    execFileSync("ffmpeg", ["-loglevel", "error", "-f", "lavfi", "-i", `color=c=0x053877:s=${size}:d=${secs}`, "-f", "lavfi", "-i", `sine=frequency=220:duration=${secs}`,
      "-vf", `drawtext=fontfile='${font}':text='${text}':fontcolor=0xF0A71F:fontsize=64:x=(w-text_w)/2:y=(h-text_h)/2`, "-shortest", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-y", f]);
  };
  vid("episode.mp4", "1280x720", "The Demo Show", 20);
  vid("clip.mp4", "720x1280", "Demo clip", 6);
  // A full-length episode (31 minutes, one frame a second, small) for the editor's timeline, so its length matches the 31:00 card.
  if (!existsSync(join(ASSETS, "episode-long.mp4"))) execFileSync("ffmpeg", ["-loglevel", "error", "-f", "lavfi", "-i", "color=c=0x053877:s=640x360:d=1860:r=1", "-f", "lavfi", "-i", "anullsrc=r=22050:cl=mono",
    "-vf", `drawtext=fontfile='${font}':text='The Demo Show':fontcolor=0xF0A71F:fontsize=40:x=(w-text_w)/2:y=(h-text_h)/2`, "-t", "1860", "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "16k", "-y", join(ASSETS, "episode-long.mp4")]);
  // A clip with four different moments (a drawn figure, no real face), so "Another frame" has something to show.
  if (!existsSync(join(ASSETS, "clip-frames.mp4"))) {
    const looks = [["#c9d3df", "#8fa1b6", 360, 1], ["#f3d9a4", "#d99a2b", 300, 1.15], ["#bcd3ee", "#4f7fb8", 420, 0.95], ["#cfe3d2", "#6f9c7c", 360, 1.3]];
    const inputs = [];
    for (const [i, [a, b, x, k]] of looks.entries()) {
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="720" height="1280"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><rect width="720" height="1280" fill="url(#g)"/><g transform="translate(${x} 640) scale(${k})" fill="#3b4b5f"><circle cx="0" cy="-60" r="130"/><path d="M-300 640c10-330 130-460 300-460s290 130 300 460z"/></g><rect x="90" y="1010" width="540" height="96" rx="14" fill="#04102b"/><text x="360" y="1074" text-anchor="middle" font-family="Arial" font-weight="bold" font-size="44" fill="#F0A71F">The Demo Show</text></svg>`;
      await sharp(Buffer.from(svg)).png().toFile(join(ASSETS, `clip-frame-${i}.png`));
      inputs.push("-loop", "1", "-t", String([3, 4, 4, 5][i]), "-r", "10", "-i", join(ASSETS, `clip-frame-${i}.png`));
    }
    execFileSync("ffmpeg", ["-loglevel", "error", ...inputs, "-filter_complex", "[0][1][2][3]concat=n=4:v=1:a=0,format=yuv420p", "-g", "5", "-c:v", "libx264", "-y", join(ASSETS, "clip-frames.mp4")]);
  }
  // The studio's camera and mic: a drawn figure in a room (no real face) and a low tone, fed to Chrome as its devices.
  if (!existsSync(join(ASSETS, "cam.y4m"))) {
    const cam = `<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#c9d3df"/><stop offset="1" stop-color="#8fa1b6"/></linearGradient></defs><rect width="1280" height="720" fill="url(#g)"/><rect x="900" y="90" width="260" height="380" rx="8" fill="#e8edf3" opacity=".55"/><rect x="120" y="470" width="220" height="250" rx="6" fill="#6b7f96" opacity=".35"/><circle cx="640" cy="300" r="120" fill="#3b4b5f"/><path d="M360 720c20-190 140-270 280-270s260 80 280 270z" fill="#3b4b5f"/></svg>`;
    await sharp(Buffer.from(cam)).png().toFile(join(ASSETS, "cam.png"));
    execFileSync("ffmpeg", ["-loglevel", "error", "-loop", "1", "-i", join(ASSETS, "cam.png"), "-t", "1", "-r", "15", "-pix_fmt", "yuv420p", "-y", join(ASSETS, "cam.y4m")]);
  }
  // A recording with two drawn people in tall boxes, and the clip made from it with the heads cut off, for "Adjust".
  if (!existsSync(join(ASSETS, "pair-square.mp4"))) {
    const person = (x, wall, shirt, dx) => `<g transform="translate(${x} 86)"><clipPath id="c${x}"><rect width="864" height="907" rx="24"/></clipPath><g clip-path="url(#c${x})"><rect width="864" height="907" fill="${wall}"/><rect x="${dx > 0 ? 70 : 600}" y="110" width="190" height="300" rx="10" fill="#fff" opacity=".45"/><circle cx="${432 + dx}" cy="330" r="150" fill="${shirt}"/><path d="M${72 + dx} 907c24-250 170-365 360-365s336 115 360 365z" fill="${shirt}"/></g></g>`;
    const pair = await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1920" height="1080"><rect width="1920" height="1080" fill="#0b3a8f"/>${person(77, "#c3d0de", "#3b4b5f", 40)}${person(979, "#ecd3a2", "#7a4a1d", -40)}</svg>`)).png().toBuffer();
    const band = await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="220"><rect width="1080" height="220" fill="${NAVY}"/><text x="540" y="100" font-family="Arial" font-weight="700" font-size="58" fill="#fff" text-anchor="middle">Why I almost didn't come home</text><text x="540" y="168" font-family="Arial" font-weight="700" font-size="38" fill="${GOLD}" text-anchor="middle">The Demo Show</text></svg>`)).png().toBuffer();
    await sharp(pair).toFile(join(ASSETS, "pair.png"));
    await sharp(band).toFile(join(ASSETS, "band.png"));
    const cut = (left, top, width, height, w, h) => sharp(pair).extract({ left, top, width, height }).resize(w, h).png().toBuffer();
    // The same places "our framing" gives in articles.mjs (adjustThumbnail).
    const tall = [{ input: band, left: 0, top: 0 }, { input: await cut(166, 400, 686, 540, 1080, 850), left: 0, top: 220 }, { input: await cut(1068, 400, 686, 540, 1080, 850), left: 0, top: 1070 }];
    const sq = [{ input: band, left: 0, top: 0 }, { input: await cut(340, 400, 339, 540, 540, 860), left: 0, top: 220 }, { input: await cut(1241, 400, 339, 540, 540, 860), left: 540, top: 220 }];
    for (const [name, h, parts] of [["pair-vertical", 1920, tall], ["pair-square", 1080, sq]]) await sharp({ create: { width: 1080, height: h, channels: 3, background: NAVY } }).composite(parts).png().toFile(join(ASSETS, `${name}.png`));
    for (const name of ["pair", "pair-vertical", "pair-square"]) execFileSync("ffmpeg", ["-loglevel", "error", "-loop", "1", "-i", join(ASSETS, `${name}.png`), "-t", name === "pair" ? "60" : "30", "-r", "10", "-g", "5", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-y", join(ASSETS, `${name}.mp4`)]);
  }
  if (!existsSync(join(ASSETS, "mic.wav"))) execFileSync("ffmpeg", ["-loglevel", "error", "-f", "lavfi", "-i", "sine=frequency=220:duration=5", "-y", join(ASSETS, "mic.wav")]);
}

/**
 * The studio needs a real media server to open. Articles with `livekit: true` get a throwaway one on this machine
 * (`livekit-server --dev`, brew install livekit), started here if it isn't running and stopped at the end.
 */
let livekit = null;
async function ensureLivekit() {
  const up = () => fetch("http://127.0.0.1:7880").then(() => true, () => false);
  if (await up()) return;
  livekit = spawn("livekit-server", ["--dev", "--bind", "127.0.0.1"], { stdio: "ignore" });
  livekit.on("error", () => { throw new Error("livekit-server isn't installed: brew install livekit"); });
  for (let i = 0; i < 40 && !(await up()); i++) await new Promise((r) => setTimeout(r, 250));
}

const FILES = { "/__demo/cover1.png": "cover1.png", "/__demo/cover2.png": "cover2.png", "/__demo/cover3.png": "cover3.png", "/__demo/cover4.png": "cover4.png", "/__demo/cover5.png": "cover5.png", "/__demo/cover6.png": "cover6.png", "/__demo/episode.mp4": "episode.mp4", "/__demo/clip.mp4": "clip.mp4", "/__demo/clip-frame.png": "clip-frame-0.png", "/__demo/host.png": "cam.png", "/__demo/pair-vertical.png": "pair-vertical.png" };

// ---- The page ---------------------------------------------------------------------------------------------------
const HIDE = `[data-testid="button-help-open"],[data-testid="button-checklist-open"],[data-testid="panel-checklist"],[data-testid="guide"]{display:none!important}`;

async function newPage(browser, extra = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2, colorScheme: "light", locale: "en-US", timezoneId: "America/New_York", permissions: ["camera", "microphone"] });
  await ctx.addInitScript(() => { try { localStorage.setItem("theme", "light"); } catch { /* */ } });
  const page = await ctx.newPage();
  const routes = { ...baseRoutes, ...extra };
  const missing = new Set();
  await page.route("**/__demo/**", (r) => {
    const f = FILES[new URL(r.request().url()).pathname];
    if (!f) return r.fulfill({ status: 404 });
    r.fulfill({ status: 200, contentType: f.endsWith(".png") ? "image/png" : "video/mp4", body: readFileSync(join(ASSETS, f)) });
  });
  await page.route("**/api/**", async (r) => {
    const req = r.request(), u = new URL(req.url());
    const key = `${req.method()} ${u.pathname}`;
    let v = routes[key + u.search] ?? routes[key];
    if (v === undefined) {
      const pat = Object.keys(routes).find((k) => k.includes("*") && new RegExp(`^${k.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, "[^/]+")}$`).test(key));
      v = pat ? routes[pat] : undefined;
    }
    if (typeof v === "function") v = await v(req);
    if (v && typeof v === "object" && "file" in v) {
      // Byte ranges, so the player can seek (the editor's playhead and Split need a real currentTime).
      const buf = readFileSync(join(ASSETS, v.file));
      if (v.file.endsWith(".png")) return r.fulfill({ status: 200, contentType: "image/png", body: buf });
      const m = /bytes=(\d+)-(\d*)/.exec(r.request().headers()["range"] ?? "");
      if (!m) return r.fulfill({ status: 200, contentType: "video/mp4", headers: { "accept-ranges": "bytes" }, body: buf });
      const a = Number(m[1]), z = m[2] ? Math.min(Number(m[2]), buf.length - 1) : buf.length - 1;
      return r.fulfill({ status: 206, contentType: "video/mp4", headers: { "accept-ranges": "bytes", "content-range": `bytes ${a}-${z}/${buf.length}` }, body: buf.subarray(a, z + 1) });
    }
    if (v && typeof v === "object" && "__html" in v) return r.fulfill({ status: 200, contentType: "text/html", body: v.__html });
    if (v === undefined) { missing.add(key); v = req.method() === "GET" ? null : {}; }
    const [status, body] = Array.isArray(v) && typeof v[0] === "number" && v.length === 2 ? v : [200, v];
    r.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
  });
  page.on("pageerror", (e) => console.warn("  page error:", e.message.slice(0, 200)));
  page.missing = missing;
  return page;
}

async function settle(page) {
  await page.waitForLoadState("networkidle").catch(() => {});
  await page.addStyleTag({ content: HIDE }).catch(() => {});
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(400);
}

/** A box round each thing the step names, a little out from its edge, in a colour no screen uses. */
async function mark(page, locators) {
  const boxes = [];
  for (const l of locators) {
    const b = await l.boundingBox();
    if (!b) throw new Error(`nothing to mark: ${l}`);
    boxes.push(b);
  }
  await page.evaluate((bs) => {
    for (const b of bs) {
      const d = document.createElement("div");
      d.className = "mv-help-mark";
      Object.assign(d.style, { position: "absolute", left: `${b.x + scrollX - 6}px`, top: `${b.y + scrollY - 6}px`, width: `${b.width + 12}px`, height: `${b.height + 12}px`, border: "3px solid #E5484D", borderRadius: "12px", boxShadow: "0 0 0 3px rgba(255,255,255,.9), 0 4px 18px rgba(229,72,77,.35)", zIndex: 2147483647, pointerEvents: "none" });
      document.body.appendChild(d);
    }
  }, boxes);
  return boxes;
}

/**
 * Crop to `area` (a locator, or {x,y,width,height} in the window), or to the marks with room round them, never
 * narrower than 760px so the words stay a readable size at 1600 wide; then scale to exactly 1600 wide.
 */
async function shoot(page, file, { area, marks = [], pad = 32, phoneFocus } = {}) {
  const vw = 1280, vh = 800;
  let r;
  if (area && typeof area.boundingBox === "function") r = await area.boundingBox();
  else if (area) r = area;
  else {
    const x0 = Math.min(...marks.map((b) => b.x)), y0 = Math.min(...marks.map((b) => b.y));
    const x1 = Math.max(...marks.map((b) => b.x + b.width)), y1 = Math.max(...marks.map((b) => b.y + b.height));
    r = { x: x0 - pad, y: y0 - pad * 3, width: x1 - x0 + pad * 2, height: y1 - y0 + pad * 6 };
  }
  let { x, y, width, height } = { x: r.x - (area ? pad / 2 : 0), y: r.y - (area ? pad / 2 : 0), width: r.width + (area ? pad : 0), height: r.height + (area ? pad : 0) };
  if (width < 760) { x -= (760 - width) / 2; width = 760; }
  x = Math.max(0, Math.min(x, vw - width)); width = Math.min(width, vw);
  y = Math.max(0, y); height = Math.min(height, vh - y);
  const png = await page.screenshot({ clip: { x, y, width, height } });
  await sharp(png).resize({ width: 1600 }).webp({ quality: 86 }).toFile(join(OUT, file));
  // The phone copy (PM, 22 Dec): just the red box and a little round it, about twice the size the whole picture
  // would show at 390, so its words are readable. No box marked: the phone gets the whole picture.
  const phone = join(OUT, file.replace(/\.webp$/, "-phone.webp"));
  // phoneFocus: which marks the phone copy centres on, when two are far apart (a box on the left, its button on the right).
  const pm = phoneFocus ? phoneFocus.map((i) => marks[i]) : marks;
  if (pm.length) {
    const x0 = Math.min(...pm.map((b) => b.x)), y0 = Math.min(...pm.map((b) => b.y));
    const x1 = Math.max(...pm.map((b) => b.x + b.width)), y1 = Math.max(...pm.map((b) => b.y + b.height));
    const pw = Math.min(vw, Math.max(400, x1 - x0 + 80)), ph = Math.min(vh, Math.max(240, y1 - y0 + 120));
    const px = Math.max(0, Math.min((x0 + x1) / 2 - pw / 2, vw - pw)), py = Math.max(0, Math.min((y0 + y1) / 2 - ph / 2, vh - ph));
    const small = await page.screenshot({ clip: { x: px, y: py, width: pw, height: ph } });
    await sharp(small).resize({ width: 800 }).webp({ quality: 86 }).toFile(phone);
  } else {
    await sharp(png).resize({ width: 800 }).webp({ quality: 86 }).toFile(phone);
  }
  await page.evaluate(() => document.querySelectorAll(".mv-help-mark").forEach((n) => n.remove()));
  console.log("  ✓", file);
}

/**
 * The phone copy taken from the real phone layout (PM, 22 Dec), for a step whose close crop would lose the row's name
 * (a button at the far right of a wide row). The window goes to 390 wide, `around` (the row) is brought to the middle,
 * `marks` get their box, and the picture is the full phone width round the row. Then the window goes back.
 * Call it right after shoot() for the same file: it replaces that shot's -phone copy.
 */
async function shootPhone(page, file, { marks: locs, around }) {
  const back = page.viewportSize();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(700);
  const target = around ?? locs[0];
  let r = null;
  // The dashboard can scroll itself back to the top after a resize: bring the row back until it stays in view.
  for (let i = 0; i < 5; i++) {
    await target.evaluate((e) => e.scrollIntoView({ block: "center" }));
    await page.waitForTimeout(400);
    r = await target.boundingBox();
    if (r && r.y > 40 && r.y + r.height < 804) break;
  }
  if (!r) throw new Error(`nothing to show on the phone: ${target}`);
  const boxes = await mark(page, locs);
  const y0 = Math.min(r.y, ...boxes.map((b) => b.y)), y1 = Math.max(r.y + r.height, ...boxes.map((b) => b.y + b.height));
  const y = Math.max(0, y0 - 28), height = Math.min(844 - y, y1 - y0 + 56);
  const png = await page.screenshot({ clip: { x: 0, y, width: 390, height } });
  await sharp(png).resize({ width: 780 }).webp({ quality: 86 }).toFile(join(OUT, file.replace(/\.webp$/, "-phone.webp")));
  await page.evaluate(() => document.querySelectorAll(".mv-help-mark").forEach((n) => n.remove()));
  await page.setViewportSize(back);
  await page.waitForTimeout(700);
  console.log("  ✓", file.replace(/\.webp$/, "-phone.webp"), "(phone layout)");
}

// ---- Run ----------------------------------------------------------------------------------------------------------
await makeAssets();
const vite = await createServer({ configFile: join(root, "vite.config.ts"), logLevel: "error", server: { port: 5198 } });
await vite.listen();
const ORIGIN = "http://localhost:5198";
const browser = await chromium.launch({ channel: "chrome", args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", `--use-file-for-fake-video-capture=${join(ASSETS, "cam.y4m")}`, `--use-file-for-fake-audio-capture=${join(ASSETS, "mic.wav")}`] });
const want = process.argv.slice(2);
let failed = 0;
try {
  for (const a of ARTICLES.filter((x) => !want.length || want.includes(x.slug))) {
    console.log(a.slug);
    if (a.livekit) await ensureLivekit();
    const page = await newPage(browser, a.routes);
    try {
      await a.shots({ page, go: async (path) => { await page.goto(ORIGIN + path); await settle(page); }, settle: () => settle(page), mark: (...l) => mark(page, l), shoot: (file, opts) => shoot(page, file, opts), shootPhone: (file, opts) => shootPhone(page, file, opts) });
    } catch (e) {
      failed++;
      console.error(`  ✗ ${a.slug}: ${e.message}`);
      await page.screenshot({ path: join(ASSETS, `${a.slug}-failed.png`) }).catch(() => {});
      console.error(`    what the page showed: ${join(ASSETS, `${a.slug}-failed.png`)}`);
    }
    if (page.missing.size) console.log("  (answered with nothing: " + [...page.missing].join(", ") + ")");
    await page.context().close();
  }
} finally {
  await browser.close();
  await vite.close();
  livekit?.kill();
}
writeFileSync(join(ASSETS, "last-run.txt"), new Date().toISOString());
process.exit(failed ? 1 : 0);
