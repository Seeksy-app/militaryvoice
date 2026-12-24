// The first name to greet somebody by, or "" when we can't be sure ("Hi there,"). Alex greeted a podcaster's guest by
// their last name (PM, 24 Dec 2026): their mail came with no name on it, and their address was last.first@, which looks
// just like first.last@. So an address on its own is never enough, a lone word may be a last name, and a rank or a
// title before one word means that word is the last name.

/** Ranks and titles, with the dots taken off. */
const TITLES = new Set(
  ("mr mrs ms miss mx dr prof professor rev reverend pastor chaplain sir hon coach chief " +
    "pvt pv2 pfc spc cpl sgt ssg sfc msg 1sg sgm csm wo1 cw2 cw3 cw4 cw5 2lt 1lt lt cpt capt captain maj major ltc ltcol col colonel bg mg ltg gen general " +
    "lcpl ssgt gysgt msgt mgysgt sgtmaj 1stsgt tsgt smsgt cmsgt amn a1c sra lcdr cdr ens ltjg radm vadm adm admiral po1 po2 po3 cpo scpo mcpo " +
    "sergeant corporal private lieutenant commander airman seaman specialist").split(" "),
);
/** After a comma these are letters after a name, not a first name. */
const AFTER = new Set("jr sr ii iii iv phd md do dds rn esq mba mpa ma ms msw lcsw cpa pmp usa usn usmc usaf uscg ussf ret retired veteran".split(" "));
/** A business, a show or a shared mailbox, not a person. */
const NOT_A_PERSON = /\b(the|podcast|show|radio|media|studios?|productions?|network|foundation|association|society|inc|llc|ltd|corp|company|group|team|office|support|info|admin|hello|contact|marketing|sales|news|magazine|press|events?|veterans?|military|voices?|university|project|org|and)\b|[&@/]|\d/i;

// Written as strings: this project's type check doesn't allow the "u" flag on a literal.
const NOT_LETTERS = new RegExp("[^\\p{L}]", "gu"), NAME = new RegExp("^\\p{L}[\\p{L}'’-]+$", "u"), CAPITAL = new RegExp("(^|[-'’])\\p{L}", "gu");
const bare = (w: string) => w.toLowerCase().replace(NOT_LETTERS, "");
const isName = (w: string) => NAME.test(w) && bare(w).length >= 2;
/** "JORDAN" or "jordan" → "Jordan"; "DeShawn", "Mary-Ann" and "JD" stay as typed. */
const tidy = (w: string) => (w.length > 2 && w === w.toUpperCase()) || w === w.toLowerCase() ? w.toLowerCase().replace(CAPITAL, (c) => c.toUpperCase()) : w;

/** The first name in a full name. A lone word comes back as `alone`: it may be a first or a last name. */
function fromFull(raw: string): { first: string; alone: string } {
  const none = { first: "", alone: "" };
  let name = raw.replace(/["“”<>]/g, " ").replace(/\([^)]*\)/g, " ").replace(/\s+/g, " ").trim();
  if (!name || name.includes("@")) return none;
  // "Last, First" (how Outlook and military mail write it), but "First Last, PhD" is not.
  const [before, after = ""] = name.split(/\s*,\s*/);
  let flipped = false;
  if (after && !before.includes(" ") && isName(before) && !AFTER.has(bare(after.split(" ")[0]))) { name = after; flipped = true; }
  else name = before;
  if (NOT_A_PERSON.test(name)) return none;
  const words = name.split(" ").filter(Boolean);
  let titled = false;
  while (words.length && TITLES.has(words[0].toLowerCase().replace(/\./g, ""))) { words.shift(); titled = true; }
  while (words.length > 1 && AFTER.has(bare(words[words.length - 1]))) words.pop();
  if (!words.length || !isName(words[0])) return none; // "J. Rivers": only an initial
  if (flipped) return { first: tidy(words[0]), alone: "" };
  if (words.length === 1) return titled ? none : { first: "", alone: words[0] };
  return { first: tidy(words[0]), alone: "" };
}

/**
 * Their first name from the name on their mail, else from a name we hold for their address (`known`: what they typed when
 * they booked, or their profile). "" when neither settles it.
 */
export function sureFirstName(m: { fromName: string; fromEmail: string }, known: { name: string; theirs: boolean }[] = []): string {
  const local = m.fromEmail.trim().toLowerCase().split("@")[0];
  const got = fromFull(m.fromName || "");
  if (got.first) return got.first;
  for (const k of known) {
    const full = fromFull(k.name);
    if (!full.first) continue;
    // A producer often books for the host, so a name that isn't surely the writer's must show in their address too.
    const words = k.name.toLowerCase().split(/\s+/).map(bare);
    if (got.alone ? words.includes(bare(got.alone)) : k.theirs || local.includes(bare(full.first))) return full.first;
  }
  // A lone word with nothing to check it against could be a last name.
  return "";
}
