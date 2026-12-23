// The public pages' text for agents that don't run scripts (PM for Andrew, 18 Dec: Agent Readiness push 2).
// Renders each public page from THIS build (dist/public, after `npm run build`) in headless Chrome, signed out, the way
// a visitor sees it, and keeps its words: headings, paragraphs, lists, links, the nav and the footer. middleware.ts puts
// them into the page's HTML (shared/publicPages.ts). Nothing is written by hand, so the words are the live TSX's.
// Run after changing any public page's copy, then commit shared/publicPages.gen.ts:
//   npm run build && node scripts/build-public-pages.mjs
// The boot check fails when a page's headings here no longer match client/src (it names the page).
// The app's own data (/api/...) is read, GET only, from the live site, so lists and plans render as they really are.
import { execFile } from "node:child_process";
import { createServer } from "node:http";
import { readFileSync, writeFileSync, existsSync, statSync, readdirSync } from "node:fs";
import { extname, join } from "node:path";
import { promisify } from "node:util";

const LIVE = (process.argv[2] || "https://www.militaryvoices.io").replace(/\/+$/, "");
const CHROME = process.env.CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const DIST = "dist/public";
// The public pages (shared/siteMeta.ts) less /platform and /policy (the same pages as / and /privacy), /faq (the
// Marathon's, a past event), and the two unlisted ones; and the help articles (the help centre's, less Radio's booth).
const PAGES = [
  "/", "/pricing", "/features", "/discover", "/directory", "/events", "/for-brands", "/about-us", "/help", "/privacy", "/terms", "/military-travel-benefits",
  "/help/host-your-podcast", "/help/invite-a-guest", "/help/clips-with-captions", "/help/connect-youtube", "/help/post-a-clip",
  "/help/record-in-your-studio", "/help/change-your-plan", "/help/find-a-guest",
  "/help/list-on-apple-and-spotify", "/help/upload-a-video", "/help/smartlink-hero", "/help/connect-zoom", "/help/spotify-stats", "/help/edit-your-episode", "/help/put-back-deleted", "/help/cohost-in-your-studio", "/help/youtube-stream-key", "/help/music-intro-outro", "/help/go-live-from-your-studio", "/help/go-live-on-facebook", "/help/switch-scenes", "/help/booking-page", "/help/trim-a-clip", "/help/take-your-podcast-down", "/help/show-on-youtube", "/help/email-your-fans", "/help/add-a-show", "/help/change-cover-or-hosts", "/help/fix-a-name", "/help/get-your-studio-ready", "/help/save-guest-questions", "/help/find-your-time-slot", "/help/pick-a-clip-thumbnail", "/help/adjust-a-clip-thumbnail",
  "/help/podcast", "/help/studio", "/help/guests", "/help/postify", "/help/library", "/help/send-a-recording", "/help/zoom",
  "/help/youtube", "/help/smartlink", "/help/stats", "/help/credits", "/help/account",
];

