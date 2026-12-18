/**
 * Our mail moved to militaryvoices.ai (Workspace primary domain, 27 Nov 2026). The old militaryvoice.ai addresses
 * stay as aliases of the same mailboxes, and some stored rows still carry them, so compare through these:
 * send and show the new spelling, match either.
 */
export const canonMail = (email: string | null | undefined): string =>
  String(email ?? "").trim().toLowerCase().replace(/@militaryvoice\.ai$/, "@militaryvoices.ai");
export const sameMailbox = (a: string | null | undefined, b: string | null | undefined): boolean => {
  const x = canonMail(a);
  return x !== "" && x === canonMail(b);
};
/** The same mailbox under the old spelling (for looking up rows stored before the move), or "" when there isn't one. */
export const oldSpelling = (email: string | null | undefined): string => {
  const c = canonMail(email);
  return c.endsWith("@militaryvoices.ai") ? c.replace(/@militaryvoices\.ai$/, "@militaryvoice.ai") : "";
};

/** A sign-in or confirm code never shows in Mail (PM, 18 Dec): "Your sign-in code: ••••••". Stored subjects are masked
 *  when logged; older rows are masked when read. The code is the last word after the colon. */
const CODE_SUBJECT = /(?:sign-in code|confirm your podcast email|verification code|your code)\s*:\s*\S+\s*$/i;
export const safeSubject = (subject: string, kind = ""): string =>
  CODE_SUBJECT.test(subject) || (/code/i.test(kind) && /:\s*\S+\s*$/.test(subject)) ? subject.replace(/:\s*\S+\s*$/, ": ••••••") : subject;
