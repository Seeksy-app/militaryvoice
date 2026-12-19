// Podcast → Settings → Intro & outro (7 Dec 2026, Andrew picked version C; layout notes from UI/UX).
// The card and one player stay in view beside the settings. A change to the voice, the words or the music asks
// for a sample, which plays on that line; Save turns gold once it has played. The levels are the approved mix,
// fixed, never shown: the sample is mixed here with the same shape the worker uses (agent/voicedIntro.ts mixIntro).
import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "wouter";
import { Loader2, Pause, Play } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, API_BASE } from "@/lib/queryClient";
import { durationOf, uploadToStorage } from "@/lib/upload";
import { DEFAULT_INTRO, INTRO_FILLS, fillIntro, introProblem } from "@shared/introLine";

type Levels = { voiceLufs: number; leadDb: number; underDb: number; swellDb: number; leadSec: number; fadeSec: number; tailSec: number };
type Asset = { key: string; name?: string; url: string };
type Voiced =
  | { production: false }
  | { production: true; setUp: false }
  | {
      production: true; setUp: true; on: boolean; voiceId: string; words: string; show: string; host: string; hostFull: string;
      music: Asset & { name: string }; outro: (Asset & { name: string }) | null; logo: Asset | null; background: Asset; cardUrl: string;
      sample: { guestName: string; guest: string; topic: string; title: string }; levels: Levels;
      voices: { id: string; name: string; note: string; sample: string }[];
    };
type Ready = Extract<Voiced, { setUp: true }>;
type Draft = { on: boolean; voiceId: string; words: string; music: Asset & { name: string }; outro: (Asset & { name: string }) | null; logoKey: string; bgKey: string };

const QK = ["/api/host/voiced"];
const MIN_MUSIC_SEC = 30;
const draftOf = (d: Ready): Draft => ({ on: d.on, voiceId: d.voiceId, words: d.words, music: d.music, outro: d.outro, logoKey: d.logo?.key ?? "", bgKey: d.background.key });

