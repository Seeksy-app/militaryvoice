// The help template's self-review (help rebuild, 22 Dec 2026). Run before every batch ships:
//   npx tsx scripts/help-shots/review.mts [slug ...]
// 1. Checks each article against the template: ≤8 steps, one action a step, a shot for every step, the shot file
//    there and 1600px wide, ≤3 problems, 2–3 related links that resolve, ≤300 words outside the steps.
// 2. Checks the help's words are American (PM, 23 Dec): the articles, the search index, Alex's KB and the page text.
// 3. Opens each article signed out at 1440 wide and at 390 (a phone), light mode, and saves full-page pictures to
//    the folder it prints, so a person looks at both before it ships. Fails (exit 1) on any rule broken.
import { chromium } from "playwright-core";
import { createServer } from "vite";
import sharp from "sharp";
import { existsSync, mkdirSync, readFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { HELP_GUIDES } from "../../client/src/lib/helpGuides";
import { HELP_INDEX } from "../../client/src/lib/helpIndex";

const root = join(import.meta.dirname, "../..");
const OUT = join(tmpdir(), "mv-help-review");
mkdirSync(OUT, { recursive: true });
const want = process.argv.slice(2);
const guides = HELP_GUIDES.filter((g) => !want.length || want.includes(g.slug));
const words = (s: string) => s.replace(/\*\*|\[|\]\([^)]*\)/g, "").split(/\s+/).filter((w) => /\w/.test(w)).length;
const KNOWN = new Set(["/help", "/help/send-a-recording", "/help/zoom-story", "/help/podcast", "/help/studio", "/help/guests", "/help/postify", "/help/library", "/help/credits", "/help/account", "/help/smartlink", "/help/zoom", "/help/youtube", "/help/stats", "/faq", ...HELP_GUIDES.map((g) => `/help/${g.slug}`)]);

let bad = 0;
const fail = (slug: string, msg: string) => { bad++; console.log(`  ✗ ${slug}: ${msg}`); };
// British words, with the American one to use. "Tick" is "check": the app's own labels are UI/UX's to change.
const BRITISH: [RegExp, string][] = [[/\b(un)?tick(s|ed|ing)?\b/i, "check / uncheck"], [/\bcolour\w*/i, "color"], [/\bgrey\w*/i, "gray"], [/\bcentre\w*/i, "center"], [/\bfavourite\w*/i, "favorite"], [/\borganis\w+/i, "organiz-"], [/\brecognis\w+/i, "recogniz-"], [/\bprogrammes?\b/i, "program"], [/\bcancell(ed|ing)\b/i, "canceled / canceling"]];
const helpPages = readdirSync(join(root, "client/src/pages")).filter((f) => /^Help.*\.tsx$/.test(f)).map((f) => `client/src/pages/${f}`);
for (const f of ["client/src/lib/helpGuides.ts", "client/src/lib/helpIndex.ts", ...helpPages, "server/help.ts", "server/helpArticles.ts", "shared/publicPages.gen.ts"]) {
  let page = "/help"; // the generated files hold other pages too (Features, the FAQ); only the help ones are checked here
  readFileSync(join(root, f), "utf8").split("\n").forEach((line, i) => {
    if (f.endsWith("publicPages.gen.ts")) { page = /^ "(\/[^"]*)": \{/.exec(line)?.[1] ?? page; }
    if (f.endsWith("helpArticles.ts")) page = /=== .* · \S*?(\/[^\s]*) ===/.exec(line.replace(/https?:\/\/[^/\s]+|\b[\w.]+\.io(?=\/)/, ""))?.[1] ?? page;
    if (/^export const QUICK_ANSWERS/.test(line)) page = "/help"; // Alex's ready answers are ours too
    if (!page.startsWith("/help")) return;
    if (/^\s*(\/\/|\*|\/\*)/.test(line)) return;
    for (const [re, use] of BRITISH) { const m = re.exec(line); if (m) fail(`${f}:${i + 1}`, `"${m[0]}" is British, use "${use}"`); }
  });
}
for (const g of guides) {
  console.log(g.slug);
  if (g.steps.length > 8) fail(g.slug, `${g.steps.length} steps (8 at most)`);
  const outside = words(g.lead) + (g.before ?? []).reduce((n, b) => n + words(b), 0) + g.problems.reduce((n, [p, f]) => n + words(p) + words(f), 0) + g.related.reduce((n, r) => n + words(r.title), 0);
  if (outside > 300) fail(g.slug, `${outside} words outside the steps (300 at most)`);
  if (g.problems.length > 3) fail(g.slug, `${g.problems.length} problems (3 at most)`);
  if (g.related.length < 2 || g.related.length > 3) fail(g.slug, `${g.related.length} related links (2 or 3)`);
  if ((g.before?.length ?? 0) > 2) fail(g.slug, "more than 2 'Before you start' bullets");
  for (const r of g.related) if (!KNOWN.has(r.href.split("#")[0])) fail(g.slug, `related link goes nowhere: ${r.href}`);
  // A FAQ link has to name a question the FAQ has (help search lists each one as a faq entry).
  for (const r of g.related) if (r.href.startsWith("/faq#") && !HELP_INDEX.some((e) => e.faq && e.href === r.href)) fail(g.slug, `no such FAQ question: ${r.href}`);
  for (const [i, s] of g.steps.entries()) {
    if (/\*\*[^*]+\*\*/.test(s.text) === false && /press|pick|type|uncheck|open/i.test(s.text)) fail(g.slug, `step ${i + 1} names a control without bolding it`);
    if (s.external) { if (s.shot) fail(g.slug, `step ${i + 1} is on another site but has a picture`); continue; }
    if (!s.shot) { fail(g.slug, `step ${i + 1} has no screenshot`); continue; }
    if (!s.alt) fail(g.slug, `step ${i + 1} has no alt text`);
    const f = join(root, "client/public/help/shots", s.shot);
    if (!existsSync(f)) { fail(g.slug, `missing ${s.shot} (run scripts/help-shots/run.mjs ${g.slug})`); continue; }
    if (!existsSync(f.replace(/\.webp$/, "-phone.webp"))) fail(g.slug, `missing the phone copy of ${s.shot} (run scripts/help-shots/run.mjs ${g.slug})`);
    const m = await sharp(f).metadata();
    if (m.width !== 1600) fail(g.slug, `${s.shot} is ${m.width}px wide, not 1600`);
  }
  console.log(`  ${g.steps.length} steps · ${outside} words outside the steps`);
}

