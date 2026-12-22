#!/usr/bin/env node
// For writing a new article's click path: opens one app page with the demo show and says which /api calls had no
// answer in fixtures.mjs, and saves a picture.   node scripts/help-shots/probe.mjs /host/dashboard/studio [out.png]
import { chromium } from "playwright-core";
import { createServer } from "vite";
import { join, dirname } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { routes as base } from "./fixtures.mjs";
import { ARTICLES } from "./articles.mjs";
const root = join(dirname(fileURLToPath(import.meta.url)), "../..");
const [path = "/host/dashboard", out = join(tmpdir(), "mv-help-probe.png"), slug] = process.argv.slice(2);
const routes = { ...base, ...(ARTICLES.find((a) => a.slug === slug)?.routes ?? {}) };
const vite = await createServer({ configFile: join(root, "vite.config.ts"), logLevel: "error", server: { port: 5196 } });
await vite.listen();
const b = await chromium.launch({ channel: "chrome" });
const p = await b.newPage({ viewport: { width: 1280, height: 800 } });
await p.route("**/__demo/**", (r) => r.fulfill({ status: 404 }));
const miss = new Set();
await p.route("**/api/**", async (r) => {
  const u = new URL(r.request().url()); const k = `${r.request().method()} ${u.pathname}`;
  let v = routes[k + u.search] ?? routes[k];
  if (typeof v === "function") v = await v(r.request());
  if (v === undefined) { miss.add(k + u.search); v = r.request().method() === "GET" ? null : {}; }
  const [status, body] = Array.isArray(v) && typeof v[0] === "number" && v.length === 2 ? v : [200, v];
  r.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
});
p.on("pageerror", (e) => console.log("page error:", e.message.slice(0, 300)));
await p.goto("http://localhost:5196" + path, { waitUntil: "networkidle" }).catch((e) => console.log(e.message));
await p.waitForTimeout(1500);
await p.screenshot({ path: out });
console.log("no answer for:\n  " + [...miss].join("\n  ") + "\npicture: " + out);
await b.close(); await vite.close();
