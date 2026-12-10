/**
 * How silent each recording is (PM for Andrew, 10 Dec 2026): the Library banner must never feature a silent one, like
 * Frank's 10 Dec Radio show, whose mic never reached the room (12½ minutes at −91 dB between Alex's bumpers).
 *
 * A slow sweep beside the job lanes. It reads the audio only, voice band, and writes one number back: the share of the
 * file below −45 dB (the same line hasSpeech uses in the clipper). A whole-file mean wouldn't do: the bumpers alone lift
 * that show to about −31 dB. Two files a pass, and only while no job is in hand, so it never competes with a render.
 * Anything that goes wrong leaves the value null (the server won't offer that one again for a day).
 */
type Api = <T>(method: string, path: string, body?: unknown) => Promise<T>;
type Run = (cmd: string, args: string[]) => Promise<string>;

const EVERY_MS = 60_000;

/** The share of the file that's silence (0–1), from ffmpeg's silencedetect log; null when it can't tell. */
export function silentShareFrom(log: string, durationSec: number): number | null {
  const dur = durationSec > 0 ? durationSec : Number(/Duration:\s*(\d+):(\d+):([\d.]+)/.exec(log)?.slice(1).reduce((s, v, i) => s + Number(v) * [3600, 60, 1][i], 0)) || 0;
  if (!(dur > 0)) return null;
  let silent = 0;
  let open: number | null = null;
  for (const m of log.matchAll(/silence_(start|end):\s*(-?[\d.]+)/g)) {
    const t = Number(m[2]);
    if (m[1] === "start") open = Math.max(0, t);
    else if (open != null) { silent += Math.max(0, t - open); open = null; }
  }
  if (open != null) silent += Math.max(0, dur - open); // silent to the end
  return Math.min(1, Math.max(0, silent / dur));
}

export async function measureLevel(run: Run, url: string, durationSec: number): Promise<number | null> {
  const log = await run("ffmpeg", ["-hide_banner", "-nostats", "-v", "info", "-i", url, "-vn", "-map", "0:a:0", "-af", "highpass=f=200,lowpass=f=3500,silencedetect=n=-45dB:d=2", "-f", "null", "-"]);
  return silentShareFrom(log, durationSec);
}

export async function levelLane(api: Api, run: Run, busy: () => number): Promise<void> {
  for (;;) {
    await new Promise((r) => setTimeout(r, EVERY_MS));
    if (busy() > 0) continue;
    try {
      const { jobs } = await api<{ jobs: { id: number; url: string; durationSec: number }[] }>("POST", "/api/agent/levels/claim", {});
      for (const j of jobs) {
        if (busy() > 0) break; // a job came in: leave the rest for later
        const share = await measureLevel(run, j.url, j.durationSec).catch((err: Error) => { console.warn(`[levels] #${j.id}:`, err.message.slice(0, 200)); return null; });
        if (share == null) continue;
        await api("POST", `/api/agent/levels/${j.id}`, { silentShare: share });
        console.log(`[levels] #${j.id} silent ${(share * 100).toFixed(0)}%`);
      }
    } catch (err) {
      console.error("[levels] poll failed:", (err as Error).message);
    }
  }
}
