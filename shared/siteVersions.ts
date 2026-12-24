// Website Version History (22 Dec 2026, Andrew via PM): the shapes the version routes send, and the one-line summary of what
// changed between two versions, made with no AI call. Pure, so the server and the tests share it and the screen can reuse the
// labels. The routes are in server/siteEditor.ts; the contract for the screen (UI/UX) is written out below.
import { SITE_TEMPLATES, type SiteConfig } from "./siteConfig.js";

/** The newest this many versions of a site are kept; older ones are pruned when a new one is saved. */
export const VERSIONS_KEPT = 30;

/** What made a version. "template" and "ai" are saved just BEFORE the change, so the change can be undone. */
export type VersionBy = "host" | "template" | "ai" | "restore" | "admin";

/** One row of the history, newest first. The settings themselves are not in the list (GET one version's preview for those). */
export interface SiteVersionItem {
  id: number;
  /** ISO time. */
  createdAt: string;
  by: VersionBy;
  /** One short line in plain words: "Changed the colors and the About text". */
  summary: string;
  /** This is what visitors see now (the newest version with exactly the published settings). */
  isPublished: boolean;
  /** This is what the editor shows now (the newest version with exactly the draft's settings). */
  isDraft: boolean;
}

/**
 * GET  /api/host/site/versions                → { versions: SiteVersionItem[], keep: 30 }   newest first
 * GET  /api/host/site/versions/:id/preview    → { id, createdAt, by, summary, config: SiteConfig, previewUrl }
 *        previewUrl is the real site drawn from that version: the same private address as the draft preview plus &version=<id>
 *        (noindex, never cached; the page's links keep it). Nothing is saved.
 * POST /api/host/site/versions/:id/restore    body { publish?: boolean }
 *        → { restored: SiteVersionItem, draft: SiteConfig, published: boolean, publishedAt: string, url: string }
 *        Puts that version in the draft; with { publish: true } it also publishes it. Either way it saves a NEW version (by
 *        "restore"), and first saves what the draft held if that was not already a version, so nothing is lost.
 * Only the signed-in host's own site: any other host's version id is 404 { message }. The routes follow the site editor's
 * switch (site-editor:mode): while the editor is closed to an account they are 404 too.
 */
export interface SiteVersionsList { versions: SiteVersionItem[]; keep: number }

const LOOK = (id: number) => SITE_TEMPLATES.find((t) => t.id === id)?.name ?? `look ${id}`;

/** "a", "a and b", "a, b and c". */
const sayList = (xs: string[]) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

const SECTION_NAMES: Record<keyof SiteConfig["sections"], string> = { latest: "the episodes list", guests: "Be a guest", newsletter: "the email signup", sponsors: "sponsors" };

/**
 * A short plain-words line for what changed from `prev` to `next`. No prev = the first version. Nothing different = "No
 * changes". Only the fields that differ are named; a new look names the look.
 */
export function summarizeChange(prev: SiteConfig | null, next: SiteConfig): string {
  if (!prev) return "The first version";
  const parts: string[] = [];
  if (prev.template !== next.template) parts.push(`the look (now ${LOOK(next.template)})`);
  if (prev.showName !== next.showName) parts.push("the show name");
  if (prev.headline !== next.headline) parts.push("the headline");
  if (prev.about !== next.about) parts.push("the About text");
  if (!same(prev.colors, next.colors)) parts.push("the colors");
  if (prev.logoUrl !== next.logoUrl) parts.push("the logo");
  if (prev.heroUrl !== next.heroUrl) parts.push("the main picture");
  else if (!same(prev.heroFit ?? null, next.heroFit ?? null)) parts.push("how the main picture sits");
  if (!same(prev.listen, next.listen)) parts.push("the listen links");
  const turned = (Object.keys(SECTION_NAMES) as (keyof SiteConfig["sections"])[]).filter((k) => prev.sections[k] !== next.sections[k]);
  if (turned.length) parts.push(`what the page shows (${sayList(turned.map((k) => `${next.sections[k] ? "added" : "removed"} ${SECTION_NAMES[k]}`))})`);
  if (prev.poweredBy !== next.poweredBy) parts.push("the “Powered by” line");
  if (!parts.length) return "No changes";
  // A new look alone reads best on its own.
  if (parts.length === 1 && prev.template !== next.template) return `Switched the look to ${LOOK(next.template)}`;
  return `Changed ${sayList(parts)}`;
}

/** The lines saved with the versions made just before a change, and after a restore. One place, so the tests and the routes agree. */
export const VERSION_LINES = {
  beforeLook: (name: string) => `Saved before you switched the look to ${name}`,
  beforeWrite: "Saved before “Write it for me”",
  beforeRestore: "Saved before you went back to an earlier version",
  restored: (day: string) => `Restored the version from ${day}`,
} as const;
