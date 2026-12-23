// A show's voiced intro and outro, made for each episode (27 Nov 2026, Andrew approved the shape on Riccoh's
// Warriors' Voice: "Perfect. Save those settings.").
//
// The shape, like a normal show open: the show's own music at full for a few seconds, a short fade, then the
// voice reads the intro with the music still there underneath (about 13 dB below her: audible, never covering
// her), then the music comes back up briefly and fades out. The outro is the show's own fixed outro audio.
//
// The numbers (levels in dB on the show's long music bed, and the voice's loudness) were measured from the
// approved mix, so every episode sounds like the one Andrew passed. The line about the guest and the topic is
// written from the episode's transcript, in the show's pattern, and read by the show's voice.
import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import Anthropic from "@anthropic-ai/sdk";

export interface VoicedBookends {
  /** ElevenLabs voice and settings. */
  voiceId: string;
  model?: string;
  settings?: { stability?: number; similarity_boost?: number; style?: number; speed?: number; use_speaker_boost?: boolean };
  /** Show name as spoken, and the host: the short name and the full name. */
  show: string;
  host: string;
  hostFull: string;
  /** Spelled for the voice (e.g. Riccoh → Reeko); the written line keeps the real spelling. */
  say?: Record<string, string>;
  /** Which ends are voiced (18 Dec 2026); a missing flag means yes. An end that isn't is whatever the edit put there. */
  intro?: boolean;
  outro?: boolean;
  /** This episode's guest, as the card shows it. "" for a solo episode (7 Dec 2026): the solo line, with no guest. */
  guestName: string;
  /** No guest was known: check the episode has none before writing the solo line, and stop if it has one. */
  soloCheck?: boolean;
  /** No guest known on a photo-optional show (18 Dec 2026): name the guest from the conversation, if there is one. */
  findGuest?: boolean;
  /** A published episode only: the second it starts at, when our intro takes the place of its old opening theme. */
  skipSec?: number;
  /** Sent back with the result, so the server knows it is from the lane that holds the job. */
  claim?: string;
  /** Use these words for the intro instead of writing one. */
  introText?: string;
  /** The podcaster's own pattern for the intro (DEFAULT_INTRO when not set), and this episode's title for {title}. */
  introTemplate?: string;
  title?: string;
  /** The show's music, long enough to sit under any intro (looped on the beat ahead of time), signed. */
  bedUrl: string;
  /** The show's fixed outro audio (music and voice already mixed), signed. */
  outroAudioUrl?: string;
  /** The show's card background and logo, signed: the picture a video episode's intro and outro play over. */
  cardBgUrl?: string;
  logoUrl?: string;
  /** Loudness the voice is brought to (LUFS), and the music's level in each part (dB on the bed). */
  voiceLufs: number;
  leadDb: number;
  underDb: number;
  swellDb: number;
  /** Seconds: music alone at full, the fade down, and the music after the last word. */
  leadSec: number;
  fadeSec: number;
  tailSec: number;
  /** A show whose music is cut to fit the words (Bounce Back, 18 Dec 2026: the hand-made #57–62 teasers). The bed is
   *  the show's own intro music, not looped: a stretch between vs and ve carries the voice, and two bars after vs it is
   *  cut (or opened) on the beat so the voice ends just before the music's own swell at ve. bedDb: the music's RMS under
   *  the voice; targetLufs: the finished intro's loudness. When set, the lead/under/swell levels above are not used. */
  fit?: { vs: number; ve: number; mend: number; tail: number; beatSec: number; bedDb: number; targetLufs: number };
}

export interface TranscriptLine { speaker: string; text: string; startSec: number; endSec: number }

function sh(bin: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    const p = spawn(bin, args, { stdio: ["ignore", "pipe", "pipe"] });
    let out = "", err = "";
    p.stdout.on("data", (d) => (out += d));
    p.stderr.on("data", (d) => (err += d));
    p.on("error", reject);
    p.on("close", (code) => (code === 0 ? resolve(out + err) : reject(new Error(`${bin} exited ${code}: ${err.slice(-800)}`))));
  });
}

