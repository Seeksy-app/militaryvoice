// The Library card's "Publish now" and "Schedule publish…" (Andrew via PM, 22 Dec 2026): they publish the PODCAST episode
// for a recording (Podcast → Episodes), they don't post to social. Social posting lives in Social → Create → Choose an episode.
// What the menu shows for a recording, from the episode it already is (or isn't). Used by client/src/components/LibraryPublish.tsx.

export type EpisodeLike = { status: string; stage?: string; live?: boolean; publishedAt?: string };

/**
 * none:      not an episode yet (publishing makes it one in the show, then publishes it)
 * draft:     an episode, not out
 * post:      in the team's post-production (a Production show): it goes out from Podcast → Episodes when they say it's final
 * live:      out
 * scheduled: has a publish time still ahead
 */
export type PublishState = "none" | "draft" | "post" | "live" | "scheduled";

export function publishStateOf(ep: EpisodeLike | null | undefined): PublishState {
  if (!ep) return "none";
  if (ep.status === "published") return ep.live ? "live" : "scheduled";
  return ep.stage === "post" ? "post" : "draft";
}

/** The PATCH body that publishes an episode (the same one Podcast → Episodes sends). Never carries a YouTube choice:
 *  publishing from the Library neither ticks nor sends YouTube; an episode's own tick is left as it was. */
export function publishBody(at: string | null, now = Date.now()): { status: "published"; publishedAt: string } {
  return { status: "published", publishedAt: new Date(at && Number.isFinite(Date.parse(at)) ? Date.parse(at) : now).toISOString() };
}

/** A picked date and time must be ahead (a minute's grace for the clock). */
export const scheduleOk = (at: string, now = Date.now()) => Number.isFinite(Date.parse(at)) && Date.parse(at) > now + 60_000;
