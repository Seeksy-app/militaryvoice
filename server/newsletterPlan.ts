// The newsletter writer's rules, with no database and no AI in them, so they're tested on their own (server/newsletter.ts
// does the reading, the asking and the saving). Ported 21 Dec 2026 from the squackbox-app writer (a250a89) with one rule
// changed: a block with nothing behind it is left out and said so. The original asked the AI to write it anyway.
//
// Only "write" blocks are written by the AI. Quotes, links, the list of what came out and the button are put together
// here from things we checked are in the source, so they can't be made up.

export type Kind = "episode" | "post";
export type Item = {
  /** hosted:<episode id>, rss:<guid>, or <platform>:<post id>. */
  key: string;
  kind: Kind;
  title: string;
  /** Its public page; "" when it has none. */
  url: string;
  publishedAt: string;
  /** Show notes, or the post's words. */
  notes: string;
  /** What was said, with a speaker label at each change of speaker; "" when there's no transcript. */
  transcript: string;
  /** The web addresses in the notes. The only links the writer may use. */
  links: string[];
  /** A post's network, as people say it: "LinkedIn". */
  where?: string;
};
export type Analysis = { summary: string; ideas: string[]; quotes: string[]; links: { url: string; title: string }[]; score: number };
export type Source = { item: Item; analysis: Analysis | null };

type Pick = "latest" | "best" | "all";
type Make = "write" | "quotes" | "links" | "list" | "button";
export type Block = { key: string; title: string; make: Make; kinds: Kind[]; pick: Pick; count: number; how: string; words: number; heading: boolean; main?: boolean };
export type Template = {
  id: string; name: string; description: string;
  /** "episode": about one episode (theirs to pick, else the newest). "window": everything from the last `days` days. */
  about: "episode" | "window"; days: number; blocks: Block[];
};

const ANY: Kind[] = ["episode", "post"];
const EP: Kind[] = ["episode"];

export const TEMPLATES: Template[] = [
  {
    id: "podcast-companion", name: "Podcast Companion", about: "episode", days: 7,
    description: "Your latest episode for people who haven't listened yet: what it's about, the best lines and everything mentioned.",
    blocks: [
      { key: "hero", title: "This episode", make: "write", kinds: EP, pick: "latest", count: 1, words: 60, heading: false, main: true, how: "The specific question it answers or story it tells, put to a fan in a few lines. Let the question do the work: don't praise it or say why to listen. Never 'a new episode is out'." },
      { key: "notes", title: "What's in it for you", make: "write", kinds: EP, pick: "latest", count: 1, words: 80, heading: true, how: "One or two things a fan can use, picked from anywhere in the episode, a short paragraph each, said to them as you. Say the idea itself. Don't describe the episode, list its topics or walk through it in order." },
      { key: "moments", title: "Moments worth hearing", make: "quotes", kinds: EP, pick: "latest", count: 1, words: 0, heading: true, how: "" },
      { key: "mentioned", title: "Mentioned in this episode", make: "links", kinds: EP, pick: "latest", count: 1, words: 0, heading: true, how: "" },
      { key: "listen", title: "Listen", make: "button", kinds: EP, pick: "latest", count: 1, words: 0, heading: false, how: "Listen to the episode" },
      { key: "posts", title: "Also from me lately", make: "list", kinds: ["post"], pick: "all", count: 3, words: 0, heading: true, how: "" },
    ],
  },
  {
    id: "spotlight-qa", name: "Spotlight Q&A", about: "episode", days: 14,
    description: "One episode as a short written interview: the questions, the answers and the lines worth keeping.",
    blocks: [
      { key: "setup", title: "The setup", make: "write", kinds: EP, pick: "latest", count: 1, words: 60, heading: false, how: "Set up the conversation: who or what it's about and the question it answers." },
      { key: "conversation", title: "The conversation", make: "write", kinds: EP, pick: "latest", count: 1, words: 300, heading: true, main: true, how: "Four to six questions a curious reader would ask, each on its own line in **bold**, each followed by its answer in a paragraph of its own. Every answer comes from the source. If the source only answers two, write two." },
      { key: "quotes", title: "Worth quoting", make: "quotes", kinds: EP, pick: "latest", count: 1, words: 0, heading: true, how: "" },
      { key: "listen", title: "Hear the whole thing", make: "button", kinds: EP, pick: "latest", count: 1, words: 0, heading: false, how: "Hear the whole thing" },
    ],
  },
  {
    id: "minimal-digest", name: "Minimal Digest", about: "window", days: 14,
    description: "Short and simple: a quick hello, what you put out lately, and what's worth taking from it.",
    blocks: [
      { key: "intro", title: "Hello", make: "write", kinds: ANY, pick: "all", count: 10, words: 50, heading: false, how: "Two or three sentences on what came out lately and what ties it together. Say nothing about the writer's week, mood or plans: we don't know them." },
      { key: "published", title: "What I put out", make: "list", kinds: ANY, pick: "all", count: 10, words: 0, heading: true, main: true, how: "" },
      { key: "learned", title: "Worth taking away", make: "write", kinds: ANY, pick: "best", count: 3, words: 90, heading: true, how: "The two or three most useful ideas from these, one short paragraph each." },
      { key: "mentioned", title: "Links I mentioned", make: "links", kinds: EP, pick: "all", count: 10, words: 0, heading: true, how: "" },
    ],
  },
];
export const templateOf = (id: unknown) => TEMPLATES.find((t) => t.id === id);

