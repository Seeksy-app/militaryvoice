// The move from www.militaryvoices.ai to www.militaryvoices.io (PM for Andrew, 9 Dec: "we need to forward the .ai
// to the .io"). vercel.json forwards every .ai page to the same page on .io. A visitor who is signed in on .ai is
// sent here first, so they arrive signed in:
//
//   GET  .ai/api/move/carry?to=/path   packs their .ai cookies into a two-minute signed carry token (session.ts),
//                                      clears the .ai cookies, and posts the token to .io in a form that submits itself.
//   POST .io/api/move/arrive           takes the token only from a form on our own .ai pages (the Origin header),
//                                      sets the same cookies on .io, and goes on to the page.
//
// The token travels in a POST body, never in an address. Anyone not signed in never comes here: vercel.json sends
// them straight to .io.
import type { Express, Request, Response } from "express";
import { arriveCarry, makeCarry } from "./session.js";
import { SITE_ORIGIN } from "./origins.js";

/** Only a path on our own site: "/x", never "//host" or "/\host". */
export function safePath(raw: unknown): string {
  const s = typeof raw === "string" ? raw : "";
  return s.startsWith("/") && !s.startsWith("//") && !s.startsWith("/\\") && !/[\r\n]/.test(s) ? s.slice(0, 2000) : "/";
}

/** The page they asked for: `to`, plus any other query they came with (vercel.json passes it through). */
function destination(req: Request): string {
  const to = safePath(req.query.to);
  const rest = new URLSearchParams();
  for (const [k, v] of Object.entries(req.query)) {
    if (k === "to") continue;
    for (const x of Array.isArray(v) ? v : [v]) if (typeof x === "string") rest.append(k, x);
  }
  const q = rest.toString();
  return q ? `${to}${to.includes("?") ? "&" : "?"}${q}` : to;
}

/** Our .ai pages, the only place a carry form may come from. */
const FROM = /^https:\/\/(www\.)?militaryvoices?\.ai$/;

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export function registerDomainMove(app: Express) {
  app.get("/api/move/carry", (req: Request, res: Response) => {
    const to = destination(req);
    res.set("Cache-Control", "no-store").set("Referrer-Policy", "no-referrer");
    const carry = makeCarry(req);
    if (!carry) return res.redirect(302, `${SITE_ORIGIN}${to}`);
    // Signed in from here on only at the new address.
    res.append("Set-Cookie", "mv_host_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0");
    res.append("Set-Cookie", "mv_admin_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0");
    res.type("html").send(
      `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>MilitaryVoices</title>` +
        `<style>body{font-family:system-ui,sans-serif;background:#000741;color:#fff;display:grid;place-items:center;min-height:100vh;margin:0}button{font:inherit;padding:10px 18px;border-radius:8px;border:0;background:#fff;color:#000741;cursor:pointer}</style></head>` +
        `<body><form method="post" action="${esc(SITE_ORIGIN)}/api/move/arrive"><input type="hidden" name="carry" value="${esc(carry)}"><input type="hidden" name="to" value="${esc(to)}">` +
        `<noscript><p>We moved to MilitaryVoices.io.</p><button type="submit">Continue</button></noscript></form>` +
        `<script>document.forms[0].submit()</script></body></html>`,
    );
  });

  app.post("/api/move/arrive", (req: Request, res: Response) => {
    res.set("Cache-Control", "no-store");
    const to = safePath(req.body?.to);
    // Only a form on our own .ai pages can sign someone in here, so no other site can sign a visitor into its account.
    if (FROM.test(req.get("origin") ?? "") && typeof req.body?.carry === "string") arriveCarry(res, req.body.carry);
    res.redirect(303, to);
  });
}
