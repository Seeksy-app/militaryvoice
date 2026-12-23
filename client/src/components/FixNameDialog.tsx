// "Fix a misspelled name" on a podcast episode (Andrew via PM, 18 Dec: "Yes, build them", for everyone). Speech-to-text
// spells a guest's name a few ways in one conversation (LaFern came out as LaFerne, Laverne and LaVerne). Three steps in
// one window, and nothing is written until the last button: the right spelling (the first word of the Guest field), the
// spellings that are the same person (each with the line it's said in), then every place that changes, with a choice per
// clip to make the video again. The server is Podcasting's: POST /api/host/recordings/:id/fix-name. One name per call;
// it covers the recording's whole family (clean and edited copies), and only the host's own recordings.
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { apiRequest } from "@/lib/queryClient";
import { Check, Loader2, Plus } from "lucide-react";

const URL_OF = (id: number) => `/api/host/recordings/${id}/fix-name`;

/** A spelling found in the episode. Older servers send word/firstAt; the snippet and "likely" are newer. */
type Found = { spelling: string; count: number | null; at: string; snippet: string; likely: boolean; added?: boolean };
type Post = { platform: string; state: "scheduled" | "posted"; at?: string };
type ClipLine = { id: number; title: string; burned: boolean; posts: Post[] };
type Preview = {
  published: boolean;
  counts: { transcript: number; title: number; notes: number; guest: number; captions: number };
  titleBefore: string; titleAfter: string;
  clips: ClipLine[];
  remakeCredits: number;
  /** The server's own count of places that change (transcript, title, notes, guest and clip words), when it sends one. */
  changed: number | null;
};
type Done = { changed: number; remaking: number[]; swapNeeded: Post[]; undoId: string; listed: string; noShow: boolean };

type Raw = Record<string, unknown>;
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const str = (v: unknown) => (typeof v === "string" ? v : "");

function readFound(raw: Raw): Found[] {
  const list = (Array.isArray(raw.candidates) ? raw.candidates : []) as Raw[];
  return list.map((c) => ({
    spelling: str(c.spelling) || str(c.word),
    count: typeof c.count === "number" ? c.count : null,
    at: str(c.at) || str(c.firstAt),
    snippet: str(c.snippet),
    likely: c.likely !== false,
  })).filter((c) => c.spelling);
}

function readPreview(raw: Raw, published: boolean): Preview {
  const counts = (raw.counts ?? {}) as Raw;
  const eps = (Array.isArray(raw.episodes) ? raw.episodes : []) as Raw[];
  const hasField = (f: string) => eps.some((e) => Array.isArray(e.fields) && (e.fields as string[]).includes(f)) ? 1 : 0;
  const clips = ((Array.isArray(raw.clips) ? raw.clips : []) as Raw[]).map((c) => ({
    id: num(c.id),
    title: str(c.title) || `Clip ${num(c.id)}`,
    burned: c.burned !== false,
    posts: ((Array.isArray(c.posts) ? c.posts : []) as Raw[]).map((p) => ({ platform: str(p.platform), state: (p.state === "posted" ? "posted" : "scheduled") as Post["state"], at: str(p.at) || undefined })),
  })).filter((c) => c.id);
  return {
    published: typeof raw.published === "boolean" ? raw.published : published,
    counts: {
      transcript: counts.transcript !== undefined ? num(counts.transcript) : Array.isArray(raw.transcript) ? raw.transcript.length : 0,
      title: counts.title !== undefined ? num(counts.title) : hasField("title"),
      notes: counts.notes !== undefined ? num(counts.notes) : hasField("description"),
      guest: counts.guest !== undefined ? num(counts.guest) : hasField("guest"),
      captions: counts.captions !== undefined ? num(counts.captions) : num(raw.liveCaptions),
    },
    titleBefore: str(raw.titleBefore), titleAfter: str(raw.titleAfter),
    clips,
    remakeCredits: num(raw.remakeCredits),
    changed: typeof raw.changed === "number" ? raw.changed : null,
  };
}

