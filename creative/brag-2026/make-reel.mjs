// Cut the 2026 brag reel from the scene stills, Alex's lines and the HoliznaCC0 bed (DRAFT, Social, 7 Dec 2026).
// node make-reel.mjs <stills dir: v1..v9.png, h1..h9.png> <voice dir: l1..l9.wav + secs.json> <music.mp3> <out dir>
// Each scene lasts its line plus a beat, a slow push-in on the still, 0.4 s cross-fades, music at about -18 dB under the voice.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const [stills, vo, music, out] = process.argv.slice(2);
const secs = JSON.parse(readFileSync(`${vo}/secs.json`, "utf8"));
const X = 0.4, LEAD = 0.35;
const dur = secs.map((s, i) => +(s + LEAD + (i === secs.length - 1 ? 2.6 : 0.75)).toFixed(2));
const starts = dur.map((_, i) => dur.slice(0, i).reduce((a, d) => a + d - X, 0));
const total = starts.at(-1) + dur.at(-1);

for (const fmt of ["v", "h"]) {
  const [W, H] = fmt === "v" ? [1080, 1920] : [1920, 1080];
  const args = ["-y", "-loglevel", "error"];
  dur.forEach((d, i) => args.push("-loop", "1", "-framerate", "30", "-t", String(d), "-i", `${stills}/${fmt}${i + 1}.png`));
  secs.forEach((_, i) => args.push("-i", `${vo}/l${i + 1}.wav`));
  args.push("-i", music);
  const f = [];
  dur.forEach((d, i) => {
    const n = Math.round(d * 30);
    f.push(`[${i}:v]scale=${W * 2}:${H * 2},zoompan=z='1+0.035*on/${n}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=1:s=${W}x${H}:fps=30,setsar=1,format=yuv420p[s${i}]`);
  });
  let last = "s0";
  for (let i = 1; i < dur.length; i++) {
    const o = i === dur.length - 1 ? "vout" : `x${i}`;
    f.push(`[${last}][s${i}]xfade=transition=fade:duration=${X}:offset=${(starts[i]).toFixed(3)}[${o}]`);
    last = o;
  }
  const v0 = dur.length;
  secs.forEach((_, i) => f.push(`[${v0 + i}:a]aresample=48000,adelay=${Math.round((starts[i] + LEAD) * 1000)}:all=1,volume=1.0[a${i}]`));
  f.push(`[${v0 + secs.length}:a]aresample=48000,atrim=0:${total.toFixed(2)},volume=0.13,afade=t=in:d=1.2,afade=t=out:st=${(total - 2.5).toFixed(2)}:d=2.5[bed]`);
  f.push(`${secs.map((_, i) => `[a${i}]`).join("")}[bed]amix=inputs=${secs.length + 1}:normalize=0,alimiter=limit=0.95[aout]`);
  args.push("-filter_complex", f.join(";"), "-map", "[vout]", "-map", "[aout]", "-c:v", "libx264", "-preset", "medium", "-crf", "19", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", "-t", total.toFixed(2), `${out}/brag-2026-${fmt === "v" ? "9x16" : "16x9"}.mp4`);
  execFileSync("ffmpeg", args, { stdio: "inherit" });
}
console.log("total", total.toFixed(1), "s; scenes", dur.join(" "));
