// Colors for the template looks 4 to 8 (22 Dec 2026): the host's four brand colors bent so text always reads on the page
// each look draws. Pure, so the tests can throw odd colors at it. Used by client/src/pages/ShowSiteMore.tsx.

import { onColor } from "./bio.js";

export type MoreKind = 4 | 5 | 6 | 7 | 8;

const rgb = (h: string): [number, number, number] => { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const hexOf = (r: number, g: number, b: number) => `#${((1 << 24) | (Math.round(r) << 16) | (Math.round(g) << 8) | Math.round(b)).toString(16).slice(1)}`;
export const mix = (a: string, b: string, t: number) => { const [x, y] = [rgb(a), rgb(b)]; return hexOf(x[0] + (y[0] - x[0]) * t, x[1] + (y[1] - x[1]) * t, x[2] + (y[2] - x[2]) * t); };
export const lum = (h: string) => { const [r, g, b] = rgb(h).map((v) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
export const ratio = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)]; return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };

export type Look = { bg: string; fg: string; dim: string; panel: string; line: string; accent: string; link: string; onAccent: string; dark: boolean; veil: string };
/** Move `c` toward `to` until it reads against `bg` at `min`:1. */
const reads = (c: string, bg: string, min: number, to: string) => { let x = c; for (let i = 0; i < 16 && ratio(x, bg) < min; i++) x = mix(x, to, 0.12); return x; };

/** Text on a button of this color: white or near-black, whichever reads better (always at least about 4.6:1). */
export const onAccent = (c: string) => (ratio(c, "#ffffff") >= ratio(c, "#12151b") ? "#ffffff" : "#12151b");

export function moreLook(kind: MoreKind, c: { accent: string; ink: string; sand: string; paper: string }): Look {
  const dark = kind === 5;
  if (dark) {
    let bg = mix(c.ink, "#000000", 0.4);
    if (lum(bg) > 0.03) bg = "#12151b";
    const fg = lum(c.paper) > 0.6 ? c.paper : "#f3f1ec";
    const accent = reads(c.accent, bg, 4.5, "#ffffff");
    return { bg, fg, dim: mix(fg, bg, 0.34), panel: mix(bg, "#ffffff", 0.06), line: mix(bg, fg, 0.16), accent, link: accent, onAccent: onAccent(accent), dark, veil: bg };
  }
  const base = lum(c.paper) > 0.8 ? c.paper : "#ffffff";
  const bg = kind === 7 ? mix(base, "#5a6270", 0.07) : base;
  const ink = lum(c.ink) < 0.2 ? c.ink : "#161a22";
  const fg = reads(ink, bg, 9, "#000000");
  let dim = mix(fg, bg, 0.4);
  if (ratio(dim, bg) < 4.6) dim = mix(fg, bg, 0.22);
  return { bg, fg, dim, panel: kind === 7 ? base : mix(bg, fg, 0.04), line: mix(bg, fg, 0.14), accent: c.accent, link: reads(c.accent, bg, 4.5, "#000000"), onAccent: onAccent(c.accent), dark, veil: mix(c.ink, "#000000", 0.5) };
}

/**
 * The four brand colors (accent, ink = the text color, sand, paper), nudged so they read on every look: text on the page keeps
 * 9:1 and on the sand 7:1, the accent keeps 4.5:1 as a link on the page. Used for "From your cover art", where the colors come from a
 * picture and nobody has checked them. Only the accent and ink move, and only as far as they must; sand and paper are kept.
 */
export function readableBrand(c: { accent: string; ink: string; sand: string; paper: string }): { accent: string; ink: string; sand: string; paper: string } {
  const to = lum(c.paper) > 0.4 ? "#000000" : "#ffffff";
  let ink = reads(c.ink, c.paper, 9, to);
  ink = reads(ink, c.sand, 7, to);
  let accent = reads(c.accent, c.paper, 4.5, to);
  // The words on a button of this color must read too, 4.5:1, whichever look draws them; a mid-tone accent on a dark paper can miss.
  // Both pickers: ours (onAccent, used by looks 4-8) and shared/bio's onColor (Classic, Warm, Bold: dark words only above 45% brightness, else white).
  const reads2 = (x: string) => ratio(onAccent(x), x) >= 4.5 && ratio(onColor(x), x) >= 4.5;
  for (let i = 0; i < 40 && !reads2(accent); i++) accent = mix(accent, to, 0.1);
  return { accent, ink, sand: c.sand, paper: c.paper };
}
