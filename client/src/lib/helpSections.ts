/**
 * The help center's three sections, the same three as the FAQ (/faq#start, #making, #growing): the hub shelves,
 * the label over each article, and where help search files an entry. One list, so the FAQ and the help can't drift.
 */
export type HelpSection = "start" | "making" | "growing";

export const HELP_SECTIONS: { key: HelpSection; title: string; blurb: string }[] = [
  { key: "start", title: "Getting started", blurb: "Signing in, your plan and credits, and getting help." },
  { key: "making", title: "Making your show", blurb: "Record with guests, go live, bring in your recordings, and turn an episode into clips." },
  { key: "growing", title: "Growing it", blurb: "Host your podcast, get it on Apple and Spotify, post clips, and your Social Bio Link." },
];

export const sectionTitle = (k: HelpSection) => HELP_SECTIONS.find((s) => s.key === k)!.title;
