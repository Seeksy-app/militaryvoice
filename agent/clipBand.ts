// The title band of a vertical or square clip: 1080 by 220. One copy, for the clip worker and for the page that shows a clip being
// reframed. It lives in agent/ because the worker's box fetches only agent/, server/textPath.ts and server/assets (agent/vps/update.sh): from
// server/ the worker could never build. So it may import only textPath and packages.
import sharp from "sharp";
import { fitSize, textPath, textWidth } from "../server/textPath.js";

export const BAND_W = 1080, BAND_H = 220;

/** A title into two lines of about equal width. */
function wrapTitle(text: string, size: number, boxW: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  let best = [text];
  let bestW = Infinity;
  for (let i = 1; i < words.length; i++) {
    const a = words.slice(0, i).join(" "), b = words.slice(i).join(" ");
    const w = Math.max(textWidth(a, size, "heavy"), textWidth(b, size, "heavy"));
    if (w < bestW) { bestW = w; best = [a, b]; }
  }
  return best;
}

/**
 * A title band drawn as vector outlines, not typeset by the renderer.
 *
 * The same lesson the share cards learned: a server has no fonts installed, so
 * anything that asks for one renders as empty boxes. Outlines travel with the
 * code and look identical everywhere.
 */
export async function titleBand(text: string, width: number, height: number, sub: string): Promise<Buffer> {
  // Montserrat, placed where Creatomate put it (title centred at 40% of the
  // band, show line at 80%), so a clip made here matches one made there.
  const vmin = width / 100;
  const boxW = width * 0.92;
  let size = fitSize(text, "heavy", Math.round(vmin * 6.2), Math.round(vmin * 3.4), boxW);
  // Too long for one line even small: two lines, as large as fits.
  let rows = [text];
  if (textWidth(text, size, "heavy") > boxW) {
    rows = wrapTitle(text, Math.round(vmin * 4.4), boxW);
    size = Math.min(...rows.map((r) => fitSize(r, "heavy", Math.round(vmin * 4.4), Math.round(vmin * 2.6), boxW)));
  }
  const lead = size * 1.12;
  const titleSvg = rows
    .map((r, i) => textPath(r, { x: width / 2, y: height * 0.4 + size * 0.36 + (i - (rows.length - 1) / 2) * lead, size, weight: "heavy", fill: "#ffffff", anchor: "middle" }))
    .join("");
  // The show line shrinks to fit, then shortens: an episode title ("Devil Dawg
  // Double Dare Ep 5 with Genius Network Founder, Joe Polish") ran off both
  // edges at a fixed size.
  const subText = sub.length > 52 ? `${sub.slice(0, 50).trimEnd()}…` : sub;
  const subSize = fitSize(subText, "strong", Math.round(vmin * 3), Math.round(vmin * 2), boxW / 1.1);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
    <rect width="${width}" height="${height}" fill="#000741"/>
    ${titleSvg}
    ${subText ? textPath(subText, { x: width / 2, y: height * 0.8 + subSize * 0.36, size: subSize, weight: "strong", fill: "#F0A71F", anchor: "middle", letterSpacing: subSize * 0.08 }) : ""}
  </svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}
