import { useEffect, useRef, useState, type ReactNode } from "react";
import { AlertTriangle, Check, Film, Image as ImageIcon, Loader2, Upload, X } from "lucide-react";
import { PART_KIND_LABEL, PART_LAYOUT_LABEL, type FileCheck, type PartKind, type PartLayout, type Session, type SessionPart } from "@shared/live";
import { getMediaCheck, isMock, mediaUploadUrl, startMediaCheck, useAddSubmission, usePatchPart } from "./api";
import { C, clockIn, FONT_COND, FONT_MONO, NIGHT } from "./ui";

/**
 * Run of show v2's shared pieces (Andrew, 29 Nov: "Build it as shown"): the palettes (the LIVE app's navy, and the host
 * team's light portal), real toggle, check and radio controls, plain words for a file's check, and the one
 * "Add image or video" dialog MV and the host team share.
 */

export type Pal = { scheme: "dark" | "light"; bg: string; card: string; head: string; line: string; ink: string; muted: string; link: string; warn: string; warnBg: string; ok: string; bad: string; on: string; onInk: string; hatch: string; field: string };
export const DARK: Pal = {
  scheme: "dark", bg: NIGHT.bg, card: NIGHT.card, head: NIGHT.head, line: NIGHT.line, ink: NIGHT.ink, muted: NIGHT.muted, link: "#8db6f0", warn: "#f0c050", warnBg: "rgba(240,192,80,.08)", ok: "#7fe0a6", bad: "#ff8a80",
  on: "#8db6f0", onInk: "#071a33", hatch: "repeating-linear-gradient(135deg, rgba(255,255,255,.035) 0 8px, transparent 8px 16px)", field: "#071a33",
};
export const LIGHT: Pal = {
  scheme: "light", bg: "#f3f5f9", card: "#ffffff", head: "#f7f9fc", line: "#dde3ec", ink: "#0d1b2e", muted: "#4f5d72", link: "#1f4f8f", warn: "#8a5a00", warnBg: "#fdf6e7", ok: "#067647", bad: "#b42318",
  on: "#053877", onInk: "#ffffff", hatch: "repeating-linear-gradient(135deg, #eef1f6 0 8px, transparent 8px 16px)", field: "#ffffff",
};

/** A real on/off switch. */
export function Toggle({ on, set, label, pal, disabled, testId }: { on: boolean; set: (v: boolean) => void; label: string; pal: Pal; disabled?: boolean; testId?: string }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled} onClick={() => set(!on)} data-testid={testId}
      className="relative inline-flex h-[18px] w-8 shrink-0 items-center rounded-full transition disabled:cursor-not-allowed disabled:opacity-50"
      style={{ background: on ? pal.on : pal.line }}>
      <span className="absolute h-3.5 w-3.5 rounded-full bg-white shadow transition-[left]" style={{ left: on ? 16 : 2 }} />
    </button>
  );
}
/** A real checkbox with its words. */
export function CheckBox({ on, set, children, pal, disabled, testId }: { on: boolean; set: (v: boolean) => void; children: ReactNode; pal: Pal; disabled?: boolean; testId?: string }) {
  return (
    <label className={`inline-flex items-center gap-1.5 ${disabled ? "cursor-default" : "cursor-pointer"}`}>
      <input type="checkbox" checked={on} disabled={disabled} onChange={(e) => set(e.target.checked)} className="peer sr-only" data-testid={testId} />
      <span className="flex h-[15px] w-[15px] shrink-0 items-center justify-center rounded-[4px] border-[1.5px] peer-focus-visible:ring-2" style={on ? { background: pal.on, borderColor: pal.on, color: pal.onInk } : { borderColor: pal.muted }}>{on && <Check className="h-2.5 w-2.5" strokeWidth={3.5} />}</span>
      {children}
    </label>
  );
}
export function RadioRow({ on, pick, children, right, pal, disabled, testId }: { on: boolean; pick: () => void; children: ReactNode; right?: ReactNode; pal: Pal; disabled?: boolean; testId?: string }) {
  return (
    <button type="button" role="radio" aria-checked={on} disabled={disabled} onClick={pick} data-testid={testId}
      className="flex w-full items-center gap-2.5 border-b px-3 py-2 text-left text-[13.5px] last:border-b-0 disabled:cursor-not-allowed disabled:opacity-50"
      style={{ borderColor: pal.line, boxShadow: on ? `inset 3px 0 0 ${pal.on}` : undefined, fontWeight: on ? 600 : undefined }}>
      <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full border-[1.5px]" style={{ borderColor: on ? pal.on : pal.muted }}>{on && <span className="h-2 w-2 rounded-full" style={{ background: pal.on }} />}</span>
      <span className="min-w-0 flex-1">{children}</span>
      {right && <span className="shrink-0 text-[12px]" style={{ color: pal.muted, fontFamily: FONT_MONO }}>{right}</span>}
    </button>
  );
}

