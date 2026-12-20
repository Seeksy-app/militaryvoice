// The talking practice guest's screens (design approved by Andrew via PM, 19 Dec 2026): the start card, the panel
// while they talk, the end, the month's time used, and the studio refusals. Behind Engineering's switch: /api/practice/me
// says { on:false } for everyone else, and then nothing here shows and the silent stand-in works as before.
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowDownToLine, CalendarClock, CircleAlert, Download, FileText, Headphones, Loader2, Mic, ShieldCheck, Square, UserPlus, UserRound, Volume2, X } from "lucide-react";
import { practice, usePractice } from "./practiceGuest";
import { CRISIS_ENDED, beginPractice, closePractice, downloadPractice, markEnded, pausePractice, readyPractice, stopPractice, usePracticeTalk } from "./practiceVoice";

const NAVY = "#053877";
const RED = "#b42318";

type Persona = { id: string; name: string; about: string; hard: boolean; face: string };
export type PracticeMe = { on: false } | { on: true; label: string; minutesLeft: number; monthMinutes: number; sessionMaxMin: number; bioMax: number; personas: Persona[] };

/** Is the talking guest on for this host? (Engineering's switch; off means today's silent stand-in.) */
export function usePracticeMe(enabled = true) {
  return useQuery<PracticeMe>({ queryKey: ["/api/practice/me"], enabled, staleTime: 30_000 });
}

// What each guest is like, said for the host picking one (the persona's `about` is the guest's own instructions).
const CARD: Record<string, string> = {
  sam: "Army veteran who runs a small coffee roastery. Chatty: you'll need to steer.",
  teresa: "Navy spouse, twelve years and six moves. Warm, asks you questions back.",
  andre: "Marine veteran, now a firefighter. Dry, opens up when you're curious.",
  jordan: "Air Force veteran in software, first time on a podcast. Nervous at first.",
  kim: "Coast Guard veteran, now an ER nurse. Short answers until you ask a good follow-up.",
};

// ---- which card is open, and who they're talking to (module state: the strip, the stage and the panel all read it) ----
let card: null | "start" | "cap" = null;
let forReal = false; // practising for their real guest (notes pasted): the guest shows as "Your guest"
const subs = new Set<() => void>();
const tell = () => subs.forEach((f) => f());
const sub = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
export const practiceCard = {
  open(me: PracticeMe | undefined) { if (!me?.on) return; card = me.minutesLeft < 1 ? "cap" : "start"; tell(); },
  close() { card = null; tell(); },
};
const useCard = () => useSyncExternalStore(sub, () => card);
const useForReal = () => useSyncExternalStore(sub, () => forReal);

/** The talking guest as the strip and stage should show it, or null when no go is on. */
export function useTalkingGuest(): { face: string; name: string; speaking: boolean } | null {
  const v = usePracticeTalk();
  const real = useForReal();
  if (!v.guest || v.phase === "idle" || v.phase === "error") return null;
  return { face: v.guest.face, name: real ? "Your guest" : v.guest.name, speaking: v.phase === "speaking" };
}

/** Stop the guest's voice and close everything (Record, Go live and Remove call this before taking the stand-in off). */
export async function endPracticeTalk(): Promise<void> {
  await stopPractice();
  closePractice();
  card = null; forReal = false; tell();
}

const Btn = ({ children, onClick, solid, disabled, testid }: { children: React.ReactNode; onClick?: () => void; solid?: string; disabled?: boolean; testid?: string }) => (
  <button
    type="button"
    onClick={onClick}
    disabled={disabled}
    className={`inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-full px-4 text-sm font-semibold ${disabled ? "cursor-not-allowed bg-[#eaecf0] text-[#667085]" : solid ? "text-white hover:opacity-90" : "border border-[#d0d5dd] bg-white text-[#344054] hover:bg-[#f9fafb]"}`}
    style={!disabled && solid ? { background: solid } : undefined}
    data-testid={testid}
  >
    {children}
  </button>
);

