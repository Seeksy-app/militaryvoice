// Placing a website's main picture (24 Dec 2026, Andrew via PM: "being able to adjust that main image there to fit better").
// The saved field and the drawing are shared/pictureFit.ts, the same for this window and the website; this turns a drag, an
// arrow or a zoom into that field. Move never changes the zoom, and Zoom keeps the middle of what you see. Pure.
import { HERO_PUSH, HERO_ZOOM, pictureFit, placePicture, type HeroFit } from "@shared/pictureFit";

export interface Size { w: number; h: number }
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const r3 = (n: number) => Math.round(n * 1000) / 1000 + 0; // + 0: never -0

/** What the site does when the host hasn't placed it (Spotlight fills its window from the top; the others show it whole, or fill when the shapes match). */
export function autoFit(template: number, pic: Size, box: Size): HeroFit {
  if (template === 8) return { mode: "fill", zoom: 1, x: 0.5, y: 0, dx: 0, dy: 0 };
  return { mode: pictureFit(pic.w, pic.h, box.w, box.h) === "whole" ? "fit" : "fill", zoom: 1, x: 0.5, y: 0.5, dx: 0, dy: 0 };
}
/** One direction: where the picture's edge should be, as a share of the room it has, then how far past that. `past` is the most it may go. */
function along(edge: number, room: number, box: number, past: number): [number, number] {
  const share = Math.abs(room) < 0.005 * box ? 0.5 : clamp(edge / room, 0, 1);
  return [r3(share), r3(clamp((edge - room * share) / box, -past, past))];
}
function at(fit: HeroFit, pic: Size, box: Size, left: number, top: number, pastX: number = HERO_PUSH, pastY: number = HERO_PUSH): HeroFit {
  const p = placePicture(fit, pic.w, pic.h, box.w, box.h);
  if (!p) return fit;
  const [x, dx] = along(left, box.w - p.width, box.w, pastX), [y, dy] = along(top, box.h - p.height, box.h, pastY);
  return { ...fit, x, y, dx, dy };
}
/** Moved by a share of the box from where it was. */
export function moved(fit: HeroFit, pic: Size, box: Size, byX: number, byY: number): HeroFit {
  const p = placePicture(fit, pic.w, pic.h, box.w, box.h);
  return p ? at(fit, pic, box, p.left + byX * box.w, p.top + byY * box.h) : fit;
}
/** Closer or further, round the middle of the box. It never opens a gap that wasn't there. */
export function zoomed(fit: HeroFit, pic: Size, box: Size, zoom: number): HeroFit {
  const p = placePicture(fit, pic.w, pic.h, box.w, box.h), z = r3(clamp(zoom, HERO_ZOOM.min, HERO_ZOOM.max));
  if (!p) return fit;
  const by = z / fit.zoom, cx = box.w / 2, cy = box.h / 2;
  return at({ ...fit, zoom: z }, pic, box, cx - (cx - p.left) * by, cy - (cy - p.top) * by, Math.abs(fit.dx), Math.abs(fit.dy));
}
export const sameFit = (a: HeroFit, b: HeroFit) => a.mode === b.mode && Math.abs(a.zoom - b.zoom) < 0.005 && (["x", "y", "dx", "dy"] as const).every((k) => Math.abs(a[k] - b[k]) < 0.004);
