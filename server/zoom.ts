import crypto from "node:crypto";
import type { Express, Request, Response } from "express";
import { storage } from "./storage.js";
import { getSessionEmail, requireHostSession } from "./session.js";
import type { ZoomConnectionRow } from "../shared/schema.js";
import { waitUntil } from "@vercel/functions";
import { signedRecordingUpload } from "./recordingStorage.js";
import { sendImportReadyEmail } from "./email.js";
import { sendToEditors } from "./editorSend.js";
import { slackNote } from "./slack.js";
import { CALLBACK_ORIGIN } from "./origins.js";

/**
 * Zoom, connected per podcaster (OAuth, a Zoom Marketplace app). Their cloud
 * recordings come into the Library: new ones on their own when Zoom says a
 * recording is finished (the recording.completed event), past ones picked
 * from a list. The download itself is the worker's (an hour of video is too
 * big for a function): a recording waits as "Importing" until it's fetched.
 *
 * Env: ZOOM_CLIENT_ID, ZOOM_CLIENT_SECRET (OAuth), ZOOM_WEBHOOK_SECRET (the
 * app's "Secret Token" for event notifications).
 */

const id = () => process.env.ZOOM_CLIENT_ID || "";
const secret = () => process.env.ZOOM_CLIENT_SECRET || "";
export const zoomReady = () => Boolean(id() && secret());
const origin = (req: Request) => (process.env.PUBLIC_ORIGIN || `${req.protocol}://${req.get("host")}`).replace(/\/+$/, "");
/** The Zoom app's registered return address stays on militaryvoices.ai after the site moved to .io (origins.ts).
 *  Local and preview runs keep their own host. */
const redirectUri = (req: Request) =>
  /militaryvoices?\.(ai|io)$/.test(req.get("host") ?? "") ? `${CALLBACK_ORIGIN}/api/zoom/callback` : `${origin(req)}/api/zoom/callback`;
const basic = () => `Basic ${Buffer.from(`${id()}:${secret()}`).toString("base64")}`;

/** The OAuth state: who started it and when, signed, so the callback can't be replayed for someone else. */
function signState(email: string): string {
  const body = Buffer.from(JSON.stringify({ e: email, t: Date.now() })).toString("base64url");
  const mac = crypto.createHmac("sha256", process.env.SESSION_SECRET || "dev-only").update(body).digest("base64url");
  return `${body}.${mac}`;
}
function readState(state: string): string | null {
  const [body, mac] = state.split(".");
  if (!body || !mac) return null;
  const want = crypto.createHmac("sha256", process.env.SESSION_SECRET || "dev-only").update(body).digest("base64url");
  if (want.length !== mac.length || !crypto.timingSafeEqual(Buffer.from(want), Buffer.from(mac))) return null;
  const { e, t } = JSON.parse(Buffer.from(body, "base64url").toString()) as { e: string; t: number };
  return Date.now() - t < 15 * 60_000 ? e : null;
}