export async function durationOf(file: string): Promise<number> {
  const out = await sh("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file]);
  return Number(out.trim()) || 0;
}

async function lufsOf(file: string): Promise<number> {
  const out = await sh("ffmpeg", ["-hide_banner", "-i", file, "-af", "ebur128", "-f", "null", "-"]);
  const all = Array.from(out.matchAll(/I:\s+(-?[\d.]+) LUFS/g));
  const v = Number(all[all.length - 1]?.[1]);
  if (!Number.isFinite(v)) throw new Error("couldn't measure the voice");
  return v;
}

/**
 * The intro's words in the podcaster's own pattern (Podcast → Settings → Intro & outro, 7 Dec 2026). Fill-ins:
 * {show}, {first name}, {full name}, {title} (the episode's title), {guest} (who the guest is, written from the episode)
 * and {topic} (what they talk about, written from the episode). With no pattern of their own, the show's approved one.
 */
export const DEFAULT_INTRO = "Welcome to {show}. Today, {first name} sits down with {guest}, to talk about {topic}. So here's your host, {full name}.";
/** The same line for a solo episode (copy of shared/introLine.ts DEFAULT_SOLO_INTRO). */
export const DEFAULT_SOLO_INTRO = "Welcome to {show}. Today, {first name} shares {topic}. So here's your host, {full name}.";

/** The pattern with every fill-in but {guest} and {topic} filled. */
export function fillIntro(template: string, v: { show: string; host: string; hostFull: string; title?: string }, guest?: string, topic?: string, story?: string): string {
  const val: Record<string, string | undefined> = { show: v.show, "first name": v.host, "full name": v.hostFull, title: v.title, guest, topic, story };
  return template.replace(/\{(show|first name|full name|title|guest|topic|story)\}/gi, (m, k: string) => val[k.toLowerCase()] ?? m).replace(/\s+/g, " ").trim();
}

/** The intro's words: the show's pattern, with the guest and the topic written from the episode itself. */
export async function writeIntroLine(v: VoicedBookends, lines: TranscriptLine[]): Promise<string> {
  if (v.introText?.trim()) return v.introText.trim();
  const solo = !v.guestName?.trim();
  // A solo episode has no guest to name: the show's own words only when they don't name one.
  const own = v.introTemplate?.trim();
  const template = solo ? (own && !/\{guest\}/i.test(own) ? own : DEFAULT_SOLO_INTRO) : own || DEFAULT_INTRO;
  const wants = (k: string) => template.toLowerCase().includes(`{${k}}`);
  if (!wants("guest") && !wants("topic") && !wants("story") && !v.soloCheck) return fillIntro(template, v);
  if (wants("story")) return writeStory(v, template, solo, lines);
  const key = (process.env.ANTHROPIC_API_KEY || "").trim();
  if (!key) throw new Error("ANTHROPIC_API_KEY is not set.");
  // The first twenty minutes say who the guest is and what they came to talk about.
  const text = lines.filter((l) => l.startSec < 20 * 60).map((l) => `${l.speaker}: ${l.text}`).join("\n").slice(0, 40_000);
  if (text.length < 200) throw new Error("not enough transcript to write the intro");
  const client = new Anthropic({ apiKey: key, timeout: 90_000, maxRetries: 1 });
  const shape = fillIntro(template, v, "<guest>", "<topic>");
  const res = await client.messages.create({
    model: process.env.INTRO_MODEL || "claude-opus-5",
    max_tokens: 600,
    tool_choice: { type: "tool", name: "intro" },
    tools: [{
      name: "intro",
      description: "The two pieces that go into the show's spoken intro.",
      input_schema: solo ? {
        type: "object",
        properties: {
          has_guest: { type: "boolean", description: `True if anyone besides ${v.hostFull} is interviewed or takes part as a guest of the show. Clips the host plays, or callers' names he mentions, don't count.` },
          topic: { type: "string", description: `What ${v.host} shares, as said aloud after "${v.host} shares": one line, at most about 25 words, concrete (the tips, the story, the mission), plain words, no hype. For example "simple ways for military families to handle holiday season stress". Only what the episode itself says: no \"best-selling\", \"award-winning\", \"#1\" or any other claim unless someone in the episode says it.` },
        },
        required: ["has_guest", "topic"],
      } : {
        type: "object",
        properties: {
          guest: { type: "string", description: `Who the guest is, as said aloud in the line: their rank or role as the episode states it, then their name exactly as "${v.guestName}". For example "retired Green Beret Lieutenant Colonel Scott Mann". Only what the episode itself says; no guesses, and no \"best-selling\", \"award-winning\" or \"#1\" unless someone in the episode says it.` },
          topic: { type: "string", description: `What they talk about, as said aloud in the line: one line, at most about 30 words, concrete (the story, the book, the mission), plain words, no hype. Only what the episode itself says: no \"best-selling\", \"award-winning\", \"#1\" or any other claim unless someone in the episode says it.` },
        },
        required: ["guest", "topic"],
      },
    }],
    messages: [{
      role: "user",
      content: solo
        ? `This is the start of an episode of the podcast "${v.show}", hosted by ${v.hostFull}, with no guest named for it.\n\nThe show's intro is read aloud like this: "${shape}"\n\nSay whether the episode has a guest, and fill in <topic> from the transcript.\n\nTranscript:\n${text}`
        : `This is the start of an episode of the podcast "${v.show}", hosted by ${v.hostFull}. The guest is ${v.guestName}.\n\nThe show's intro is read aloud like this: "${shape}"\n\nFill in <guest> and <topic> from the transcript.\n\nTranscript:\n${text}`,
    }],
  });
  const t = res.content.find((c) => c.type === "tool_use");
  const out = (t && t.type === "tool_use" ? t.input : {}) as { guest?: string; topic?: string; has_guest?: boolean };
  if (solo && v.soloCheck && out.has_guest !== false) throw new Error("this episode has a guest: add the guest's name and photo, then make the edit again");
  const guest = String(out.guest ?? "").trim().replace(/[.,]+$/, "") || v.guestName;
  const topic = String(out.topic ?? "").trim().replace(/[.]+$/, "");
  if (wants("topic") && !topic) throw new Error("the intro came back without a topic");
  return fillIntro(template, v, guest, topic);
}

/** Stock lines a weekly intro must never lean on (Andrew, 18 Dec 2026: "custom to the episode"). */
const STOCK = /\b(won'?t want to miss|don'?t miss (it|this)|stay tuned|you'?re in for a treat|buckle up|without further ado|let'?s dive in|grab your coffee)\b/i;

/**
 * {story}: the whole middle of the intro, written fresh from this episode (18 Dec 2026, Bounce Back): who the guest is and
 * why they matter, then one or two things they actually say or share, told plainly. Nothing the episode doesn't say,
 * no stock lines, and the show and host names left to the words around it.
 */
async function writeStory(v: VoicedBookends, template: string, solo: boolean, lines: TranscriptLine[]): Promise<string> {
  const key = (process.env.ANTHROPIC_API_KEY || "").trim();
  if (!key) throw new Error("ANTHROPIC_API_KEY is not set.");
  // The whole conversation: the hook is often past the first twenty minutes.
  const text = lines.map((l) => `${l.speaker}: ${l.text}`).join("\n").slice(0, 90_000);
  if (text.length < 200) throw new Error("not enough transcript to write the intro");
  const [before, after] = fillIntro(template, v, "<guest>", "<topic>", "\u0000").split("\u0000").map((x) => x.trim());
  // No guest known on a photo-optional show: the conversation says whether there is one, and who.
  const find = solo && !!v.findGuest;
  const who = find ? `${v.hostFull}. A guest may join; their name isn't given here, so take it from the conversation` : solo ? `${v.hostFull}, on their own (no guest)` : `${v.hostFull}, with the guest ${v.guestName}`;
  const client = new Anthropic({ apiKey: key, timeout: 120_000, maxRetries: 1 });
  const ask = async (note: string) => {
    const res = await client.messages.create({
      model: process.env.INTRO_MODEL || "claude-opus-5",
      max_tokens: 1200,
      tool_choice: { type: "tool", name: "intro" },
      tools: [{
        name: "intro",
        description: "The middle of this episode's spoken intro.",
        input_schema: {
          type: "object",
          properties: {
            ...(solo ? { has_guest: { type: "boolean", description: `True if anyone besides ${v.hostFull} is interviewed or takes part as a guest. Clips the host plays, or callers the host mentions, don't count.` } } : {}),
            story: {
              type: "string",
              description: [
                `Read aloud between "${before}" and "${after}". Two or three sentences, 35 to 55 words in all.`,
                find ? `If there is a guest, say who they are (their full name and role exactly as the episode gives them) and why they matter to this show's listeners; if there isn't, say what ${v.host} shares and why it matters,`
                  : solo ? `Say what ${v.host} shares in this episode and why it matters to the listener,` : `Say who ${v.guestName} is, as the episode states it, and why they matter to this show's listeners,`,
                `then one or two specific things ${solo && !find ? v.host : "they"} actually say or share in this episode: a moment, a story, a number, a sharp line of theirs, told in plain words. A real hook for this episode, not a summary of the topic.`,
                find ? `Call the host "${v.host}". If you can't tell the guest's name for sure, describe them by their role instead of guessing a name.` : solo ? "" : `Name the guest exactly as "${v.guestName}". Call the host "${v.host}".`,
                `Written fresh for this episode: no stock lines ("this is one you won't want to miss", "stay tuned", "don't miss it" and the like). If it ends on a closer, the closer is about this episode only.`,
                `Only what the episode itself says: no "best-selling", "award-winning", "#1" or any other claim unless someone in the episode says it. No guesses about titles, ranks or dates.`,
                `Don't repeat the show's name or the host's full name: the words around it say them. Eighth-grade words, the way a radio host talks.`,
              ].filter(Boolean).join(" "),
            },
          },
          required: solo ? ["has_guest", "story"] : ["story"],
        },
      }],
      messages: [{ role: "user", content: `This is an episode of the podcast "${v.show}": ${who}.${v.title ? ` Its title is "${v.title}".` : ""}${note}\n\nWrite the middle of its spoken intro.\n\nTranscript:\n${text}` }],
    });
    const t = res.content.find((c) => c.type === "tool_use");
    return (t && t.type === "tool_use" ? t.input : {}) as { story?: string; has_guest?: boolean };
  };
  let out = await ask("");
  if (solo && !find && v.soloCheck && out.has_guest !== false) throw new Error("this episode has a guest: add the guest's name and photo, then make the edit again");
  let story = String(out.story ?? "").replace(/\s+/g, " ").trim();
  // Once more if it leaned on a stock line or ran long; a second miss fails the edit rather than read a stock intro.
  const off = (s: string) => !s || STOCK.test(s) || s.split(" ").length > 70;
  if (off(story)) {
    out = await ask(` An earlier try ${!story ? "came back empty" : STOCK.test(story) ? "used a stock line" : "ran too long"}: write it again within the rules.`);
    story = String(out.story ?? "").replace(/\s+/g, " ").trim();
    if (off(story)) throw new Error("the intro's words came back as a stock line or too long");
  }
  return fillIntro(template, v, undefined, undefined, story);
}

/** The words as the voice should say them (names spelled for pronunciation). */
export function spoken(v: VoicedBookends, line: string): string {
  let s = line;
  for (const [from, to] of Object.entries(v.say ?? {})) s = s.split(from).join(to);
  return s;
}

/** Why a finished voiced episode can't be right, from the lengths of its parts in seconds; null when it adds up. */
export function voicedLengthWrong(p: { introSec: number; episodeSec: number; outroSec: number; skipSec: number; finishedSec: number }): string | null {
  const s = (n: number) => `${Math.round(n)}s`;
  if (p.introSec < 5) return `the intro came out ${s(p.introSec)} long`;
  const kept = p.episodeSec - p.skipSec;
  if (kept < 30) return `the episode is ${s(p.episodeSec)}, too short to start at ${s(p.skipSec)}`;
  const want = p.introSec + kept + p.outroSec;
  return Math.abs(p.finishedSec - want) > 5 ? `the finished file is ${s(p.finishedSec)}, and its parts add up to ${s(want)}` : null;
}

/**
 * The words in the show's voice. Through the site (viaServer) when given: the worker's own ElevenLabs key is scoped to
 * speech-to-text and music and can't do text-to-speech (27 Nov 2026), the site's key can. Else straight to ElevenLabs.
 */
export async function speak(v: VoicedBookends, words: string, out: string, viaServer?: (body: object) => Promise<Buffer>): Promise<void> {
  const body = { voiceId: v.voiceId, text: words, model_id: v.model || "eleven_multilingual_v2", voice_settings: { stability: 0.5, similarity_boost: 0.8, style: 0.2, ...(v.settings ?? {}) } };
  if (viaServer) { await fs.writeFile(out, await viaServer(body)); return; }
  const key = (process.env.ELEVENLABS_API_KEY || "").trim();
  if (!key) throw new Error("ELEVENLABS_API_KEY is not set.");
  const r = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(v.voiceId)}?output_format=mp3_44100_128`, {
    method: "POST",
    headers: { "xi-api-key": key, "content-type": "application/json" },
    body: JSON.stringify({ text: body.text, model_id: body.model_id, voice_settings: body.voice_settings }),
  });
  if (!r.ok) throw new Error(`the voice didn't come back (${r.status})`);
  await fs.writeFile(out, Buffer.from(await r.arrayBuffer()));
}