/** Enough words to write from: a transcript, or notes that say something. A bare title, or a post's hashtags and links, is not a source. */
export const hasSource = (i: Item) => i.transcript.trim().length >= 200 || (i.kind === "post" ? i.notes.replace(/https?:\/\/\S+|#[^\s#]+/g, " ").replace(/\s+/g, " ") : i.notes).trim().length >= 80;

const time = (iso: string) => Date.parse(iso) || 0;
/**
 * What an issue is about, newest first. Their own picks are used exactly as picked. Otherwise: an episode layout takes
 * the newest episode and the best few posts of its days; a window layout takes up to 4 episodes and fills to 10 with
 * posts, so someone who posts a lot doesn't push their own episodes out. A post with only a title is in when they pick it.
 */
export function itemsFor(t: Template, items: Item[], opt: { pick?: string[]; days?: number; now?: number } = {}): Item[] {
  const byDate = (a: Item, b: Item) => time(b.publishedAt) - time(a.publishedAt);
  const all = [...items].sort(byDate);
  const eps = all.filter((i) => i.kind === "episode");
  const posts = all.filter((i) => i.kind === "post" && !isMemorial(i));
  const takesPosts = t.blocks.some((b) => b.kinds.includes("post"));
  if (opt.pick?.length) {
    const mine = (list: Item[]) => list.filter((i) => opt.pick!.includes(i.key));
    if (t.about === "episode") { const one = mine(eps)[0]; return one ? [one, ...(takesPosts ? mine(posts).slice(0, 3) : [])] : []; }
    return mine(all).filter((i) => !isMemorial(i)).slice(0, 10);
  }
  const nowMs = opt.now ?? Date.now();
  const lately = (i: Item) => time(i.publishedAt) >= nowMs - (opt.days ?? t.days) * 86_400_000 && time(i.publishedAt) <= nowMs;
  const some = (n: number) => posts.filter((i) => lately(i) && hasSource(i)).slice(0, n);
  if (t.about === "episode") return eps[0] ? [eps[0], ...(takesPosts ? some(3) : [])] : [];
  const mine = eps.filter(lately).slice(0, 4);
  return [...mine, ...some(10 - mine.length)];
}

// ---- posts ----

const LOSS = new RegExp([
  "(?:lost|gave|laid down|took) (?:his|her|their) (?:own )?li(?:fe|ves)", "loss of (?:a|an|our|my|his|her|their|the)\\b", "passed away", "passing of", "rest in (?:peace|power)", "in (?:loving )?memor(?:y|iam)", "memorial",
  "the fallen", "(?:our|all) fallen", "fallen (?:soldier|marine|sailor|airm[ae]n|guardian|hero|warrior|comrade|brother|sister|friend|service|service ?member|veteran)", "killed in action", "ultimate sacrifice", "gold star (?:famil|mother|father|spouse|wife|son|daughter)",
  "funeral", "condolence", "mourn(?:s|ed|ing)?\\b", "griev(?:e|es|ed|ing)\\b", "grief", "died\\b", "deaths? of", "suicide", "gone too soon", "never forgotten", "final salute", "remembrance", "pow ?/? ?mia",
].map((p) => `\\b(?:${p})`).join("|"), "i");
/**
 * A post about someone who died. It never goes in a casual list or a cheerful hello, picked or not: it deserves words of
 * its own, and those are the host's to write. Leaving out one too many is the safe side, and a picked one is always named.
 */
export const isMemorial = (i: Item) => i.kind === "post" && (LOSS.test(`${i.title}\n${i.notes}`.replace(/[’‘]/g, "'")) || /\b(?:RIP|KIA)\b/.test(i.notes));

/** Older than this isn't "lately". */
const LATELY_DAYS = 30;
export const isOld = (i: Item, now = Date.now()) => time(i.publishedAt) < now - LATELY_DAYS * 86_400_000;

const plainPost = (s: string) => s
  .replace(/@\[([^\]]+)\]\([^)]*\)/g, "$1").replace(/\{hashtag\|\\?#\|([^}]+)\}/g, "#$1") // LinkedIn's way of writing names and hashtags
  .replace(/\r/g, "").replace(/\n{3,}/g, "\n\n").trim();
/** What a post is about without a title of its own: its first line, cut at a word. */
function postTitle(text: string): string {
  const line = text.replace(/https?:\/\/\S+/g, "").split("\n").map((l) => l.replace(/(^|\s)#[^\s#]+/g, " ").replace(/\s+/g, " ").trim()).find(Boolean) ?? "";
  if (line.length <= 90) return line;
  // A sentence end, not the dot in "7 a.m. ET".
  const first = line.match(/^.{18,88}?[^.\s]{2}[.!?](?=\s)/)?.[0];
  return first ?? `${line.slice(0, 88).replace(/\s+\S*$/, "")}…`;
}
export function postItem(platform: string, where: string, p: { id: string; text: string; url: string; at: string }): Item | null {
  const notes = plainPost(p.text).slice(0, 3000);
  const title = postTitle(notes);
  if (!title || !time(p.at)) return null;
  return { key: `${platform}:${p.id}`.slice(0, 200), kind: "post", where, title, url: /^https:\/\/[^\s()]+$/.test(p.url) ? p.url : "", publishedAt: new Date(time(p.at)).toISOString(), notes, transcript: "", links: [] };
}
/** The same post on several networks counts once (the fullest wording wins), and one that's only an episode's title is that episode. */
export function tidyPosts(posts: Item[], episodes: Item[]): Item[] {
  const titles = new Set(episodes.map((e) => words(e.title)));
  const seen = new Set<string>();
  return [...posts].sort((a, b) => b.notes.length - a.notes.length)
    .filter((p) => { const k = words(p.notes).slice(0, 60); if (titles.has(words(p.notes)) || seen.has(k)) return false; seen.add(k); return true; })
    .sort((a, b) => time(b.publishedAt) - time(a.publishedAt));
}
/** A post is short enough to be its own summary, so reading one costs nothing. Longer posts rank higher, always under a full episode. */
export const postAnalysis = (i: Item): Analysis => ({ summary: i.notes.replace(/\s+/g, " ").slice(0, 600), ideas: [], quotes: [], links: [], score: Math.min(50, Math.round(words(i.notes).split(" ").length / 3)) });

/** The next issue, suggested for free: what's come out since the last one, and the layout that fits it. */
export function suggest(items: Item[], used: Set<string>, now = Date.now()): { template: string; items: string[]; fresh: number } | null {
  const fresh = items.filter((i) => !used.has(i.key) && time(i.publishedAt) <= now && time(i.publishedAt) >= now - 30 * 86_400_000);
  const t = TEMPLATES[fresh.some((i) => i.kind === "episode" && hasSource(i)) ? 0 : 2];
  const from = itemsFor(t, fresh.filter((i) => i.kind === "post" || hasSource(i)), { days: 30, now });
  return from.some(hasSource) ? { template: t.id, items: from.map((i) => i.key), fresh: fresh.length } : null;
}

export type LeftOut = { block: string; why: string };
export type Planned = { block: Block; from: Source[] };

/** What a block needs before it can be made at all. */
function usable(b: Block, s: Source): boolean {
  if (!b.kinds.includes(s.item.kind)) return false;
  if (b.make === "write") return hasSource(s.item) && !!s.analysis;
  if (b.make === "quotes") return !!s.analysis?.quotes.length;
  if (b.make === "links") return !!s.analysis?.links.length;
  if (b.make === "button") return !!s.item.url;
  return !!s.item.title;
}
const WHY: Record<Make, string> = {
  write: "There's no transcript or notes to write it from.",
  quotes: "We found no line we could quote word for word.",
  links: "The notes have no links.",
  list: "No post to list: none picked, or none from that time with more than a title.",
  button: "There's no public page to link to.",
};

/** Fills each block from the sources by fixed rules. One with nothing behind it is left out, never written anyway. */
export function planIssue(t: Template, sources: Source[]): { blocks: Planned[]; leftOut: LeftOut[]; ready: boolean } {
  const blocks: Planned[] = [];
  const leftOut: LeftOut[] = [];
  for (const block of t.blocks) {
    let from = sources.filter((s) => usable(block, s));
    if (block.pick === "best") from = [...from].sort((a, b) => (b.analysis?.score ?? 0) - (a.analysis?.score ?? 0));
    from = from.slice(0, block.pick === "latest" ? 1 : block.count);
    if (from.length) blocks.push({ block, from });
    else leftOut.push({ block: block.title, why: WHY[block.make] });
  }
  return { blocks, leftOut, ready: blocks.some((p) => p.block.main) };
}

// ---- checking words against the source ----

const NOT_WORD = new RegExp("[^\\p{L}\\p{N}']+", "gu");
/** Words only, lower case, so punctuation, curly quotes and line breaks don't matter. */
const words = (s: string) => s.toLowerCase().replace(/[’‘`]/g, "'").replace(NOT_WORD, " ").replace(/(^|\s)'+|'+(?=\s|$)/g, "$1").replace(/\s+/g, " ").trim();
/** The transcript without its "Speaker: " labels, so a quote that runs across lines still matches. */
export const spoken = (i: Item) => i.transcript.replace(/^[^\n:]{1,40}: /gm, "");
/** Everything a claim about this item can rest on. */
export const sourceText = (i: Item) => [i.title, i.notes, spoken(i)].join("\n");
export function isVerbatim(quote: string, source: string): boolean {
  const q = words(quote);
  return q.split(" ").length >= 5 && ` ${words(source)} `.includes(` ${q} `);
}

const sameUrl = (u: string) => u.trim().replace(/[).,;]+$/, "").replace(/\/+$/, "").toLowerCase();
export function linksIn(html: string): string[] {
  const found = Array.from(html.replace(/&amp;/g, "&").matchAll(/https?:\/\/[^\s"'<>]+/g), (m) => m[0].replace(/[).,;:!?]+$/, ""));
  const seen = new Set<string>();
  // One with brackets in it would break the editor's [words](link).
  return found.filter((u) => { if (/[()]/.test(u)) return false; const k = sameUrl(u); if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, 40);
}

/** At most n, taken evenly from first to last, both kept. Cutting the end off is how half an episode went missing (21 Dec 2026). */
export function spread<T>(all: T[], n: number): T[] {
  return all.length <= n ? all : Array.from({ length: n }, (_, i) => all[Math.round((i * (all.length - 1)) / (n - 1))]);
}
/** A long transcript in at most about `room` characters: its start, middle and end, cut at spaces, with the gaps marked. */
export function across(text: string, room: number): string {
  if (text.length <= room) return text;
  const size = Math.floor(room / 3);
  const piece = (from: number) => text.slice(from ? text.indexOf(" ", from) + 1 : 0, from + size).replace(/\s+\S*$/, "");
  const end = text.slice(text.indexOf(" ", text.length - size) + 1);
  return [piece(0), piece(Math.floor((text.length - size) / 2)), end].join("\n[…]\n");
}

const strings = (v: unknown, n: number) => (Array.isArray(v) ? v : []).map((x) => String(x ?? "").replace(/\s+/g, " ").trim()).filter(Boolean).slice(0, n);
const MAX_IDEAS = 16;
/** What the AI said about an item, keeping only what's really in it: quotes word for word, links from the notes. */
export function checkedAnalysis(raw: any, item: Item): Analysis {
  const said = [item.notes, spoken(item)].join("\n");
  const allowed = new Map(item.links.map((u) => [sameUrl(u), u]));
  const seen = new Set<string>();
  const links: Analysis["links"] = [];
  for (const l of Array.isArray(raw?.links) ? raw.links : []) {
    const url = allowed.get(sameUrl(String(l?.url ?? "")));
    if (!url || seen.has(url)) continue;
    seen.add(url);
    links.push({ url, title: String(l?.title ?? "").replace(/[[\]\n]+/g, " ").trim().slice(0, 100) || new URL(url).hostname.replace(/^www\./, "") });
  }
  const score = Number(raw?.score);
  return {
    summary: String(raw?.summary ?? "").replace(/\s+/g, " ").trim().slice(0, 600),
    ideas: spread(strings(raw?.ideas, 60), MAX_IDEAS).map((x) => x.slice(0, 400)),
    quotes: strings(raw?.quotes, 8).map((q) => q.replace(/^["“”']+|["“”']+$/g, "").trim()).filter((q) => q.length <= 320 && isVerbatim(q, said)).slice(0, 6),
    links: links.slice(0, 6),
    score: Number.isFinite(score) ? Math.max(0, Math.min(100, Math.round(score))) : 0,
  };
}

/** Sentences, not split at "7 a.m.", "the U.S. Army" or "Sgt. Lee". */
const sentences = (p: string) => p.split(/(?<=[^.\s]{2}[.!?]["”)]?)(?<!\b(?:Dr|Mr|Mrs|Ms|St|Jr|Sr|vs|No|Pvt|Pfc|Cpl|Sgt|Lt|Capt|Maj|Col|Gen|Adm|Cmdr|Rev)\.)\s+/);
/** "The last part is…", "It ends with…": how an episode is put together, which the writer gets wrong. */
const ENDING = /\b(?:the|its|his|her|their|my|our) (?:last|final|closing) (?:part|section|chapter|segment|topic|idea|point|third|half|stretch|minutes)\b|\b(?:ends?|closes?|finish(?:es)?|wraps? up|concludes?) (?:with|on|by)\b/i;
/** "It starts with…": the same, and it's often the second or third thing. */
const STARTING = /\b(?:it|this|we|(?:the|this) (?:episode|chapter|reading|show|story|conversation|interview|one)) (?:starts?|opens?|begins?|kicks?)(?: (?:off|out|up))? (?:with|on|by)\b/i;
/** Selling it: the writer's opinion of the episode, which no source gives. */
const PITCH = /\b(?:this|it)(?: one)?(?:'s| is) (?:the|your) (?:source|place|guide|go-to|answer|real deal)\b|\bthe (?:single )?(?:best|definitive|ultimate|perfect|go-to) (?:episode|source|guide|place|introduction|book|listen|resource|way to (?:learn|understand|hear))\b|\bone of the (?:best|greatest|most (?:important|powerful|useful|influential))\b|\bmust[- ](?:listen|read|hear|watch)\b|\b(?:don't|won't|wouldn't) want to miss\b|\b(?:can't|don't|never) miss\b|\bworth (?:your time|every minute|(?:a|the) listen|listening to|hearing)\b|\byou(?:'ll| will) love\b|\b(?:game|life)[- ]chang\w+/i;
const SOFTER = "minimal|minimum|minimi[sz]\\w+|fewer|fewest|less|limited|lower|reduc\\w+";
/** "Without casualties" where the source only says "minimal casualties": the source's own words, or "". */
function overstated(line: string, src: string): string {
  for (const m of Array.from(line.matchAll(/\b(?:without|no|zero)\b([^.?!,;:]{0,60})/gi))) {
    for (const w of words(m[1]).split(" ").filter((x) => x.length >= 5 && /^[a-z]+$/.test(x))) {
      const soft = words(src).match(new RegExp(`\\b(?:${SOFTER}) (?:\\w+ )?${w}\\b`));
      if (soft && !new RegExp(`\\b(?:without|no|zero) (?:\\w+ ){0,4}${w}\\b`).test(words(src))) return soft[0];
    }
  }
  return "";
}
/** The host's own life, feelings or plans. */
const ABOUT_ME = /\b(?:I|we)(?:'(?:m|ve|d|ll|re)| am| was| were| are| have| had| will| would)?(?: (?:just|still|always|never|really|also|often|truly|so|been|being|\w+ly))* (?:serv|felt\b|feel|lov|hop(?:e|ing)|wish|remember|learn|grew|thought|think|believ|plan|struggl|enlist|deploy|join|retir|wanted|excited|proud|grateful|thankful|honored|humbled|thrilled|glad|happy|going to\b|looking forward|can't wait)\w*|\bwhen I was\b|\bmy (?:own )?(?:wife|husband|spouse|son|daughter|kids?|children|family|mom|dad|mother|father|service|career|time in|unit|deployment|life|favou?rite)\b/i;

/**
 * A written block, checked against its own sources. A paragraph quoting words nobody said is taken out; a link or web
 * address is reduced to its words (links come only from the links block); a number that isn't in the source stays, with a
 * note to check it (it may have been spoken as words).
 */
export function checkedText(text: string, from: Source[], now = Date.now()): { text: string; checks: string[] } {
  const src = from.map((s) => sourceText(s.item)).join("\n");
  const known = new Set((`${src}\n${from.map((s) => s.item.publishedAt.slice(0, 10)).join("\n")}`.match(/\d[\d,.]*/g) ?? []).map((n) => n.replace(/[,.]/g, "")));
  const checks: string[] = [];
  const paras = text
    .replace(/!?\[+([^\]]*)\]+\((?:https?:\/\/)[^)]*\)/g, "$1").replace(/https?:\/\/\S+/g, "").replace(/^#{1,6}\s+/gm, "")
    .replace(/\{\{[^}]*\}\}/g, "").split(/\n{2,}/).map((p) => p.trim()).filter(Boolean)
    .filter((p) => {
      const bad = Array.from(p.matchAll(/["“]([^"“”]+)["”]/g), (m) => m[1]).find((q) => words(q).split(" ").length >= 5 && !isVerbatim(q, src));
      if (bad) checks.push(`We took out a paragraph with a quote that isn't in the source: “${bad.slice(0, 90)}”`);
      return !bad;
    })
    .map((p) => sentences(p).filter((s) => {
      const line = s.replace(/[’‘]/g, "'");
      const said = (m: RegExpMatchArray) => ` ${words(src)} `.includes(` ${words(m[0])} `);
      const start = line.match(STARTING), end = line.match(ENDING), pitch = line.match(PITCH), me = line.match(ABOUT_ME);
      if (start && !said(start)) { checks.push(`We took out a line about how it starts, which the source doesn't say: “${s.slice(0, 90)}”`); return false; }
      if (pitch && !said(pitch)) { checks.push(`We took out a line that praises it, which the source doesn't: “${s.slice(0, 90)}”`); return false; }
      if (end && !said(end)) { checks.push(`We took out a line about how it ends, which the source doesn't say: “${s.slice(0, 90)}”`); return false; }
      if (me && !said(me)) { checks.push(`We took out a line about you that isn't in the source: “${s.slice(0, 90)}”`); return false; }
      const soft = overstated(line, src);
      if (soft) checks.push(`This is stronger than the source, which says “${soft}”: “${s.slice(0, 90)}”`);
      // Someone says it in the episode, but it may have been a guest.
      if (me && !from.every((f) => f.item.kind === "post")) checks.push(`Check this is true of you: “${s.slice(0, 90)}”`);
      return true;
    }).join(" ")).filter(Boolean);
  const out = paras.join("\n\n");
  const odd = Array.from(new Set((out.match(/\d[\d,.]*\d/g) ?? []).filter((n) => !known.has(n.replace(/[,.]/g, "")))));
  if (odd.length) checks.push(`Check ${odd.length === 1 ? "this number" : "these numbers"}, not found in the source: ${odd.slice(0, 6).join(", ")}`);
  if (from.some((s) => isOld(s.item, now)) && /\b(?:lately|recently|this week|this month|just (?:put out|released|dropped|posted|published)|(?:brand )?new episode|latest)\b/i.test(out)) checks.push("This says something is recent, and part of what it's about is more than a month old.");
  return { text: out, checks };
}

const label = (s: string) => s.replace(/[[\]]/g, "").replace(/\s+/g, " ").trim();
const firstSentence = (s: string) => (s.match(/^.{20,220}?[.!?](?=\s|$)/)?.[0] ?? s.slice(0, 200)).trim();

const SMALL = new Set("that this with from they them their there these those which when what than then have been were will would your into about only some more most just also very such each should could because".split(" "));
const gist = (s: string) => new Set(words(s).split(" ").filter((w) => w.length >= 4 && !SMALL.has(w)).map((w) => w.replace(/s$/, "").slice(0, 6)));
/** Says what these sentences already said: half its telling words are in one of them, or more than half in one and the next. */
export function repeats(quote: string, said: string[]): boolean {
  const q = Array.from(gist(quote));
  const share = (s: string) => { const g = gist(s); return q.filter((w) => g.has(w)).length / q.length; };
  return q.length > 0 && said.some((s, i) => share(s) >= 0.5 || (i + 1 < said.length && share(`${s} ${said[i + 1]}`) > 0.5));
}

/** The whole email body, in the campaign editor's own plain format. Blocks whose words didn't survive are left out too. */
export function composeIssue(plan: Planned[], written: Record<string, string>): { body: string; leftOut: LeftOut[]; checks: string[] } {
  const parts = ["Hi {{First_Name}},"];
  const leftOut: LeftOut[] = [];
  const checks: string[] = [];
  // Every written block first: a quote mustn't repeat any of them, above it or below.
  const wrote = new Map(plan.filter((p) => p.block.make === "write").map((p) => [p.block.key, checkedText(String(written[p.block.key] ?? ""), p.from)]));
  const said = Array.from(wrote.values()).flatMap((c) => c.text.split(/\n+/).flatMap(sentences));
  for (const { block, from } of plan) {
    let text = "";
    if (block.make === "write") {
      const c = wrote.get(block.key)!;
      checks.push(...c.checks);
      text = c.text;
      if (!text) { leftOut.push({ block: block.title, why: "The source didn't say enough to write it." }); continue; }
    } else if (block.make === "quotes") {
      const kept: string[] = [];
      for (const q of from.flatMap((s) => s.analysis!.quotes)) if (kept.length < 3 && !repeats(q, [...said, ...kept])) kept.push(q);
      text = kept.map((q) => `> “${q}”`).join("\n\n");
      if (!text) { leftOut.push({ block: block.title, why: "The lines worth quoting are already in what's written." }); continue; }
    } else if (block.make === "links") {
      const seen = new Set<string>();
      text = from.flatMap((s) => s.analysis!.links).filter((l) => !seen.has(l.url) && seen.add(l.url)).slice(0, 8).map((l) => `- [${label(l.title)}](${l.url})`).join("\n");
    } else if (block.make === "list") {
      text = from.map((s) => {
        const name = s.item.url ? `[${label(s.item.title)}](${s.item.url})` : label(s.item.title);
        if (s.item.kind === "post") return `- ${name}${s.item.where ? ` (${s.item.where})` : ""}`;
        return `- ${name}${s.analysis?.summary ? `: ${firstSentence(s.analysis.summary)}` : ""}`;
      }).join("\n");
    } else {
      text = `[[${block.how}]](${from[0].item.url})`;
    }
    // "Lately" only when all of it is.
    const title = from.some((s) => isOld(s.item)) ? block.title.replace(/ lately$/, "") : block.title;
    parts.push(block.heading ? `## ${title}\n\n${text}` : text);
  }
  return { body: parts.join("\n\n"), leftOut, checks };
}