async function tokenRequest(form: Record<string, string>) {
  const res = await fetch("https://zoom.us/oauth/token", {
    method: "POST",
    headers: { Authorization: basic(), "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(form).toString(),
  });
  const j = (await res.json().catch(() => ({}))) as { access_token?: string; refresh_token?: string; expires_in?: number; reason?: string; error?: string };
  if (!res.ok || !j.access_token) throw new Error(`Zoom token: ${j.reason || j.error || res.status}`);
  return { accessToken: j.access_token, refreshToken: j.refresh_token ?? "", expiresAt: new Date(Date.now() + ((j.expires_in ?? 3600) - 120) * 1000).toISOString() };
}

/** A working access token for this connection, refreshed (and saved) when it's near its hour. */
export async function zoomAccessToken(c: ZoomConnectionRow): Promise<string> {
  if (Date.parse(c.expiresAt) > Date.now()) return c.accessToken;
  const t = await tokenRequest({ grant_type: "refresh_token", refresh_token: c.refreshToken });
  await storage.updateZoom(c.email, { accessToken: t.accessToken, refreshToken: t.refreshToken || c.refreshToken, expiresAt: t.expiresAt });
  return t.accessToken;
}

async function zoomApi<T>(c: ZoomConnectionRow, path: string): Promise<T> {
  const res = await fetch(`https://api.zoom.us/v2${path}`, { headers: { Authorization: `Bearer ${await zoomAccessToken(c)}` } });
  const j = (await res.json().catch(() => ({}))) as T & { message?: string };
  if (!res.ok) throw new Error(`Zoom: ${(j as { message?: string }).message || res.status}`);
  return j;
}

/**
 * Did this person's Zoom keep a cloud recording of a call around this time?
 * "found" (with whether it's already in their Library), "none", or "unknown"
 * when Zoom isn't connected or won't answer. Used by the recording reminders.
 */
export async function zoomRecordedNear(email: string, whenMs: number): Promise<"found" | "none" | "unknown"> {
  try {
    const c = await storage.getZoom(email);
    if (!c) return "unknown";
    const d = (x: number) => new Date(x).toISOString().slice(0, 10);
    const j = await zoomApi<{ meetings?: ZoomMeeting[] }>(c, `/users/me/recordings?page_size=50&from=${d(whenMs - 86_400_000)}&to=${d(whenMs + 2 * 86_400_000)}`);
    const near = (j.meetings ?? []).some((m) => Math.abs(Date.parse(m.start_time) - whenMs) < 3 * 3_600_000 && !!bestZoomFile(m));
    return near ? "found" : "none";
  } catch {
    return "unknown";
  }
}

interface ZoomFile { id: string; file_type: string; file_size?: number; download_url: string; recording_type?: string; status?: string; recording_start?: string; recording_end?: string }
interface ZoomMeeting { uuid: string; id: number | string; topic: string; start_time: string; duration: number; host_id?: string; recording_files?: ZoomFile[] }

/** The one video to keep from a meeting: the speaker with the shared screen, else the speaker, else any finished MP4. */
export function bestZoomFile(m: ZoomMeeting): ZoomFile | undefined {
  const mp4s = (m.recording_files ?? []).filter((f) => f.file_type === "MP4" && (!f.status || f.status === "completed"));
  const order = ["shared_screen_with_speaker_view", "active_speaker", "speaker_view", "shared_screen_with_gallery_view", "gallery_view", "shared_screen"];
  return [...mp4s].sort((a, b) => (order.indexOf(a.recording_type ?? "") + 99) % 99 - (order.indexOf(b.recording_type ?? "") + 99) % 99)[0];
}

/** `auto`: it arrived by itself (the recording.completed event), so we email them when it's in; not for the "Import past recordings" list, where they're watching it come in. */
async function queue(email: string, m: ZoomMeeting, downloadToken?: string, auto = false) {
  const f = bestZoomFile(m);
  if (!f) return undefined;
  // The file's own start and end give its length to the second; the meeting's is whole minutes.
  const exact = f.recording_start && f.recording_end ? (Date.parse(f.recording_end) - Date.parse(f.recording_start)) / 1000 : NaN;
  return storage.queueImport({
    email,
    title: m.topic || "Zoom recording",
    egressId: `ZOOM_${f.id}`,
    startedAt: new Date(m.start_time || Date.now()).toISOString(),
    durationSec: Number.isFinite(exact) && exact > 0 ? exact : (m.duration || 0) * 60,
    sizeBytes: f.file_size ?? 0,
    source: JSON.stringify({ provider: "zoom", url: f.download_url, fileId: f.id, meetingId: String(m.id), token: downloadToken || undefined, auto: auto || undefined }),
  });
}

/**
 * The fast path: the server copies a Zoom recording straight into storage the
 * moment it's queued (Zoom to R2, streamed), instead of waiting up to half a
 * minute for the worker to poll and then downloading and re-uploading it.
 * Anything that doesn't fit (too big, no length, an error) goes back to the
 * worker, which does the same job the slow way.
 */
const FAST_MAX_BYTES = 450 * 1048576;
async function fastImport(id: number): Promise<void> {
  const row = await storage.claimImportById(id);
  if (!row) return;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 240_000);
  try {
    const src = await importFetch(row);
    if (!src) throw new Error("nowhere to fetch it from");
    const got = await fetch(src.url, { headers: src.headers, redirect: "follow", signal: ctrl.signal });
    const len = Number(got.headers.get("content-length") || 0);
    if (!got.ok || !got.body) throw new Error(`Zoom said ${got.status}`);
    if (!len || len > FAST_MAX_BYTES) throw new Error(`size ${len}: the worker's job`);
    const key = `clean/${Date.now()}-zoom-${id}.mp4`;
    const put = await fetch(signedRecordingUpload(key), {
      method: "PUT",
      body: got.body,
      headers: { "content-type": "video/mp4", "content-length": String(len) },
      signal: ctrl.signal,
      duplex: "half",
    } as RequestInit);
    if (!put.ok) throw new Error(`storage said ${put.status}`);
    const moved = await storage.finishImport(id, { url: key, durationSec: row.durationSec, sizeBytes: len });
    let s: { auto?: boolean } = {};
    try { s = JSON.parse(row.importSource || "{}"); } catch { s = {}; }
    if (moved && s.auto === true) {
      await sendImportReadyEmail({ to: moved.email, recordingId: moved.id, title: moved.title, startedAt: moved.startedAt, durationSec: moved.durationSec, provider: "zoom" }).catch((e) => console.error("Import-ready email failed:", (e as Error).message));
      await sendToEditors(moved);
    }
  } catch (err) {
    console.warn(`Fast import ${id} handed to the worker: ${(err as Error).message}`);
    await storage.releaseImport(id).catch(() => {});
  } finally {
    clearTimeout(timer);
  }
}
const importSoon = (id: number) => {
  const job = fastImport(id);
  try { waitUntil(job); } catch { /* not on Vercel */ }
};

