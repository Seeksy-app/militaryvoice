// The studio's teleprompter (Andrew, 21 Nov: "review Streamyard and mirror the features").
//
// The script is the studio's Notes. When it's switched on, the script scrolls in a window on YOUR screen
// only (over your stage to start; move it, resize it or fill the screen). It's plain page content on this screen, never a track or room data, and the recorded
// and streamed picture is drawn by a different page (/room/composite), so it can't reach the
// program, the recording or anyone else's view.
import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { keepsMost } from "@shared/studioText";
import { firstName, useBriefAllowance } from "@/components/GuestBrief";
import { briefScript } from "@/lib/briefScript";
import { apiRequest } from "@/lib/queryClient";
import type { BriefView } from "@shared/guestBrief";
import { Check, ChevronDown, FileText, GripVertical, Loader2, Maximize2, Minimize2, Minus, Pause, PenLine, PictureInPicture2, Play, Plus, RotateCcw, Trash2, UserRound, X } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";

/** rect: where the window sits, as shares of the browser window (none = over the stage); full: fills the screen. */
type Prefs = { on: boolean; size: number; speed: number; rect?: { x: number; y: number; w: number; h: number } | null; full?: boolean };
const PREFS: Prefs = { on: false, size: 32, speed: 4 };
const SIZES = [20, 24, 28, 32, 40, 48, 56, 64, 72, 88];

const read = <T,>(k: string, d: T): T => { try { const v = localStorage.getItem(k); return v === null ? d : (JSON.parse(v) as T); } catch { return d; } };
const write = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private window */ } window.dispatchEvent(new CustomEvent("mv-studio-store", { detail: k })); };

/** One value kept per studio on this computer, shared by every part of the page that uses the same key. */
function useStored<T>(k: string, d: T): [T, (v: T) => void] {
  const [v, setV] = useState<T>(() => read(k, d));
  useEffect(() => {
    setV(read(k, d));
    const on = (e: Event) => { if ((e as CustomEvent).detail === k) setV(read(k, d)); };
    window.addEventListener("mv-studio-store", on);
    return () => window.removeEventListener("mv-studio-store", on);
  }, [k]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = useCallback((x: T) => { setV(x); write(k, x); }, [k]);
  return [v, set];
}

export type NotesSync = "" | "saving" | "saved" | "error";
const NOTES_URL = "/api/host/my-studio/notes";
/** This window, so the studio can tell its saves from another window's. */
const WIN = Math.random().toString(36).slice(2, 12);
const zone = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone; } catch { return ""; } };

/** Said after the room was given a saved studio, or saved as a new one, so Notes know whose they are from then on. */
export const notesStudioChanged = () => window.dispatchEvent(new Event("mv-notes-studio"));

type Waiting = { text: string; setup: string; keep?: boolean };
type FromServer = { text?: string; at?: string; setup?: string; active?: string; replaced?: { name: string; text: string } };
/** Text that isn't in Notes any more, for Put it back. `kept`: it was another window's, and it's a script now. `script`: the one it was on. */
export type NotesSwap = { text: string; kept: boolean; script?: string } | null;
/** Which saved script is in Notes, per studio, on this computer (ScriptsBar). */
const markKey = (roomKey: string, setup: string) => `mv-prompter-script-${setup ? `${roomKey}-${setup}` : roomKey}`;

/**
 * The studio's notes, which are also the teleprompter's script. The old key held a plain string.
 * With `server` (the owner), they're saved to the studio too (PM, 21 Nov): written ahead on one computer, read live on
 * another. Each saved studio keeps its own (23 Dec, server/studioNotes.ts): the server says which studio the room is in,
 * and every save says which one it was typed in, so a tab left open can't write over another studio's. Nothing shows,
 * and nothing can be typed, until that's known (`ready`): the last studio's script must never flash up or be saved here.
 * This computer's copy is used only when the server can't be reached.
 * Two windows can be open on one studio (23 Dec): each save says which text this window last had, so the server keeps
 * whatever another window wrote as a script, and `swap` says so here, with the way to put it back.
 */
