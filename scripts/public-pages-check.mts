// Part of the boot check (PM, 18 Dec: Agent Readiness push 2). The words middleware.ts puts in each public page's HTML
// (shared/publicPages.gen.ts) must still be the page's: every heading recorded from client/src is still there, the
// plan prices are tokens.ts's, each page has one H1, and no page names Andrew or Radio (privacy and terms are kept
// word for word). If a page's copy changed: npm run build && node scripts/build-public-pages.mjs, then commit.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { STATIC_PAGES, STATIC_CHECKS } from "../shared/publicPages.gen.ts";
import { PLANS, STUDIO_HOURS } from "../shared/tokens.ts";
import { staticPage } from "../shared/publicPages.ts";

const norm = (s: string) => s.replace(/&apos;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/\{" "\}/g, " ").replace(/\s+/g, " ");
const src: string[] = [];
(function read(dir: string) {
  for (const f of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, f.name);
    if (f.isDirectory()) read(p);
    else if (/\.tsx?$/.test(f.name)) src.push(norm(readFileSync(p, "utf8")));
  }
})("client/src");

const bad: string[] = [];
for (const [path, heading] of STATIC_CHECKS) if (!src.some((s) => s.includes(heading))) bad.push(`${path}: heading "${heading}" is no longer in client/src`);
const money = (c: number) => `$${c % 100 ? (c / 100).toFixed(2) : c / 100}`;
const pricing = STATIC_PAGES["/pricing"]?.blocks.map((b) => b[1]).join(" ") ?? "";
for (const want of [money(PLANS.creator.cents), money(PLANS.pro.cents), money(PLANS.pro.quarterCents), `${STUDIO_HOURS.growth} Studio hours a month`, `${STUDIO_HOURS.creator} Studio hours a month`, `${STUDIO_HOURS.pro} Studio hours a month`, `${PLANS.creator.credits} credits a month`, `${PLANS.pro.credits} credits a month`]) {
  if (!pricing.includes(want)) bad.push(`/pricing: "${want}" (from shared/tokens.ts) is not in its words`);
}
for (const [path, page] of Object.entries(STATIC_PAGES)) {
  const words = page.blocks.map((b) => b[1]).join(" ");
  if (page.blocks.filter((b) => b[0] === "h1").length !== 1) bad.push(`${path}: not exactly one H1`);
  if (/\bandrew\b/i.test(words)) bad.push(`${path}: names Andrew`);
  if (!["/privacy", "/terms"].includes(path) && /\bradio\b/i.test(words)) bad.push(`${path}: mentions Radio`);
  const html = staticPage(path)?.body ?? "";
  if ((html.match(/<h1>/g) ?? []).length !== 1 || /<script/i.test(html)) bad.push(`${path}: its HTML block is malformed`);
}
if (bad.length) {
  console.error(`Public page words are out of date (re-run: npm run build && node scripts/build-public-pages.mjs):\n  ${bad.join("\n  ")}`);
  process.exit(1);
}
console.log(`public page words ok: ${Object.keys(STATIC_PAGES).length} pages, ${STATIC_CHECKS.length} headings checked`);