function Note({ icon: Icon, children }: { icon: typeof Mic; children: React.ReactNode }) {
  return (
    <div className="flex gap-2.5 text-sm text-[#475467]">
      <Icon className="mt-0.5 h-4 w-4 shrink-0" />
      <p className="text-pretty">{children}</p>
    </div>
  );
}

function Head({ sub: line, onClose }: { sub: string; onClose: () => void }) {
  return (
    <div className="flex items-start gap-3 border-b border-[#eaecf0] px-5 pb-4 pt-5">
      <div className="min-w-0 flex-1">
        <h2 id="practice-talk-title" className="text-[17px] font-bold text-[#101828]">AI practice guest</h2>
        <p className="mt-0.5 text-pretty text-sm text-[#475467]">{line}</p>
      </div>
      <button type="button" onClick={onClose} aria-label="Close" className="-mr-1 rounded-full p-1 text-[#667085] hover:bg-[#f2f4f7]"><X className="h-5 w-5" /></button>
    </div>
  );
}

const Radio = ({ on }: { on: boolean }) => (
  <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full border-2" style={{ borderColor: on ? NAVY : "#98a2b3" }}>
    {on && <span className="h-2 w-2 rounded-full" style={{ background: NAVY }} />}
  </span>
);

function Modal({ children, onClose, testid }: { children: React.ReactNode; onClose: () => void; testid: string }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-[80] flex items-end justify-center bg-[#101828]/50 sm:items-center sm:p-4" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-labelledby="practice-talk-title" className="flex max-h-[92dvh] w-full max-w-[480px] flex-col overflow-hidden rounded-t-2xl bg-white shadow-[0_24px_48px_rgba(16,24,40,0.25)] sm:rounded-2xl" onClick={(e) => e.stopPropagation()} data-testid={testid}>
        {children}
      </div>
    </div>
  );
}