export const secs = (n: number) => `${Math.floor(n / 60)}:${String(n % 60).padStart(2, "0")}`;
export const condLabel = { fontFamily: FONT_COND, letterSpacing: ".08em" } as const;

/** A file's check in plain words: what went right, and what blocks it. */
export function checkLines(k: FileCheck | null): { ok: boolean | null; text: string }[] {
  if (!k) return [];
  if (k.status === "queued" || k.status === "running") return [{ ok: null, text: k.converted ? "Making a 1080p copy…" : "Checking the file…" }];
  if (k.status === "refused" || k.status === "failed") return [{ ok: false, text: k.reason || (k.status === "failed" ? "The check didn't finish. Try again." : "This file won't play.") }];
  const out: { ok: boolean | null; text: string }[] = [];
  if (k.kind === "video" && k.seconds) out.push({ ok: true, text: `Length ${secs(Math.round(k.seconds))}` });
  if (k.converted) out.push({ ok: true, text: `Made 1080p${k.height > 1080 || k.width > 1920 ? ` from ${k.height >= 2160 ? "4K" : `${k.height}p`}` : ""}` });
  else if (k.height) out.push({ ok: true, text: `${k.height >= 1080 ? "1080p" : `${k.height}p`}${k.kind === "image" ? " image" : ""}` });
  if (k.kind === "video") out.push(k.loudnessLufs == null ? { ok: null, text: "No sound" } : { ok: true, text: "Sound level OK" });
  for (const n of k.notes) out.push({ ok: null, text: n });
  return out;
}
/** The one-line status of a part's file, for the run of show. */
export function fileStatus(p: SessionPart): { ok: boolean | null; text: string } | null {
  if (!p.mediaUrl) return null;
  if (p.mediaState === "checking") return { ok: null, text: "Checking the file…" };
  if (p.mediaState === "refused") return { ok: false, text: p.fileCheck?.reason || "This file won't play" };
  const k = p.fileCheck;
  return { ok: true, text: `Checked${k?.kind === "video" && k.height ? `, ${k.height >= 1080 ? "1080p" : `${k.height}p`}` : ""}` };
}
export function StatusLine({ s, pal }: { s: { ok: boolean | null; text: string }; pal: Pal }) {
  const color = s.ok === true ? pal.ok : s.ok === false ? pal.bad : pal.warn;
  return (
    <span className="inline-flex items-center gap-1 text-[12.5px]" style={{ color }}>
      {s.ok === true ? <Check className="h-3.5 w-3.5" strokeWidth={3} aria-hidden /> : s.ok === false ? <X className="h-3.5 w-3.5" strokeWidth={3} aria-hidden /> : <AlertTriangle className="h-3.5 w-3.5" aria-hidden />}
      {s.text}
    </span>
  );
}

/** Where a part's file goes, said plainly for the "Goes in" list. */
const GOES_NOTE: Partial<Record<PartKind, string>> = { intro: "plays first, then the intro is read", speakers: "loops behind them", transition: "the stage clears for it", break: "loops for the break" };
const WORD: Record<PartKind, string> = { sponsor_open: "opening ad", intro: "intro", speakers: "speakers", outro: "outro", sponsor_close: "closing ad", transition: "transition", break: "break" };
const partWord = (k: PartKind) => (k === "speakers" ? "Speakers on stage, behind them" : WORD[k][0].toUpperCase() + WORD[k].slice(1));

/**
 * Add image or video to a part (Packet C4). MV puts it straight on the part; the host team sends it to our producer,
 * and it shows as "waiting for MV" until it's approved. Every file is checked before it's saved (L6), and it plays to
 * its end, then waits for the producer (L9).
 */
