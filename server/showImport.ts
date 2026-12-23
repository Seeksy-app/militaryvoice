// Where a feed goes when a podcaster brings in a show (PM, 23 Dec: a second podcast could never be brought in).
// The rule that matters most, after the wrong-show mix-up: a show that has anything of its own is never written to,
// renamed or forwarded. A feed makes a new show, and only fills an existing one when that one is empty AND is either
// this same podcast or untouched since it was made. Pure, so it can be tested without a database.

export type ImportShow = {
  id: number; title: string; description: string; artworkUrl: string; importedFrom: string; guid: string; website: string;
  appleUrl: string; spotifyUrl: string; directories: string; introKey: string; outroKey: string;
};

const same = (a: string, b: string) => {
  const n = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, " ").trim();
  return !!n(a) && n(a) === n(b);
};
const noListings = (d: string) => { try { return !Object.keys(JSON.parse(d || "{}")).length; } catch { return false; } };

/** Nothing filled in since it was made: "Start a new show" or "Upload my episodes", then nothing else. */
export const untouched = (s: ImportShow) =>
  !s.description.trim() && !s.artworkUrl && !s.importedFrom && !s.website && !s.appleUrl && !s.spotifyUrl && !s.introKey && !s.outroKey && noListings(s.directories);

/**
 * The show a feed fills, or null to make a new one. `empty` is only their shows with no episodes at all, oldest first.
 * This podcast's own empty show first (the same feed or permanent ID, then the same name), then the newest untouched one.
 */
export function showToFill<T extends ImportShow>(empty: T[], feed: { title: string; url: string; guids: string[] }): T | null {
  return empty.find((s) => s.importedFrom === feed.url || (!!s.guid && feed.guids.includes(s.guid)))
    ?? empty.find((s) => !s.importedFrom && same(s.title, feed.title))
    ?? [...empty].reverse().find(untouched)
    ?? null;
}

/** The same podcast under another address (http for https, a new host): at least half of its episodes are in that show. */
export const mostlyHere = (found: number, asked: number) => asked > 0 && found * 2 >= asked;
