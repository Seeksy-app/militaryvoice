// Wakes the live captions worker (agent/liveCaptions.ts) the moment a My Studio recording or live stream starts or
// stops, so captions begin within a couple of seconds and stop billing as soon as the studio goes off air (PM, 30 Nov,
// after Andrew's first recording: 12 s of "no one's talking yet", and the worker staying ~15 s after Stop).
// The worker reads GET /api/agent/captions/rev every 2 s (one setting read) and asks for the rooms only when it moves.
// Its own module, importing only storage, so myStudio.ts can call it without an import cycle.
import { storage } from "./storage.js";

export const CAPTIONS_REV_KEY = "captions:rev";

/** Something about who is on air changed. Never throws into the caller's work. */
export async function wakeCaptions(): Promise<void> {
  await storage.setSetting(CAPTIONS_REV_KEY, String(Date.now())).catch(() => {});
}

export async function captionsRev(): Promise<string> {
  return (await storage.getSetting(CAPTIONS_REV_KEY).catch(() => null)) ?? "";
}