/** When a Zoom download token stops working (its "exp"), or null if it can't be read. */
function tokenExpiry(token: string): number | null {
  try {
    const exp = (JSON.parse(Buffer.from(token.split(".")[1] ?? "", "base64url").toString("utf8")) as { exp?: number }).exp;
    return typeof exp === "number" ? exp * 1000 : null;
  } catch {
    return null;
  }
}

/** For the worker: where to fetch an Importing recording from, with the auth it needs right now. */
export async function importFetch(rec: { email: string; importSource: string }): Promise<{ url: string; headers: Record<string, string> } | null> {
  let s: { provider?: string; url?: string; token?: string } = {};
  try { s = JSON.parse(rec.importSource); } catch { return null; }
  if (!s.url) return null;
  // Sent to their import link (Zapier): the address as given, with Zoom's download token if one came with it.
  if (s.provider === "link") return { url: s.token ? `${s.url}${s.url.includes("?") ? "&" : "?"}access_token=${encodeURIComponent(s.token)}` : s.url, headers: {} };
  if (s.provider !== "zoom") return null;
  // The recording's own download token first, while it's good (a day): it's how Zoom
  // says webhook downloads are made, and it survives Zoom's hop to its file storage,
  // which a Bearer header doesn't (every Zoom reviewer import failed with 401).
  const tokenGood = !!s.token && (tokenExpiry(s.token) ?? 0) > Date.now() + 5 * 60_000;
  if (tokenGood) return { url: `${s.url}${s.url.includes("?") ? "&" : "?"}access_token=${encodeURIComponent(s.token!)}`, headers: {} };
  const c = await storage.getZoom(rec.email);
  if (c) return { url: s.url, headers: { Authorization: `Bearer ${await zoomAccessToken(c)}` } };
  return s.token ? { url: `${s.url}${s.url.includes("?") ? "&" : "?"}access_token=${encodeURIComponent(s.token)}`, headers: {} } : null;
}

