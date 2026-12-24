// Which picture we already have is this guest's, for Guest calendar's circles (Andrew via PM, 24 Dec 2026: "add profile images").
// Pure, so tests run it (script/guest-photos.test.ts); server/guestPhotos.ts reads the rows. A wrong face is worse than initials,
// so every rule here ends in nobody when it isn't sure:
//  - the guest's whole name, as whole words, in the episode's title or in the name the podcaster gave the guest. A first name never counts;
//  - or a common short form of their first name ("Bob" for Robert) with the same family name, but only on a recording made within a
//    day of their time, and only when no other guest or recording fits (PM, 24 Dec: booked as one, titled as the other);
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
/** Short forms of one first name, on a line. Two names are the same when one line has both: Al is Albert or Alan, and Albert isn't Alan. */
const SHORT = `albert al bert|alan allan allen al|alexander alex|andrew andy drew|anthony tony|benjamin ben benny|charles charlie chuck|christopher chris|christine christina chris tina
daniel dan danny|david dave|deborah debra deb debbie|donald don donnie donny|douglas doug|edward ed eddie|elizabeth liz beth betsy|eugene gene|frederick fred freddie|gerald gerry jerry|gregory greg|henry hank
jacob jake|james jim jimmy|jeffrey jeff|jennifer jen jenny|john johnny|jonathan jon|joseph joe joey|joshua josh|katherine catherine kathryn kate kathy cathy katie|kenneth ken kenny|lawrence laurence larry
margaret maggie peggy|matthew matt|michael mike mikey|nicholas nick|pamela pam|patricia pat patty|patrick pat|peter pete|philip phillip phil|raymond ray|rebecca becky|richard rick ricky rich dick|robert rob robbie bob bobby
ronald ron ronnie|russell russ|samuel sam sammy|samantha sam|stephen steven steve|susan sue|terrence terence terry|theresa teresa terry|thomas tom tommy|timothy tim|victoria vicky|vincent vince|walter walt|william will bill billy|zachary zach zack`.split(/[|\n]/).map((l) => l.split(" "));
/** A whole name, and the same one with each short or long form of its first name. */
export function nameForms(name: string): string[] {
  const [first, ...rest] = name.split(" ");
  return rest.length ? Array.from(new Set([first, ...SHORT.filter((l) => l.includes(first)).flat()])).map((f) => [f, ...rest].join(" ")) : [];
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
  /** The recording it all came from (an edited copy has its original's), with a known time: 0 when there's none. */
  first: number;
  /** The picture the podcaster gave the episode, or "". */
  art: string;
};
export type Row = { key: string; name: string; at: string };

const isTheirs = (n: string, name: string) => has(n, name) || sameName(n, name);
/** The episodes and recordings with a guest of one of these names. */
const withGuest = (names: string[], all: Source[]) => all.filter((s) => {
  const said = s.said.filter((n) => n.trim());
  return !said.some((n) => several(n) || !names.some((name) => isTheirs(n, name))) && names.some((name) => has(s.title, name) || said.some((n) => has(n, name)));
});

const HOUR = 3600_000, DAY = 24 * HOUR;
const apart = (a: string, b: string) => { const d = Math.abs(Date.parse(a) - Date.parse(b)); return Number.isFinite(d) ? d : Infinity; };
type Match = { r: Row; names: string[]; list: Source[] };
/** The episodes and recordings that are with each guest, and no other guest here. */
export function matchRows(rows: Row[], all: Source[]): Match[] {
  const exact = rows.map((r) => { const name = wholeName(r.name); return { r, name, list: name ? withGuest([name], all) : [] }; });
  const near = exact.map(({ r, name }) => { const names = name ? nameForms(name) : []; return { names, list: names.length > 1 ? withGuest(names, all).filter((s) => s.first && apart(s.at, r.at) <= DAY) : [] }; });
  return exact.map(({ r, name, list }, i) => {
    // One episode with two guests on this calendar: whose picture it is, we can't tell.
    if (list.length) return { r, names: [name], list: list.filter((s) => !exact.some((o) => o.name !== name && o.list.includes(s))) };
    const n = near[i], only = new Set(n.list.map((s) => s.first)).size === 1;
    const others = exact.some((o, k) => o.name !== name && n.list.some((s) => o.list.includes(s) || near[k].list.includes(s)));
    return { r, names: n.names, list: only && !others ? n.list : [] };
  });
}

/** Each row's picture, by its key. photos: the guest's photo on each recording. covers: the shows' own covers, which are nobody's face. */
export function choosePhotos(rows: Row[], all: Source[], photos: Map<number, string>, covers: string[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const { r, names, list } of matchRows(rows, all)) {
    const guest = list.filter((s) => s.said.some((n) => n.trim()) || !s.tags.some((n) => n.trim() && !names.some((name) => isTheirs(n, name)))).map((s) => ({ s, url: (s.rec && photos.get(s.rec)) || "" }));
    // A picture that other episodes have too is the show's, not this guest's.
    const own = list.filter((s) => s.art && !covers.includes(s.art) && !all.some((o) => o.art === s.art && !list.includes(o))).map((s) => ({ s, url: s.art }));
    const from = [guest, own].map((l) => l.filter((x) => x.url)).find((l) => l.length);
    if (!from) continue;
    const far = (s: Source) => apart(s.at, r.at);
    const near = Math.min(...from.map((x) => far(x.s)));
    const best = new Set(from.filter((x) => far(x.s) === near || far(x.s) - near < HOUR).map((x) => x.url));
    if (best.size === 1) out.set(r.key, Array.from(best)[0]);
  }
  return out;
}
