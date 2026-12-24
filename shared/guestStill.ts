// Which person in an episode's video is the guest (Andrew via PM, 24 Dec 2026). Only from the names drawn on the video: "The name on the
// tile is the right way to know the guest, and never faces." With no name on them, they're the guest when the host's own tile says who
// the host is and exactly one other person is there. Anything less sure is nobody, and the episode keeps the show's cover.
export type Part = { x: number; y: number; w: number; h: number };
/** One person at one moment. name: the words on their name tag, "" for none. head, tile, tag: fractions of the picture. */
export type Seen = { name: string; head: Part; tile: Part; tag?: Part };

const words = (s: string) => s.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\([^)]*\)/g, " ").replace(NOT_WORD, " ").trim().split(" ").filter((w) => w && !TITLES.has(w));
const NOT_WORD = new RegExp("[^\\p{L}\\p{N}]+", "gu");
const TITLES = new Set("mr mrs ms dr lt col maj gen capt sgt msgt cpl pfc ssgt gysgt sgtmaj cmsgt adm cdr ret retired phd md usmc usn usa usaf uscg host cohost guest jr sr ii iii the".split(" "));
/** The same person, as a tag and an account write them: "Riccoh", "Riccoh P." and "Riccoh Player" agree; two different last names don't. */
export function sameName(a: string, b: string): boolean {
  const p = words(a), q = words(b), [few, many] = p.length <= q.length ? [p, q] : [q, p];
  if (!few.length) return false;
  if (few.length === 1) return few[0].length > 1 && many.includes(few[0]) && (many.length === 1 || few[0] === many[0] || few[0] === many[many.length - 1]);
  // A tag's second line read along with the name: "Alex Sample Founder, A Show".
  if (few.every((w, i) => w === many[i])) return true;
  const fits = (x: string, y: string) => x === y || (x.length === 1 && y.startsWith(x)) || (y.length === 1 && x.startsWith(y));
  return fits(few[0], many[0]) && fits(few[few.length - 1], many[many.length - 1]) && (few[0] === many[0] || few[few.length - 1] === many[many.length - 1]);
}
/** "Zachary J. Green and Riccoh Player": each of them. */
export const eachName = (s: string): string[] => s.split(/\s*(?:,|&|\+|\/|;|\band\b|\bwith\b)\s*/i).map((n) => n.trim()).filter((n) => n.length > 1);

const mid = (p: Part) => [p.x + p.w / 2, p.y + p.h / 2];
const near = (a: Part, b: Part) => Math.hypot(mid(a)[0] - mid(b)[0], mid(a)[1] - mid(b)[1]) < 0.12;
/** This many moments have to say so, and at least twice as many as say something else. */
export const AGREE = 3;

export type Guest = { name: string; /** The moments they're on screen, and which of the people there they are. */ at: { moment: number; person: number }[] };
/** known: who the podcaster told us the guest is, or "". why: for our own list, no names in it. */
export function guestIn(moments: Seen[][], hosts: string[], known = ""): { guest: Guest | null; why: string } {
  const isHost = (n: string) => !!n && hosts.some((h) => sameName(h, n));
  if (known && isHost(known)) return { guest: null, why: "the guest's name is the host's" };
  const said: { moment: number; person: number; name: string; tile: Part }[] = [];
  let unsure = 0;
  moments.forEach((people, moment) => {
    const others = people.map((p, person) => ({ ...p, person })).filter((p) => !isHost(p.name)), hostHere = others.length < people.length;
    const add = (p: (typeof others)[number]) => said.push({ moment, person: p.person, name: p.name, tile: p.tile });
    const theirs = known ? others.filter((p) => p.name && sameName(p.name, known)) : [];
    if (theirs.length === 1) return add(theirs[0]);
    // The host alone, or somebody alone with no name: says nothing either way.
    if (!others.length || (people.length === 1 && !others[0].name)) return;
    if (others.length === 1 && (hostHere || !known)) return add(others[0]);
    // Nobody here has a name: a clip from somewhere else, most likely.
    if (people.some((p) => p.name)) unsure++;
  });
  // Otherwise a host alone under a nickname would be their own guest.
  if (!known && !moments.some((m) => m.some((p) => isHost(p.name)))) return { guest: null, why: "the host's own name isn't on the video" };
  if (!said.length) return { guest: null, why: "no name on the video says who the guest is" };
  const named = said.filter((s) => s.name), first = named[0]?.name ?? "";
  if (!known && named.some((s) => !sameName(s.name, first))) return { guest: null, why: "more than one guest" };
  // With no name to go by, it has to be the same seat every time.
  const same = said.filter((s) => s.name || said.filter((o) => near(o.tile, s.tile)).length * 2 > said.length);
  const against = unsure + (said.length - same.length);
  if (same.length < AGREE) return { guest: null, why: `only ${same.length} of ${moments.length} moments say who the guest is` };
  if (same.length < 2 * against) return { guest: null, why: "the moments don't agree" };
  return { guest: { name: known || first, at: same.map(({ moment, person }) => ({ moment, person })) }, why: "" };
}