export function MediaDialog({ pid, tz, session: first, between: firstBetween, partId, host, pal, onClose, segments }: {
  pid: number; tz: string; session: Session; between?: Session | null; partId?: number; host: boolean; pal: Pal; onClose: () => void;
  /** The host team's toolbar button opens it without a segment: they pick one here. */
  segments?: { session: Session; between: Session | null }[];
}) {
  const [segId, setSegId] = useState(first.id);
  const seg = segments?.find((x) => x.session.id === segId);
  const session = seg?.session ?? first;
  const between = seg ? seg.between : firstBetween;
  const choices = [...(session.parts ?? []), ...((between?.parts ?? []).map((p) => ({ ...p, _between: true })))] as (SessionPart & { _between?: boolean })[];
  const [pick, setPick] = useState<number>(partId ?? choices.find((p) => p.on)?.id ?? choices[0]?.id ?? 0);
  const part = choices.find((p) => p.id === pick);
  const [layout, setLayout] = useState<PartLayout>(part?.layout ?? "full");
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [check, setCheck] = useState<FileCheck | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const patch = usePatchPart(pid);
  const submit = useAddSubmission(pid);
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);
  useEffect(() => { const k = (e: KeyboardEvent) => e.key === "Escape" && onClose(); window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k); }, [onClose]);

  const upload = async (f: File) => {
    setErr(""); setCheck(null); setName(f.name); setBusy(true);
    try {
      if (!/^(video|image)\//.test(f.type)) throw new Error("Pick a video or an image.");
      if (f.size > 2 * 1024 ** 3) throw new Error("That file is over 2 GB.");
      const u = await mediaUploadUrl(pid, { name: f.name, type: f.type, size: f.size });
      if (!isMock()) {
        const r = await fetch(u.uploadUrl, { method: "PUT", body: f, headers: { "Content-Type": f.type } });
        if (!r.ok) throw new Error("The upload didn't finish. Try again.");
      }
      setUrl(u.url);
      const s = await startMediaCheck(pid, u.url, f.name);
      setCheck(s.check);
      let k = s.check;
      while (alive.current && (k.status === "queued" || k.status === "running")) {
        await new Promise((r) => setTimeout(r, isMock() ? 900 : 3000));
        k = await getMediaCheck(pid, s.checkId);
        if (alive.current) setCheck(k);
      }
    } catch (e) { setErr((e as Error).message); } finally { if (alive.current) setBusy(false); }
  };

  const ready = check?.status === "ok" && !!part;
  const save = () => {
    if (!part || !check) return;
    const mediaUrl = check.url || url;
    if (host) submit.mutate({ kind: "media", payload: { sessionId: part.sessionId, partId: part.id, mediaUrl, mediaLabel: name.replace(/\.[a-z0-9]+$/i, ""), layout } }, { onSuccess: onClose });
    else patch.mutate({ sessionId: part.sessionId, partId: part.id, mediaUrl, mediaLabel: name.replace(/\.[a-z0-9]+$/i, ""), layout }, { onSuccess: onClose });
  };
  const saveErr = (patch.error ?? submit.error)?.message;
  const fileKind = check?.kind ?? (/\.(png|jpe?g|webp|gif)$/i.test(name) ? "image" : "video");

  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-black/50 p-0 sm:items-center sm:p-4" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-labelledby="media-title" className="max-h-[92vh] w-full max-w-[720px] overflow-y-auto rounded-t-xl border sm:rounded-xl" style={{ background: pal.card, borderColor: pal.line, color: pal.ink }} onClick={(e) => e.stopPropagation()} data-testid="media-dialog">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 border-b px-4 py-3" style={{ borderColor: pal.line }}>
          <h2 id="media-title" className="text-[17px] font-semibold">Add image or video</h2>
          <span className="text-[13px]" style={{ color: pal.muted }}>{session.title} · {clockIn(session.startsAt, tz)}</span>
        </div>
        <div className="grid gap-4 px-4 py-4 md:grid-cols-2">
          <div className="flex min-w-0 flex-col gap-4">
            {segments && segments.length > 1 && (
              <label className="block">
                <span className="mb-1.5 block text-[12px] font-semibold uppercase" style={{ ...condLabel, color: pal.muted }}>Segment</span>
                <select value={segId} onChange={(e) => { const id = Number(e.target.value); const x = segments.find((y) => y.session.id === id); setSegId(id); const p = x?.session.parts?.find((y) => y.on); if (p) { setPick(p.id); setLayout(p.kind === "speakers" ? "beside" : p.layout); } }}
                  className="h-9 w-full rounded-md border px-2 text-[13.5px]" style={{ borderColor: pal.line, background: pal.field, color: pal.ink }} data-testid="media-segment">
                  {segments.map((x) => <option key={x.session.id} value={x.session.id}>{clockIn(x.session.startsAt, tz)} · {x.session.title}</option>)}
                </select>
              </label>
            )}
            <div>
              <p className="mb-1.5 text-[12px] font-semibold uppercase" style={{ ...condLabel, color: pal.muted }}>The file</p>
              <input ref={input} type="file" accept="video/*,image/*" className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; if (f) void upload(f); e.target.value = ""; }} data-testid="media-file" />
              {!name ? (
                <button type="button" onClick={() => input.current?.click()} className="flex w-full flex-col items-center gap-1.5 rounded-lg border border-dashed px-3 py-6 text-[13.5px] font-semibold" style={{ borderColor: pal.line, color: pal.link }} data-testid="media-pick">
                  <Upload className="h-5 w-5" aria-hidden />Choose a video or image
                  <span className="text-[12px] font-normal" style={{ color: pal.muted }}>Up to 2 GB. We check it before it's saved.</span>
                </button>
              ) : (
                <div className="flex gap-3 rounded-lg border p-2.5" style={{ borderColor: pal.line }}>
                  <span className="flex h-[68px] w-[100px] shrink-0 items-center justify-center rounded-md" style={{ background: "#0b2a55", color: "#fff" }}>{fileKind === "image" ? <ImageIcon className="h-6 w-6" aria-hidden /> : <Film className="h-6 w-6" aria-hidden />}</span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13.5px] font-semibold">{name}</p>
                    <div className="mt-1 flex flex-col gap-0.5" data-testid="media-check">
                      {busy && !check && <span className="inline-flex items-center gap-1 text-[12.5px]" style={{ color: pal.muted }}><Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />Uploading…</span>}
                      {checkLines(check).map((l) => <StatusLine key={l.text} s={l} pal={pal} />)}
                    </div>
                    {!busy && <button type="button" className="mt-1 text-[12.5px] font-semibold hover:underline" style={{ color: pal.link }} onClick={() => input.current?.click()}>Choose another</button>}
                  </div>
                </div>
              )}
              {err && <p className="mt-1.5 text-[12.5px]" style={{ color: pal.bad }}>{err}</p>}
            </div>
            <div>
              <p className="mb-1.5 text-[12px] font-semibold uppercase" style={{ ...condLabel, color: pal.muted }}>Goes in</p>
              <div className="overflow-hidden rounded-lg border" role="radiogroup" aria-label="Goes in" style={{ borderColor: pal.line }}>
                {choices.map((p) => (
                  <RadioRow key={p.id} on={pick === p.id} pal={pal} disabled={!p.on} pick={() => { setPick(p.id); setLayout(p.kind === "speakers" ? "beside" : p.layout); }} testId={`media-part-${p.kind}`}
                    right={!p.on ? "off" : p.id === pick && GOES_NOTE[p.kind] ? GOES_NOTE[p.kind] : p.kind === "speakers" || p.kind === "transition" || p.kind === "break" ? "" : secs(p.seconds)}>
                    {p._between ? `${PART_KIND_LABEL[p.kind]} after this segment` : partWord(p.kind)}
                  </RadioRow>
                ))}
              </div>
            </div>
          </div>
          <div className="flex min-w-0 flex-col gap-4">
            <div>
              <p className="mb-1.5 text-[12px] font-semibold uppercase" style={{ ...condLabel, color: pal.muted }}>On stage while it plays</p>
              <div className="overflow-hidden rounded-lg border" role="radiogroup" aria-label="On stage while it plays" style={{ borderColor: pal.line }}>
                {(["full", "beside"] as const).map((l) => (
                  <RadioRow key={l} on={layout === l} pal={pal} pick={() => setLayout(l)} disabled={l === "beside" && (part?.kind === "transition" || part?.kind === "break")} testId={`media-layout-${l}`}>{PART_LAYOUT_LABEL[l]}</RadioRow>
                ))}
              </div>
            </div>
            <div>
              <p className="mb-1.5 text-[12px] font-semibold uppercase" style={{ ...condLabel, color: pal.muted }}>When it ends</p>
              <p className="text-[13.5px]">{part?.kind === "speakers" ? "It stays behind the speakers until the producer takes the next part." : "It plays to the end, then waits for the producer to take the next part."}</p>
            </div>
            {host && <p className="text-[13px]" style={{ color: pal.muted }}>This goes to our producer first, and shows as "waiting for MV" until it's approved.</p>}
          </div>
        </div>
        <div className="sticky bottom-0 flex flex-wrap items-center gap-2 border-t px-4 py-3" style={{ borderColor: pal.line, background: pal.card }}>
          <span className="mr-auto text-[12.5px]" style={{ color: saveErr ? pal.bad : pal.muted }}>{saveErr ?? (check?.status === "refused" ? "Choose a file that plays." : "The file is checked before it's saved.")}</span>
          <button type="button" onClick={onClose} className="h-9 rounded-md border px-3.5 text-[13.5px] font-semibold" style={{ borderColor: pal.line }}>Cancel</button>
          <button type="button" disabled={!ready || patch.isPending || submit.isPending} onClick={save} className="h-9 rounded-md px-3.5 text-[13.5px] font-semibold disabled:cursor-not-allowed disabled:opacity-50" style={{ background: pal === DARK ? C.gold : pal.on, color: pal === DARK ? "#0b2447" : "#fff" }} data-testid="media-save">
            {host ? "Send to our producer" : part ? `Add to the ${WORD[part.kind]}` : "Add"}
          </button>
        </div>
      </div>
    </div>
  );
}
