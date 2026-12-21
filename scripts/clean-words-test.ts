// A short video is cleaned first, then captioned: its captions must use the clean file's word times (agent/clipper.ts).
//   npx tsx scripts/clean-words-test.ts     Nothing leaves this computer: Scribe is answered here.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
process.env.ELEVENLABS_API_KEY = "test";
let reads = 0;
globalThis.fetch = (async (url: unknown) => {
  if (!String(url).startsWith("https://api.elevenlabs.io/v1/speech-to-text")) throw new Error(`unexpected call: ${String(url)}`);
  reads++;
  return new Response(JSON.stringify({ words: [{ text: "Hello", start: reads === 1 ? 3 : 1, end: reads === 1 ? 3.4 : 1.4, type: "word", speaker_id: "a" }] }));
}) as typeof fetch;
const { momentWords, useClean, wordsFor } = await import("../agent/clipper.js");
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cleanwords-"));
const file = (n: string, sec: number) => { const f = path.join(dir, n); const r = spawnSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", `sine=d=${sec}`, f]); if (r.status !== 0) throw new Error(String(r.stderr)); return f; };
const source = file("source.m4a", 6), clean = file("clean.m4a", 4);
const before = await wordsFor(source, dir);
await useClean(source, clean);
const after = await momentWords(source, { title: "", caption: "", reason: "", startSec: 0, endSec: 4 }, [], dir);
fs.rmSync(dir, { recursive: true, force: true });
const good = before[0]?.start === 3 && after.length === 1 && after[0].start === 1 && reads === 2;
console.log(good ? "ok: captions use the clean file's word times" : `FAIL ${JSON.stringify({ before, after, reads })}`);
process.exit(good ? 0 : 1);
