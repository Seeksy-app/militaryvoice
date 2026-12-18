// The link gate (PM, 18 Dec), run by boot-check.mjs before every push: every kind of link we email has to open a real
// page in this build. It uses this checkout's vercel.json and App.tsx routes (through shared/linkRoutes.gen.ts, which
// link-routes.mjs --check has just compared with them), the built site's files, and the server's own routes, matched
// without running any. No database and no network: handles and tokens aren't looked up here (System health does that
// on www every 5 minutes).
//   node --import tsx scripts/link-gate.mts                     the gate
//   node --import tsx scripts/link-gate.mts --vercel <file>     the same, with another vercel.json (the proof test)
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { checkLink, expressHasGet, LIVE_ROUTES, type Routes } from "../server/linkCheck.ts";

/** One of each kind of link our emails carry. Placeholders stand for a handle, a token, an id. */
export const EMAILED_LINKS = [
  "/warriorsvoice/meet", // booking emails: Open the Studio
  "/my-studio/join/sample-token", "/room/join/sample-token", // the Studio guest link
  "/warriorsvoice/book", "/warriorsvoice/book/b/sample-token", // booking page, and change or cancel
  "/host/dashboard", "/host/dashboard/library", "/dash", "/dash/library", "/dash/zoom", // the dashboard, both forms
  "/e/1.mp3", "/e/1", "/preview/1", "/feed/sample", // episodes
  "/warriorsvoice", "/warriorsvoice/show", "/warriorsvoice/show/sample-episode", "/warriorsvoice/live", "/warriorsvoice/brands", // SmartLink and show site
  "/help", "/help/studio", "/help/zoom", "/help/podcast", "/help/library", "/help/postify", // help
  "/guest-invite/sample-token", "/survey/sample-token", "/headshot/sample-token",
  "/go/sponsor/1", "/go/event/1", "/go/bf?src=email", "/s/1", "/m/1",
  "/api/booking/sample-token/invite.ics",
  "/pricing", "/radio", "/magazine", "/event/sample", "/events", "/my-studio",
  "/icons/mv-mark.png",
];

const root = join(import.meta.dirname, "..");
const i = process.argv.indexOf("--vercel");
let routes: Routes = LIVE_ROUTES;
if (i > 0) {
  const v = JSON.parse(readFileSync(process.argv[i + 1], "utf8"));
  const keep = (r: { source: string; destination: string; has?: unknown; statusCode?: number; permanent?: boolean }) => ({ source: r.source, destination: r.destination, ...(r.has ? { has: r.has } : {}) });
  routes = { client: LIVE_ROUTES.client, redirects: (v.redirects ?? []).map(keep), rewrites: (v.rewrites ?? []).map(keep) } as Routes;
  console.log(`(using ${process.argv[i + 1]})`);
}

const api = await import("../api/index.ts");
const app = api.default;
const pub = join(root, "dist/public");
const lookups = {
  apiRoute: (p: string) => expressHasGet(app, p),
  staticFile: (p: string) => existsSync(join(pub, decodeURIComponent(p))),
};
const dead: string[] = [];
for (const url of EMAILED_LINKS) {
  const r = await checkLink(url, { routes, lookups, open: false });
  if (!r.ok) dead.push(`  ${url}: ${r.why}`);
}
if (dead.length) {
  console.error(`LINK GATE FAILED: ${dead.length} kind${dead.length === 1 ? "" : "s"} of emailed link would be dead on Vercel:\n${dead.join("\n")}\nDo not push.`);
  process.exit(1);
}
console.log(`link gate ok: ${EMAILED_LINKS.length} kinds of emailed link open a real page`);
process.exit(0);
