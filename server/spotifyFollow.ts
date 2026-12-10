// One-tap "Follow on Spotify" (Andrew via PM, 10 Dec: scope approved, Applied Growth applies for Spotify's Business
// tier; the app "MilitaryVoices" was made on his Spotify developer account, Personal tier for now). A listener taps,
// says yes once on Spotify, and the show is saved to their Spotify library:
//
//   GET /api/spotify/follow?show=<id>&back=/path  signs { state, verifier, show, back } into a ten-minute cookie and
//                                                 sends them to Spotify's consent page (Authorization Code with PKCE,
//                                                 the user-library-modify permission only).
//   GET /api/spotify/callback                      checks the state, swaps the code for a token, saves the show
//                                                 (PUT /v1/me/library), forgets the token and goes back with
//                                                 ?spotify=followed | cancelled | failed.
//
// Nothing of the listener's is stored: no token, no Spotify id, no Spotify data (Spotify's Developer Policy also
// forbids putting it into any AI model or a database of ours). Until Business is approved only admins can use it
// (Personal allows the owner and five users); SPOTIFY_FOLLOW=on opens it to everyone.
import crypto from "node:crypto";
import type { Express, Request, Response } from "express";
import { getAdminEmail } from "./session.js";
import { SITE_ORIGIN } from "./origins.js";
import { safePath } from "./domainMove.js";

const clientId = () => (process.env.SPOTIFY_CLIENT_ID || "").trim();
const clientSecret = () => (process.env.SPOTIFY_CLIENT_SECRET || "").trim();
const REDIRECT = `${SITE_ORIGIN}/api/spotify/callback`;
const COOKIE = "mv_spotify_follow";
const SHOW = /^[A-Za-z0-9]{10,40}$/;

/** A key only for this flow, so nothing signed here can pass for a sign-in. */
const key = () => crypto.createHmac("sha256", process.env.SESSION_SECRET || "dev-only-insecure-secret-change-me").update("spotify-follow").digest();
const seal = (v: object) => {
  const body = Buffer.from(JSON.stringify(v)).toString("base64url");
  return `${body}.${crypto.createHmac("sha256", key()).update(body).digest("base64url")}`;
};
function open(token: string): any | null {
  const [body, mac] = token.split(".");
  if (!body || !mac) return null;
  const want = Buffer.from(crypto.createHmac("sha256", key()).update(body).digest("base64url"));
  const got = Buffer.from(mac);
  if (got.length !== want.length || !crypto.timingSafeEqual(got, want)) return null;
  try { return JSON.parse(Buffer.from(body, "base64url").toString("utf8")); } catch { return null; }
}
const cookieOf = (req: Request) => {
  for (const part of String(req.headers.cookie ?? "").split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === COOKIE) return decodeURIComponent(v.join("="));
  }
  return "";
};
const setCookie = (res: Response, value: string, maxAge: number) =>
  res.append("Set-Cookie", `${COOKIE}=${encodeURIComponent(value)}; Path=/api/spotify; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`);

/** Set up, and open to this visitor: admins only until SPOTIFY_FOLLOW=on (after Business approval). */
export function spotifyFollowOpen(req: Request): boolean {
  if (!clientId() || !clientSecret()) return false;
  return process.env.SPOTIFY_FOLLOW === "on" || !!getAdminEmail(req);
}

/** Spotify's own reason for a refusal, from the body: error.message, or the token endpoint's error_description.
 *  Never the token or anything else from the response. */
async function why(r: globalThis.Response): Promise<string> {
  try {
    const j = (await r.json()) as { error?: { message?: unknown } | string; error_description?: unknown };
    const m = typeof j.error === "object" ? j.error?.message : j.error_description ?? j.error;
    return typeof m === "string" ? `: ${m.replace(/[\r\n]+/g, " ").slice(0, 200)}` : "";
  } catch {
    return "";
  }
}

/** `back` with ?spotify=<outcome> added. */
const backTo = (back: string, outcome: string) => {
  const b = back.split("#")[0] || "/";
  return `${b}${b.includes("?") ? "&" : "?"}spotify=${outcome}`;
};

export function registerSpotifyFollow(app: Express): void {
  /** Whether the page should offer the one-tap button (else it keeps Spotify's own player). */
  app.get("/api/spotify/follow/status", (req, res) => {
    res.set("Cache-Control", "no-store").json({ oneTap: spotifyFollowOpen(req) });
  });

  app.get("/api/spotify/follow", (req, res) => {
    res.set("Cache-Control", "no-store").set("Referrer-Policy", "no-referrer");
    const back = safePath(req.query.back);
    const show = String(req.query.show ?? "");
    if (!SHOW.test(show)) return res.redirect(302, backTo(back, "failed"));
    // Not open to them: Spotify's own page for the show, where they can follow it.
    if (!spotifyFollowOpen(req)) return res.redirect(302, `https://open.spotify.com/show/${show}`);
    const state = crypto.randomBytes(18).toString("base64url");
    const verifier = crypto.randomBytes(48).toString("base64url");
    const challenge = crypto.createHash("sha256").update(verifier).digest("base64url");
    setCookie(res, seal({ state, verifier, show, back, exp: Date.now() + 10 * 60_000 }), 600);
    const q = new URLSearchParams({
      response_type: "code", client_id: clientId(), scope: "user-library-modify", redirect_uri: REDIRECT,
      state, code_challenge_method: "S256", code_challenge: challenge,
    });
    res.redirect(302, `https://accounts.spotify.com/authorize?${q}`);
  });

  app.get("/api/spotify/callback", async (req, res) => {
    res.set("Cache-Control", "no-store").set("Referrer-Policy", "no-referrer");
    const kept = open(cookieOf(req));
    setCookie(res, "", 0);
    const back = safePath(kept?.back);
    if (!kept || typeof kept.state !== "string" || kept.state !== req.query.state || !(Number(kept.exp) > Date.now()) || !SHOW.test(String(kept.show))) {
      return res.redirect(302, backTo(back, "failed"));
    }
    if (req.query.error || typeof req.query.code !== "string") return res.redirect(302, backTo(back, req.query.error === "access_denied" ? "cancelled" : "failed"));
    try {
      const t = await fetch("https://accounts.spotify.com/api/token", {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          Authorization: `Basic ${Buffer.from(`${clientId()}:${clientSecret()}`).toString("base64")}`,
        },
        body: new URLSearchParams({ grant_type: "authorization_code", code: req.query.code, redirect_uri: REDIRECT, code_verifier: kept.verifier }),
        signal: AbortSignal.timeout(10_000),
      });
      if (!t.ok) throw new Error(`token ${t.status}${await why(t)}`);
      const token = String(((await t.json()) as { access_token?: string }).access_token ?? "");
      if (!token) throw new Error(`token ${t.status}: no access token`);
      const s = await fetch(`https://api.spotify.com/v1/me/library?uris=${encodeURIComponent(`spotify:show:${kept.show}`)}`, {
        method: "PUT",
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(10_000),
      });
      if (!s.ok) throw new Error(`save ${s.status}${await why(s)}`);
      return res.redirect(302, backTo(back, "followed"));
    } catch (e) {
      console.warn("Spotify follow failed:", (e as Error).message);
      return res.redirect(302, backTo(back, "failed"));
    }
  });
}