const vite = await createServer({ configFile: join(root, "vite.config.ts"), logLevel: "error", server: { port: 5197 } });
await vite.listen();
const browser = await chromium.launch({ channel: "chrome" });
try {
  const views = [["desktop", { width: 1440, height: 900 }, false, "light"], ["phone", { width: 390, height: 844 }, true, "light"], ["desktop-dark", { width: 1440, height: 900 }, false, "dark"], ["phone-dark", { width: 390, height: 844 }, true, "dark"]] as const;
  for (const [name, viewport, mobile, colorScheme] of views) {
    const ctx = await browser.newContext({ viewport, deviceScaleFactor: 2, isMobile: mobile, hasTouch: mobile, colorScheme });
    const page = await ctx.newPage();
    // Signed out, with Radio off as it is live (a 401 there would read as Radio on and put it in the nav).
    await page.route("**/api/**", (r) => new URL(r.request().url()).pathname === "/api/radio"
      ? r.fulfill({ status: 200, contentType: "application/json", body: '{"off":true,"day":null}' })
      : r.fulfill({ status: 401, contentType: "application/json", body: '{"message":"Signed out"}' }));
    const errs: string[] = [];
    page.on("pageerror", (e) => errs.push(e.message));
    // The hub first: the three sections, and nothing wider than the screen.
    await page.goto("http://localhost:5197/help", { waitUntil: "networkidle" });
    // Every picture in, lazy ones too (the section icons below the fold), before the full-page shot.
    await page.evaluate(async () => { await document.fonts.ready; for (const i of Array.from(document.images)) { i.loading = "eager"; if (!i.complete) await new Promise((ok) => { i.onload = i.onerror = ok; }); } });
    const hubOver = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    if (hubOver > 1) fail("help hub", `${name}: page is ${hubOver}px wider than the screen`);
    await page.screenshot({ path: join(OUT, `_hub-${name}.png`), fullPage: true });
    for (const g of guides) {
      await page.goto(`http://localhost:5197/help/${g.slug}`, { waitUntil: "networkidle" });
      await page.evaluate(async () => { await document.fonts.ready; for (const i of Array.from(document.images)) { i.loading = "eager"; if (!i.complete) await new Promise((ok) => { i.onload = i.onerror = ok; }); } });
      const broken = await page.evaluate(() => Array.from(document.images).filter((i) => i.src.includes("/help/shots/") && !i.naturalWidth).map((i) => i.src));
      broken.forEach((b) => fail(g.slug, `${name}: picture didn't load ${b}`));
      const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      if (over > 1) fail(g.slug, `${name}: page is ${over}px wider than the screen`);
      await page.screenshot({ path: join(OUT, `${g.slug}-${name}.png`), fullPage: true });
    }
    errs.forEach((e) => fail(name, `page error: ${e.slice(0, 160)}`));
    await ctx.close();
  }
} finally {
  await browser.close();
  await vite.close();
}
console.log(`\nPictures to look at: ${OUT}`);
console.log(bad ? `${bad} problem(s). Fix them before this ships.` : "All articles fit the template.");
process.exit(bad ? 1 : 0);