/**
 * The intro's sound: music at full, the fade, the voice over the music underneath, the swell and the fade out.
 * Returns the finished length in seconds.
 */
export async function mixIntro(v: VoicedBookends, voiceFile: string, out: string, dir: string): Promise<number> {
  if (v.fit) return mixFitted(v, v.fit, voiceFile, out, dir);
  const vDur = await durationOf(voiceFile);
  const start = v.leadSec + v.fadeSec;
  const ve = start + vDur;
  const end = ve + v.tailSec;
  // The voice at the approved loudness: measured, then one fixed gain (no riding).
  const norm = path.join(dir, "intro-voice-48k.wav");
  await sh("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-i", voiceFile, "-ac", "2", "-ar", "48000", norm]);
  const gain = v.voiceLufs - (await lufsOf(norm));
  const db = (x: number) => Math.pow(10, x / 20);
  const L = db(v.leadDb), U = db(v.underDb), S = db(v.swellDb);
  const lin = (t0: number, t1: number, a: number, b: number) => `${a}+(${b}-${a})*(t-${t0.toFixed(3)})/${(t1 - t0).toFixed(3)}`;
  const swellAt = ve + 0.75, fadeAt = end - 1.6;
  const env = [
    `if(lt(t,${v.leadSec.toFixed(3)}),${L}`,
    `if(lt(t,${start.toFixed(3)}),${lin(v.leadSec, start, L, U)}`,
    `if(lt(t,${(ve - 0.05).toFixed(3)}),${U}`,
    `if(lt(t,${swellAt.toFixed(3)}),${lin(ve - 0.05, swellAt, U, S)}`,
    `if(lt(t,${fadeAt.toFixed(3)}),${S}`,
    `max(0,${lin(fadeAt, end, S, 0)})`,
  ];
  const expr = env.join(",") + ")".repeat(env.length - 1);
  const ms = Math.round(start * 1000);
  await sh("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y",
    "-i", v.bedUrl, "-i", norm,
    "-filter_complex",
    `[0:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,atrim=0:${end.toFixed(3)},asetpts=PTS-STARTPTS,volume='${expr}':eval=frame[m];` +
    `[1:a]aformat=sample_fmts=fltp:channel_layouts=stereo,volume=${gain.toFixed(2)}dB,adelay=${ms}|${ms}[v];` +
    `[m][v]amix=inputs=2:duration=first:normalize=0,alimiter=limit=0.89:level=false[a]`,
    "-map", "[a]", "-t", end.toFixed(3), "-ar", "48000", out]);
  return end;
}

