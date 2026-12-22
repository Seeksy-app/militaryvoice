// Inbound email sender checks that need no database, so they can be tested alone.
// Run the tests: npx tsx --test script/inbound-auth.test.ts

/** Resend's own receiving MTA. Only the Authentication-Results header it writes is ever read (never another server's). */
export const RESEND_AUTHSERV_ID = "receive.forge.rmta.net";

/** Resend's `headers` as [name, value] pairs: it may send a list of {name, value} or an object (a value may itself be a list). */
export function headerPairs(raw: unknown): Array<[string, string]> {
  if (Array.isArray(raw)) return raw.map((h) => [String((h as { name?: unknown }).name ?? ""), String((h as { value?: unknown }).value ?? "")] as [string, string]);
  if (raw && typeof raw === "object") {
    return Object.entries(raw as Record<string, unknown>).flatMap(([k, v]) => (Array.isArray(v) ? v : [v]).map((x) => [k, String(x)] as [string, string]));
  }
  return [];
}

/**
 * The TOPMOST Authentication-Results header, and only if its authserv-id (the first word before the first ";") is Resend's MTA.
 * Resend writes its own on top, so a header further down was not written by Resend: if the top one is anyone else's
 * (or Resend's is missing), the answer is null and nothing planted lower in the message can be accepted.
 */
function resendAuthResults(pairs: Array<[string, string]>): string | null {
  const top = pairs.find(([k]) => /^authentication-results$/i.test(k));
  if (!top) return null;
  const flat = top[1].replace(/\s+/g, " ").trim();
  const id = (flat.split(";")[0] ?? "").trim().split(" ")[0]?.toLowerCase();
  return id === RESEND_AUTHSERV_ID ? flat : null;
}

/**
 * Google Workspace signs every message with a default key at <domain with dots as dashes>.<digits>.gappssmtp.com when the
 * domain has no DKIM of its own. That is a real signature by the mailbox's own Google account, but its d= is not the From
 * domain, so Resend calls it "gray" (no DMARC alignment). Count it as the sender's own mail only when BOTH hold:
 *  (a) the Authentication-Results header written by Resend's MTA says dkim=pass, and
 *  (b) that pass's header.d is exactly "<From domain, dots as dashes>.<digits>.gappssmtp.com".
 * Anything else (another server's header, another workspace's gappssmtp d=, a different From domain) is false.
 */
export function gappsAligned(rawHeaders: unknown, fromEmail: string): boolean {
  const domain = (fromEmail.trim().toLowerCase().split("@")[1] ?? "").replace(/\.$/, "");
  if (!domain || !/^[a-z0-9.-]+$/.test(domain) || !domain.includes(".")) return false;
  const ar = resendAuthResults(headerPairs(rawHeaders));
  if (!ar) return false;
  const want = new RegExp(`^${domain.replace(/\./g, "-").replace(/[-\\^$*+?()|[\]{}]/g, "\\$&")}\\.\\d+\\.gappssmtp\\.com$`);
  // Each ";"-separated piece is one method result; read the dkim ones.
  for (const piece of ar.split(";").slice(1)) {
    const p = piece.trim().toLowerCase();
    if (!/^dkim=pass(\s|$)/.test(p)) continue;
    const d = (p.match(/\bheader\.d=([^\s;()]+)/) ?? [])[1];
    if (d && want.test(d)) return true;
  }
  return false;
}