const placesIn = (p: Preview) => p.changed ?? p.counts.transcript + p.counts.title + p.counts.notes + p.counts.guest + p.counts.captions;
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/** "LaFerne, Laverne and LaVerne". */
const andList = (xs: string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
const PLATFORM: Record<string, string> = { youtube: "YouTube", instagram: "Instagram", facebook: "Facebook", tiktok: "TikTok", linkedin: "LinkedIn", x: "X", twitter: "X", threads: "Threads" };
const platformName = (p: string) => PLATFORM[p.toLowerCase()] ?? p;
const dayOf = (iso?: string) => (iso ? new Date(iso).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" }) : "");
const say = (e: unknown) => {
  const m = (e as Error)?.message ?? "";
  try { return (JSON.parse(m.replace(/^\d+:\s*/, "")) as { message?: string }).message || "Please try again."; } catch { return m.replace(/^\d+:\s*/, "") || "Please try again."; }
};
/** One word: letters, then letters, apostrophes, dots or hyphens (the server's own rule). */
const ONE_WORD = new RegExp("^[\\p{L}][\\p{L}'’.-]*$", "u");

/** The line it's said in, with the spelling itself in bold so it's easy to judge. */
function Said({ text, word }: { text: string; word: string }) {
  const i = text.toLowerCase().indexOf(word.toLowerCase());
  if (i < 0) return <>{text}</>;
  return <>{text.slice(0, i)}<span className="font-semibold text-foreground">{text.slice(i, i + word.length)}</span>{text.slice(i + word.length)}</>;
}

const box = "h-[18px] w-[18px] rounded-[4px] border-2 border-[#344054] data-[state=checked]:border-[#053877] data-[state=checked]:bg-[#053877] data-[state=checked]:text-white [&_svg]:h-3.5 [&_svg]:w-3.5";
const primary = "gap-2 bg-[#053877] text-white hover:bg-[#0a4a99]";

export function FixNameDialog({ recordingId, guest, published, open, onOpenChange, onFixed }: {
  recordingId: number; guest: string; published: boolean; open: boolean; onOpenChange: (v: boolean) => void; onFixed?: () => void;
}) {
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [to, setTo] = useState("");
  const [found, setFound] = useState<Found[]>([]);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [extra, setExtra] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [remake, setRemake] = useState<Set<number>>(new Set());
  const [done, setDone] = useState<Done | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // The show's spelling list (22 Dec; the Marine OCS account first): add the word to it, and Undo after.
  const listOn = useQuery({ queryKey: ["/api/host/spellings/on"], queryFn: async () => (await apiRequest("GET", "/api/host/spellings/on")).json() as Promise<{ on: boolean }>, staleTime: 5 * 60_000, enabled: open }).data?.on === true;
  const [always, setAlways] = useState(false);
  const [undone, setUndone] = useState("");
  const fromGuest = (guest || "").trim().split(/\s+/)[0] || "";

  useEffect(() => {
    if (!open) return;
    setStep(1); setTo(fromGuest); setFound([]); setPicked(new Set()); setExtra(""); setPreview(null); setRemake(new Set()); setDone(null); setError(""); setBusy(false); setAlways(false); setUndone("");
  }, [open, fromGuest]);

  const name = to.trim();
  const nameOk = ONE_WORD.test(name);
  const variants = found.filter((f) => picked.has(f.spelling)).map((f) => f.spelling);

  const call = async (body: Raw) => (await (await apiRequest("POST", URL_OF(recordingId), body)).json()) as Raw;
  const run = async (fn: () => Promise<void>) => {
    setBusy(true); setError("");
    try { await fn(); } catch (e) { setError(say(e)); } finally { setBusy(false); }
  };

  const find = () => run(async () => {
    const list = readFound(await call({ to: name })).filter((f) => f.spelling !== name);
    setFound(list);
    setPicked(new Set(list.filter((f) => f.likely).map((f) => f.spelling)));
    setStep(2);
  });
  const addSpelling = () => {
    const w = extra.trim();
    if (!ONE_WORD.test(w) || w === name) return;
    if (!found.some((f) => f.spelling === w)) setFound((xs) => [...xs, { spelling: w, count: null, at: "", snippet: "", likely: true, added: true }]);
    setPicked((s) => new Set(s).add(w));
    setExtra("");
  };
  const show = () => run(async () => {
    const p = readPreview(await call({ to: name, variants }), published);
    setPreview(p);
    // Every clip that shows the name on screen is made again unless they untick it: about a minute each.
    setRemake(new Set(p.clips.filter((c) => c.burned).map((c) => c.id)));
    setStep(3);
  });
  const apply = () => run(async () => {
    const all = preview?.clips.map((c) => c.id) ?? [];
    const raw = await call({ to: name, variants, apply: true, clipIds: Array.from(remake), wordsOnlyClipIds: all.filter((id) => !remake.has(id)), ...(listOn && always ? { always: true } : {}) });
    setDone({
      changed: typeof raw.changed === "number" ? raw.changed : preview ? placesIn(preview) : 0,
      remaking: ((Array.isArray(raw.remaking) ? raw.remaking : Array.isArray(raw.rerendering) ? raw.rerendering : []) as unknown[]).map(Number),
      swapNeeded: ((Array.isArray(raw.swapNeeded) ? raw.swapNeeded : []) as Raw[]).map((p) => ({ platform: str(p.platform), state: "scheduled" as const, at: str(p.at) || undefined })),
      undoId: str(raw.undoId),
      listed: raw.always && typeof raw.always === "object" ? str((raw.always as Raw).show) || "this show" : "",
      noShow: raw.alwaysNoShow === true,
    });
    setStep(4);
    onFixed?.();
  });

  const undo = () => run(async () => {
    if (!done?.undoId) return;
    const r = (await (await apiRequest("POST", `/api/host/name-fixes/${done.undoId}/undo`)).json()) as Raw;
    const back = num(r.restored), since = num(r.changedSince), kept = Array.isArray(r.remadeKept) ? r.remadeKept.length : 0;
    setUndone([
      `Undone. ${plural(back, "place")} ${back === 1 ? "is" : "are"} back the way ${back === 1 ? "it was" : "they were"}.`,
      since ? `${plural(since, "place")} you changed since stayed as you left ${since === 1 ? "it" : "them"}.` : "",
      kept ? `${plural(kept, "clip video")} made again keep${kept === 1 ? "s" : ""} the new spelling.` : "",
    ].filter(Boolean).join(" "));
    onFixed?.();
  });

  const places = preview ? placesIn(preview) : 0;
  const rows = preview ? ([
    ["Transcript", preview.counts.transcript ? plural(preview.counts.transcript, "place") : ""],
    ["Episode title", preview.counts.title ? (preview.titleBefore && preview.titleAfter ? `“${preview.titleBefore}” becomes “${preview.titleAfter}”` : "The name in the title") : ""],
    ["Show notes", preview.counts.notes ? plural(preview.counts.notes, "place") : ""],
    ["Guest", preview.counts.guest ? `Becomes ${name}` : ""],
    ["Captions", preview.counts.captions ? plural(preview.counts.captions, "line") : ""],
  ] as const).filter(([, d]) => d) : [];

  const head = {
    1: { title: "What's the right spelling?", line: "We'll find other spellings in this episode. Nothing changes until the last step." },
    2: { title: "Which of these are the same person?", line: found.length ? "Check the ones to fix. Leave out any that are a different word." : "We didn't find other spellings. If you heard it another way, type it here." },
    3: { title: "Here's what will change", line: `${andList(variants)} will all say ${name} in:` },
    4: { title: undone ? "Put back" : "Fixed", line: undone ? "This fix is undone." : done ? `${plural(done.changed, "place")} now ${done.changed === 1 ? "says" : "say"} ${name}.` : "" },
  }[step];

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!busy) onOpenChange(v); }}>
      <DialogContent className="flex max-h-[92vh] flex-col gap-0 overflow-hidden p-0 max-sm:h-[100dvh] max-sm:max-h-[100dvh] max-sm:max-w-full max-sm:rounded-none sm:max-w-lg focus-visible:outline-none" data-testid="fix-name-dialog">
        <DialogHeader className="space-y-1 border-b border-border px-5 pb-4 pt-5 text-left sm:px-6">
          {step < 4 && <p className="text-xs font-semibold text-muted-foreground" data-testid="fix-name-step">Step {step} of 3</p>}
          <DialogTitle className="flex items-center gap-2 text-lg">
            {step === 4 && <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#067647] text-white"><Check className="h-4 w-4" /></span>}
            {head.title}
          </DialogTitle>
          <DialogDescription className="text-sm [text-wrap:pretty]">{head.line}</DialogDescription>
        </DialogHeader>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4 sm:px-6">
          {step === 1 && (
            <div>
              <label htmlFor="fix-name-to" className="text-sm font-semibold">Name, as it should be written</label>
              <Input id="fix-name-to" className="mt-1.5" value={to} maxLength={60} autoFocus onChange={(e) => setTo(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && nameOk && !busy) void find(); }} placeholder="Guest's first name" data-testid="fix-name-to" />
              <p className="mt-1.5 text-xs text-muted-foreground [text-wrap:pretty]">
                {name && !nameOk ? "One word at a time, with no spaces." : `${fromGuest && name === fromGuest ? "From your Guest field. " : ""}One name at a time, like a first or last name.`}
              </p>
            </div>
          )}

          {step === 2 && (
            <div>
              {found.length > 0 && (
                <ul className="divide-y divide-border border-b border-border" data-testid="fix-name-found">
                  {found.map((f) => {
                    const on = picked.has(f.spelling);
                    const id = `fix-name-v-${f.spelling}`;
                    return (
                      <li key={f.spelling} className="flex items-start gap-3 py-3" data-testid={`fix-name-row-${f.spelling}`}>
                        <Checkbox id={id} className={`${box} mt-0.5`} checked={on} onCheckedChange={(v) => setPicked((s) => { const n = new Set(s); if (v) n.add(f.spelling); else n.delete(f.spelling); return n; })} />
                        <label htmlFor={id} className="min-w-0 flex-1 cursor-pointer">
                          <span className="block text-sm font-semibold">{f.spelling}</span>
                          <span className="block text-xs text-muted-foreground [text-wrap:pretty]">
                            {f.added ? "You added this one" : f.snippet ? <>{f.at && <span className="tabular-nums">{f.at} · </span>}“…<Said text={f.snippet} word={f.spelling} />…”</> : f.at && f.at !== "episode" ? <>First at <span className="tabular-nums">{f.at}</span></> : "In the episode's title or notes"}
                          </span>
                        </label>
                        {f.count !== null && <span className="shrink-0 pt-0.5 text-xs tabular-nums text-muted-foreground">{plural(f.count, "time")}</span>}
                      </li>
                    );
                  })}
                </ul>
              )}
              <div className={found.length ? "mt-4" : ""}>
                <label htmlFor="fix-name-extra" className="text-sm font-semibold">{found.length ? "Add a spelling we missed" : "The spelling you heard"}</label>
                <div className="mt-1.5 flex gap-2">
                  <Input id="fix-name-extra" value={extra} maxLength={60} onChange={(e) => setExtra(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addSpelling(); } }} placeholder="Another spelling" data-testid="fix-name-extra" />
                  <Button type="button" variant="outline" onClick={addSpelling} disabled={!ONE_WORD.test(extra.trim()) || extra.trim() === name} className="shrink-0 gap-1.5" data-testid="fix-name-add"><Plus className="h-4 w-4" /> Add</Button>
                </div>
              </div>
            </div>
          )}

          {step === 3 && preview && (
            <div className="space-y-4">
              {rows.length > 0 ? (
                <ul className="divide-y divide-border border-b border-border" data-testid="fix-name-places">
                  {rows.map(([t, d]) => (
                    <li key={t} className="py-2.5"><p className="text-sm font-semibold">{t}</p><p className="text-xs text-muted-foreground [text-wrap:pretty]">{d}</p></li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted-foreground">Nothing in the transcript, title, notes or captions. Only the clips below.</p>
              )}
              {preview.published && (preview.counts.title + preview.counts.notes + preview.counts.guest) > 0 && (
                <p className="text-xs text-muted-foreground [text-wrap:pretty]" data-testid="fix-name-feed">Your podcast feed updates too. Apps can take a day to show it.</p>
              )}
              {preview.clips.length > 0 && (
                <div data-testid="fix-name-clips">
                  <p className="text-sm font-semibold">Clips that have the name</p>
                  <ul className="mt-1.5 space-y-3">
                    {preview.clips.map((c) => {
                      const on = remake.has(c.id);
                      const id = `fix-name-clip-${c.id}`;
                      // The name only in its words (the caption to post), not on screen: nothing to make again.
                      if (!c.burned) return (
                        <li key={c.id} className="flex items-start gap-3" data-testid={`fix-name-clip-${c.id}`}>
                          <Check className="mt-0.5 h-[18px] w-[18px] shrink-0 text-[#053877]" />
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-medium [text-wrap:pretty]">{c.title}</p>
                            <p className="text-xs text-muted-foreground [text-wrap:pretty]">Fix the words. The name isn't in the video.</p>
                          </div>
                        </li>
                      );
                      return (
                        <li key={c.id} className="flex items-start gap-3" data-testid={`fix-name-clip-${c.id}`}>
                          <Checkbox id={id} className={`${box} mt-0.5`} checked={on} onCheckedChange={(v) => setRemake((s) => { const n = new Set(s); if (v) n.add(c.id); else n.delete(c.id); return n; })} />
                          <label htmlFor={id} className="min-w-0 flex-1 cursor-pointer">
                            <span className="block text-sm font-medium [text-wrap:pretty]">{c.title}</span>
                            <span className="block text-xs text-muted-foreground [text-wrap:pretty]">{on ? "Fix the words and make the video again (about 1 minute)" : "Fix the words only. The video keeps the old spelling on screen."}</span>
                            {c.posts.map((p, i) => (
                              <span key={i} className="mt-0.5 block text-xs text-muted-foreground [text-wrap:pretty]">
                                {p.state === "posted" ? `Already posted on ${platformName(p.platform)}: stays as it is` : `Scheduled ${dayOf(p.at)} on ${platformName(p.platform)}: keeps the old video. Delete it from the queue on Social media post and post the new clip again`}
                              </span>
                            ))}
                          </label>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}
              {preview.remakeCredits > 0 && remake.size > 0 && <p className="text-xs text-muted-foreground">Making {plural(remake.size, "clip")} again uses {plural(preview.remakeCredits * remake.size, "credit")}.</p>}
              {listOn && (
                <div className="flex items-start gap-3 border-t border-border pt-4" data-testid="fix-name-always">
                  <Checkbox id="fix-name-always" className={`${box} mt-0.5`} checked={always} onCheckedChange={(v) => setAlways(v === true)} />
                  <label htmlFor="fix-name-always" className="min-w-0 flex-1 cursor-pointer">
                    <span className="block text-sm font-semibold">Always spell it this way for this show</span>
                    <span className="block text-xs text-muted-foreground [text-wrap:pretty]">New transcripts, captions and clips for this show will say {name}. It goes on the show's spelling list, in Settings → Show details.</span>
                  </label>
                </div>
              )}
            </div>
          )}

          {step === 4 && done && (
            <div className="space-y-2 text-sm [text-wrap:pretty]" data-testid="fix-name-done">
              {done.remaking.length > 0 && <p>{done.remaking.length === 1 ? "1 clip is being made again. It shows in Clips when it's ready." : `${done.remaking.length} clips are being made again. They show in Clips when they're ready.`}</p>}
              {done.swapNeeded.length > 0 && (
                <div>
                  <p className="font-semibold">Still has the old video</p>
                  <ul className="mt-1 space-y-0.5 text-muted-foreground">
                    {done.swapNeeded.map((p, i) => <li key={i}>Scheduled {dayOf(p.at)} on {platformName(p.platform)}</li>)}
                  </ul>
                  <p className="mt-1 text-xs text-muted-foreground">Once the new video is ready, open it on Social media post, press Delete from queue, then post the new clip again.</p>
                </div>
              )}
              {!done.remaking.length && !done.swapNeeded.length && !undone && <p className="text-muted-foreground">Everything is up to date.</p>}
              {done.noShow && !undone && <p className="text-muted-foreground" data-testid="fix-name-noshow">We couldn't tell which show this episode is from, so it isn't on a spelling list. Add it in Settings → Show details.</p>}
              {done.listed && !undone && <p className="text-muted-foreground" data-testid="fix-name-listed">{name} is on the spelling list for {done.listed}.</p>}
              {done.undoId && (undone
                ? <p className="text-muted-foreground" data-testid="fix-name-undone">{undone}</p>
                : <button type="button" onClick={() => void undo()} disabled={busy} className="font-semibold text-[#053877] underline-offset-2 hover:underline disabled:opacity-50 dark:text-[#8fb5e8]" data-testid="fix-name-undo">{busy ? "Undoing…" : "Undo this fix"}</button>)}
            </div>
          )}

          {error && <p className="mt-3 text-sm font-medium text-[#b42318]" role="alert" data-testid="fix-name-error">{error}</p>}
        </div>

        <div className="flex justify-end gap-2 border-t border-border px-5 py-3.5 sm:px-6">
          {step === 1 && <>
            <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>Cancel</Button>
            <Button onClick={() => void find()} disabled={busy || !nameOk} className={primary} data-testid="fix-name-find">{busy && <Loader2 className="h-4 w-4 animate-spin" />} Find other spellings</Button>
          </>}
          {step === 2 && <>
            <Button variant="outline" onClick={() => setStep(1)} disabled={busy}>Back</Button>
            <Button onClick={() => void show()} disabled={busy || !variants.length} className={primary} data-testid="fix-name-show">{busy && <Loader2 className="h-4 w-4 animate-spin" />} Show what will change</Button>
          </>}
          {step === 3 && <>
            <Button variant="outline" onClick={() => setStep(2)} disabled={busy}>Back</Button>
            <Button onClick={() => void apply()} disabled={busy || (!places && !(preview?.clips.length))} className={primary} data-testid="fix-name-apply">
              {busy && <Loader2 className="h-4 w-4 animate-spin" />} {places ? `Fix ${plural(places, "place")}` : "Fix the clips"}
            </Button>
          </>}
          {step === 4 && <Button onClick={() => onOpenChange(false)} className={primary} data-testid="fix-name-close">Close</Button>}
        </div>
      </DialogContent>
    </Dialog>
  );
}
