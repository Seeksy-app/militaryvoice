// One rule for every picture on a podcast website (22 Dec 2026, Andrew via PM: "images are proportionally fitted to spaces"):
// never crop a picture whose shape does not match its box. A picture whose shape matches fills the box; any other shape is shown
// whole, on a soft blur of itself. Logos are always shown whole. Used by client/src/components/FitPicture.tsx for all eight looks.

/** How far the picture's shape may differ from the box's before it is shown whole: 12%. The same either way round (wider or taller). A 1:1 picture fills a 1:1 box; a 4:3 picture in a 3:2 box is shown whole. */
export const FIT_TOLERANCE = 0.12;

export type PictureFit = "fill" | "whole";

/** "fill" when the picture's width-to-height shape is within the tolerance of the box's, else "whole". Unknown sizes fill (nothing to compare yet). */
export function pictureFit(picW: number, picH: number, boxW: number, boxH: number): PictureFit {
  if (!(picW > 0 && picH > 0 && boxW > 0 && boxH > 0)) return "fill";
  const off = picW / picH / (boxW / boxH);
  return Math.max(off, 1 / off) - 1 <= FIT_TOLERANCE ? "fill" : "whole";
}

// ---- the main picture, placed by the host (24 Dec 2026, Andrew via PM: "being able to adjust that main image there to fit better") ----

/**
 * How the host placed their main picture. mode is what zoom 1 means: "fit" shows it whole, "fill" covers the box. zoom multiplies
 * that. x and y are 0 to 1 with the meaning of CSS object-position (0.5 is the middle), so one saved value works in boxes of
 * different shapes. dx and dy push it on past that, as a share of the box, up to a fifth of it (the clip window's limit): a side
 * that exactly meets its box can still be moved, and the soft copy fills what opens. src is the picture this belongs to, when it's
 * one the page picked (their cover) and not a heroUrl of their own.
 */
export interface HeroFit { mode: "fit" | "fill"; zoom: number; x: number; y: number; dx: number; dy: number; src?: string }
export const HERO_ZOOM = { min: 1, max: 3 } as const;
export const HERO_PUSH = 0.2;

/** What a host sent, made safe: anything that isn't a placement is null (the automatic rule), and numbers are kept in range. Pure. */
export function cleanHeroFit(v: unknown): HeroFit | null {
  const f = (v && typeof v === "object" ? v : null) as Record<string, unknown> | null;
  if (!f || (f.mode !== "fit" && f.mode !== "fill")) return null;
  const num = (n: unknown, lo: number, hi: number, or: number) => (typeof n === "number" && Number.isFinite(n) ? Math.round(Math.min(hi, Math.max(lo, n)) * 1000) / 1000 : or);
  return { mode: f.mode, zoom: num(f.zoom, HERO_ZOOM.min, HERO_ZOOM.max, 1), x: num(f.x, 0, 1, 0.5), y: num(f.y, 0, 1, 0.5), dx: num(f.dx, -HERO_PUSH, HERO_PUSH, 0), dy: num(f.dy, -HERO_PUSH, HERO_PUSH, 0) };
}

/**
 * The placement for the main picture a page is about to draw, or null for the automatic rule. With a heroUrl of their own it's for
 * that picture. Without one it's for the picture it was made on, so a new cover starts fresh and an episode's picture is never moved.
 */
export function heroPlace(site: { heroUrl: string; heroFit?: HeroFit | null }, drawn: string | null | undefined): HeroFit | null {
  const f = site.heroFit;
  return f && drawn && drawn === (site.heroUrl || f.src) ? f : null;
}

/** Where the picture sits in its box, in the box's own pixels. The website and the editor's window both use this. Null while a size is unknown. */
export function placePicture(fit: HeroFit, picW: number, picH: number, boxW: number, boxH: number): { left: number; top: number; width: number; height: number } | null {
  if (!(picW > 0 && picH > 0 && boxW > 0 && boxH > 0)) return null;
  const a = boxW / picW, b = boxH / picH, scale = (fit.mode === "fill" ? Math.max(a, b) : Math.min(a, b)) * fit.zoom;
  const width = picW * scale, height = picH * scale;
  return { left: (boxW - width) * fit.x + fit.dx * boxW, top: (boxH - height) * fit.y + fit.dy * boxH, width, height };
}

/**
 * The box a look draws the main picture in, so the editor's window has the same shape; null when that look doesn't draw it
 * (Classic and Night show the cover or the latest episode, Plain has no pictures, Magazine leads with the latest episode).
 * Spotlight's box is the window itself: these are a 1440 x 900 computer and a 390 x 844 phone.
 */
export function heroBox(template: number, device: "computer" | "phone"): { w: number; h: number } | null {
  if (template === 2) return { w: 4, h: 3 };
  if (template === 3) return { w: 1, h: 1 };
  if (template === 7) return { w: 16, h: 9 };
  if (template === 8) return device === "phone" ? { w: 390, h: 776 } : { w: 1440, h: 828 };
  return null;
}
