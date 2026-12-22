#!/usr/bin/env node
// Native-ESM boot check (Social, 22 Dec 2026, after a push 500'd every /api route on Vercel). boot-check.mjs loads api/index.ts through tsx,
// which quietly fixes a relative import written without ".js"; Vercel runs plain Node ESM and fails with ERR_MODULE_NOT_FOUND.
// This transpiles each file (no bundling, imports kept as written) and loads the entry with plain node, the way Vercel does.
//   node scripts/native-esm-check.mjs        (run it after boot-check.mjs, before a push that touches server/ or shared/)
import { spawnSync } from "node:child_process";
import { rmSync, copyFileSync, symlinkSync, readdirSync, statSync, existsSync } from "node:fs";
import { join } from "node:path";
const OUT = ".bootnative";
const walk = (d) => (existsSync(d) ? readdirSync(d).flatMap((n) => { const p = join(d, n); return n === "node_modules" ? [] : statSync(p).isDirectory() ? walk(p) : p.endsWith(".ts") && !p.endsWith(".d.ts") ? [p] : []; }) : []);
const files = ["server", "shared", "api", "agent"].flatMap(walk);
rmSync(OUT, { recursive: true, force: true });
const done = (code) => { rmSync(OUT, { recursive: true, force: true }); process.exit(code); };
const b = spawnSync("npx", ["esbuild", ...files, `--outdir=${OUT}`, "--outbase=.", "--format=esm", "--platform=node", "--log-level=error"], { stdio: "inherit" });
if (b.status !== 0) done(1);
copyFileSync("package.json", join(OUT, "package.json"));
symlinkSync(join(process.cwd(), "node_modules"), join(OUT, "node_modules"));
const env = { PATH: process.env.PATH, HOME: process.env.HOME, NODE_ENV: "production", DATABASE_URL: "postgres://boot-check@127.0.0.1:1/none", BOOT_CHECK: "1" };
const r = spawnSync(process.execPath, ["--input-type=module", "-e", `await import("./api/index.js"); console.log("native ESM boot ok"); process.exit(0)`], { cwd: OUT, env, stdio: "inherit", timeout: 120_000 });
if (r.status !== 0) { console.error("NATIVE ESM CHECK FAILED: a relative import is missing .js, or a cycle breaks at load. Do not push."); done(1); }
done(0);
