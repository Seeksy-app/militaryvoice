// Ready-made color sets for the Website editor's Brand colors (22 Dec 2026). One click sets all four. Plain names, no
// official-seal claims. Pure, so script/site-palettes.test.ts can check every set reads on every look.
import { lum, ratio } from "../../../shared/siteLook";
import { onColor } from "../../../shared/bio";

export type SiteColors = { accent: string; ink: string; sand: string; paper: string };
export const SITE_PALETTES: { id: string; name: string; colors: SiteColors }[] = [
  { id: "mv", name: "MV Navy & Gold", colors: { accent: "#053877", ink: "#0b1a33", sand: "#e8dcc4", paper: "#faf7f2" } }, // the default
  { id: "scarlet", name: "Scarlet & Gold", colors: { accent: "#a6192e", ink: "#1a1a1a", sand: "#e9cf86", paper: "#fbf8f1" } },
  { id: "army", name: "Army Black & Gold", colors: { accent: "#1d1d1b", ink: "#111111", sand: "#e8c766", paper: "#faf8f2" } },
  { id: "navy", name: "Navy Blue & White", colors: { accent: "#002855", ink: "#0d1b2a", sand: "#e3e8ef", paper: "#ffffff" } },
  { id: "airforce", name: "Air Force Blue", colors: { accent: "#00308f", ink: "#0c1a3a", sand: "#dde3ec", paper: "#f8f9fb" } },
  { id: "coastguard", name: "Coast Guard", colors: { accent: "#c8102e", ink: "#0f2a4a", sand: "#e4e8ee", paper: "#ffffff" } },
  { id: "olive", name: "Olive Drab", colors: { accent: "#4b5320", ink: "#1c1f14", sand: "#e4e0cc", paper: "#f7f6ef" } },
  { id: "charcoal", name: "Charcoal", colors: { accent: "#3a3f47", ink: "#1b1e23", sand: "#e5e5e3", paper: "#fafafa" } },
];
/** "#1a2b3c", "1a2b3c", "#abc" or "abc" → "#rrggbb" lower-case; anything else → null. */
export function normalizeHex(v: string): string | null {
  const s = v.trim().replace(/^#/, "").toLowerCase();
  if (/^[0-9a-f]{6}$/.test(s)) return `#${s}`;
  if (/^[0-9a-f]{3}$/.test(s)) return `#${s[0]}${s[0]}${s[1]}${s[1]}${s[2]}${s[2]}`;
  return null;
}
export const sameColors = (a: SiteColors, b: SiteColors) => a.accent === b.accent && a.ink === b.ink && a.sand === b.sand && a.paper === b.paper;

/**
 * Quiet notes for hand-typed colors that Classic, Warm and Bold would draw hard to read (they use the four colors as
 * they are). Same bars as the sets' test: text on the page and on cards 7:1, words on the accent button 4.5:1. The
 * colors still save; this only says so.
 */
export function colorWarnings(c: SiteColors): string[] {
  const out: string[] = [];
  const light = (h: string) => lum(h) >= 0.18; // past mid-grey: dark words read on it
  if (ratio(c.ink, c.paper) < 7) out.push(light(c.paper) ? "Hard to read: try a darker Text color." : "Hard to read: try a lighter Text color.");
  else if (ratio(c.ink, c.sand) < 7) out.push(light(c.ink) ? "Hard to read on cards: try a darker Sand color." : "Hard to read on cards: try a lighter Sand color.");
  if (ratio(onColor(c.accent), c.accent) < 4.5) out.push("Button words are hard to read: try a darker Accent color.");
  return out;
}
