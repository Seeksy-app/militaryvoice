#!/usr/bin/env node
// Import extension gate (PM, 22 Dec, after the 19:31Z outage: shared/youtubeDirect.ts imported "./youtubeHold" with no
// .js, and every /api function died with ERR_MODULE_NOT_FOUND). Vercel runs server code as native ESM, file by file,
// where a relative import must name its file (.js). tsx and the boot check resolve it anyway, so they never caught it.
// This reads every .ts file under api/, server/ and shared/ and fails on any relative import or export-from without an
// extension: static, side-effect, dynamic import(), and `export … from`. `import type` / `export type` are left alone,
// since they vanish when the file is compiled. Run by scripts/boot-check.mjs; on its own: node scripts/import-ext-check.mjs
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const ROOTS = ["api", "server", "shared"];
// Dev-only: server/vite.ts is the Vite dev server, never loaded on Vercel (it imports ../vite.config, a config file).
const ALLOW = new Set(["server/vite.ts"]);
const OK_EXT = /\.(m?js|cjs|json)$/;

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (name === "node_modules" || name.startsWith(".")) continue;
    if (statSync(p).isDirectory()) walk(p, out);
    else if (p.endsWith(".ts") && !p.endsWith(".d.ts")) out.push(p);
  }
  return out;
}

// Comments out, so an example in a comment never fails the gate; line numbers kept.
const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " ")).replace(/(^|[^:"'`\\])\/\/[^\n]*/g, (m, p) => p + " ".repeat(m.length - p.length));

const PATTERNS = [
  // import x from "./a"; import { a, b } from "./a"; export { a } from "./a"; export * from "./a" (not `import type`/`export type`)
  /(?:^|[\n;])\s*(import|export)\s+(?!type\s)[^;'"`]*?\sfrom\s*["'](\.{1,2}\/[^"']*)["']/g,
  // import "./a"
  /(?:^|[\n;])\s*import\s*["'](\.{1,2}\/[^"']*)["']/g,
  // await import("./a")
  /\bimport\s*\(\s*["'](\.{1,2}\/[^"']*)["']\s*\)/g,
];

const bad = [];
for (const root of ROOTS) {
  let files = [];
  try { files = walk(root); } catch { continue; }
  for (const file of files) {
    const rel = relative(process.cwd(), file);
    if (ALLOW.has(rel)) continue;
    const src = stripComments(readFileSync(file, "utf8"));
    for (const re of PATTERNS) {
      for (const m of src.matchAll(re)) {
        const spec = m[m.length - 1];
        if (OK_EXT.test(spec)) continue;
        const line = src.slice(0, m.index + m[0].indexOf(spec)).split("\n").length;
        bad.push(`${rel}:${line}  "${spec}"  needs its .js`);
      }
    }
  }
}

if (bad.length) {
  console.error(`IMPORT EXTENSION CHECK FAILED: ${bad.length} relative import(s) without .js. Vercel's ESM runtime can't load these:`);
  for (const b of bad) console.error("  " + b);
  process.exit(1);
}
console.log("import extensions ok: every relative import in api/, server/ and shared/ names its .js");
