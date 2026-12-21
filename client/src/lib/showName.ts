// Which of their shows is "the" show? With two or more, the one their SmartLink is for: the title that matches the
// profile's show name (Riccoh, 21 Dec: two shows, and the card and the invite both picked the other one).

/** Two names for one show? Case, a leading "The", apostrophes and spacing don't count. */
export const showKey = (t: string) => t.toLowerCase().replace(/['\u2018\u2019`]/g, "").replace(/^\s*the\s+/, "").replace(/[^a-z0-9]+/g, " ").trim();
export const sameShowName = (a: string, b: string) => !!showKey(a) && showKey(a) === showKey(b);
/** The show whose title matches their SmartLink's show name; otherwise the first, as before. */
export const smartLinkShow = <T extends { title?: string | null }>(shows: T[], podcastName?: string | null): T | undefined =>
  shows.find((x) => !!x.title && sameShowName(x.title, podcastName ?? "")) ?? shows[0];
