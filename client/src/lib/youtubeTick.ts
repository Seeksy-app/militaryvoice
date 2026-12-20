// The YouTube tick in an episode's publish box, and the row on the YouTube list (kept apart from the screen so a test can run them).
//
// Andrew via PM, 20 Dec 2026: ticking YouTube on ONE episode applies to that episode only (its youtubeWanted). It never
// changes the show's youtubeMode, so a show on "ask" stays on "ask". Riccoh's episode 338 was armed because a tick had
// switched his show to "always". A show reaches "always" only by choosing Post my videos in Directories.
// Test: npx tsx --test script/youtube-tick.test.ts

/** Where the tick starts: ticked only for a show that chose Post my videos ("always"), YouTube connected, and not kept off. */
export function youtubeTickStart(o: { youtubeReady: boolean; mode: string; ytState: string }): boolean {
  return o.youtubeReady && o.mode === "always" && o.ytState !== "skipped";
}

/**
 * What to save on the SHOW before publishing with the tick. Only who can see it on YouTube (the post uses the show's
 * privacy). Never youtubeMode: the choice of the tick is for this one episode.
 */
export function showPatchForTick(o: { ytOn: boolean; privacy: string; showPrivacy: string }): Record<string, string> {
  const patch: Record<string, string> = {};
  if (o.ytOn && o.privacy !== o.showPrivacy) patch.youtubePrivacy = o.privacy;
  return patch;
}

export type YtRowAction = "open" | "undo" | "skip" | "post" | "retry" | null;
export type YtRowInput = {
  /** The episode's youtube column, parsed. */
  yt: { at?: string; state?: string; error?: string };
  /** Already on YouTube (sent, or posted from the Library). */
  sent: boolean;
  status: string;
  /** Its publish time has not come yet. */
  later: boolean;
  /** Asked for YouTube (the episode's youtubeWanted). */
  wanted: boolean;
  /** The show's mode is "always". */
  always: boolean;
};

export type YtRowKind = "sent" | "skipped" | "working" | "later" | "soon" | "failed" | "draft-always" | "draft-ask" | "none";

/**
 * Which state an episode's YouTube row is in, and its one button (the screen words it). "Don't post" shows for every
 * episode that is armed and not yet up, including one already published (Riccoh's #338 was armed with no way to stop it:
 * 20 Dec 2026).
 */
export function youtubeRow(o: YtRowInput): { kind: YtRowKind; action: YtRowAction } {
  if (o.sent) return { kind: "sent", action: "open" };
  if (o.yt.state === "skipped") return { kind: "skipped", action: "undo" };
  if (o.yt.state === "working") return { kind: "working", action: null };
  if (o.wanted && o.later) return { kind: "later", action: "skip" };
  if (o.wanted) return { kind: "soon", action: "skip" };
  if (o.yt.state === "failed") return { kind: "failed", action: "retry" };
  if (o.status !== "published") return o.always ? { kind: "draft-always", action: "skip" } : { kind: "draft-ask", action: null };
  return { kind: "none", action: "post" };
}
