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
