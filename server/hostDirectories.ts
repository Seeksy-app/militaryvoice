// A show's Directory listings (hosted_shows.directories, JSON): what a host may save, and what only the server may write.
// Pure, so it can be tested without a database. Used by PATCH /api/host/hosting/shows/:id.

export type DirEntry = { state: string; url: string; at: string };

/**
 * Entries the SERVER writes, never the host: whatever a host sends for these keys is ignored and what is stored stays
 * exactly as stored (21 Dec 2026: a host saving their Directory wiped Listen Notes' "rejected" record, and the daily
 * Listen Notes job would then have submitted the show again).
 */
export const SERVER_OWNED_DIRECTORIES = ["listennotes"] as const;

/** The directories a host saved, cleaned, with every server-owned entry carried over from `storedJson` unchanged. */
export function cleanDirectories(input: unknown, storedJson: string | null | undefined, nowIso: string): Record<string, DirEntry> {
  const clean: Record<string, DirEntry> = {};
  const raws = input && typeof input === "object" ? (input as Record<string, Record<string, unknown>>) : {};
  for (const [k, raw] of Object.entries(raws).slice(0, 20)) {
    if (!/^[a-z]{2,20}$/.test(k) || !raw || typeof raw !== "object") continue;
    if ((SERVER_OWNED_DIRECTORIES as readonly string[]).includes(k)) continue;
    const state = ["submitted", "live"].includes(String(raw.state)) ? String(raw.state) : "";
    // The app's page for the show; never their own feed.
    const url = typeof raw.url === "string" && /^https:\/\/[^\s]+$/.test(raw.url.trim()) && !/militaryvoices\.(ai|io)/i.test(raw.url) ? raw.url.trim().slice(0, 500) : "";
    if (state || url) clean[k] = { state: url ? "live" : state, url, at: typeof raw.at === "string" ? raw.at.slice(0, 40) : nowIso };
  }
  let stored: Record<string, DirEntry> = {};
  try { const j = JSON.parse(storedJson || "{}"); if (j && typeof j === "object") stored = j; } catch { /* none stored */ }
  for (const k of SERVER_OWNED_DIRECTORIES) if (stored[k]) clean[k] = stored[k];
  return clean;
}
