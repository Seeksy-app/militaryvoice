// The clip worker's side of MilitaryVoices Radio's spoken clips (see server/radioVoice.ts).
//
// Once a minute it asks the server for a clip. The server says no unless an admin armed a remake. Then: fetch the
// HoliznaCC0 bed (signed link), ask the server for Alex's voice (the server holds the ElevenLabs key and makes it once
// per clip), mix them with ffmpeg exactly as scripts/radio-voice.ts did, put the clip at the upload link, and say done.
// Nothing is retried: a failure is reported and left, because the voice may already have been paid for.
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const POLL_MS = 60_000;
type Api = <T>(method: string, path: string, body?: unknown) => Promise<T>;
type Run = (cmd: string, args: string[]) => Promise<string>;
type Mix = { type: "short"; tailSec: number } | { type: "window"; totalSec: number; voiceAt?: number };
type Job = { name: string; mix: Mix; bedSlug: string; bedUrl: string; uploadUrl: string };

const API_BASE = (process.env.API_BASE || "http://localhost:3000").replace(/\/+$/, "");
const AGENT_TOKEN = (process.env.AGENT_TOKEN || "").trim();

/** The two ffmpeg mixes, as the Radio has had them since 15 Nov: returns the ffmpeg arguments and the clip's length. */
export function mixArgs(mix: Mix, bed: string, voice: string, voiceSec: number, out: string): { args: string[]; sec: number } {
  const tail = ["-c:a", "libmp3lame", "-b:a", "160k", out];
  if (mix.type === "short") {
    // The voice two seconds in, over the bed (low under her, up before and after), faded out.
    const total = voiceSec + 2 + mix.tailSec, voiceEnd = voiceSec + 2;
    return { sec: Math.ceil(total), args: ["-y", "-v", "error", "-stream_loop", "-1", "-i", bed, "-i", voice, "-filter_complex",
      `[1:a]adelay=2000|2000[v];[0:a]atrim=0:${total},asetpts=PTS-STARTPTS,volume='if(lt(t,2),0.5,if(lt(t,${voiceEnd}),0.14,0.5))':eval=frame,afade=t=out:st=${total - 3}:d=3[m];[v][m]amix=inputs=2:normalize=0:duration=longest,loudnorm=I=-16:TP=-1.5:LRA=11`,
      "-t", String(total), ...tail] };
  }
  // The whole window has music; the voice at voiceAt, or placed so it ends 3 s before the end.
  const total = mix.totalSec;
  const at = mix.voiceAt ?? Math.max(2, total - voiceSec - 3), vend = at + voiceSec;
  return { sec: total, args: ["-y", "-v", "error", "-stream_loop", "-1", "-i", bed, "-i", voice, "-filter_complex",
    `[1:a]adelay=${Math.round(at * 1000)}|${Math.round(at * 1000)}[v];[0:a]atrim=0:${total},asetpts=PTS-STARTPTS,volume='if(lt(t,${at}),0.45,if(lt(t,${vend}),0.14,0.45))':eval=frame,afade=t=in:st=0:d=1.5,afade=t=out:st=${total - 3}:d=3[m];[v][m]amix=inputs=2:normalize=0:duration=longest,loudnorm=I=-16:TP=-1.5:LRA=11`,
    "-t", String(total), ...tail] };
}

export async function makeOne(api: Api, run: Run, job: Job): Promise<void> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "radio-voice-"));
  const fail = (error: string) => api("POST", `/api/agent/radio-voice/${encodeURIComponent(job.name)}/failed`, { error }).catch(() => undefined);
  try {
    const bed = path.join(dir, "bed.mp3"), voice = path.join(dir, "voice.mp3"), out = path.join(dir, "clip.mp3");
    const b = await fetch(job.bedUrl, { signal: AbortSignal.timeout(120_000) });
    if (!b.ok) return void (await fail(`Bed ${job.bedSlug}: ${b.status}`));
    await fs.writeFile(bed, Buffer.from(await b.arrayBuffer()));
    const v = await fetch(`${API_BASE}/api/agent/radio-voice/${encodeURIComponent(job.name)}/tts`, {
      method: "POST", headers: { "x-agent-token": AGENT_TOKEN }, signal: AbortSignal.timeout(90_000),
    });
    // The server marks the clip failed itself when the voice didn't come.
    if (!v.ok) return void console.error(`[radio-voice] ${job.name}: voice ${v.status} ${(await v.text()).slice(0, 200)}`);
    await fs.writeFile(voice, Buffer.from(await v.arrayBuffer()));
    const voiceSec = Number((await run("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", voice])).trim());
    if (!(voiceSec > 0)) return void (await fail("Couldn't read the voice's length."));
    const m = mixArgs(job.mix, bed, voice, voiceSec, out);
    await run("ffmpeg", m.args);
    await run("curl", ["-s", "-f", "--retry", "5", "--retry-all-errors", "--retry-delay", "3", "-X", "PUT", "-T", out, job.uploadUrl, "-H", "content-type: audio/mpeg"]);
    await api("POST", `/api/agent/radio-voice/${encodeURIComponent(job.name)}/done`, { sec: m.sec });
    console.log(`[radio-voice] made ${job.name} (${m.sec}s over ${job.bedSlug})`);
  } catch (err) {
    await fail((err as Error).message.slice(0, 300));
  } finally {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
}

export async function radioVoiceLane(api: Api, run: Run): Promise<void> {
  for (;;) {
    try {
      const { job } = await api<{ job: Job | null }>("POST", "/api/agent/radio-voice/claim", {});
      if (job) { await makeOne(api, run, job); continue; }
    } catch (err) {
      console.error("[radio-voice] poll failed:", (err as Error).message);
    }
    await new Promise((r) => setTimeout(r, POLL_MS));
  }
}
