// The voiced intro's sound, mixed in the browser the way the worker mixes it (agent/voicedIntro.ts mixIntro): the music at full,
// the fade, the voice over the music underneath, the swell, the fade out. Used by Settings → Intro & outro (the sample) and by the
// editor's Play on the Intro tile (22 Dec 2026), so both sound like what the saved episode gets.

export type Levels = { voiceLufs: number; leadDb: number; underDb: number; swellDb: number; leadSec: number; fadeSec: number; tailSec: number };

export async function mixIntro(bedUrl: string, voice: ArrayBuffer, l: Levels): Promise<Blob> {
  const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new AC();
  const bedRaw = await (await fetch(bedUrl)).arrayBuffer();
  const [bed, v] = await Promise.all([ctx.decodeAudioData(bedRaw), ctx.decodeAudioData(voice)]);
  void ctx.close();
  const rate = 48000, start = l.leadSec + l.fadeSec, ve = start + v.duration, end = ve + l.tailSec;
  const off = new OfflineAudioContext(2, Math.ceil(end * rate), rate);
  // The voice brought to the approved loudness: its speech level (frames above silence) measured, then one fixed gain.
  const ch = v.getChannelData(0), win = Math.round(v.sampleRate * 0.4);
  let sum = 0, n = 0;
  for (let i = 0; i + win <= ch.length; i += win) {
    let s = 0;
    for (let j = i; j < i + win; j++) s += ch[j] * ch[j];
    const ms = s / win;
    if (ms > 1e-5) { sum += ms; n++; }
  }
  const speechDb = 10 * Math.log10((n ? sum / n : 1e-4) || 1e-4);
  const db = (x: number) => Math.pow(10, x / 20);
  const m = off.createBufferSource(); m.buffer = bed;
  const mg = off.createGain();
  const g = mg.gain, swellAt = ve + 0.75, fadeAt = end - 1.6;
  g.setValueAtTime(db(l.leadDb), 0);
  g.setValueAtTime(db(l.leadDb), l.leadSec);
  g.linearRampToValueAtTime(db(l.underDb), start);
  g.setValueAtTime(db(l.underDb), ve - 0.05);
  g.linearRampToValueAtTime(db(l.swellDb), swellAt);
  g.setValueAtTime(db(l.swellDb), fadeAt);
  g.linearRampToValueAtTime(0, end);
  m.connect(mg).connect(off.destination);
  const vs = off.createBufferSource(); vs.buffer = v;
  const vg = off.createGain(); vg.gain.value = db(l.voiceLufs - speechDb);
  vs.connect(vg).connect(off.destination);
  m.start(0); vs.start(start);
  return toWav(await off.startRendering());
}

export function toWav(b: AudioBuffer): Blob {
  const n = b.length, chs = b.numberOfChannels, out = new DataView(new ArrayBuffer(44 + n * chs * 2));
  const w = (o: number, s: string) => { for (let i = 0; i < s.length; i++) out.setUint8(o + i, s.charCodeAt(i)); };
  w(0, "RIFF"); out.setUint32(4, 36 + n * chs * 2, true); w(8, "WAVE"); w(12, "fmt "); out.setUint32(16, 16, true); out.setUint16(20, 1, true);
  out.setUint16(22, chs, true); out.setUint32(24, b.sampleRate, true); out.setUint32(28, b.sampleRate * chs * 2, true); out.setUint16(32, chs * 2, true); out.setUint16(34, 16, true);
  w(36, "data"); out.setUint32(40, n * chs * 2, true);
  const data = Array.from({ length: chs }, (_, c) => b.getChannelData(c));
  let o = 44;
  for (let i = 0; i < n; i++) for (let c = 0; c < chs; c++) { const s = Math.max(-0.89, Math.min(0.89, data[c][i])); out.setInt16(o, s * 0x7fff, true); o += 2; }
  return new Blob([out], { type: "audio/wav" });
}