export function useStudioNotes(roomKey: string, server = false): { text: string; setText: (t: string) => void; sync: NotesSync; ready: boolean; key: string; swap: NotesSwap; putBack: () => void; closeSwap: () => void } {
  const base = `mv-room-notes-${roomKey}`;
  const [setup, setSetup] = useState<string | null>(null);
  const open = useRef<string | null>(null);
  const shown = useRef(""); // the text as the studio last gave it, before any typing here
  const keyOf = useCallback((id: string) => (id ? `${base}-${id}` : base), [base]);
  const local = (k: string) => { try { return localStorage.getItem(k) ?? ""; } catch { return ""; } };
  const keep = (k: string, t: string) => { try { localStorage.setItem(k, t); } catch { /* private window */ } };
  // Typed here and not on the server yet, with what the server had then: a window closed a moment after typing, or
  // offline, sends it the next time this studio opens here.
  const unsentKey = useCallback((id: string) => `${keyOf(id)}-unsent`, [keyOf]);
  const [v, setV] = useState(() => (server ? "" : local(base)));
  const now = useRef(v);
  now.current = v;
  const [sync, setSync] = useState<NotesSync>("");
  const [swap, setSwap] = useState<NotesSwap>(null);
  const qc = useQueryClient();
  const seen = useRef<Record<string, string>>({}); // by studio: when the text this window last had was saved
  const count = useRef(0);
  const sending = useRef<Promise<unknown>>(Promise.resolve());
  const pending = useRef<Waiting | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pullRef = useRef<(carry?: boolean) => Promise<void>>(async () => {});

  const send = useCallback(async (p: Waiting, keepalive: boolean) => {
    if (!keepalive && pending.current !== p) return; // something newer is waiting: that one goes
    setSync("saving");
    try {
      const r = await fetch(`${NOTES_URL}/text`, { method: "PUT", credentials: "include", keepalive, headers: { "content-type": "application/json" }, body: JSON.stringify({ ...p, base: seen.current[p.setup] ?? "", win: WIN, n: ++count.current, tz: zone() }) });
      // That studio was deleted in another window: show the one the room is in.
      if (r.status === 404 && ((await r.json().catch(() => ({}))) as { gone?: boolean }).gone) { if (pending.current === p) pending.current = null; setSync(""); void pullRef.current(); return; }
      if (!r.ok) throw new Error(String(r.status));
      const s = (await r.json()) as FromServer;
      if (s.setup !== undefined && s.at) seen.current[s.setup] = s.at;
      try { if (read<{ text?: string } | null>(unsentKey(p.setup), null)?.text === p.text) localStorage.removeItem(unsentKey(p.setup)); } catch { /* private window */ }
      if (s.replaced) { setSwap({ text: s.replaced.text, kept: true }); void qc.invalidateQueries({ queryKey: [SCRIPTS_URL] }); }
      if (pending.current === p) pending.current = null;
      setSync(pending.current === null ? "saved" : "saving");
      // The room is in another studio by now (opened in another window): show that one's.
      if (pending.current === null && s.active !== undefined && s.active !== p.setup) void pullRef.current();
    } catch { setSync("error"); }
  }, [qc, unsentKey]);
  // One at a time, in order; only the page closing doesn't wait.
  const save = useCallback((p: Waiting, keepalive = false) => {
    if (keepalive) return send(p, true);
    const next = sending.current.then(() => send(p, false));
    sending.current = next;
    return next;
  }, [send]);

  // A guest's notes stay on their computer.
  useEffect(() => { if (!server) setV(local(base)); }, [server, base]);

  // The studio's copy: on open, when the window comes back into focus, and when the room's studio changes.
  useEffect(() => {
    if (!server) return;
    if (open.current === null) setV("");
    let gone = false;
    const show = (id: string, t: string) => {
      open.current = id; shown.current = t; setSetup(id); setV(t);
      keep(keyOf(id), t); keep(`${base}-open`, id);
    };
    const pull = async (carry = false) => {
      if (pending.current !== null && !carry) return;
      const before = count.current;
      const stop = new AbortController();
      const t = setTimeout(() => stop.abort(), 8000);
      try {
        const r = await fetch(NOTES_URL, { credentials: "include", cache: "no-store", signal: stop.signal });
        if (!r.ok) throw new Error(String(r.status));
        const s = (await r.json()) as FromServer;
        if (gone) return;
        const id = s.setup ?? "";
        // Saved since we asked: this answer is old.
        if (open.current !== null && count.current !== before && (!carry || open.current === id)) return;
        const typed = pending.current as Waiting | null;
        if (typed !== null) {
          if (!carry || typed.setup === id) return; // the same studio: what's typed is on its way up
          // Typed before the room had its saved studio: it belongs to that one, unless that one has other notes of its own.
          if (typed.setup !== "" || (s.text?.trim() && s.text !== shown.current)) { await save(typed); if (!gone && pending.current === null) { seen.current[id] = s.at ?? ""; show(id, s.text ?? ""); } return; }
          const p = { text: typed.text, setup: id };
          seen.current[id] = s.at ?? "";
          pending.current = p;
          show(id, p.text);
          void save(p);
          return;
        }
        const unsent = open.current !== id ? read<{ text: string; base: string } | null>(unsentKey(id), null) : null;
        if (unsent && typeof unsent.text === "string" && unsent.text !== (s.text ?? "")) {
          if (unsent.base === (s.at ?? "")) {
            const p = { text: unsent.text, setup: id };
            seen.current[id] = s.at ?? "";
            pending.current = p;
            show(id, p.text);
            void save(p);
            return;
          }
          // The studio's notes changed since: those stay, and what was typed here is a script, one press away.
          if (unsent.text.trim()) {
            const name = `Notes from ${new Date().toLocaleDateString("en-US", { month: "short", day: "numeric" })}`;
            const r = await fetch(`${SCRIPTS_URL}/${newId()}`, { method: "PUT", credentials: "include", headers: { "content-type": "application/json" }, body: JSON.stringify({ name, text: unsent.text, tz: zone() }) }).catch(() => null);
            if (r?.ok) { setSwap({ text: unsent.text, kept: true }); void qc.invalidateQueries({ queryKey: [SCRIPTS_URL] }); try { localStorage.removeItem(unsentKey(id)); } catch { /* private window */ } }
          }
          if (gone) return;
          seen.current[id] = s.at ?? "";
          show(id, s.text ?? "");
          setSync("saved");
          return;
        }
        // First time: this computer's notes go up.
        const old = s.at ? "" : local(keyOf(id)) || local(base);
        // Changed in another window since this one last had it, and most of it went: say so, and offer it back.
        const had = open.current === id ? now.current : "";
        if (s.at && had.trim() && had !== (s.text ?? "") && !keepsMost(had, s.text ?? "")) {
          // These words aren't that script's: "Save changes" would write them over it.
          setSwap({ text: had, kept: false, script: read(markKey(roomKey, id), "") }); write(markKey(roomKey, id), "");
        }
        else if (open.current !== id) setSwap(null);
        seen.current[id] = s.at ?? "";
        show(id, s.at ? s.text ?? "" : old);
        if (old.trim()) { const p = { text: old, setup: id }; pending.current = p; void save(p); } else if (s.at) setSync("saved");
      } catch {
        // Offline: this computer's copy of the studio it last had open.
        if (!gone && open.current === null) { const id = local(`${base}-open`); show(id, local(keyOf(id))); }
      } finally { clearTimeout(t); }
    };
    pullRef.current = pull;
    void pull();
    // The saved scripts too: another window may have saved or deleted one.
    const focus = () => { if (document.visibilityState !== "visible") return; if (pending.current !== null && !timer.current) void save(pending.current); else void pull(); void qc.invalidateQueries({ queryKey: [SCRIPTS_URL] }); };
    const changed = () => void pull(true);
    window.addEventListener("focus", focus);
    document.addEventListener("visibilitychange", focus);
    window.addEventListener("mv-notes-studio", changed);
    return () => { gone = true; window.removeEventListener("focus", focus); document.removeEventListener("visibilitychange", focus); window.removeEventListener("mv-notes-studio", changed); };
  }, [server, base, keyOf, save, qc, roomKey, unsentKey]);

  // Anything still waiting goes up when the page closes.
  useEffect(() => {
    if (!server) return;
    const flush = () => { if (pending.current !== null) { if (timer.current) clearTimeout(timer.current); void save(pending.current, true); } };
    window.addEventListener("pagehide", flush);
    return () => { window.removeEventListener("pagehide", flush); flush(); };
  }, [server, save]);

  const setText = useCallback((t: string) => {
    if (!server) { setV(t); keep(base, t); return; }
    const id = open.current;
    if (id === null) return;
    setV(t); keep(keyOf(id), t);
    keep(unsentKey(id), JSON.stringify({ text: t, base: seen.current[id] ?? "" }));
    pending.current = { text: t, setup: id };
    setSync("saving");
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => { timer.current = null; if (pending.current !== null) void save(pending.current); }, 800);
  }, [server, base, keyOf, save, unsentKey]);
  const putBack = useCallback(() => {
    const id = open.current;
    if (!swap || id === null) return;
    const p: Waiting = { text: swap.text, setup: id, keep: true };
    const typed = pending.current;
    if (timer.current) clearTimeout(timer.current);
    setSwap(null); setV(p.text); keep(keyOf(id), p.text); write(markKey(roomKey, id), swap.script ?? "");
    // What's typed and not saved yet goes up first, so it's kept as a script too.
    if (typed) void save(typed);
    void sending.current.then(() => { pending.current = p; return save(p); });
  }, [swap, keyOf, save, roomKey]);
  const closeSwap = useCallback(() => setSwap(null), []);
  return { text: v, setText, sync, ready: !server || setup !== null, key: setup ? `${roomKey}-${setup}` : roomKey, swap, putBack, closeSwap };
}

