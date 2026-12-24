// Which picture we already have is this guest's, for Guest calendar's circles (Andrew via PM, 24 Dec 2026: "add profile images").
// Pure, so tests run it (script/guest-photos.test.ts); server/guestPhotos.ts reads the rows. A wrong face is worse than initials,
// so every rule here ends in nobody when it isn't sure:
//  - the guest's whole name, as whole words, in the episode's title or in the name the podcaster gave the guest. A first name never counts;
//  - an episode the podcaster says is with somebody else, or with two people, is not theirs, whatever its title says;
//  - of several, the one recorded nearest their time. Two just as near with different pictures: neither.
import { sameName } from "../agent/guestNames.js";

const NOT_WORD = new RegExp("[^\\p{L}\\p{N}]+", "gu");
const ACCENTS = new RegExp("[\\u0300-\\u036f]", "g");
const APOSTROPHE = new RegExp("['\\u2018\\u2019]", "g");
const plain = (s: string) => s.normalize("NFKD").replace(ACCENTS, "").toLowerCase().replace(APOSTROPHE, "").replace(NOT_WORD, " ").trim();
/** What comes before a name and isn't in every title it's in. */
const RANK = new Set("mr mrs ms dr lt col maj gen capt sgt msgt cpl pfc ssgt gysgt sgtmaj cmsgt adm cdr ret retired".split(" "));

/** The guest's name on its own: "Guest One - A Book, Author" is "guest one". "" when it isn't a whole name. */
export function wholeName(name: string): string {
  const w = plain(name.split(/\s[-\u2013\u2014]\s|,/)[0]).split(" ").filter(Boolean);
  while (w.length > 2 && RANK.has(w[0])) w.shift();
  return w.length > 1 && !RANK.has(w[0]) ? w.join(" ") : "";
}
const has = (text: string, name: string) => ` ${plain(text)} `.includes(` ${name} `);
/** "Guest One and Guest Two": a picture of whom, we can't tell. */
const several = (said: string) => said.split(/\s+(?:and|&|\+|with)\s+/i).filter((p) => wholeName(p)).length > 1;

export type Source = {
  /** Its recording, or null. */
  rec: number | null;
  /** The episode's title; "" for a recording that has no episode. */
  title: string;
  /** The names the podcaster gave its guest: on the episode, the Guest Card, the edit, or when it was sent in. */
  said: string[];
  /** With none of those, whose photo is on it: the invitation it was made with, or the name read off the video. */
  tags: string[];
  /** When it was recorded; else when it came out. */
  at: string;
  /** The picture the podcaster gave the episode, or "". */
  art: string;
};
export type Row = { key: string; name: string; at: string };

const isTheirs = (n: string, name: string) => has(n, name) || sameName(n, name);
/** The episodes and recordings that are with this guest. */
export function sourcesOf(name: string, all: Source[]): Source[] {
  if (!name) return [];
  return all.filter((s) => {
    const said = s.said.filter((n) => n.trim());
    return !said.some((n) => several(n) || !isTheirs(n, name)) && (has(s.title, name) || said.some((n) => has(n, name)));
  });
}

const HOUR = 3600_000;
/** Each row's picture, by its key. photos: the guest's photo on each recording. covers: the shows' own covers, which are nobody's face. */
export function choosePhotos(rows: Row[], all: Source[], photos: Map<number, string>, covers: string[]): Map<string, string> {
  const out = new Map<string, string>(), claimed = new Map<Source, Set<string>>();
  const mine = rows.map((r) => { const name = wholeName(r.name), list = sourcesOf(name, all); for (const s of list) claimed.set(s, (claimed.get(s) ?? new Set()).add(name)); return { r, name, list }; });
  for (const { r, name, list } of mine) {
    // One episode with two guests on this calendar: whose picture it is, we can't tell.
    const alone = list.filter((s) => claimed.get(s)!.size === 1);
    const guest = alone.filter((s) => s.said.some((n) => n.trim()) || !s.tags.some((n) => n.trim() && !isTheirs(n, name))).map((s) => ({ s, url: (s.rec && photos.get(s.rec)) || "" }));
    // A picture that other episodes have too is the show's, not this guest's.
    const own = alone.filter((s) => s.art && !covers.includes(s.art) && !all.some((o) => o.art === s.art && !list.includes(o))).map((s) => ({ s, url: s.art }));
    const from = [guest, own].map((l) => l.filter((x) => x.url)).find((l) => l.length);
    if (!from) continue;
    const far = (s: Source) => { const d = Math.abs(Date.parse(s.at) - Date.parse(r.at)); return Number.isFinite(d) ? d : Infinity; };
    const near = Math.min(...from.map((x) => far(x.s)));
    const best = new Set(from.filter((x) => far(x.s) === near || far(x.s) - near < HOUR).map((x) => x.url));
    if (best.size === 1) out.set(r.key, Array.from(best)[0]);
  }
  return out;
}
