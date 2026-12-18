#!/usr/bin/env node
// The link checker's map of the site (PM, 18 Dec: dead links in customer email). The server can't read App.tsx or
// vercel.json at run time, so this writes both into shared/linkRoutes.gen.ts:
//   - the app's own routes, in App.tsx's order (a path the app has no route for shows its 404 page), and
//   - Vercel's redirects and rewrites, in vercel.json's order (which paths reach the server and which get the app).
// Write:  node scripts/link-routes.mjs        Check (boot check runs this):  node scripts/link-routes.mjs --check
// The check fails loudly and names every route that differs, so the checker can never drift from the real site.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(root, "shared/linkRoutes.gen.ts");

export function clientRoutesOf(appTsx) {
  const out = [];
  for (const m of appTsx.matchAll(/<Route\s+path="([^"]+)"([^>]*)>/g)) out.push({ path: m[1], nest: /\bnest\b/.test(m[2]) });
  return out;
}

export function vercelRoutesOf(vercelJson) {
  const v = JSON.parse(vercelJson);
  const keep = (r) => ({ source: r.source, destination: r.destination, ...(r.has ? { has: r.has } : {}), ...(r.statusCode || r.permanent !== undefined ? { status: r.statusCode ?? (r.permanent ? 308 : 307) } : {}) });
  return { redirects: (v.redirects ?? []).map(keep), rewrites: (v.rewrites ?? []).map(keep) };
}

function render(client, vercel) {
  return `// Written by scripts/link-routes.mjs from client/src/App.tsx and vercel.json. Don't edit: run the script.
// The boot check fails if this differs from either file (PM, 18 Dec).
export type ClientRoute = { path: string; nest: boolean };
export type VercelRule = { source: string; destination: string; has?: { type: string; key?: string; value?: string }[]; status?: number };
export const CLIENT_ROUTES: ClientRoute[] = ${JSON.stringify(client, null, 1)};
export const VERCEL_REDIRECTS: VercelRule[] = ${JSON.stringify(vercel.redirects, null, 1)};
export const VERCEL_REWRITES: VercelRule[] = ${JSON.stringify(vercel.rewrites, null, 1)};
`;
}

const key = (r) => JSON.stringify(r);
function diff(label, want, have) {
  const w = new Set(want.map(key)), h = new Set(have.map(key));
  const lines = [];
  for (const r of want) if (!h.has(key(r))) lines.push(`  ${label}: ${r.path ?? r.source} is in the source but not in shared/linkRoutes.gen.ts`);
  for (const r of have) if (!w.has(key(r))) lines.push(`  ${label}: ${r.path ?? r.source} is in shared/linkRoutes.gen.ts but not in the source`);
  if (!lines.length && want.map(key).join() !== have.map(key).join()) lines.push(`  ${label}: same routes, different order (order decides which one wins)`);
  return lines;
}

const client = clientRoutesOf(readFileSync(join(root, "client/src/App.tsx"), "utf8"));
const vercel = vercelRoutesOf(readFileSync(join(root, "vercel.json"), "utf8"));
if (process.argv.includes("--check")) {
  let have;
  try {
    const src = readFileSync(OUT, "utf8");
    const grab = (name) => JSON.parse(src.match(new RegExp(`export const ${name}: [A-Za-z]+\\[\\] = (\\[[\\s\\S]*?\\]);\\n`))[1]);
    have = { client: grab("CLIENT_ROUTES"), redirects: grab("VERCEL_REDIRECTS"), rewrites: grab("VERCEL_REWRITES") };
  } catch (err) {
    console.error(`LINK ROUTES CHECK FAILED: can't read shared/linkRoutes.gen.ts (${err.message}). Run: node scripts/link-routes.mjs`);
    process.exit(1);
  }
  const lines = [...diff("App.tsx route", client, have.client), ...diff("vercel.json redirect", vercel.redirects, have.redirects), ...diff("vercel.json rewrite", vercel.rewrites, have.rewrites)];
  if (lines.length) {
    console.error("LINK ROUTES CHECK FAILED: the link checker's copy of the site's routes is out of date.\n" + lines.join("\n") + "\nRun: node scripts/link-routes.mjs  (then commit shared/linkRoutes.gen.ts)");
    process.exit(1);
  }
  console.log(`link routes ok: ${client.length} app routes, ${vercel.redirects.length} redirects, ${vercel.rewrites.length} rewrites`);
} else {
  writeFileSync(OUT, render(client, vercel));
  console.log(`wrote shared/linkRoutes.gen.ts: ${client.length} app routes, ${vercel.redirects.length} redirects, ${vercel.rewrites.length} rewrites`);
}