export const usePrompter = (roomKey: string) => useStored<Prefs>(`mv-prompter-${roomKey}`, PREFS);

/** Speed 1–10 as words a minute: 1 is slow and careful, 10 is fast. */
const wpm = (speed: number) => 70 + speed * 20;
const words = (t: string) => (t.trim() ? t.trim().split(/\s+/).length : 0);
export function readTime(text: string, speed: number): string {
  const min = words(text) / wpm(speed);
  if (min < 1) return "< 1 min read";
  return `About ${Math.round(min)} min read`;
}

/**
 * Saved scripts (Andrew, 22 Nov: "make sure we can save promts"). Notes is the live script; save it under a name,
 * and pick a saved one to put it back in Notes. Kept on the studio, so they're there on any computer. Owner only.
 */
export type StudioScript = { id: string; name: string; text: string; at: string };
const SCRIPTS_URL = "/api/host/my-studio/scripts";
const newId = () => Math.random().toString(36).slice(2, 10);
const firstLine = (t: string) => (t.trim().split("\n")[0] ?? "").replace(/\s+/g, " ").trim().slice(0, 40).replace(/[.,;:]$/, "");

/** One script at a time, by its id (23 Dec): this window's list may be old, so it's never sent. */
async function changeScript(qc: QueryClient, method: "PUT" | "DELETE", id: string, body?: { name: string; text: string; seen?: string }): Promise<StudioScript[]> {
  const r = await fetch(`${SCRIPTS_URL}/${id}`, { method, credentials: "include", headers: { "content-type": "application/json" }, body: body ? JSON.stringify({ ...body, tz: zone() }) : undefined });
  const j = (await r.json().catch(() => ({}))) as { scripts?: StudioScript[]; message?: string };
  if (!r.ok || !j.scripts) throw new Error(j.message || "That didn't save. Try again.");
  qc.setQueryData([SCRIPTS_URL], { scripts: j.scripts });
  return j.scripts;
}
const getScripts = async (): Promise<{ scripts: StudioScript[] }> => { const r = await fetch(SCRIPTS_URL, { credentials: "include", cache: "no-store" }); if (!r.ok) throw new Error("Your scripts didn't load. Try again."); return r.json(); };
const freeName = (list: StudioScript[], name: string) => { let n = name; for (let i = 2; list.some((x) => x.name === n); i++) n = `${name} (${i})`; return n; };

/**
 * Puts words in the teleprompter as a saved script with its own name (the guest brief, Andrew's picks via PM, 23 Dec).
 * What's there is saved first: changes in the script that's open, anything else as a script of its own. Any save that
 * fails stops it, with the teleprompter as it was. `roomKey` is the same key ScriptsBar gets.
 */
export function useOpenAsScript(roomKey: string, text: string, setText: (t: string) => void): (name: string, body: string) => Promise<void> {
  const qc = useQueryClient();
  const now = useRef({ roomKey, text, setText });
  now.current = { roomKey, text, setText };
  return useCallback(async (name, body) => {
    const was = now.current, mark = `mv-prompter-script-${was.roomKey}`;
    let list = (await getScripts()).scripts;
    if (was.text.trim() && !list.some((x) => x.text === was.text)) {
      const open = list.find((x) => x.id === read(mark, ""));
      list = open && keepsMost(open.text, was.text)
        ? await changeScript(qc, "PUT", open.id, { name: open.name, text: was.text, seen: open.at })
        : await changeScript(qc, "PUT", newId(), { name: freeName(list, firstLine(was.text) || "Untitled script"), text: was.text });
    }
    // Put in before and not changed since: that one, not a second copy.
    const same = list.find((x) => x.text === body);
    const id = same?.id ?? newId();
    if (!same) await changeScript(qc, "PUT", id, { name: freeName(list, name.trim().slice(0, 50) || "Guest brief"), text: body });
    if (now.current.text !== was.text || now.current.roomKey !== was.roomKey) throw new Error("Your script changed just now, so we left it alone. Try again.");
    now.current.setText(body);
    write(mark, id);
  }, [qc]);
}

type PrompterGuest = { inviteId: number | null; bookingId: number | null; name: string; whenIso: string; brief: BriefView | null; intro: string;
  /** What was written on their booking, "" when nothing was; `answered`: they sent the invite's answers. */
  note?: string; answered?: boolean };
const guestKey = (g: PrompterGuest) => (g.inviteId ? `i${g.inviteId}` : `b${g.bookingId}`);
const guestWhen = (iso: string, time = true) => { const d = new Date(iso); return iso && !Number.isNaN(d.getTime()) ? d.toLocaleString(undefined, { ...(time ? { weekday: "short", hour: "numeric", minute: "2-digit" } as const : {}), month: "short", day: "numeric" }) : ""; };
const plainError = (e: unknown) => { const m = String((e as Error)?.message ?? "").replace(/^\d+:\s*/, ""); try { return String((JSON.parse(m) as { message?: string }).message || m); } catch { return m || "Try again in a moment."; } };

/**
 * "Write my introduction" (Andrew via PM, 24 Dec): pick the guest, and it's written from what they told us and their guest
 * brief. One that's already written opens as it is, or is written again only when asked. Leaving while it's being written loses
 * nothing: it's kept with the guest.
 */
