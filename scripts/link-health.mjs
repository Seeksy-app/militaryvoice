#!/usr/bin/env node
// After every push (PM, 18 Dec): one live sample of each kind of link we email, checked on www (the same check as
// System health → Email links). Exits 1 on any dead link.   node scripts/link-health.mjs
import { readFileSync } from "node:fs";
const key = readFileSync(`${process.env.HOME}/.mv-script-key`, "utf8").trim();
const res = await fetch("https://www.militaryvoices.io/api/admin/link-health", { headers: { "x-admin-script-key": key } });
if (!res.ok) { console.error(`LINK HEALTH FAILED: the check answered ${res.status}`); process.exit(1); }
const r = await res.json();
for (const x of r.results) console.log(`${x.ok && !x.unsure ? "ok  " : "DEAD"} ${x.url}  ${x.why}`);
if (!r.ok) { console.error("LINK HEALTH FAILED: a link we email is dead on www."); process.exit(1); }
console.log(`link health ok: ${r.results.length} kinds of emailed link open a real page on www`);
