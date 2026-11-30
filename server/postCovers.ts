// Post covers at a permanent public address (Andrew via PM, 30 Nov 2026). A scheduled post's Instagram cover_url
// is read by Upload-Post at post time, not when it's scheduled, so a 7-day signed R2 link (R2's longest) had run
// out before posts booked further ahead went live. Covers come from here instead: /og/cover/<file>, no signing,
// cached hard (each key is unique and never rewritten).
//
// Only post covers: a thumbnail we composed (show-assets/<13 digits>-<12 hex>-thumbnail.jpg) or a picture they
// uploaded as a cover (same prefix, an image extension), and only when the stored file really is an image. Never
// recordings, audio, video or any other key; the random prefix keeps a cover unguessable, as the signed link was.
import type { Express } from "express";
import { signedRecordingUrl } from "./recordingStorage.js";

const COVER_FILE = /^\d{13}-[0-9a-f]{12}-[\w.-]{1,120}\.(?:jpe?g|png|webp)$/i;
const ORIGIN = (process.env.PUBLIC_ORIGIN || "https://www.militaryvoices.ai").replace(/\/+$/, "");

/** The file part of a cover key, or "" when the key isn't a post cover. */
function coverFile(key: string): string {
  const m = key.match(/^show-assets\/(.+)$/);
  return m && COVER_FILE.test(m[1]) ? m[1] : "";
}

/**
 * The link a post carries for its cover: permanent for a post cover, else the old 7-day signed link
 * (so nothing that worked before stops working).
 */
export async function postCoverUrl(key: string): Promise<string> {
  const file = coverFile(key);
  return file ? `${ORIGIN}/og/cover/${encodeURIComponent(file)}` : signedRecordingUrl(key, 7 * 24 * 3600);
}

export function registerPostCovers(app: Express) {
  app.get("/og/cover/:file", async (req, res) => {
    const file = String(req.params.file ?? "");
    if (!COVER_FILE.test(file)) return void res.status(404).setHeader("Cache-Control", "no-store").end();
    try {
      const r = await fetch(await signedRecordingUrl(`show-assets/${file}`, 300));
      const type = r.headers.get("content-type") ?? "";
      if (!r.ok || !type.startsWith("image/")) return void res.status(404).setHeader("Cache-Control", "no-store").end();
      const buf = Buffer.from(await r.arrayBuffer());
      res.setHeader("Content-Type", type);
      res.setHeader("Cache-Control", "public, max-age=31536000, s-maxage=31536000, immutable");
      res.end(buf);
    } catch (e) {
      console.error("[og/cover]", file, (e as Error).message);
      res.status(502).setHeader("Cache-Control", "no-store").end();
    }
  });
}
