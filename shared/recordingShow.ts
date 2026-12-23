// Which of a host's shows a Library recording belongs to, for its post thumbnail (PM via UI/UX, 22 Dec: Riccoh's
// "Post this episode" thumbnail had Devil Dawg branding on a Warriors' Voice episode, because the cover, corner logo
// and name were picked per account). Pure, so it's tested (script/recording-show.test.ts).

export type ShowLite = { id: number; title: string };

const key = (v: unknown) => String(v ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "");

/**
 * The recording's show, or null when it can't tell (the caller then does what it did before):
 *   1. the show it was published to (a hosted episode made from it), when that show is still one of theirs;
 *   2. the show its title starts with: a Studio recording is titled "<show> · Dec 22, 2026".
 * Never a guess between two shows.
 */
export function pickRecordingShow<T extends ShowLite>(shows: T[], episodeShowIds: number[], recordingTitle: string): T | null {
  for (const id of episodeShowIds) {
    const hit = shows.find((s) => s.id === id);
    if (hit) return hit;
  }
  const head = key(String(recordingTitle ?? "").split(" · ")[0]);
  if (head) {
    const hit = shows.find((s) => key(s.title) === head);
    if (hit) return hit;
  }
  return null;
}

/**
 * The corner logo for a recording's show. The uploaded show logo is one per account, so it can only be trusted to be
 * this show's when the account has one show; with two or more, the corner is this show's own cover art.
 */
export function cornerFromShowArt(showCount: number): boolean {
  return showCount > 1;
}

/**
 * A new recording's name, from its studio's (Andrew, 23 Dec): "Evan Parke · Dec 23, 2026". Null to leave it as it is: the
 * studio has no name of its own yet, or the recording's name isn't one we gave it (`ours`: the show's, the studio's row).
 */
export function recordingTitle(now: string, ours: string[], studioName: string): string | null {
  const name = studioName.replace(/\s+/g, " ").trim();
  if (!name || /^(untitled studio( \d+)?|my studio|last time|before [a-z]{3} \d{1,2})$/i.test(name)) return null;
  const [, base, date] = /^(.*?)( · [A-Z][a-z]{2} \d{1,2}, \d{4})?$/.exec(now.trim()) ?? [];
  if (base === undefined || !ours.some((x) => x.trim() && x.trim().toLowerCase() === base.trim().toLowerCase())) return null;
  return base === name ? null : `${name}${date ?? ""}`;
}