// Runs in the page: waits for the app to render, then writes what it found into <pre id="mv-out">.
const EXTRACT = `<script>(function(){
  var BLOCK = { H1:1, H2:1, H3:1, H4:1, P:1, LI:1, BLOCKQUOTE:1, DT:1, DD:1 };
  var SKIP = { SCRIPT:1, STYLE:1, SVG:1, svg:1, BUTTON:1, INPUT:1, TEXTAREA:1, SELECT:1, VIDEO:1, AUDIO:1, CANVAS:1, IFRAME:1, NOSCRIPT:1 };
  function clean(s){ return String(s||"").replace(/\\s+/g," ").trim(); }
  function hidden(e){ if (e.getAttribute("aria-hidden")==="true" || e.getAttribute("role")==="dialog") return true; var cs=getComputedStyle(e); return cs.display==="none" || cs.visibility==="hidden"; }
  // A sample panel (the console, green room and post mock-ups) holds our sample photos and no heading of its own.
  function mock(e){ return e.querySelector && e.querySelector('img[src*="/platform/"],img[src*="/hero-"]') && !e.querySelector("h1,h2,h3,h4"); }
  function href(a){ var h=a.getAttribute("href")||""; if (/^(https?:|mailto:|\\/)/.test(h)) return h.replace(/^https?:\\/\\/(www\\.)?militaryvoices\\.(io|ai)/, "") || "/"; return ""; }
  function walk(el, out){
    for (var i=0;i<el.children.length;i++){
      var c=el.children[i], t=c.tagName;
      // The site's bar (a header holding the nav) and footer are kept apart; a page's own <header> (its H1) is read.
      if (SKIP[t] || hidden(c) || mock(c) || t==="NAV" || t==="FOOTER" || (t==="HEADER" && c.querySelector("nav"))) continue;
      if (BLOCK[t]) {
        var txt=clean(c.innerText); if (!txt) continue;
        var as=c.querySelectorAll("a[href]"), one = as.length===1 && clean(as[0].innerText)===txt ? href(as[0]) : "";
        out.push(one ? [t.toLowerCase(), txt, one] : [t.toLowerCase(), txt]); continue;
      }
      if (t==="A") { var h=href(c), x=clean(c.innerText); if (h && x) out.push(["a", x, h]); continue; }
      walk(c, out);
    }
  }
  function links(sel){ var o=[], seen={}; document.querySelectorAll(sel).forEach(function(a){ var h=href(a), x=clean(a.innerText); if (h && x && !seen[h+x]) { seen[h+x]=1; o.push([x,h]); } }); return o; }
  function done(){
    var root=document.getElementById("root"), blocks=[];
    walk(root, blocks);
    var dedup=[]; blocks.forEach(function(b){ var l=dedup[dedup.length-1]; if (!l || l[0]!==b[0] || l[1]!==b[1]) dedup.push(b); });
    var foot=document.querySelector("footer");
    var md=document.querySelector('meta[name="description"]');
    var out={ title: document.title, description: md ? md.getAttribute("content") : "", nav: links('header nav a[href], nav[aria-label="Primary"] a[href]'), footer: links("footer a[href]"),
      footerText: foot ? Array.prototype.map.call(foot.querySelectorAll("p"), function(p){ return clean(p.innerText); }).filter(Boolean) : [], blocks: dedup };
    var pre=document.createElement("pre"); pre.id="mv-out"; pre.textContent=JSON.stringify(out); document.body.appendChild(pre);
  }
  var t0=Date.now();
  (function wait(){ if (document.querySelector("#root h1") && Date.now()-t0>2500) return setTimeout(done, 1500); if (Date.now()-t0>12000) return done(); setTimeout(wait, 250); })();
})();</script>`;

