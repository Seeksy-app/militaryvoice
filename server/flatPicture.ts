// Is a saved thumbnail one flat color under its title? Until 7:55 PM ET on 23 Dec 2026 Safari could save one all black (fixed in
// 3b7ceb79). With two people each half is read on its own moment, so one half can be black and the other fine. Same test as the
// page's flatColor (client/src/lib/clipFrames.ts): shrunk to 32 by 32, no color more than a few steps from another.
import sharp from "sharp";
import type { PictureShape } from "../shared/clipPicture.js";

/** Where the title ends: 220 px on a picture 1080 wide, and a wide one has none. A little under it, so its soft edge isn't read. */
const TITLE: Record<PictureShape, number> = { vertical: 220 / 1920 + 0.015, square: 220 / 1080 + 0.015, wide: 0 };
type Part = [x0: number, y0: number, x1: number, y1: number];
/** Each person's half, clear of the line between them. Side by side, the captions cross both halves low down and come from one moment: only above them. */
const HALVES: Record<PictureShape, [Part, Part]> = {
  vertical: [[0, TITLE.vertical, 1, 0.52], [0, 0.6, 1, 1]],
  square: [[0, TITLE.square, 0.46, 0.62], [0.54, TITLE.square, 1, 0.62]],
  wide: [[0, 0, 0.46, 0.62], [0.54, 0, 1, 0.62]],
};

/** "all": nothing under the title. "half": one of two people is missing. null: a picture, as it should be. Throws on a file that isn't one. */
export async function flatPicture(file: Buffer, shape: PictureShape, two: boolean): Promise<"all" | "half" | null> {
  const { data, info } = await sharp(file, { limitInputPixels: 60_000_000 }).removeAlpha().toColourspace("srgb").raw().toBuffer({ resolveWithObject: true });
  const flat = async ([x0, y0, x1, y1]: Part) => {
    const left = Math.round(x0 * info.width), top = Math.round(y0 * info.height), width = Math.round(x1 * info.width) - left, height = Math.round(y1 * info.height) - top;
    if (width < 1 || height < 1) return false;
    const px = await sharp(data, { raw: info }).extract({ left, top, width, height }).resize(32, 32, { fit: "fill" }).raw().toBuffer(), n = px.length / 1024;
    for (let k = 0; k < n; k++) { let lo = 255, hi = 0; for (let i = k; i < px.length; i += n) { lo = Math.min(lo, px[i]); hi = Math.max(hi, px[i]); } if (hi - lo > 8) return false; }
    return true;
  };
  if (await flat([0, TITLE[shape], 1, 1])) return "all";
  return two && ((await flat(HALVES[shape][0])) || (await flat(HALVES[shape][1]))) ? "half" : null;
}
