// Brand colors from a show's cover art, for the podcast website's pre-filled draft (21 Dec 2026).
// Nothing here is stored: the editor computes it when a host opens it, and a host's own picks replace it.
// The picture is only ever read for these numbers; it is never sent back to anyone.
import sharp from "sharp";
import { publicHttpsAddress } from "./publicUrl.js";
import type { SiteConfig } from "../shared/siteConfig.js";

export type Brand = SiteConfig["colors"];
export const PAPER = "#faf7f2";

const hex2 = (n: number) => Math.round(Math.max(0, Math.min(255, n))).toString(16).padStart(2, "0");
function hslToHex(h: number, s: number, l: number): string {
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => { const k = (n + h / 30) % 12; return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)); };
  return `#${hex2(f(0) * 255)}${hex2(f(8) * 255)}${hex2(f(4) * 255)}`;
}
function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn, l = (mx + mn) / 2;
  if (!d) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [(h * 60 + 360) % 360, s, l];
}
const lum = (hex: string) => {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
/** WCAG contrast ratio of two #rrggbb colors. */
export const contrast = (a: string, b: string) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };

/**
 * The four brand colors from raw pixels (RGBA, 4 bytes each): the most common colorful hue, then an accent that reads on
 * paper (button text and links stay legible), a near-black ink and a light sand, all in that hue. Null for a picture with
 * no color in it (black and white art): the caller keeps the defaults.
 */
export function brandFromPixels(px: Uint8Array): Brand | null {
  const buckets = new Map<number, { n: number; r: number; g: number; b: number; w: number }>();
  for (let i = 0; i + 3 < px.length; i += 4) {
    if (px[i + 3] < 128) continue;
    const [, s, l] = rgbToHsl(px[i], px[i + 1], px[i + 2]);
    if (l > 0.92 || l < 0.1 || s < 0.25) continue;
    const key = ((px[i] >> 4) << 8) | ((px[i + 1] >> 4) << 4) | (px[i + 2] >> 4);
    const w = 0.5 + s;
    const bk = buckets.get(key) ?? { n: 0, r: 0, g: 0, b: 0, w: 0 };
    bk.n++; bk.r += px[i]; bk.g += px[i + 1]; bk.b += px[i + 2]; bk.w += w;
    buckets.set(key, bk);
  }
  let best: { n: number; r: number; g: number; b: number; w: number } | null = null;
  for (const bk of Array.from(buckets.values())) if (!best || bk.w > best.w) best = bk;
  if (!best || best.n < Math.max(8, px.length / 4 / 200)) return null;
  const [h, s0] = rgbToHsl(best.r / best.n, best.g / best.n, best.b / best.n);
  const s = Math.max(0.45, Math.min(0.85, s0));
  let l = 0.42;
  let accent = hslToHex(h, s, l);
  while (contrast(accent, PAPER) < 4.5 && l > 0.18) { l -= 0.02; accent = hslToHex(h, s, l); }
  return { accent, ink: hslToHex(h, 0.35, 0.12), sand: hslToHex(h, 0.35, 0.86), paper: PAPER };
}

const seen = new Map<string, { at: number; brand: Brand | null }>();
/** The brand colors of the picture at an https address; null when it can't be read or has no color. Remembered 6 hours. */
export async function brandFromArt(url: string): Promise<Brand | null> {
  const u = String(url || "").trim();
  if (!/^https:\/\//i.test(u)) return null;
  const hit = seen.get(u);
  if (hit && Date.now() - hit.at < 6 * 3600_000) return hit.brand;
  let brand: Brand | null = null;
  try {
    let cur = u;
    let res: Response | null = null;
    for (let hop = 0; hop < 3; hop++) {
      await publicHttpsAddress(cur); // every hop: https, public address, no password in the link
      res = await fetch(cur, { redirect: "manual", signal: AbortSignal.timeout(6000), headers: { Accept: "image/*" } });
      const to = res.headers.get("location");
      if (res.status >= 300 && res.status < 400 && to) { cur = new URL(to, cur).toString(); res = null; continue; }
      break;
    }
    if (res?.ok && /^image\//i.test(res.headers.get("content-type") ?? "")) {
      const len = Number(res.headers.get("content-length") ?? 0);
      if (!len || len < 8_000_000) {
        const buf = Buffer.from(await res.arrayBuffer());
        if (buf.length < 8_000_000) {
          const { data } = await sharp(buf).resize(64, 64, { fit: "cover" }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
          brand = brandFromPixels(data);
        }
      }
    }
  } catch { brand = null; }
  seen.set(u, { at: Date.now(), brand });
  if (seen.size > 500) seen.delete(seen.keys().next().value as string);
  return brand;
}