const TYPES = { ".js": "text/javascript", ".css": "text/css", ".html": "text/html", ".json": "application/json", ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".webmanifest": "application/manifest+json", ".ico": "image/x-icon" };
const shell = readFileSync(join(DIST, "index.html"), "utf8").replace("</body>", `${EXTRACT}</body>`);
const relay = createServer(async (req, res) => {
  const path = decodeURIComponent(req.url.split("?")[0]);
  if (req.method !== "GET") { res.writeHead(405).end(); return; }
  const file = join(DIST, path);
  if (path !== "/" && existsSync(file) && statSync(file).isFile()) { res.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream" }).end(readFileSync(file)); return; }
  if (/^\/(api|og|s|go|e|feed)\//.test(path)) {
    try {
      const r = await fetch(LIVE + req.url, { headers: { accept: req.headers.accept ?? "*/*" } });
      res.writeHead(r.status, { "content-type": r.headers.get("content-type") ?? "application/octet-stream" }).end(Buffer.from(await r.arrayBuffer()));
    } catch { res.writeHead(502).end(); }
    return;
  }
  res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(shell);
});
await new Promise((ok) => relay.listen(0, "127.0.0.1", ok));
const READ_FROM = `http://127.0.0.1:${relay.address().port}`;

// The footer's Marathon column (a past event, PM 18 Dec: no Marathon FAQ) and its column labels stay out.
const MARATHON = new Set(["/marathon", "/marathon#podcasters", "/keepsake", "/schedule", "/agenda", "/prepare", "/sponsor", "/faq", "/text-alerts"]);
// The drift guard: every heading that's written out in client/src as it reads is checked by the boot check. If one is
// changed in the page, the boot check names the page and asks for this script to be re-run.
const norm = (s) => s.replace(/&apos;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/\{" "\}/g, " ").replace(/\s+/g, " ");
const src = [];
(function read(dir) { for (const f of readdirSync(dir, { withFileTypes: true })) { const p = join(dir, f.name); if (f.isDirectory()) read(p); else if (/\.tsx?$/.test(f.name)) src.push(norm(readFileSync(p, "utf8"))); } })("client/src");
const inSource = (t) => src.some((s) => s.includes(t));
const pages = {};
const checks = [];
let nav = [], footer = [], footerText = [];
for (const path of PAGES) {
  const { stdout } = await promisify(execFile)(CHROME, ["--headless=new", "--disable-gpu", "--window-size=1280,2400", "--virtual-time-budget=20000", "--dump-dom", READ_FROM + path], { encoding: "utf8", maxBuffer: 50e6 });
  const m = stdout.match(/<pre id="mv-out">([\s\S]*?)<\/pre>/);
  if (!m) throw new Error(`${path}: the page didn't finish rendering`);
  const got = JSON.parse(m[1].replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&"));
  const h1 = got.blocks.filter((b) => b[0] === "h1");
  if (h1.length !== 1) throw new Error(`${path}: ${h1.length} H1s (want exactly one)`);
  const words = got.blocks.map((b) => b[1]).join(" ");
  // House rules (PM, 18 Dec): never Andrew's name; Radio is off. The privacy policy and terms are legal text and are kept
  // word for word, so their mention of booked Radio slots stays.
  if (/\bandrew\b/i.test(words)) throw new Error(`${path}: has Andrew's name`);
  if (!["/privacy", "/terms"].includes(path) && /\bradio\b/i.test(words)) throw new Error(`${path}: mentions Radio, which is off: ${words.match(/.{0,60}\bradio\b.{0,60}/i)?.[0]}`);
  const def = "MilitaryVoices.io — The platform for military voices";
  // The page's own description, else its first paragraph after the H1 (its own words).
  const first = got.blocks.slice(got.blocks.indexOf(h1[0]) + 1).find((b) => b[0] === "p" && b[1].length > 40)?.[1] ?? "";
  // /pricing opens on the plan cards, so it keeps the site's own description.
  const description = (got.description && !/^Record and go live with your guests/.test(got.description) || path === "/" || path === "/pricing" ? got.description : first).slice(0, 300);
  pages[path] = { title: got.title === def && path !== "/" ? `${h1[0][1].replace(/\.$/, "")} · MilitaryVoices.io` : got.title, description, blocks: got.blocks };
  for (const b of got.blocks) if (/^h[12]$/.test(b[0]) && inSource(b[1])) checks.push([path, b[1]]);
  if (path === "/") {
    nav = got.nav;
    footer = got.footer.filter(([, h]) => !MARATHON.has(h));
    footerText = got.footerText.filter((t) => /[a-z]/.test(t));
  }
  console.log(path.padEnd(28), got.blocks.length, "blocks,", words.split(/\s+/).length, "words");
}
relay.close();

writeFileSync("shared/publicPages.gen.ts", `// Generated by scripts/build-public-pages.mjs from the built public pages, rendered signed out. Don't edit by hand:
// change the page, \`npm run build\`, re-run the script, commit. middleware.ts serves these words in each page's HTML.
// A block is [tag, text] or [tag, text, href]; tags are h1–h4, p, li, blockquote, dt, dd and a.
export type StaticBlock = [string, string] | [string, string, string];
export const STATIC_NAV: [string, string][] = ${JSON.stringify(nav)};
export const STATIC_FOOTER: [string, string][] = ${JSON.stringify(footer)};
export const STATIC_FOOTER_TEXT: string[] = ${JSON.stringify(footerText)};
export const STATIC_PAGES: Record<string, { title: string; description: string; blocks: StaticBlock[] }> = ${JSON.stringify(pages, null, 1)};
/** Headings written out in client/src as they read: the boot check fails if one no longer is (re-run this script). */
export const STATIC_CHECKS: [string, string][] = ${JSON.stringify(checks)};
`);
console.log("wrote shared/publicPages.gen.ts:", Object.keys(pages).length, "pages");