/** The intro's sound, as the worker makes it: music at full, the fade, the voice over the music under it, the swell, the fade out. */
async function mixIntro(bedUrl: string, voice: ArrayBuffer, l: Levels): Promise<Blob> {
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

function toWav(b: AudioBuffer): Blob {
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

/** One audio element for the whole tab: whichever play button was pressed last plays. */
function usePlayer() {
  const el = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState("");
  const [pct, setPct] = useState(0);
  const onPlayed = useRef<(id: string) => void>(() => {});
  useEffect(() => {
    const a = new Audio();
    el.current = a;
    a.ontimeupdate = () => setPct(a.duration ? (100 * a.currentTime) / a.duration : 0);
    a.onended = () => { setPlaying(""); setPct(0); };
    a.onpause = () => setPlaying("");
    return () => { a.pause(); a.src = ""; };
  }, []);
  const toggle = (id: string, src: string) => {
    const a = el.current;
    if (!a || !src) return;
    if (playing === id) { a.pause(); return; }
    a.src = src;
    void a.play().then(() => { setPlaying(id); onPlayed.current(id); }).catch(() => setPlaying(""));
  };
  const stop = () => el.current?.pause();
  return { playing, pct, toggle, stop, onPlayed };
}

function PlayButton({ on, busy, onClick, label, testid }: { on: boolean; busy?: boolean; onClick: () => void; label: string; testid?: string }) {
  return (
    <button type="button" onClick={onClick} aria-label={label} title={label} disabled={busy} className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#053877] text-white hover:bg-[#042b5c] disabled:opacity-60 dark:bg-[#8fb5e8] dark:text-[#06213f]" data-testid={testid}>
      {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : on ? <Pause className="h-3.5 w-3.5" /> : <Play className="ml-0.5 h-3.5 w-3.5" />}
    </button>
  );
}

const ctl = "h-9 rounded-md border border-input bg-background px-2.5 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#053877]/40";

export function IntroOutroPanel() {
  const q = useQuery<Voiced>({ queryKey: QK, queryFn: async () => (await apiRequest("GET", "/api/host/voiced")).json() });
  // Which way to Production (PM for Andrew, 19 Dec: one rule). Free hosts buy Pro with Production on Pricing; anyone with a
  // plan (Scale or Pro, paid or gifted) can't check out a second plan, so their way is Plan & billing.
  const plan = useQuery<{ plan?: { key: string } | null }>({ queryKey: ["/api/host/features"] });
  const d = q.data;
  if (q.isLoading) return <div className="flex h-40 items-center justify-center text-muted-foreground"><Loader2 className="h-5 w-5 animate-spin" /></div>;
  if (!d || !d.production) {
    return (
      <div className="rounded-2xl border border-border bg-card p-5 shadow-sm" data-testid="intro-outro-noprod">
        <p className="rounded-xl border border-dashed border-border px-3.5 py-3 text-sm text-muted-foreground">
          With the Production add-on, every episode gets a spoken intro and outro over your music, on a card with your guest.{" "}
          {/* Upgrade goes to the plans (Andrew via PM, 19 Dec): Production is an add-on to Pro, ticked on the Pro card. */}
          <Link href={plan.data?.plan ? "/host/dashboard/billing" : "/pricing#production"} className="whitespace-nowrap font-bold text-[#053877] underline-offset-2 hover:underline dark:text-[#8fb5e8]" data-testid="intro-outro-upgrade">{plan.data?.plan?.key === "pro" ? "Add Production" : "Upgrade"}</Link>
        </p>
      </div>
    );
  }
  if (!d.setUp) {
    return (
      <div className="rounded-2xl border border-border bg-card p-5 shadow-sm" data-testid="intro-outro-setup">
        <p className="rounded-xl border border-dashed border-border px-3.5 py-3 text-sm text-muted-foreground">
          We set up your intro and outro with you first: your music, the voice and the words. Then you can see and change them&nbsp;here.{" "}
          <button type="button" onClick={() => window.dispatchEvent(new CustomEvent("mv:ask-alex", { detail: { question: "Can you set up my intro and outro?" } }))} className="whitespace-nowrap font-semibold text-[#053877] underline-offset-2 hover:underline dark:text-[#8fb5e8]">Ask us to set it up</button>
        </p>
      </div>
    );
  }
  return <Editor key={JSON.stringify([d.voiceId, d.words, d.music.key, d.outro?.key, d.logo?.key, d.background.key, d.on])} d={d} />;
}

function Editor({ d }: { d: Ready }) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const saved = useMemo(() => draftOf(d), [d]);
  const [draft, setDraft] = useState<Draft>(saved);
  const [side, setSide] = useState<"intro" | "outro">("intro");
  const [cardUrl, setCardUrl] = useState(d.cardUrl);
  const [cardBusy, setCardBusy] = useState(false);
  const [uploading, setUploading] = useState("");
  const [saving, setSaving] = useState(false);
  // Samples: the saved intro (made the first time it's played), and the new one once Make a sample is pressed.
  const [savedIntro, setSavedIntro] = useState("");
  const [newIntro, setNewIntro] = useState("");
  const [making, setMaking] = useState("");
  const [heard, setHeard] = useState(false);
  const words = useRef<HTMLTextAreaElement>(null);
  const player = usePlayer();
  player.onPlayed.current = (id) => { if (id === "new") setHeard(true); };

  // What changed, and whether it changes the sound of the intro (then it's heard before it's saved).
  const changed = (["voiceId", "words", "music"] as const).filter((k) => (k === "music" ? draft.music.key !== saved.music.key : draft[k].trim() !== String(saved[k]).trim()));
  const dirty = changed.length > 0 || draft.on !== saved.on || draft.outro?.key !== saved.outro?.key || draft.logoKey !== saved.logoKey || draft.bgKey !== saved.bgKey;
  const soundKey = JSON.stringify([draft.voiceId, draft.words.trim(), draft.music.key]);
  const lastSound = useRef(soundKey);
  useEffect(() => { if (lastSound.current !== soundKey) { lastSound.current = soundKey; setNewIntro(""); setHeard(false); } }, [soundKey]);
  const problem = introProblem(draft.words);
  const canSave = dirty && !problem && !uploading && !saving && (changed.length === 0 || (!!newIntro && heard));

  // A new logo or background: the card is made again to show it.
  useEffect(() => {
    if (draft.logoKey === saved.logoKey && draft.bgKey === saved.bgKey && d.cardUrl) { setCardUrl(d.cardUrl); return; }
    let gone = false;
    setCardBusy(true);
    fetch(`${API_BASE}/api/host/voiced/card`, { method: "POST", credentials: "include", headers: { "content-type": "application/json" }, body: JSON.stringify({ logoKey: draft.logoKey, cardBgKey: draft.bgKey }) })
      .then(async (r) => { if (!r.ok) throw new Error((await r.json().catch(() => ({}))).message || "The card couldn't be made."); return r.blob(); })
      .then((b) => { if (!gone) setCardUrl(URL.createObjectURL(b)); })
      .catch((e) => !gone && toast({ title: e.message, variant: "destructive" }))
      .finally(() => !gone && setCardBusy(false));
    return () => { gone = true; };
  }, [draft.logoKey, draft.bgKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const make = async (which: "saved" | "new") => {
    const s = which === "saved" ? saved : draft;
    setMaking(which);
    try {
      const r = await fetch(`${API_BASE}/api/host/voiced/voice`, { method: "POST", credentials: "include", headers: { "content-type": "application/json" }, body: JSON.stringify({ voiceId: s.voiceId, words: s.words }) });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).message || "The sample couldn't be made.");
      const url = URL.createObjectURL(await mixIntro(s.music.url, await r.arrayBuffer(), d.levels));
      if (which === "saved") setSavedIntro(url); else setNewIntro(url);
      player.toggle(which, url);
    } catch (e) {
      toast({ title: (e as Error).message, variant: "destructive" });
    } finally {
      setMaking("");
    }
  };
  const playPreview = () => {
    if (side === "outro") return player.toggle("outro", draft.outro?.url ?? "");
    if (savedIntro) return player.toggle("saved", savedIntro);
    void make("saved");
  };

  const pick = (accept: string, then: (f: File) => Promise<void>) => {
    const i = document.createElement("input");
    i.type = "file"; i.accept = accept;
    i.onchange = () => { const f = i.files?.[0]; if (f) void then(f); };
    i.click();
  };
  const up = async (what: string, f: File): Promise<Asset & { name: string }> => {
    setUploading(what);
    try {
      const key = await uploadToStorage(f, () => {});
      return { key, name: f.name.replace(/\.[^.]+$/, "").slice(0, 60), url: URL.createObjectURL(f) };
    } finally { setUploading(""); }
  };
  const audioUpload = (what: "music" | "outro") => pick("audio/*", async (f) => {
    if (what === "music") {
      const sec = await durationOf(f);
      if (sec && sec < MIN_MUSIC_SEC) { toast({ title: `Use music at least ${MIN_MUSIC_SEC} seconds long, so it lasts under the whole intro.`, variant: "destructive" }); return; }
    }
    try { const a = await up(what, f); setDraft((x) => (what === "music" ? { ...x, music: a } : { ...x, outro: a })); }
    catch (e) { toast({ title: (e as Error).message || "The upload didn't finish. Try again.", variant: "destructive" }); }
  });
  const imageUpload = (what: "logo" | "background") => pick("image/png,image/jpeg,image/webp", async (f) => {
    try { const a = await up(what, f); setDraft((x) => (what === "logo" ? { ...x, logoKey: a.key } : { ...x, bgKey: a.key })); }
    catch (e) { toast({ title: (e as Error).message || "The upload didn't finish. Try again.", variant: "destructive" }); }
  });

  const insert = (token: string) => {
    const t = words.current;
    const at = t ? t.selectionStart : draft.words.length, to = t ? t.selectionEnd : at;
    const before = draft.words.slice(0, at), after = draft.words.slice(to);
    const pad = before && !/\s$/.test(before) ? " " : "";
    const next = `${before}${pad}${token}${after}`;
    setDraft((x) => ({ ...x, words: next }));
    requestAnimationFrame(() => { if (t) { const p = (before + pad + token).length; t.focus(); t.setSelectionRange(p, p); } });
  };

  const save = async () => {
    if (!canSave) return;
    setSaving(true);
    try {
      await apiRequest("PUT", "/api/host/voiced", {
        on: draft.on, voiceId: draft.voiceId, words: draft.words,
        bedKey: draft.music.key, bedName: draft.music.name,
        ...(draft.outro ? { outroAudioKey: draft.outro.key, outroName: draft.outro.name } : {}),
        logoKey: draft.logoKey || undefined, cardBgKey: draft.bgKey,
      });
      player.stop();
      toast({ title: "Saved. Your next episodes get it." });
      await qc.invalidateQueries({ queryKey: QK });
    } catch (e) {
      toast({ title: (e as Error).message.replace(/^\d+:\s*/, "") || "That didn't save. Try again.", variant: "destructive" });
    } finally { setSaving(false); }
  };
  const undo = () => { player.stop(); setDraft(saved); setNewIntro(""); setHeard(false); };

  const sample = d.sample;
  // {topic} and {story} are written fresh for each episode, so "Sounds like" shows what goes there, styled as a stand-in
  // rather than real words. {story} is marked before filling, whichever fill-ins this build knows.
  const soundsLike = fillIntro(draft.words.replace(/\{story\}/gi, "\u0001"), { show: d.show, host: d.host, hostFull: d.hostFull, title: sample.title }, sample.guest, "\u0000");
  const soundsParts = soundsLike.split(/(\u0000|\u0001)/);
  const voice = d.voices.find((v) => v.id === draft.voiceId);
  const what = changed.map((k) => (k === "voiceId" ? "voice" : k)).join(" and ");

  return (
    <div className="rounded-2xl border border-border bg-card p-5 shadow-sm" data-testid="intro-outro">
      <div className="grid gap-6 md:grid-cols-[320px_minmax(0,1fr)]">
        {/* The preview stays in view while they change things. */}
        <div className="md:sticky md:top-4 md:self-start">
          <div className="relative overflow-hidden rounded-lg border border-[#1f2937] bg-black" style={{ aspectRatio: "16 / 9" }}>
            {cardUrl ? <img src={cardUrl} alt="Your intro card" className="h-full w-full object-cover" data-testid="intro-outro-card" /> : <div className="flex h-full items-center justify-center px-4 text-center text-xs text-white/70">Your card shows here after your next episode.</div>}
            {cardBusy && <div className="absolute inset-0 flex items-center justify-center bg-black/50"><Loader2 className="h-5 w-5 animate-spin text-white" /></div>}
          </div>
          <div className="mt-2.5 flex items-center gap-2.5">
            <div className="inline-flex overflow-hidden rounded-md border border-input" role="tablist" aria-label="Hear">
              {(["intro", "outro"] as const).map((k) => (
                <button key={k} type="button" role="tab" aria-selected={side === k} disabled={k === "outro" && !draft.outro} onClick={() => { player.stop(); setSide(k); }} className={`px-3 py-1 text-sm ${side === k ? "bg-[#053877] font-semibold text-white dark:bg-[#8fb5e8] dark:text-[#06213f]" : "bg-background text-foreground hover:bg-muted"} disabled:opacity-40`} data-testid={`intro-outro-side-${k}`}>{k === "intro" ? "Intro" : "Outro"}</button>
              ))}
            </div>
            <PlayButton on={player.playing === (side === "outro" ? "outro" : "saved")} busy={making === "saved"} onClick={playPreview} label={side === "intro" ? "Play your intro" : "Play your outro"} testid="intro-outro-play" />
            <div className="h-1 flex-1 overflow-hidden rounded bg-muted"><div className="h-full bg-[#053877] dark:bg-[#8fb5e8]" style={{ width: `${player.playing === "saved" || player.playing === "outro" ? player.pct : 0}%` }} /></div>
          </div>
          <p className="mt-2 text-xs text-muted-foreground">{sample.guestName ? `The sample uses your last guest, ${sample.guestName}.` : "The sample uses a made-up guest until your next episode."}</p>
        </div>

        <div className="min-w-0">
          <div className="mb-2.5 flex items-center justify-between gap-3">
            <h2 className="text-base font-semibold">Intro &amp; outro</h2>
            <label className="flex items-center gap-2 text-sm font-medium">
              <Switch checked={draft.on} onCheckedChange={(on) => setDraft((x) => ({ ...x, on }))} aria-label="Intro and outro on new episodes" data-testid="intro-outro-on" />
              {draft.on ? "On" : "Off"}
            </label>
          </div>
          {!draft.on && <p className="mb-2 text-sm text-muted-foreground">Off: new episodes start and end without the spoken intro and&nbsp;outro.</p>}

          <dl className="grid grid-cols-[minmax(0,1fr)] border-t border-border text-sm sm:grid-cols-[110px_minmax(0,1fr)]">
            <dt className="pt-3 font-medium sm:py-3">Card</dt>
            <dd className="border-b border-border pb-3 pt-1.5 sm:py-3">
              <p className="mb-2 text-muted-foreground">Your photo and the guest's, on your background with your&nbsp;logo</p>
              <div className="flex flex-wrap items-center gap-2">
                {d.logo && draft.logoKey === saved.logoKey && <span className="h-10 w-10 shrink-0 rounded-md border border-[#1f2937] bg-black bg-contain bg-center bg-no-repeat" style={{ backgroundImage: `url(${d.logo.url})` }} />}
                <Button type="button" size="sm" variant="outline" onClick={() => imageUpload("logo")} disabled={!!uploading} data-testid="intro-outro-logo">{uploading === "logo" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}Logo</Button>
                <Button type="button" size="sm" variant="outline" onClick={() => imageUpload("background")} disabled={!!uploading} data-testid="intro-outro-background">{uploading === "background" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}Background</Button>
              </div>
            </dd>

            <dt className="pt-3 font-medium sm:py-3">Music</dt>
            <dd className="border-b border-border pb-3 pt-1.5 sm:py-3">
              <div className="flex items-center gap-2">
                <select className={`${ctl} max-w-full`} value="current" onChange={(e) => { if (e.target.value === "upload") audioUpload("music"); e.target.value = "current"; }} disabled={!!uploading} data-testid="intro-outro-music">
                  <option value="current">{draft.music.name}</option>
                  <option value="upload">Upload your own…</option>
                </select>
                {uploading === "music" && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
              </div>
            </dd>

            <dt className="pt-3 font-medium sm:py-3">Voice</dt>
            <dd className="border-b border-border pb-3 pt-1.5 sm:py-3">
              <div className="flex items-center gap-2">
                <select className={`${ctl} max-w-full`} value={draft.voiceId} onChange={(e) => setDraft((x) => ({ ...x, voiceId: e.target.value }))} data-testid="intro-outro-voice">
                  {d.voices.map((v) => <option key={v.id} value={v.id}>{v.name}, {v.note}</option>)}
                </select>
                {voice?.sample && <PlayButton on={player.playing === `voice-${voice.id}`} onClick={() => player.toggle(`voice-${voice.id}`, voice.sample)} label={`Hear ${voice.name}`} testid="intro-outro-voice-play" />}
              </div>
            </dd>

            <dt className="pt-3 font-medium sm:py-3">Words</dt>
            <dd className="border-b border-border pb-3 pt-1.5 sm:py-3">
              <textarea ref={words} value={draft.words} onChange={(e) => setDraft((x) => ({ ...x, words: e.target.value }))} rows={3} maxLength={400} className="w-full resize-y rounded-lg border border-input bg-background px-2.5 py-2 text-sm leading-relaxed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#053877]/40" aria-label="What the voice says" data-testid="intro-outro-words" />
              <p className="mt-1 text-xs text-muted-foreground">
                Add:{" "}
                {INTRO_FILLS.map((f, i) => (
                  <span key={f.token}>
                    <button type="button" onClick={() => insert(f.token)} className="whitespace-nowrap font-semibold text-[#053877] underline underline-offset-2 dark:text-[#8fb5e8]" data-testid={`intro-outro-add-${f.label.replace(/\s+/g, "-")}`}>{f.label}</button>
                    {i < INTRO_FILLS.length - 1 ? <span className="whitespace-nowrap">{" ·"}</span> : null}{" "}
                  </span>
                ))}
                {draft.words.trim() !== DEFAULT_INTRO && <> · <button type="button" onClick={() => setDraft((x) => ({ ...x, words: DEFAULT_INTRO }))} className="whitespace-nowrap underline underline-offset-2">start over</button></>}
              </p>
              {problem
                ? <p className="mt-1.5 text-xs font-medium text-[#b42318]">{problem}</p>
                : <p className="mt-1.5 text-xs text-muted-foreground" data-testid="intro-outro-sounds">Sounds like: "{soundsParts.map((part, i) =>
                    part === "\u0000" ? <i key={i} className="text-muted-foreground/80">the topic, written from each conversation</i>
                    : part === "\u0001" ? <i key={i} className="text-muted-foreground/80" data-testid="intro-outro-sounds-story">(two or three sentences about this episode's guest and what they share, written fresh each episode)</i>
                    : <span key={i}>{part}</span>)}"</p>}
            </dd>

            <dt className="pt-3 font-medium sm:py-3">Outro</dt>
            <dd className="border-b border-border pb-3 pt-1.5 sm:py-3">
              <div className="flex items-center gap-2">
                <select className={`${ctl} max-w-full`} value="current" onChange={(e) => { if (e.target.value === "upload") audioUpload("outro"); e.target.value = "current"; }} disabled={!!uploading} data-testid="intro-outro-outro">
                  <option value="current">{draft.outro?.name ?? "No outro yet"}</option>
                  <option value="upload">Upload your own…</option>
                </select>
                {uploading === "outro" && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
              </div>
            </dd>
          </dl>

          {/* A change to the sound is heard before it's saved, on this line (UI/UX: the preview may be far above on a phone). */}
          {changed.length > 0 && !problem && (
            <div className="mt-3 flex min-h-9 flex-wrap items-center gap-2 text-sm" data-testid="intro-outro-changed">
              {newIntro ? (
                <>
                  <span>Your new intro</span>
                  <PlayButton on={player.playing === "new"} onClick={() => player.toggle("new", newIntro)} label="Play your new intro" testid="intro-outro-new-play" />
                  <span className="text-xs text-muted-foreground">{heard ? "Sounds right? Save it." : "Play it, then Save."}</span>
                </>
              ) : (
                <>
                  <span className="flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full bg-[#F79009] text-xs font-extrabold text-white" aria-hidden>!</span>
                  <span className="min-w-0 flex-1">You changed the <b className="font-semibold">{what}</b>. Hear it before you&nbsp;save.</span>
                  <Button type="button" size="sm" onClick={() => void make("new")} disabled={!!making} className="ml-auto shrink-0" data-testid="intro-outro-make">{making === "new" ? <><Loader2 className="h-3.5 w-3.5 animate-spin" />Making…</> : "Make a sample"}</Button>
                </>
              )}
            </div>
          )}

          <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-border pt-3">
            <p className="mr-auto basis-full text-sm text-muted-foreground sm:basis-auto">Changes apply to new episodes&nbsp;only.</p>
            <Button type="button" size="sm" variant="outline" onClick={undo} disabled={!dirty || saving} className="ml-auto" data-testid="intro-outro-undo">Undo</Button>
            <Button type="button" size="sm" onClick={() => void save()} disabled={!canSave} className="border-[#F0A71F] bg-[#F0A71F] font-semibold text-[#1a1a1a] hover:bg-[#e09a14]" data-testid="intro-outro-save">{saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}Save</Button>
          </div>
        </div>
      </div>
    </div>
  );
}