/** The music cut to the words on the beat, the voice ending just before the music's own swell (see VoicedBookends.fit). */
async function mixFitted(v: VoicedBookends, f: NonNullable<VoicedBookends["fit"]>, voiceFile: string, out: string, dir: string): Promise<number> {
  const L = await durationOf(voiceFile);
  const b = f.beatSec, bar = 4 * b, region = f.ve - f.vs, need = L + 0.5;
  let cutAt = f.vs + 2 * bar, aEnd: number, bStart: number, shift: number;
  if (need <= region) {
    const d = Math.round((region - need) / b) * b;
    aEnd = cutAt; bStart = cutAt + d; shift = -d;
  } else {
    const e = Math.ceil((need - region) / b) * b;
    while (cutAt - e < f.vs + 0.5) cutAt += bar;
    aEnd = cutAt; bStart = cutAt - e; shift = e;
  }
  const swell = f.ve + shift;
  const end = Math.min(swell + f.tail, f.mend + shift);
  const start = Math.max(0.8, swell - L - 0.3);
  const flat = path.join(dir, "intro-bed-fitted.wav");
  await sh("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-i", v.bedUrl, "-filter_complex",
    `[0:a]asplit[x][y];[x]atrim=0:${aEnd.toFixed(4)},asetpts=N/SR/TB[a];[y]atrim=${bStart.toFixed(4)},asetpts=N/SR/TB[bb];` +
    `[a][bb]acrossfade=d=0.12:c1=tri:c2=tri,atrim=0:${end.toFixed(4)},asetpts=N/SR/TB,dynaudnorm=f=200:g=15:p=0.9:m=40[o]`,
    "-map", "[o]", flat]);
  const stats = await sh("ffmpeg", ["-hide_banner", "-i", flat, "-af", "astats=metadata=1:reset=0", "-f", "null", "-"]);
  const rms = Number(Array.from(stats.matchAll(/RMS level dB: (-?[\d.]+)/g)).pop()?.[1]);
  if (!Number.isFinite(rms)) throw new Error("couldn't measure the music");
  const ms = Math.round(start * 1000);
  // The music stays at bedDb; the voice (whose level varies from read to read) takes the gain that brings the whole
  // intro to the approved loudness. Measured once with the voice as it came, then mixed again with that gain on it.
  const mixWith = async (voiceDb: number, to: string) => sh("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-i", flat, "-i", voiceFile, "-filter_complex",
    `[0:a]volume=${(f.bedDb - rms).toFixed(2)}dB,afade=t=in:d=0.4,afade=t=out:st=${(end - 2).toFixed(3)}:d=2.0[bed];` +
    `[1:a]volume=${voiceDb.toFixed(2)}dB,adelay=${ms}|${ms},apad[vv];[bed][vv]amix=inputs=2:normalize=0:duration=first,alimiter=limit=0.95:level=false[o]`,
    "-map", "[o]", "-ar", "48000", "-ac", "2", to]);
  const first = path.join(dir, "intro-fitted-raw.wav");
  await mixWith(0, first);
  let voiceDb = f.targetLufs - (await lufsOf(first));
  await mixWith(voiceDb, out);
  // The music adds a little of its own, so once more if it landed off by more than 0.15.
  const off = f.targetLufs - (await lufsOf(out));
  if (Math.abs(off) > 0.15) { voiceDb += off; await mixWith(voiceDb, out); }
  return durationOf(out);
}

/** The card as video, with this sound under it, faded in from black (intro) or out to black (outro). */
export async function cardVideo(png: string, audio: string, out: string, fade: "in" | "out"): Promise<void> {
  const d = await durationOf(audio);
  const vf = fade === "in" ? "fade=t=in:st=0:d=0.5" : `fade=t=out:st=${Math.max(0, d - 1).toFixed(3)}:d=1.0`;
  await sh("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-loop", "1", "-framerate", "30", "-i", png, "-i", audio,
    "-t", d.toFixed(3), "-vf", `scale=1280:720,format=yuv420p,${vf}`,
    "-c:v", "libx264", "-preset", "veryfast", "-tune", "stillimage", "-pix_fmt", "yuv420p", "-r", "30",
    "-c:a", "aac", "-b:a", "160k", "-ar", "48000", "-ac", "2", "-shortest", out]);
}