/** Start: pick a guest (or paste notes about the real one), headphones, what's sent, then Add to my studio (the talk waits for Start conversation on its card). */
function StartCard({ me, blocked, micId }: { me: Extract<PracticeMe, { on: true }>; blocked: string | null; micId?: () => string | undefined }) {
  const [pick, setPick] = useState(me.personas[0]?.id ?? "sam");
  const [real, setReal] = useState(false);
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const stop = blocked ?? refused;
  const close = () => { if (!busy) practiceCard.close(); };
  // Adds the guest to the studio; the talk (and its minutes) waits for Start conversation on its card (Andrew, 20 Dec).
  const go = async () => {
    const p = me.personas.find((x) => x.id === pick) ?? me.personas[0];
    if (!p) return;
    setBusy(true); setRefused(null);
    forReal = real && !!notes.trim(); tell();
    await readyPractice({ persona: p.id, notes: forReal ? notes.trim() : undefined, deviceId: micId?.() }, { id: p.id, name: p.name, face: p.face }, me.minutesLeft);
    setBusy(false);
    practice.set(true);
    practice.setBack(false);
    practiceCard.close();
  };
  return (
    <Modal onClose={close} testid="practice-talk-start">
      <Head sub="Rehearse an interview. Your guest listens and answers out loud, and only you hear them." onClose={close} />
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
        <div className="space-y-1.5" role="radiogroup" aria-label="Who do you want to interview?">
          <p className="text-sm font-semibold text-[#101828]">Who do you want to interview?</p>
          {me.personas.map((p) => {
            const on = !real && p.id === pick;
            return (
              <button key={p.id} type="button" role="radio" aria-checked={on} onClick={() => { setPick(p.id); setReal(false); }} className="flex w-full items-center gap-3 rounded-xl border px-3 py-1.5 text-left" style={{ borderColor: on ? NAVY : "#d0d5dd", boxShadow: on ? `inset 0 0 0 1px ${NAVY}` : undefined }} data-testid={`practice-persona-${p.id}`}>
                <Radio on={on} />
                <img src={p.face} alt="" className="h-9 w-9 shrink-0 rounded-full object-cover" />
                <span className="min-w-0">
                  <span className="block text-sm font-semibold text-[#101828]">{p.name}</span>
                  <span className="block text-pretty text-[13px] leading-snug text-[#475467]">{CARD[p.id] ?? p.about}</span>
                </span>
              </button>
            );
          })}
          <div className="rounded-xl border px-3 py-2.5" style={{ borderColor: real ? NAVY : "#d0d5dd", boxShadow: real ? `inset 0 0 0 1px ${NAVY}` : undefined }}>
            <button type="button" role="radio" aria-checked={real} onClick={() => setReal(true)} className="flex w-full items-start gap-3 text-left" data-testid="practice-persona-real">
              <span className="mt-0.5"><Radio on={real} /></span>
              <FileText className="mt-0.5 h-5 w-5 shrink-0" style={{ color: NAVY }} />
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold text-[#101828]">My real guest</span>
                <span className="block text-pretty text-[13px] leading-snug text-[#475467]">Paste their bio or your notes. The practice guest answers only from what you paste.</span>
              </span>
            </button>
            {real && (
              <div className="mt-2.5 pl-7">
                <textarea value={notes} onChange={(e) => setNotes(e.target.value.slice(0, me.bioMax))} maxLength={me.bioMax} rows={5} autoFocus placeholder="Their bio, or your notes about them" aria-label="Your real guest's bio or notes" className="block w-full resize-none rounded-lg border border-[#d0d5dd] px-3 py-2 text-[13px] leading-snug text-[#101828] outline-none focus:border-[#053877]" data-testid="practice-notes" />
                <p className="mt-1 text-right text-xs tabular-nums text-[#667085]">{notes.length.toLocaleString()} / {me.bioMax.toLocaleString()}</p>
                <p className="mb-1.5 text-[13px] font-semibold text-[#344054]">Voice and picture</p>
                <div className="flex flex-wrap gap-2">
                  {me.personas.map((p) => (
                    <button key={p.id} type="button" onClick={() => setPick(p.id)} aria-label={`${p.name}'s voice`} aria-pressed={p.id === pick} className="rounded-full p-0.5" style={{ boxShadow: p.id === pick ? `0 0 0 2px ${NAVY}` : undefined }}>
                      <img src={p.face} alt="" className="h-9 w-9 rounded-full object-cover" />
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
        <button type="button" onClick={() => { practice.set(true); practiceCard.close(); }} className="text-left text-[13px] font-semibold text-[#053877] hover:underline" data-testid="practice-silent">Just trying your scenes? Add the silent practice guest instead.</button>
      </div>
      {/* Always in view, whatever the screen height: headphones, what's sent, and why it can't start (PM, 19 Dec). */}
      <div className="space-y-2.5 border-t border-[#eaecf0] px-5 py-3.5">
        <Note icon={Headphones}><strong className="text-[#101828]">Use headphones.</strong> Without them, your mic hears the guest's voice from your speakers.</Note>
        <Note icon={ShieldCheck}>Your voice and words go to ElevenLabs and Anthropic so the guest can answer. We don't keep a copy of any of it. It's never recorded or sent live.</Note>
        {stop && (
          <div className="flex gap-2.5 rounded-xl border px-3.5 py-3 text-sm font-semibold" style={{ borderColor: RED, color: RED }} role="alert" data-testid="practice-blocked">
            <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" />
            <p className="text-pretty">{stop}</p>
          </div>
        )}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#eaecf0] px-5 py-3.5">
        <p className="text-[13px] text-[#475467]">{me.minutesLeft} of {me.monthMinutes} minutes left this month. Up to {me.sessionMaxMin} a go.</p>
        <div className="flex gap-2">
          <Btn onClick={close}>Cancel</Btn>
          <Btn solid={NAVY} onClick={() => void go()} disabled={!!blocked || busy || (real && !notes.trim())} testid="practice-start">
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <UserPlus className="h-4 w-4" />} Add to my studio
          </Btn>
        </div>
      </div>
    </Modal>
  );
}

function CapCard() {
  return (
    <Modal onClose={() => practiceCard.close()} testid="practice-talk-cap">
      <Head sub="You've used this month's practice time." onClose={() => practiceCard.close()} />
      <div className="space-y-3 px-5 py-4">
        <Note icon={CalendarClock}>Your minutes come back at the start of next month.</Note>
        <Note icon={UserRound}>You can still add the silent practice guest to try your scenes and layouts.</Note>
      </div>
      <div className="flex flex-wrap justify-end gap-2 border-t border-[#eaecf0] px-5 py-3.5">
        <Btn onClick={() => { practice.set(true); practiceCard.close(); }} testid="practice-cap-silent">Add the silent practice guest</Btn>
        <Btn solid={NAVY} onClick={() => practiceCard.close()}>Done</Btn>
      </div>
    </Modal>
  );
}

/** Whether the talk card is showing: My Studio makes room for it beside the stage. */
export function usePracticePanelOpen(): boolean {
  const v = usePracticeTalk();
  return v.phase !== "idle" && !(v.phase === "error" && !v.guest);
}

const DOCK_W = 344;
/** On a computer the card stands beside the stage, in the room My Studio leaves for it (Andrew, 20 Dec: "move the card
 *  ... to the left a bit so it is more visible"): from the stage's top to the Mark a clip row under it, clear of the side
 *  panel and its tabs and of the row of people. Phones, and windows too small for it, keep it in the corner. */
function useDock(): React.CSSProperties | undefined {
  const [st, setSt] = useState<React.CSSProperties>();
  useLayoutEffect(() => {
    const col = document.querySelector<HTMLElement>('[data-testid="my-studio-column"]');
    if (!col) return;
    let raf = 0;
    const place = () => {
      raf = 0;
      const stage = col.querySelector<HTMLElement>('[data-fit="stage"]');
      if (col.dataset.dock !== "1" || !stage) { setSt(undefined); return; }
      const s = stage.getBoundingClientRect();
      const under = col.querySelector<HTMLElement>('[data-testid="clip-row"]')?.getBoundingClientRect();
      const bottom = Math.max(s.bottom, under?.bottom ?? 0);
      setSt({ left: Math.round(s.right + 16), top: Math.round(s.top), width: DOCK_W, maxHeight: Math.max(220, Math.round(bottom - s.top)), right: "auto", bottom: "auto" });
    };
    const ask = () => { if (!raf) raf = requestAnimationFrame(place); };
    place();
    const ro = new ResizeObserver(ask);
    ro.observe(col);
    const stage = col.querySelector<HTMLElement>('[data-fit="stage"]');
    if (stage) ro.observe(stage);
    const mo = new MutationObserver(ask);
    mo.observe(col, { attributes: true, attributeFilter: ["data-dock", "style"] });
    window.addEventListener("resize", ask);
    return () => { ro.disconnect(); mo.disconnect(); window.removeEventListener("resize", ask); if (raf) cancelAnimationFrame(raf); };
  }, []);
  return st;
}

/** Before: Start conversation. While they talk: who's speaking, the transcript, End. After: Save the transcript, or Done. */
function TalkPanel({ blocked }: { blocked: string | null }) {
  const v = usePracticeTalk();
  const pg = usePractice();
  const dock = useDock();
  const real = useForReal();
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { box.current?.scrollTo({ top: box.current.scrollHeight }); }, [v.lines.length, v.phase]);
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = window.setInterval(() => setNow(Date.now()), 15_000); return () => window.clearInterval(t); }, []);
  if (v.phase === "idle" || (v.phase === "error" && !v.guest)) return null;
  const name = real ? "Your guest" : v.guest?.name ?? "Your guest";
  const done = () => { closePractice(); practice.set(false); forReal = false; tell(); };
  const shell = `fixed z-[70] flex flex-col overflow-hidden rounded-2xl border border-[#d0d5dd] bg-white shadow-[0_12px_32px_rgba(16,24,40,0.22)] ${dock ? "" : "inset-x-2 bottom-2 max-h-[70dvh] sm:inset-x-auto sm:bottom-24 sm:right-4 sm:w-[380px]"}`;
  const transcript = (
    <div ref={box} className="min-h-0 flex-1 space-y-2.5 overflow-y-auto px-4 py-3" aria-live="polite" data-testid="practice-transcript">
      {v.lines.length === 0 && <p className="text-sm text-[#667085]">What you both say shows here.</p>}
      {v.lines.map((l, i) => (
        <p key={i} className="text-sm leading-snug">
          <span className="font-bold" style={{ color: l.who === "host" ? NAVY : "#101828" }}>{l.who === "host" ? "You" : name}: </span>
          <span className="text-[#344054]">{l.text}</span>
        </p>
      ))}
    </div>
  );

  if (v.phase === "ended" || v.phase === "error") {
    const crisis = v.message === CRISIS_ENDED;
    const capped = v.message === "You've used this month's practice time.";
    return (
      <div className={shell} style={dock} role="region" aria-label="AI practice guest" data-testid="practice-panel-ended">
        <div className="flex items-start gap-3 border-b border-[#eaecf0] px-4 py-3">
          <div className="min-w-0 flex-1">
            <p className="text-[15px] font-bold text-[#101828]">AI practice guest</p>
            <p className="text-pretty text-sm text-[#475467]">{crisis ? "The practice has stopped." : v.message || "That's the end of this practice."}</p>
          </div>
          <button type="button" onClick={done} aria-label="Close" className="-mr-1 rounded-full p-1 text-[#667085] hover:bg-[#f2f4f7]"><X className="h-5 w-5" /></button>
        </div>
        {transcript}
        <div className="space-y-3 border-t border-[#eaecf0] px-4 py-3">
          {capped && <Note icon={CalendarClock}>Your minutes come back at the start of next month.</Note>}
          {v.lines.length > 0 && <Note icon={Download}>Save the transcript to read it back. It downloads to your computer as a text file. We don't keep a copy, so once you close this it's gone.</Note>}
          <div className="flex flex-wrap justify-end gap-2">
            <Btn onClick={done} testid="practice-done">Done</Btn>
            {v.lines.length > 0 && <Btn solid={NAVY} onClick={downloadPractice} testid="practice-save"><Download className="h-4 w-4" /> Save the transcript</Btn>}
          </div>
        </div>
      </div>
    );
  }

  const head = (
    <div className="flex items-center gap-3 border-b border-[#eaecf0] px-4 py-3">
      {v.guest && <img src={v.guest.face} alt="" className={`h-10 w-10 shrink-0 rounded-full object-cover ${v.phase === "speaking" ? "ring-[3px] ring-[#17b26a] ring-offset-2" : ""}`} />}
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-bold text-[#101828]">{name} · AI practice guest</p>
        <p className="truncate text-xs text-[#475467]">Only you hear them</p>
      </div>
      <Btn solid={RED} onClick={() => (v.phase === "ready" ? done() : void stopPractice().then(() => markEnded("That's the end of this practice.")))} testid="practice-end"><Square className="h-4 w-4" /> End</Btn>
    </div>
  );

  // Ready: the guest is in the studio, nothing is heard, sent or counted until Start conversation.
  if (v.phase === "ready") {
    const why = blocked ?? (pg.back ? `${name === "Your guest" ? "Your guest is" : `${name} is`} backstage. Press On stage on ${name === "Your guest" ? "their" : "the"} card first.` : null);
    return (
      <div className={shell} style={dock} role="region" aria-label="AI practice guest" data-testid="practice-panel-ready">
        {head}
        <div className="space-y-3 px-4 py-4">
          <p className="text-pretty text-sm text-[#344054]">Nothing is heard or counted until you start.</p>
          <button type="button" disabled={!!why} onClick={() => void beginPractice()} className="flex h-11 w-full items-center justify-center gap-2 rounded-xl text-[15px] font-bold text-white disabled:opacity-45" style={{ background: NAVY }} data-testid="practice-begin">
            <Mic className="h-5 w-5" /> Start conversation
          </button>
          {why && <p className="text-pretty text-[13px] text-[#475467]" data-testid="practice-begin-why">{why}</p>}
        </div>
        <div className="flex items-center justify-between gap-3 border-t border-[#eaecf0] px-4 py-2.5 text-[13px] tabular-nums text-[#475467]">
          <span>Use headphones</span>
          <span>{v.minutesLeft !== null ? `${v.minutesLeft} min left this month` : ""}</span>
        </div>
      </div>
    );
  }

  const st = v.phase === "paused"
    ? { icon: ArrowDownToLine, title: `${name} is backstage`, line: `${name === "Your guest" ? "They" : name} can't hear you. Press On stage to keep talking.`, bar: "#fff", ink: "#101828", tint: "#667085" }
    : v.phase === "speaking"
    ? { icon: Volume2, title: `${name} is talking`, line: `Wait for ${name === "Your guest" ? "them" : name} to finish, then it's your turn.`, bar: "#fff", ink: "#101828", tint: "#079455" }
    : v.phase === "thinking"
      ? { icon: Loader2, title: `${name} is thinking`, line: "A second or two.", bar: "#fff", ink: "#101828", tint: NAVY }
      : v.phase === "starting"
        ? { icon: Loader2, title: "Getting ready", line: "Allow your microphone if your browser asks.", bar: "#fff", ink: "#101828", tint: NAVY }
        : { icon: Mic, title: "Your turn", line: `Talk when you're ready. ${name === "Your guest" ? "Your guest answers" : `${name} answers`} when you pause.`, bar: NAVY, ink: "#fff", tint: "#fff" };
  const goLeft = v.endsAt ? Math.max(0, Math.ceil((v.endsAt - now) / 60_000)) : null;
  return (
    <div className={shell} style={dock} role="region" aria-label="AI practice guest" data-testid="practice-panel">
      {head}
      <div className="flex items-center gap-3 border-b border-[#eaecf0] px-4 py-3" style={{ background: st.bar, color: st.ink }} data-testid={`practice-phase-${v.phase}`}>
        <st.icon className={`h-5 w-5 shrink-0 ${st.icon === Loader2 ? "animate-spin" : ""}`} style={{ color: st.tint }} />
        <div className="min-w-0">
          <p className="text-[15px] font-bold">{st.title}</p>
          <p className="text-pretty text-[13px] opacity-85">{v.message || st.line}</p>
        </div>
      </div>
      {transcript}
      <div className="flex items-center justify-between gap-3 border-t border-[#eaecf0] px-4 py-2.5 text-[13px] tabular-nums text-[#475467]">
        <span>{goLeft !== null ? `${goLeft} min left in this go` : ""}</span>
        <span>{v.minutesLeft !== null ? `${v.minutesLeft} min left this month` : ""}</span>
      </div>
    </div>
  );
}

/** Everything the host's page needs: the card that's open and the panel. Rendered once by My Studio for the owner. */
export function PracticeTalk({ blocked, micId }: { blocked: string | null; micId?: () => string | undefined }) {
  const { data: me } = usePracticeMe();
  const c = useCard();
  // Leaving the studio stops the guest's voice and the mic copy.
  useEffect(() => () => { void endPracticeTalk(); }, []);
  // Backstage pauses the talk; on stage again, it listens (Andrew, 19 Dec).
  const pg = usePractice();
  useEffect(() => { pausePractice(pg.on && pg.back); }, [pg.on, pg.back]);
  if (!me?.on) return null;
  return (
    <>
      {c === "start" && <StartCard me={me} blocked={blocked} micId={micId} />}
      {c === "cap" && <CapCard />}
      <TalkPanel blocked={blocked} />
    </>
  );
}