function IntroAsk({ guests, saving, open, close }: { guests: PrompterGuest[]; saving: boolean; open: (g: PrompterGuest, text: string) => Promise<void>; close: () => void }) {
  const qc = useQueryClient();
  const [who, setWho] = useState(guestKey(guests[0]));
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const here = useRef(true);
  useEffect(() => { here.current = true; return () => { here.current = false; }; }, []);
  const g = guests.find((x) => guestKey(x) === who) ?? guests[0];
  const go = async (again: boolean) => {
    setBusy(again || !g.intro ? "write" : "open"); setErr("");
    try {
      const text = g.intro && !again ? g.intro : String(((await (await apiRequest("POST", "/api/host/guest-intro", { inviteId: g.inviteId, bookingId: g.bookingId })).json()) as { text?: string }).text ?? "");
      void qc.invalidateQueries({ queryKey: ["/api/host/guest-briefs"] });
      if (!here.current) return;
      if (!text) throw new Error("We couldn't write it this time. Try again in a moment.");
      await open(g, text);
      if (here.current) close();
    } catch (e) { if (here.current) { setErr(plainError(e)); setBusy(""); } }
  };
  const spin = <Loader2 className="h-3.5 w-3.5 animate-spin" />;
  return (
    <div className="relative rounded-xl border border-[#d0d5dd] bg-white p-3 text-[13px] text-[#344054]" data-testid="intro-ask">
      <button type="button" onClick={close} aria-label="Cancel" title="Cancel" className="absolute right-1.5 top-1.5 flex h-7 w-7 items-center justify-center rounded-lg text-[#667085] hover:bg-[#f2f4f7]"><X className="h-4 w-4" /></button>
      <label className="block pr-7 text-[14px] font-semibold text-[#101828]" htmlFor="intro-who">Who are you introducing?</label>
      <select id="intro-who" value={guestKey(g)} disabled={!!busy} onChange={(e) => { setWho(e.target.value); setErr(""); }} className="mt-2 h-9 w-full rounded-lg border border-[#d0d5dd] bg-white px-2 text-[14px] text-[#101828] outline-none focus:border-[#053877] focus:ring-2 focus:ring-[#053877]/15" data-testid="intro-who">
        {guests.map((x) => <option key={guestKey(x)} value={guestKey(x)}>{[x.name || "Your guest", guestWhen(x.whenIso, false)].filter(Boolean).join(", ")}</option>)}
      </select>
      <p className="mt-2 leading-snug [text-wrap:pretty]" role="status">{busy === "write" ? "Writing it now. This takes a few seconds." : g.intro ? `You already have an introduction for ${firstName(g.name || "this guest")}.` : "About a minute long, from their answers and guest brief. You can change any word."}{saving && !busy && " We'll save your open script first."}</p>
      <div className="mt-2.5 flex flex-wrap items-center gap-2">
        <button type="button" disabled={!!busy} onClick={() => void go(false)} className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#053877] px-3 text-[13px] font-bold text-white disabled:opacity-60" data-testid="intro-go">{busy && (busy === "open" || !g.intro) && spin}{g.intro ? "Open it" : "Write it"}</button>
        {g.intro && <button type="button" disabled={!!busy} onClick={() => void go(true)} className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-white px-3 text-[13px] font-semibold text-[#344054] ring-1 ring-[#d0d5dd] hover:bg-[#f9fafb] disabled:opacity-60" data-testid="intro-again">{busy === "write" && spin}Write a new one</button>}
      </div>
      {err && <p className="mt-2 text-[12px] text-[#b42318]" role="alert">{err}</p>}
    </div>
  );
}

export function ScriptsBar({ roomKey, text, setText }: { roomKey: string; text: string; setText: (t: string) => void }) {
  const qc = useQueryClient();
  const q = useQuery<{ scripts: StudioScript[] }>({
    queryKey: [SCRIPTS_URL],
    queryFn: getScripts,
  });
  const list = q.data?.scripts ?? [];
  const [currentId, setCurrentId] = useStored<string>(`mv-prompter-script-${roomKey}`, "");
  const current = list.find((x) => x.id === currentId);
  // Which script is in Notes is kept per saved studio (it was one for all of them, so "Save changes" could write this
  // studio's words over another's script). One that opens with a saved script's exact words is on that script; only
  // looked at once, as the panel opens, never while typing.
  const looked = useRef(false);
  useEffect(() => {
    if (looked.current || !q.data) return;
    looked.current = true;
    const match = !current && text.trim() ? list.find((x) => x.text === text) : undefined;
    if (match) setCurrentId(match.id);
  }, [q.data]); // eslint-disable-line react-hooks/exhaustive-deps
  const [naming, setNaming] = useState<string | null>(null); // the name being typed, when saving a new one
  const [asking, setAsking] = useState<StudioScript | null>(null); // "Replace your notes?" for this script
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [sure, setSure] = useState<string>(""); // the script a Delete is waiting to be confirmed for
  const [then, setThen] = useState<StudioScript | "blank" | null>(null); // put this in Notes once the new one is saved
  const [over, setOver] = useState(false); // "Replace what's in this script?": most of it would go

  const change = async (method: "PUT" | "DELETE", id: string, body?: { name: string; text: string; seen?: string }) => {
    setBusy(true); setErr("");
    try {
      return await changeScript(qc, method, id, body);
    } catch (e) { setErr((e as Error).message); return null; } finally { setBusy(false); }
  };
  const saveNew = async () => {
    const name = (naming ?? "").trim() || firstLine(text) || "Untitled script";
    const id = newId();
    if (await change("PUT", id, { name, text })) { setCurrentId(id); setNaming(null); if (then) { if (then === "blank") clear(); else use(then); setThen(null); } }
  };
  // Cleared and written again: that's a new script, so it never goes over the open one without asking.
  const rewritten = !!current && !keepsMost(current.text, text);
  const saveChanges = async () => !!current && !!(await change("PUT", current.id, { name: current.name, text, seen: current.at }));
  const clear = () => { setCurrentId(""); setText(""); setAsking(null); setOver(false); };
  // What's there is kept first: changes in the script that's open, anything else as a script of its own.
  const blank = async () => {
    if (!text.trim() || list.some((x) => x.text === text)) return clear();
    if (current && !rewritten) { if (await saveChanges()) clear(); return; }
    setThen("blank"); setNaming(firstLine(text));
  };
  const use = (x: StudioScript) => { setText(x.text); setCurrentId(x.id); setAsking(null); };
  const pick = (x: StudioScript) => {
    const kept = !text.trim() || text === x.text || list.some((y) => y.text === text);
    if (kept) use(x); else setAsking(x);
  };
  const remove = async (x: StudioScript) => { if (await change("DELETE", x.id) && currentId === x.id) setCurrentId(""); setSure(""); };

  // Every upcoming guest, soonest first (Andrew via PM, 24 Dec), and "Write my introduction". Their brief opens as the
  // script; with no brief, what was written on their booking; with neither, they're listed and say so. Earlier guests (or
  // ones with no date) stay in the list only when there's something to open.
  const briefsOn = useBriefAllowance().data?.on === true;
  const gq = useQuery<{ intro: boolean; guests: PrompterGuest[] }>({ queryKey: ["/api/host/guest-briefs"], staleTime: 30_000, retry: false, queryFn: async () => (await apiRequest("GET", "/api/host/guest-briefs")).json() });
  const guests = gq.data?.guests ?? [];
  const rows = guests.map((g) => {
    const brief = briefsOn ? briefScript(g.brief) : "";
    const at = Date.parse(g.whenIso);
    // No time yet is still upcoming (the list sends those right after the dated ones).
    return { g, body: brief || (g.note ?? "").trim(), fromNote: !brief && !!(g.note ?? "").trim(), soon: !g.whenIso || at >= Date.now() - 3600_000 };
  });
  const upcoming = rows.filter((x) => x.soon), others = rows.filter((x) => !x.soon && x.body);
  // An introduction needs something to be written from. A guest we know nothing about isn't offered (the server says so too).
  const introFor = guests.filter((g) => g.answered !== false || !!(g.brief || g.intro || (!g.inviteId && g.note)));
  const canIntro = gq.data?.intro === true && introFor.length > 0;
  const [introducing, setIntroducing] = useState(false);
  const openAs = useOpenAsScript(roomKey, text, setText);
  const putGuest = async (name: string, body: string) => {
    setBusy(true); setErr("");
    try { await openAs(name || "Guest brief", body); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };

  // Nothing to save in an empty box: it would only empty the script.
  const changed = !!current && !!text.trim() && text !== current.text;
  const unsaved = changed || (!current && !!text.trim() && !list.some((x) => x.text === text));
  const first = unsaved && <span className="block text-[12px] text-[#667085] dark:text-white/70">We'll save this script first.</span>;
  const ghost = "inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[13px] font-semibold";
  return (
    <div className="mx-4 mt-3" data-testid="scripts-bar">
      {naming !== null ? (
        <form onSubmit={(e) => { e.preventDefault(); void saveNew(); }} className="flex items-center gap-2">
          <input autoFocus value={naming} onChange={(e) => setNaming(e.target.value)} maxLength={60} placeholder="Name this script" aria-label="Script name" className="h-9 min-w-0 flex-1 rounded-lg border border-[#d0d5dd] px-3 text-[14px] outline-none focus:border-[#053877] focus:ring-2 focus:ring-[#053877]/15" data-testid="script-name" />
          <button type="submit" disabled={busy} className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#053877] px-3.5 text-[13px] font-bold text-white disabled:opacity-60" data-testid="script-save-new">{busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}Save</button>
          <button type="button" onClick={() => { setNaming(null); setThen(null); }} className="h-9 px-1.5 text-[13px] font-semibold text-[#475467] hover:text-[#101828]">Cancel</button>
        </form>
      ) : introducing && canIntro ? (
        <IntroAsk guests={introFor} saving={unsaved} close={() => setIntroducing(false)} open={(g, t) => openAs(`Introducing ${g.name || "my guest"}`, t)} />
      ) : asking ? (
        <div className="relative rounded-xl border border-[#fedf89] bg-[#fffaeb] p-3 text-[13px] text-[#7a2e0e]" data-testid="script-replace-ask">
          <button type="button" onClick={() => setAsking(null)} aria-label="Cancel" title="Cancel" className="absolute right-1.5 top-1.5 flex h-7 w-7 items-center justify-center rounded-lg text-[#667085] hover:bg-[#fef0c7]"><X className="h-4 w-4" /></button>
          <p className="pr-6">Open <b>{asking.name}</b>? What's here now isn't saved.</p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => { const x = asking; setAsking(null); if (current && !rewritten) void saveChanges().then((ok) => { if (ok) use(x); }); else { setThen(x); setNaming(firstLine(text)); } }} className="h-8 rounded-lg bg-[#053877] px-3 text-[13px] font-bold text-white">Save this first</button>
            <button type="button" onClick={() => use(asking)} className="h-8 rounded-lg bg-white px-3 text-[13px] font-semibold text-[#344054] ring-1 ring-[#d0d5dd]" data-testid="script-replace">Replace it</button>
          </div>
        </div>
      ) : over && current ? (
        <div className="relative rounded-xl border border-[#fedf89] bg-[#fffaeb] p-3 text-[13px] text-[#7a2e0e]" data-testid="script-over-ask">
          <button type="button" onClick={() => setOver(false)} aria-label="Cancel" title="Cancel" className="absolute right-1.5 top-1.5 flex h-7 w-7 items-center justify-center rounded-lg text-[#667085] hover:bg-[#fef0c7]"><X className="h-4 w-4" /></button>
          <p className="pr-6">These are new words. Save them over <b>{current.name}</b>, or as a new script?</p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => { setOver(false); setNaming(firstLine(text)); }} className="h-8 rounded-lg bg-[#053877] px-3 text-[13px] font-bold text-white" data-testid="script-over-new">New script</button>
            <button type="button" disabled={busy} onClick={() => void saveChanges().then((ok) => { if (ok) setOver(false); })} className="h-8 rounded-lg bg-white px-3 text-[13px] font-semibold text-[#344054] ring-1 ring-[#d0d5dd] disabled:opacity-60" data-testid="script-over-yes">Save over it</button>
          </div>
        </div>
      ) : (
        <div className={`flex items-center gap-1.5 ${current ? "" : "flex-wrap"}`}>
            <DropdownMenu onOpenChange={(o) => { if (!o) setSure(""); }}>
              <DropdownMenuTrigger asChild>
                <button type="button" className={`${ghost} min-w-0 border border-[#d0d5dd] bg-white text-[#344054] hover:bg-[#f9fafb]`} aria-label={current ? undefined : `Scripts, ${list.length} saved`} data-testid="scripts-open">
                  <FileText className="h-4 w-4 shrink-0" />
                  <span className="truncate">{current ? current.name : "Scripts"}</span>
                  {!current && list.length > 0 && <span className="text-[#667085]">{list.length}</span>}
                  <ChevronDown className="h-3.5 w-3.5 shrink-0" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="w-72" data-testid="scripts-menu">
                <DropdownMenuLabel className="text-[12px] font-semibold text-[#667085] dark:text-white/70">{list.length ? "Pick a script to open it" : "No saved scripts yet"}</DropdownMenuLabel>
                <DropdownMenuSeparator />
                {/* A long list scrolls by itself, so the guest briefs under it stay in reach. */}
                <div className="max-h-[148px] overflow-y-auto">
                {list.map((x) => (
                  <DropdownMenuItem key={x.id} onSelect={() => pick(x)} className="group gap-2 pr-1" data-testid={`script-${x.id}`}>
                    {x.id === currentId ? <Check className="h-4 w-4 shrink-0 text-[#053877] dark:text-white" /> : <FileText className="h-4 w-4 shrink-0 text-[#98a2b3] dark:text-white/70" />}
                    <span className="min-w-0 flex-1 truncate">{x.name}</span>
                    {sure === x.id ? (
                      <button type="button" onClick={(e) => { e.preventDefault(); e.stopPropagation(); void remove(x); }} className="rounded-md bg-[#d92d20] px-2 py-0.5 text-[12px] font-bold text-white" data-testid={`script-delete-yes-${x.id}`}>Delete</button>
                    ) : (
                      <button type="button" onClick={(e) => { e.preventDefault(); e.stopPropagation(); setSure(x.id); }} aria-label={`Delete ${x.name}`} className="rounded-md p-1 text-[#101828] hover:text-[#b42318] dark:text-white dark:hover:text-[#fda29b]" data-testid={`script-delete-${x.id}`}><Trash2 className="h-4 w-4" /></button>
                    )}
                  </DropdownMenuItem>
                ))}
                </div>
                {list.length > 0 && <DropdownMenuSeparator />}
                {text.trim() && current && <DropdownMenuItem onSelect={() => setNaming("")} className="gap-2" data-testid="script-save-as-new"><Plus className="h-4 w-4" /> Save as a new script</DropdownMenuItem>}
                {text.trim() && !current && <DropdownMenuItem onSelect={() => setNaming(firstLine(text))} className="gap-2" data-testid="script-save-as-menu"><Plus className="h-4 w-4" /> Save this as a script</DropdownMenuItem>}
                <DropdownMenuItem onSelect={() => void blank()} className="items-start gap-2" data-testid="script-new">
                  <FileText className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>Start a blank script{first}</span>
                </DropdownMenuItem>
                {canIntro && <DropdownMenuItem onSelect={() => { setErr(""); setIntroducing(true); }} className="gap-2" data-testid="script-intro"><PenLine className="h-4 w-4" /> Write my introduction</DropdownMenuItem>}
                {[{ id: "upcoming", title: "Upcoming guests", list: upcoming }, { id: "others", title: "Other guests", list: others }].filter((x) => x.list.length > 0).map((part, n) => (
                  <Fragment key={part.id}>
                    <DropdownMenuSeparator />
                    <div role="group" aria-labelledby={`prompter-${part.id}`} data-testid={`prompter-${part.id}`}>
                      <DropdownMenuLabel id={`prompter-${part.id}`} className="text-[12px] font-semibold text-[#667085] dark:text-white/70">{part.title}{n === 0 && unsaved && <span className="block font-normal">We'll save this script first.</span>}</DropdownMenuLabel>
                      {/* A long list scrolls by itself, like the scripts above it. */}
                      <div className="max-h-[186px] overflow-y-auto">
                        {part.list.map(({ g, body, fromNote }) => (
                          <DropdownMenuItem key={guestKey(g)} disabled={busy || !body} onSelect={() => void putGuest(g.name, body)} className="items-start gap-2 data-[disabled]:opacity-100" data-testid={`prompter-guest-${guestKey(g)}`}>
                            {body && body === text ? <Check className="mt-0.5 h-4 w-4 shrink-0 text-[#053877] dark:text-white" /> : <UserRound className="mt-0.5 h-4 w-4 shrink-0 text-[#98a2b3] dark:text-white/70" />}
                            <span className="min-w-0 flex-1">
                              <span className="block truncate">{g.name || "Your guest"}</span>
                              <span className="block text-[12px] text-[#667085] dark:text-white/70">{[g.whenIso ? guestWhen(g.whenIso) : "No time yet", !body ? "No note yet" : fromNote ? "Booking note" : ""].filter(Boolean).join(" · ")}</span>
                            </span>
                          </DropdownMenuItem>
                        ))}
                      </div>
                    </div>
                  </Fragment>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          {changed ? (
            <button type="button" disabled={busy} onClick={() => { if (rewritten) setOver(true); else void saveChanges(); }} className={`${ghost} shrink-0 whitespace-nowrap bg-[#053877] text-white disabled:opacity-60`} data-testid="script-save-changes">{busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}Save changes</button>
          ) : current && text.trim() ? (
            <span className="inline-flex shrink-0 items-center gap-1 px-1 text-[12px] text-[#667085]" data-testid="script-saved"><Check className="h-3.5 w-3.5" />Saved</span>
          ) : text.trim() ? (
            <button type="button" onClick={() => setNaming(firstLine(text))} className={`${ghost} shrink-0 whitespace-nowrap border border-[#d0d5dd] bg-white text-[#344054] hover:bg-[#f9fafb]`} data-testid="script-save-as">
              Save as script
            </button>
          ) : null}
        </div>
      )}
      {err && <p className="mt-1.5 text-[12px] text-[#b42318]">{err}</p>}
    </div>
  );
}

/** One line, when another window changed these notes: the other text is safe, and can come back. */
export function NotesSwapLine({ swap, putBack, close }: { swap: NotesSwap; putBack: () => void; close: () => void }) {
  if (!swap) return null;
  return (
    <div className="mx-4 mt-3 flex items-center gap-1.5 text-[13px] text-[#344054]" role="status" data-testid="notes-swap">
      <p className="min-w-0 flex-1 text-balance leading-snug">{swap.kept ? "The other window's words are in Scripts." : "Another window changed this script."}</p>
      <button type="button" onClick={putBack} className="h-8 shrink-0 whitespace-nowrap rounded-lg px-2 font-semibold text-[#053877] ring-1 ring-[#d0d5dd] hover:bg-[#f9fafb]" data-testid="notes-put-back">Put it back</button>
      <button type="button" onClick={close} aria-label="Close this note" title="Close" className="flex h-8 w-7 shrink-0 items-center justify-center rounded-lg text-[#667085] hover:bg-[#f2f4f7]" data-testid="notes-swap-close"><X className="h-4 w-4" /></button>
    </div>
  );
}

/** The switch, tip and speed in Notes. */
export function PrompterSwitch({ roomKey, text }: { roomKey: string; text: string }) {
  const [p, setP] = usePrompter(roomKey);
  const [tip, setTip] = useState(false);
  return (
    <div className="mx-4 mt-3 rounded-xl border border-[#e4e7ec] bg-[#fcfcfd] p-3" data-testid="prompter-switch-box">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <button type="button" role="switch" aria-checked={p.on} onClick={() => setP({ ...p, on: !p.on })} className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${p.on ? "bg-[#053877]" : "bg-[#d0d5dd]"}`} data-testid="prompter-switch">
          <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-[left] ${p.on ? "left-[22px]" : "left-0.5"}`} />
        </button>
        <span className="text-sm font-semibold">Teleprompter</span>
        <div className="relative">
          <button type="button" onClick={() => setTip(!tip)} onBlur={() => setTip(false)} aria-label="What's the teleprompter?" className="flex h-5 w-5 items-center justify-center rounded-full border border-[#98a2b3] text-[11px] font-bold text-[#475467]">?</button>
          {tip && <div className="absolute left-1/2 top-7 z-30 w-60 -translate-x-1/2 rounded-lg bg-[#101828] p-2.5 text-[12px] leading-snug text-white shadow-lg">Your script scrolls over your own stage, so you can read it while looking at the camera. Only you see it. It's never in the recording or the live show.</div>}
        </div>
        {p.on && <span className="ml-auto whitespace-nowrap text-[12px] text-[#667085]" data-testid="prompter-read-time">{readTime(text, p.speed)}</span>}
      </div>
      {p.on && !text.trim() && <p className="mt-2 text-[12px] text-[#667085]">Type your script below. It shows on your stage as you go.</p>}
    </div>
  );
}

/**
 * The script in its own window, only on this screen (Andrew, 22 Nov: "make the teleprompt more screen? And or let the
 * user pull the corners to resize"). It opens over the whole stage; drag its top bar to move it, pull any corner or
 * edge to resize it, or fill the screen. Where it sits is kept as a share of the window, so it survives a resize.
 */
type Edge = "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw";
const MIN_W = 300, MIN_H = 180, GAP = 12;
type Px = { x: number; y: number; w: number; h: number };
const clampPx = (r: Px, vw: number, vh: number): Px => {
  const w = Math.min(vw, Math.max(MIN_W, r.w)), h = Math.min(vh, Math.max(MIN_H, r.h));
  return { w, h, x: Math.min(vw - w, Math.max(0, r.x)), y: Math.min(vh - h, Math.max(0, r.y)) };
};

export function PrompterOverlay({ roomKey, text }: { roomKey: string; text: string }) {
  const [p, setP] = usePrompter(roomKey);
  const [playing, setPlaying] = useState(false);
  const box = useRef<HTMLDivElement | null>(null);
  const anchor = useRef<HTMLDivElement | null>(null);
  const pos = useRef(0);
  const [stage, setStage] = useState<Px | null>(null);
  const [view, setView] = useState({ w: typeof window === "undefined" ? 1280 : window.innerWidth, h: typeof window === "undefined" ? 800 : window.innerHeight });
  const [live, setLive_] = useState<Px | null>(null); // while dragging or resizing
  const liveRef = useRef<Px | null>(null);
  const setLive = (r: Px | null) => { liveRef.current = r; setLive_(r); };
  const drag = useRef<{ edge: Edge | "move"; sx: number; sy: number; from: Px } | null>(null);

  // Smooth scroll: pixels a second from words a minute and the text size, so the speed reads the same at any size.
  useEffect(() => {
    if (!playing) return;
    let raf = 0, last = performance.now();
    const tick = (t: number) => {
      const el = box.current;
      if (!el) return;
      const dt = Math.min(1, (t - last) / 1000); last = t; // a slow or hidden tab still keeps time
      const n = Math.max(1, words(text));
      const pxPerWord = Math.max(1, el.scrollHeight - el.clientHeight) / n;
      pos.current = Math.min(el.scrollHeight, pos.current + (wpm(p.speed) / 60) * pxPerWord * dt);
      el.scrollTop = pos.current;
      if (el.scrollTop + el.clientHeight >= el.scrollHeight - 1) { setPlaying(false); return; }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, p.speed, text]);

  // Where the stage is, so the window opens over it; and the window's size, for the saved place.
  useEffect(() => {
    if (!p.on) return;
    const measure = () => {
      setView({ w: window.innerWidth, h: window.innerHeight });
      const r = anchor.current?.getBoundingClientRect();
      if (r) setStage({ x: r.left, y: r.top, w: r.width, h: r.height });
    };
    measure();
    const ro = new ResizeObserver(measure);
    if (anchor.current) ro.observe(anchor.current);
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, true);
    return () => { ro.disconnect(); window.removeEventListener("resize", measure); window.removeEventListener("scroll", measure, true); };
  }, [p.on]);

  // Esc leaves full screen.
  useEffect(() => {
    if (!p.on || !p.full) return;
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setP({ ...p, full: false }); };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [p, setP]);

  // A scroll by hand moves the reading point (and isn't fought by the auto-scroll).
  const onScroll = () => { if (!playing && box.current) pos.current = box.current.scrollTop; };
  const restart = () => { pos.current = 0; if (box.current) box.current.scrollTop = 0; };
  const size = (d: number) => { const i = SIZES.indexOf(p.size); const next = SIZES[Math.max(0, Math.min(SIZES.length - 1, (i < 0 ? 3 : i) + d))]; setP({ ...p, size: next }); };

  const anchorEl = <div ref={anchor} className="pointer-events-none absolute inset-0" aria-hidden />;
  if (!p.on) return anchorEl;

  const vw = view.w, vh = view.h;
  const saved: Px | null = p.rect ? { x: p.rect.x * vw, y: p.rect.y * vh, w: p.rect.w * vw, h: p.rect.h * vh } : null;
  const at: Px = clampPx(
    live ?? (p.full ? { x: GAP, y: GAP, w: vw - GAP * 2, h: vh - GAP * 2 } : saved ?? stage ?? { x: GAP, y: GAP, w: Math.min(768, vw - GAP * 2), h: 432 }),
    vw, vh,
  );
  const moved = !!p.rect && !p.full;

  const start = (edge: Edge | "move") => (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    if (edge === "move" && (e.target as HTMLElement).closest("button,input,label")) return;
    e.preventDefault();
    try { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); } catch { /* not a live pointer */ }
    drag.current = { edge, sx: e.clientX, sy: e.clientY, from: at };
    setLive(at);
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.sx, dy = e.clientY - d.sy, f = d.from;
    let r: Px = { ...f };
    if (d.edge === "move") r = { ...f, x: f.x + dx, y: f.y + dy };
    else {
      if (d.edge.includes("e")) r.w = f.w + dx;
      if (d.edge.includes("s")) r.h = f.h + dy;
      if (d.edge.includes("w")) { r.w = Math.max(MIN_W, f.w - dx); r.x = f.x + f.w - r.w; }
      if (d.edge.includes("n")) { r.h = Math.max(MIN_H, f.h - dy); r.y = f.y + f.h - r.h; }
    }
    setLive(clampPx(r, vw, vh));
  };
  const end = () => {
    const d = drag.current, r = liveRef.current;
    drag.current = null;
    if (d && r) setP({ ...p, full: false, rect: { x: r.x / vw, y: r.y / vh, w: r.w / vw, h: r.h / vh } });
    setLive(null);
  };
  const handle = (edge: Edge, cls: string) => (
    <div onPointerDown={start(edge)} onPointerMove={move} onPointerUp={end} onPointerCancel={end} className={`absolute z-10 touch-none ${cls}`} data-testid={`prompter-resize-${edge}`} aria-hidden />
  );

  const btn = "flex h-8 w-8 items-center justify-center rounded-lg text-white hover:bg-white/15 disabled:opacity-40";
  return (<>
    {anchorEl}
    {createPortal(
      <div className={`fixed ${p.full ? "z-[60]" : "z-[45]"} flex flex-col overflow-hidden rounded-2xl border border-white/10 bg-[rgba(4,12,32,0.84)] text-white shadow-[0_18px_48px_rgba(0,0,0,0.35)] backdrop-blur-[2px]`} style={{ left: at.x, top: at.y, width: at.w, height: at.h }} data-testid="prompter" role="dialog" aria-label="Teleprompter">
        <div onPointerDown={start("move")} onPointerMove={move} onPointerUp={end} onPointerCancel={end} onDoubleClick={() => setP({ ...p, full: false, rect: null })} className={`flex shrink-0 touch-none flex-wrap items-center gap-x-1 gap-y-0.5 border-b border-white/10 px-2.5 py-1.5 ${live && drag.current?.edge === "move" ? "cursor-grabbing" : "cursor-grab"}`} data-testid="prompter-bar" title="Drag to move. Pull a corner to resize.">
          <GripVertical className="h-4 w-4 shrink-0 text-white/45" aria-hidden />
          <span className="mr-1 whitespace-nowrap rounded-full bg-white/15 px-2 py-0.5 text-[11px] font-semibold" data-testid="prompter-only-you">{at.w >= 480 ? "Only visible to you" : "Only you"}</span>
          <button type="button" onClick={() => size(-1)} disabled={p.size === SIZES[0]} className={btn} aria-label="Smaller text"><span className="text-[12px] font-bold">A</span><Minus className="h-3 w-3" /></button>
          <button type="button" onClick={() => size(1)} disabled={p.size === SIZES[SIZES.length - 1]} className={btn} aria-label="Bigger text"><span className="text-[15px] font-bold">A</span><Plus className="h-3 w-3" /></button>
          <div className="mx-1 h-5 w-px bg-white/15" />
          <button type="button" onClick={() => setPlaying(!playing)} disabled={!text.trim()} className={btn} aria-label={playing ? "Pause" : "Play"} data-testid="prompter-play">{playing ? <Pause className="h-4 w-4 fill-current" /> : <Play className="h-4 w-4 fill-current" />}</button>
          <button type="button" onClick={restart} className={btn} aria-label="Back to the start" data-testid="prompter-restart"><RotateCcw className="h-4 w-4" /></button>
          <label className="ml-1 flex min-w-0 items-center gap-2 text-[12px] text-white/80">
            <span className="hidden sm:inline">Speed</span>
            <input type="range" min={1} max={10} step={1} value={p.speed} onChange={(e) => setP({ ...p, speed: Number(e.target.value) })} className="w-20 accent-[#F0A71F] sm:w-24" aria-label="Scroll speed" data-testid="prompter-speed" />
            <span className="w-4 tabular-nums">{p.speed}</span>
          </label>
          <span className="ml-auto hidden whitespace-nowrap pl-2 text-[12px] text-white/70 md:inline">{at.w >= 640 ? readTime(text, p.speed) : ""}</span>
          {moved && <button type="button" onClick={() => setP({ ...p, rect: null, full: false })} className={`${btn} ml-auto md:ml-0`} aria-label="Back over my stage" title="Back over my stage" data-testid="prompter-reset"><PictureInPicture2 className="h-4 w-4" /></button>}
          <button type="button" onClick={() => setP({ ...p, full: !p.full })} className={`${btn} ${moved ? "" : "ml-auto md:ml-0"}`} aria-label={p.full ? "Smaller" : "Fill the screen"} title={p.full ? "Smaller (Esc)" : "Fill the screen"} data-testid="prompter-full">{p.full ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}</button>
          <button type="button" onClick={() => { setPlaying(false); setP({ ...p, on: false }); }} className={btn} aria-label="Turn the teleprompter off"><X className="h-4 w-4" /></button>
        </div>
        <div ref={box} onScroll={onScroll} className="relative min-h-0 flex-1 overflow-y-auto px-[6%] pb-[40%] pt-4" style={{ scrollbarWidth: "none" }}>
          {text.trim()
            ? <p className="whitespace-pre-wrap text-center font-semibold leading-[1.35]" style={{ fontSize: p.size }} data-testid="prompter-text">{text}</p>
            : <p className="pt-6 text-center text-[15px] text-white/70">Type your script in the Teleprompter panel, and it shows here.</p>}
        </div>
        {/* Pull any corner or edge to resize. The corners show a small mark so they're easy to find. */}
        {handle("n", "inset-x-4 top-0 h-1.5 cursor-ns-resize")}
        {handle("s", "inset-x-4 bottom-0 h-2 cursor-ns-resize")}
        {handle("w", "inset-y-4 left-0 w-2 cursor-ew-resize")}
        {handle("e", "inset-y-4 right-0 w-2 cursor-ew-resize")}
        {handle("nw", "left-0 top-0 h-4 w-4 cursor-nwse-resize")}
        {handle("ne", "right-0 top-0 h-4 w-4 cursor-nesw-resize")}
        {handle("sw", "bottom-0 left-0 h-5 w-5 cursor-nesw-resize")}
        {handle("se", "bottom-0 right-0 h-5 w-5 cursor-nwse-resize")}
        <span className="pointer-events-none absolute bottom-1.5 right-1.5 h-3 w-3 border-b-2 border-r-2 border-white/50" aria-hidden />
        <span className="pointer-events-none absolute bottom-1.5 left-1.5 h-3 w-3 border-b-2 border-l-2 border-white/50" aria-hidden />
      </div>,
      document.body,
    )}
  </>);
}

/** "New: Teleprompter", once per computer. */
export function PrompterNews({ onOpen }: { onOpen: () => void }) {
  const [seen, setSeen] = useStored<boolean>("mv-news-teleprompter", false);
  if (seen) return null;
  return (
    <div className="mt-3 hidden w-full max-w-[768px] shrink-0 items-center gap-3 rounded-xl border border-[#d0d5dd] bg-white px-4 py-2.5 lg:flex" data-testid="prompter-news">
      <span className="shrink-0 text-[13px] font-bold text-[#9A6700]">New</span>
      <p className="min-w-0 flex-1 text-[13px] text-[#1d2939]"><span className="font-bold">Teleprompter.</span> Your script scrolls over your own stage while you talk. Only you see it.</p>
      <button type="button" onClick={() => { setSeen(true); onOpen(); }} className="shrink-0 text-[13px] font-bold text-[#053877] hover:underline">Try it</button>
      <button type="button" onClick={() => setSeen(true)} className="h-8 shrink-0 rounded-lg bg-white px-3 text-[13px] font-semibold text-[#344054] ring-1 ring-[#d0d5dd] hover:bg-[#f9fafb]" data-testid="prompter-news-ok">Got it</button>
    </div>
  );
}
