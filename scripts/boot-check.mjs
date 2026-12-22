#!/usr/bin/env node
// Boot check (PM, 29 Nov, after the ros2.ts import-cycle outage): load the API entry the way Vercel does: native ESM,
// each file transpiled, not bundled (api/index.ts → server/app.js → every route module). Any load-time error (a missing
// .js on a relative import, an import cycle used at module top, a top-level throw) fails here the way it 500s every
// request in production. Run it after `npm run build` and before every push:  node scripts/boot-check.mjs
// It never touches a real database: the connection string points at a closed local port, and nothing is listened on.
import { spawnSync } from "node:child_process";
const env = { PATH: process.env.PATH, HOME: process.env.HOME, NODE_ENV: "production", DATABASE_URL: "postgres://boot-check@127.0.0.1:1/none", BOOT_CHECK: "1" };
const code = `const t=Date.now(); const m = await import("./api/index.ts"); if (typeof m.default !== "function") { console.error("api/index.ts has no default Express app"); process.exit(1); } console.log("boot check ok: api/index.ts loaded in", Date.now()-t, "ms"); process.exit(0);`;
// First, every relative import names its .js (PM, 22 Dec outage): tsx below resolves a bare "./x" itself, Vercel doesn't.
const ext = spawnSync(process.execPath, ["scripts/import-ext-check.mjs"], { env, stdio: "inherit", timeout: 60_000 });
if (ext.status !== 0) { console.error("BOOT CHECK FAILED (import extensions): do not push."); process.exit(1); }
const r = spawnSync(process.execPath, ["--import", "tsx", "--input-type=module", "-e", code], { env, stdio: "inherit", timeout: 120_000 });
if (r.status !== 0) { console.error("BOOT CHECK FAILED: do not push."); process.exit(1); }
// Dead links in customer email (PM, 18 Dec): the link checker's copy of App.tsx's routes and vercel.json must match
// them (it names any route that differs), and every kind of link we email must open a real page in this build.
const routes = spawnSync(process.execPath, ["scripts/link-routes.mjs", "--check"], { env, stdio: "inherit", timeout: 60_000 });
if (routes.status !== 0) { console.error("BOOT CHECK FAILED (link routes): do not push."); process.exit(1); }
const gate = spawnSync(process.execPath, ["--import", "tsx", "scripts/link-gate.mts"], { env, stdio: "inherit", timeout: 120_000 });
if (gate.status !== 0) { console.error("BOOT CHECK FAILED (link gate): do not push."); process.exit(1); }
// The public pages' words in their HTML (PM, 18 Dec: Agent Readiness push 2) must still be the pages'.
const words = spawnSync(process.execPath, ["--import", "tsx", "scripts/public-pages-check.mts"], { env, stdio: "inherit", timeout: 60_000 });
if (words.status !== 0) { console.error("BOOT CHECK FAILED (public page words): do not push."); process.exit(1); }