function signedByZoom(req: Request): boolean {
  const key = process.env.ZOOM_WEBHOOK_SECRET || "";
  const raw = (req as any).rawBody as Buffer | undefined;
  const ts = req.get("x-zm-request-timestamp") ?? "";
  const sig = req.get("x-zm-signature") ?? "";
  if (!key || !raw || !ts || !sig) return false;
  if (Math.abs(Date.now() / 1000 - Number(ts)) > 300) return false;
  const want = `v0=${crypto.createHmac("sha256", key).update(`v0:${ts}:${raw.toString("utf8")}`).digest("hex")}`;
  return want.length === sig.length && crypto.timingSafeEqual(Buffer.from(want), Buffer.from(sig));
}

export function registerZoom(app: Express): void {
  // ---- The personal import link (Zapier and friends) ---------------------------

  app.get("/api/host/import-link", requireHostSession, async (req, res) => {
    res.set("Cache-Control", "no-store");
    res.json({ url: `${origin(req)}/api/import/${await storage.importToken(getSessionEmail(req) ?? "")}` });
  });

  /** A new link; the old one stops working at once. */
  app.post("/api/host/import-link/reset", requireHostSession, async (req, res) => {
    res.json({ url: `${origin(req)}/api/import/${await storage.importToken(getSessionEmail(req) ?? "", true)}` });
  });

  /**
   * Anything that can POST a video's address: JSON or a form, with `url` (or
   * Zoom's `download_url`), optionally Zoom's `download_token`, a `title`
   * (or `topic`) and `start_time`. It's filed as "Importing" and the worker
   * fetches it. Forgiving about names because Zapier passes fields as the
   * person maps them.
   */
  app.post("/api/import/:token", async (req, res) => {
    const email = await storage.emailForImportToken(String(req.params.token));
    if (!email) return res.status(404).json({ message: "This import link isn't valid any more. Copy the new one from your MilitaryVoices dashboard." });
    const b = req.body ?? {};
    const first = (v: unknown) => (Array.isArray(v) ? v[0] : v);
    // Zapier can send several recording files as a list; prefer an MP4.
    const urls = [b.url, b.download_url, b.file, b.video_url].flatMap((v) => (Array.isArray(v) ? v : String(v ?? "").split(","))).map((v) => String(v ?? "").trim()).filter((v) => /^https:\/\//i.test(v));
    const types = String(first(b.file_type) ?? "").split(",");
    const url = urls.find((_, i) => (types[i] ?? "").trim().toUpperCase() === "MP4") ?? urls[0];
    if (!url) return res.status(400).json({ message: "Send the recording's download address as `url` (in Zapier: Recording Files Download Url)." });
    // A public address only: our worker fetches it, so no local or private hosts.
    const host = new URL(url).hostname.toLowerCase();
    if (host === "localhost" || /^[\d.]+$/.test(host) || host.includes(":") || host.endsWith(".internal") || host.endsWith(".local")) return res.status(400).json({ message: "That address can't be fetched." });
    if ((await storage.pendingImports(email)) >= 10) return res.status(429).json({ message: "Ten are already coming in. Try again when they've finished." });
    const title = String(first(b.title) ?? first(b.topic) ?? "").trim() || "Imported recording";
    const start = Date.parse(String(first(b.start_time) ?? ""));
    const token = String(first(b.download_token) ?? first(b.access_token) ?? "").trim();
    const row = await storage.queueImport({
      email,
      title,
      egressId: `LINK_${crypto.createHash("sha256").update(url.split("?")[0]).digest("hex").slice(0, 24)}`,
      startedAt: new Date(Number.isFinite(start) ? start : Date.now()).toISOString(),
      durationSec: (Number(first(b.duration)) || 0) * 60,
      sizeBytes: Number(first(b.file_size)) || 0,
      // auto: nobody is watching this one arrive, so we email them when it's in the Library.
      source: JSON.stringify({ provider: "link", url, token: token || undefined, auto: true }),
    });
    res.status(row ? 201 : 200).json(row ? { ok: true, id: row.id, message: "It's coming into the Library." } : { ok: true, message: "Already in the Library." });
  });

  app.get("/api/host/zoom", requireHostSession, async (req, res) => {
    res.set("Cache-Control", "no-store");
    const c = await storage.getZoom(getSessionEmail(req) ?? "");
    res.json({ configured: zoomReady(), connected: !!c, zoomEmail: c?.zoomEmail ?? "", autoImport: c?.autoImport ?? true });
  });

  /** Off to Zoom to approve; back at /api/zoom/callback. */
  app.get("/api/host/zoom/connect", requireHostSession, (req, res) => {
    if (!zoomReady()) return res.status(503).send("Zoom isn't switched on yet.");
    const email = (getSessionEmail(req) ?? "").trim().toLowerCase();
    const q = new URLSearchParams({ response_type: "code", client_id: id(), redirect_uri: redirectUri(req), state: signState(email) });
    res.redirect(302, `https://zoom.us/oauth/authorize?${q}`);
  });

  app.get("/api/zoom/callback", async (req: Request, res: Response) => {
    const back = (s: string) => res.redirect(302, `/host/dashboard/integrations?zoom=${s}`);
    // Added from Zoom's Marketplace, so none of our state. Its code isn't
    // tied to anyone here, so it isn't used: the Integrations page (after
    // signing in, if need be) starts Connect Zoom, which Zoom, already
    // approved, passes straight back with our state.
    if (!req.query.state && !req.query.error) return back("finish");
    const email = readState(String(req.query.state ?? ""));
    const session = (getSessionEmail(req) ?? "").trim().toLowerCase();
    if (!email || (session && session !== email)) return back("expired");
    if (req.query.error || !req.query.code) return back("declined");
    try {
      const t = await tokenRequest({ grant_type: "authorization_code", code: String(req.query.code), redirect_uri: redirectUri(req) });
      const me = await fetch("https://api.zoom.us/v2/users/me", { headers: { Authorization: `Bearer ${t.accessToken}` } }).then((r) => r.json()) as { id?: string; email?: string; account_id?: string };
      if (!me.id) throw new Error("no Zoom user");
      await storage.upsertZoom({ email, zoomUserId: me.id, zoomAccountId: me.account_id ?? "", zoomEmail: me.email ?? "", accessToken: t.accessToken, refreshToken: t.refreshToken, expiresAt: t.expiresAt });
      // The team hears about it, so someone can check their first recording comes in (the help video promises it).
      const who = await storage.getProfileByEmail(email).catch(() => undefined);
      const note = slackNote(`:movie_camera: ${who?.hostName || email}${who?.podcastName ? ` (${who.podcastName})` : ""} connected Zoom${me.email && me.email !== email ? ` as ${me.email}` : ""}. Check their first recording comes into the Library.`, { label: "Open in CRM", url: `/admin/crm?with=${encodeURIComponent(email)}` });
      try { waitUntil(note); } catch { /* not on Vercel */ }
      back("connected");
    } catch (err) {
      console.error("Zoom connect failed:", (err as Error).message);
      back("failed");
    }
  });

  app.post("/api/host/zoom/auto", requireHostSession, async (req, res) => {
    await storage.updateZoom(getSessionEmail(req) ?? "", { autoImport: req.body?.on !== false });
    res.json({ ok: true });
  });

  app.delete("/api/host/zoom", requireHostSession, async (req, res) => {
    const email = getSessionEmail(req) ?? "";
    const c = await storage.getZoom(email);
    if (c) {
      await fetch("https://zoom.us/oauth/revoke", { method: "POST", headers: { Authorization: basic(), "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ token: c.accessToken }).toString() }).catch(() => {});
      await storage.deleteZoom(email);
    }
    res.json({ ok: true });
  });

  /**
   * Their cloud recordings, newest first. Zoom answers one month at a time,
   * so a longer look back is several asks, a few at once. `?months=` is 1 to
   * 12 (default 3); Zoom itself only keeps what their account's retention does.
   */
  app.get("/api/host/zoom/recordings", requireHostSession, async (req, res) => {
    res.set("Cache-Control", "no-store");
    const c = await storage.getZoom(getSessionEmail(req) ?? "");
    if (!c) return res.status(404).json({ message: "Connect Zoom first." });
    try {
      const months = Math.min(12, Math.max(1, Math.round(Number(req.query.months)) || 3));
      const d = (x: Date) => x.toISOString().slice(0, 10);
      const windows = Array.from({ length: months }, (_, i) => ({ from: new Date(Date.now() - (i + 1) * 30 * 86_400_000), to: new Date(Date.now() - i * 30 * 86_400_000) }));
      const meetings = new Map<string, ZoomMeeting>();
      const ask = async (w: { from: Date; to: Date }) => {
        let next = "";
        for (let page = 0; page < 5; page++) {
          const j = await zoomApi<{ meetings?: ZoomMeeting[]; next_page_token?: string }>(c, `/users/me/recordings?page_size=100&from=${d(w.from)}&to=${d(w.to)}${next ? `&next_page_token=${encodeURIComponent(next)}` : ""}`);
          for (const m of j.meetings ?? []) meetings.set(m.uuid, m);
          next = j.next_page_token ?? "";
          if (!next) break;
        }
      };
      for (let i = 0; i < windows.length; i += 3) await Promise.all(windows.slice(i, i + 3).map(ask));
      const mine = await storage.listRecordingsByEmail(c.email);
      const have = new Set(mine.map((r) => r.egressId));
      res.json(Array.from(meetings.values()).map((m) => {
        const f = bestZoomFile(m);
        return { meetingId: String(m.id), uuid: m.uuid, topic: m.topic, startTime: m.start_time, durationMin: m.duration, sizeBytes: f?.file_size ?? 0, importable: !!f, imported: f ? have.has(`ZOOM_${f.id}`) : false };
      }).sort((a, b) => Date.parse(b.startTime) - Date.parse(a.startTime)));
    } catch (err) {
      res.status(502).json({ message: (err as Error).message });
    }
  });

  /** Bring one past recording in. */
  app.post("/api/host/zoom/import", requireHostSession, async (req, res) => {
    const c = await storage.getZoom(getSessionEmail(req) ?? "");
    if (!c) return res.status(404).json({ message: "Connect Zoom first." });
    try {
      // The meeting's own recordings: a UUID starting with / or containing // is double-encoded, as Zoom asks.
      const uuid = String(req.body?.uuid ?? "");
      const idOrUuid = /^\/|\/\//.test(uuid) ? encodeURIComponent(encodeURIComponent(uuid)) : encodeURIComponent(uuid || String(req.body?.meetingId ?? ""));
      const m = await zoomApi<ZoomMeeting>(c, `/meetings/${idOrUuid}/recordings`);
      const row = await queue(c.email, m);
      if (!row) return res.status(409).json({ message: "Already in your Library, or no video in that recording." });
      res.status(201).json({ id: row.id });
      importSoon(row.id);
    } catch (err) {
      res.status(502).json({ message: (err as Error).message });
    }
  });

  /**
   * Zoom's event notifications: the endpoint check, a finished recording
   * (into the Library when they've left auto-import on), and the app being
   * removed from their Zoom (the connection goes, as Zoom requires).
   */
  app.post("/api/webhooks/zoom", async (req, res) => {
    const b = req.body ?? {};
    if (b.event === "endpoint.url_validation") {
      const plain = String(b.payload?.plainToken ?? "");
      const key = process.env.ZOOM_WEBHOOK_SECRET || "";
      return res.json({ plainToken: plain, encryptedToken: crypto.createHmac("sha256", key).update(plain).digest("hex") });
    }
    if (!signedByZoom(req)) return res.status(401).json({ message: "Unsigned." });
    try {
      if (b.event === "recording.completed") {
        const m = b.payload?.object as ZoomMeeting | undefined;
        if (m?.host_id) {
          for (const c of await storage.getZoomsByUserId(m.host_id)) {
            if (c.autoImport) {
              const row = await queue(c.email, m, b.download_token, true);
              if (row) importSoon(row.id);
            }
          }
        }
      }
      if (b.event === "app_deauthorized") {
        const who = String(b.payload?.user_id ?? "");
        if (who) await storage.deleteZoomsByUserId(who);
      }
    } catch (err) {
      console.error("Zoom event failed:", (err as Error).message);
      return res.status(500).json({ message: "Try again." });
    }
    res.json({ ok: true });
  });
}
