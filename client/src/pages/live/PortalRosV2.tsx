import { useEffect, useState, type ReactNode } from "react";
import { AlertTriangle, Image as ImageIcon, Plus } from "lucide-react";
import type { MediaSubmission, Production, RunOfShow, Session, SpeakerInput, StageDay, Submission } from "@shared/live";
import { SESSION_FORMAT_LABEL } from "@shared/live";
import { useAddSubmission } from "./api";
import { LIGHT, MediaDialog } from "./rosKit";
import { isV2 } from "./RosV2";
import { clockIn, dayTab, FONT_COND } from "./ui";

/**
 * Run of show v2 in the host team's portal (Packet C3): the day as a table (segment, who's on stage, its parts, where
 * it stands), and the host team's three ways to add: a speaker, a sponsor, an image or video. Everything they add
 * waits for our producer (L4). Never Alex's drafts, MV notes or MV-only rows: the server leaves them out for the
 * client, and we only show titles, people and part names here.
 */

const pal = LIGHT;
const ADD_ROLES = ["client_admin", "client_reviewer", "client_contributor"];
const PART_WORD: Record<string, string> = { sponsor_open: "sponsor ad", intro: "intro", speakers: "speakers", outro: "outro", sponsor_close: "sponsor ad" };
const isBetween = (x: Session) => x.kind === "transition" || x.kind === "break";
const ampm = (iso: string, tz: string) => new Date(iso).toLocaleTimeString("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit" }).toLowerCase();

export const hasV2 = (r: RunOfShow, day: string) => (r.days ?? []).some((d) => d.day === day) || r.sessions.some(isV2);

export function PortalDayV2({ p, r, day, sessions, changed }: { p: Production; r: RunOfShow; day: string; sessions: Session[]; changed: Set<number> }) {
  const tz = r.timezone;
  const row: StageDay | undefined = (r.days ?? []).find((d) => d.day === day);
  const canAdd = ADD_ROLES.includes(p.myRole ?? "");
  const [open, setOpen] = useState<"" | "speaker" | "sponsor" | "media">("");
  const segs = sessions.filter((x) => !isBetween(x));
  const waiting = (r.waiting ?? []).filter((s) => s.state === "waiting_mv");
  const forSession = (id: number) => waiting.filter((s) => "sessionId" in s.payload && Number(s.payload.sessionId) === id);
  const changedSegs = segs.filter((x) => r.approvedVersion && changed.has(x.id));
  const loose = waiting.filter((s) => !("sessionId" in s.payload) || !s.payload.sessionId);

  return (
    <div className="flex flex-col gap-2" data-testid={`portal-v2-${day}`}>
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="mr-auto text-[15px] font-semibold">{dayTab(day)}{row ? ` · ${ampm(row.startsAt, tz)} – ${ampm(row.endsAt, tz)}` : ""}</h3>
        {canAdd && <>
          <Btn onClick={() => setOpen("speaker")} testId="portal-add-speaker"><Plus className="h-4 w-4" aria-hidden />Add a speaker</Btn>
          <Btn onClick={() => setOpen("sponsor")} testId="portal-add-sponsor"><Plus className="h-4 w-4" aria-hidden />Add a sponsor</Btn>
          {segs.some((x) => x.parts?.length) && <Btn onClick={() => setOpen("media")} testId="portal-add-media"><ImageIcon className="h-4 w-4" aria-hidden />Add image or video</Btn>}
        </>}
      </div>

      {changedSegs.length > 0 && (
        <div className="flex items-start gap-2 rounded-md border border-l-[3px] bg-white px-3 py-2 text-[13.5px]" style={{ borderColor: pal.line, borderLeftColor: "#b7791f" }} data-testid="portal-changed">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" style={{ color: pal.warn }} aria-hidden />
          <span><b>Changed since you approved:</b> {changedSegs.map((x) => `${clockIn(x.startsAt, tz)} ${x.title}`).join(" · ")}.</span>
        </div>
      )}

      <div className="overflow-hidden rounded-md border" style={{ borderColor: pal.line }} role="table" aria-label={`Run of show, ${dayTab(day)}`}>
        <div className="hidden grid-cols-[64px_minmax(0,1.3fr)_minmax(0,1.3fr)_minmax(0,1.4fr)_180px] gap-3 border-b px-3 py-1.5 text-[12px] font-semibold uppercase md:grid" style={{ borderColor: pal.line, background: pal.head, color: pal.muted, fontFamily: FONT_COND, letterSpacing: ".08em" }} role="row">
          <span role="columnheader">Time</span><span role="columnheader">Segment</span><span role="columnheader">On stage</span><span role="columnheader">Parts</span><span role="columnheader">Status</span>
        </div>
        {sessions.map((x) => isBetween(x) ? (
          <div key={x.id} className="grid grid-cols-[64px_minmax(0,1fr)] gap-x-3 gap-y-0.5 border-b px-3 py-1.5 text-[13px] last:border-b-0 md:grid-cols-[64px_minmax(0,1.3fr)_minmax(0,1.3fr)_minmax(0,1.4fr)_180px]" style={{ borderColor: pal.line, background: pal.head, color: pal.muted }} role="row" data-testid={`portal-row-${x.id}`}>
            <span className="tabular-nums" role="cell">{clockIn(x.startsAt, tz)}</span>
            <span role="cell">{x.kind === "transition" ? "Transition" : "Break"} · {x.durationMinutes} min</span>
            <span className="col-start-2 md:col-start-auto md:col-span-3" role="cell">{x.parts?.[0]?.on === false ? "Turned off" : x.parts?.[0]?.mediaLabel || (x.kind === "transition" ? "Video while the speakers change" : "Loop on stage")}</span>
          </div>
        ) : (
          <SegRow key={x.id} x={x} tz={tz} changed={!!r.approvedVersion && changed.has(x.id)} approved={!!r.approvedVersion} waiting={forSession(x.id)} />
        ))}
      </div>

      {loose.length > 0 && <p className="text-[13px]" style={{ color: pal.muted }}>Waiting for MV: {loose.map(subWord).join(", ")}.</p>}
      {canAdd && <p className="text-[13px]" style={{ color: pal.muted }}>Anything you add waits for our producer before it can go on air. You'll see it here as "waiting for MV".</p>}

      {open === "speaker" && <AddSpeaker pid={p.id} tz={tz} segs={segs} onClose={() => setOpen("")} />}
      {open === "sponsor" && <AddSponsor pid={p.id} onClose={() => setOpen("")} />}
      {open === "media" && segs[0] && (
        <MediaDialog pid={p.id} tz={tz} session={segs.find((x) => x.parts?.length) ?? segs[0]} host pal={pal} onClose={() => setOpen("")}
          segments={segs.filter((x) => x.parts?.length).map((x) => ({ session: x, between: sessions.find((y, i) => isBetween(y) && sessions[i - 1]?.id === x.id) ?? null }))} />
      )}
    </div>
  );
}

const subWord = (s: Submission) => s.kind === "media" ? ((s.payload as MediaSubmission).mediaLabel || "a file") : ((s.payload as { name?: string }).name || (s.kind === "speaker" ? "a speaker" : "a sponsor"));

function SegRow({ x, tz, changed, approved, waiting }: { x: Session; tz: string; changed: boolean; approved: boolean; waiting: Submission[] }) {
  const seats = x.seats ?? 1;
  const people = x.people.filter((y) => y.role === "speaker" || y.role === "moderator").slice(0, seats);
  const open = Math.max(0, seats - people.length);
  const ppl = waiting.filter((s) => s.kind === "speaker");
  const files = waiting.filter((s) => s.kind === "media");
  const parts = (x.parts ?? []).filter((y) => y.on).map((y) => PART_WORD[y.kind] ?? y.kind);
  const status = changed ? <span style={{ color: pal.warn }} className="font-semibold">Changed since you approved</span>
    : open > 0 ? <span style={{ color: pal.muted }}>Needs {open === 1 ? "a speaker" : `${open} speakers`}</span>
    : approved ? <span style={{ color: pal.ok }} className="font-semibold">Approved</span>
    : <span style={{ color: pal.muted }}>Not approved yet</span>;
  return (
    <div className="grid grid-cols-[64px_minmax(0,1fr)] gap-x-3 gap-y-1 border-b px-3 py-2 text-[13.5px] last:border-b-0 md:grid-cols-[64px_minmax(0,1.3fr)_minmax(0,1.3fr)_minmax(0,1.4fr)_180px]" style={{ borderColor: pal.line, background: "#fff" }} role="row" data-testid={`portal-row-${x.id}`}>
      <span className="tabular-nums" style={{ color: pal.muted }} role="cell">{clockIn(x.startsAt, tz)}</span>
      <div className="min-w-0" role="cell">
        <p className="font-semibold">{x.title}</p>
        {x.format && <p className="text-[12.5px]" style={{ color: pal.muted }}>{SESSION_FORMAT_LABEL[x.format]} · {seats} on stage</p>}
      </div>
      <div className="col-start-2 min-w-0 md:col-start-auto" role="cell">
        <p>{[
          ...people.map((y) => <span key={`p${y.speakerId}`}>{y.name}</span>),
          ...ppl.map((s) => <b key={`s${s.id}`}>{subWord(s)}</b>),
          ...(open - ppl.length > 0 ? [<span key="open" className="whitespace-nowrap" style={{ color: pal.warn }}>{people.length + ppl.length ? "seat" : "Seat"} {people.length + ppl.length + 1} to name</span>] : []),
        ].flatMap((n, i) => (i ? [", ", n] : [n]))}</p>
        {ppl.map((s) => <p key={s.id} className="text-[12.5px]" style={{ color: pal.warn }}>{subWord(s)} is waiting for MV</p>)}
      </div>
      <div className="col-start-2 min-w-0 md:col-start-auto" role="cell">
        <p className="text-[12.5px]" style={{ color: pal.muted }}>{parts.length ? cap(parts.join(", ")) : "Parts being set"}</p>
        {files.map((s) => <p key={s.id} className="text-[12.5px]" style={{ color: pal.warn }}>{subWord(s)} is waiting for MV</p>)}
      </div>
      <div className="col-start-2 text-[13px] md:col-start-auto" role="cell">{status}</div>
    </div>
  );
}
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

/* ------------------------------------------------------------------ the two small add dialogs */

function Modal({ title, onClose, children, foot }: { title: string; onClose: () => void; children: ReactNode; foot: ReactNode }) {
  useEffect(() => { const k = (e: KeyboardEvent) => e.key === "Escape" && onClose(); window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k); }, [onClose]);
  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-black/40 sm:items-center sm:p-4" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={title} className="max-h-[92vh] w-full max-w-[520px] overflow-y-auto rounded-t-xl border bg-white sm:rounded-xl" style={{ borderColor: pal.line, color: pal.ink }} onClick={(e) => e.stopPropagation()}>
        <h2 className="border-b px-4 py-3 text-[17px] font-semibold" style={{ borderColor: pal.line }}>{title}</h2>
        <div className="flex flex-col gap-3 px-4 py-4">{children}</div>
        <div className="sticky bottom-0 flex flex-wrap items-center gap-2 border-t bg-white px-4 py-3" style={{ borderColor: pal.line }}>{foot}</div>
      </div>
    </div>
  );
}
function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="block"><span className="mb-1 block text-[13px] font-semibold">{label}</span>{children}</label>;
}
const input = "h-9 w-full rounded-md border px-2.5 text-[14px] outline-none focus:ring-2 focus:ring-[#1f4f8f]/30";
function Foot({ err, busy, ok, word, onClose, onSave, done }: { err?: string; busy: boolean; ok: boolean; word: string; onClose: () => void; onSave: () => void; done: boolean }) {
  return <>
    <span className="w-full text-[12.5px]" style={{ color: err ? pal.bad : done ? pal.ok : pal.muted }}>{err ?? (done ? "Sent. It shows as \"waiting for MV\" until our producer approves it." : "Our producer checks it before it goes on the run of show.")}</span>
    <button type="button" onClick={onClose} className="ml-auto h-9 rounded-md border px-3.5 text-[13.5px] font-semibold" style={{ borderColor: pal.line }}>{done ? "Close" : "Cancel"}</button>
    {!done && <button type="button" disabled={!ok || busy} onClick={onSave} className="h-9 rounded-md px-3.5 text-[13.5px] font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50" style={{ background: pal.on }}>{busy ? "Sending…" : word}</button>}
  </>;
}

function AddSpeaker({ pid, tz, segs, onClose }: { pid: number; tz: string; segs: Session[]; onClose: () => void }) {
  const add = useAddSubmission(pid);
  const [f, setF] = useState<SpeakerInput & { sessionId: number | null }>({ name: "", title: "", company: "", bio: "", sessionId: segs.find((x) => (x.openSeats ?? 0) > 0)?.id ?? null });
  const ok = (f.name ?? "").trim().length >= 2;
  return (
    <Modal title="Add a speaker" onClose={onClose} foot={<Foot err={add.error?.message} busy={add.isPending} ok={ok} done={add.isSuccess} word="Send to our producer" onClose={onClose} onSave={() => add.mutate({ kind: "speaker", payload: { ...f, name: f.name!.trim() } })} />}>
      <Field label="Name"><input className={input} style={{ borderColor: pal.line }} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Speaker's full name" data-testid="portal-speaker-name" /></Field>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label="Title"><input className={input} style={{ borderColor: pal.line }} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="Their job title" /></Field>
        <Field label="Organization"><input className={input} style={{ borderColor: pal.line }} value={f.company} onChange={(e) => setF({ ...f, company: e.target.value })} placeholder="Where they work" /></Field>
      </div>
      <Field label="Bio"><textarea className={`${input.replace("h-9 ", "")} h-24 py-2`} style={{ borderColor: pal.line }} value={f.bio} onChange={(e) => setF({ ...f, bio: e.target.value })} placeholder="A few lines our host can read" maxLength={4000} /></Field>
      <Field label="Segment">
        <select className={input} style={{ borderColor: pal.line }} value={f.sessionId ?? ""} onChange={(e) => setF({ ...f, sessionId: e.target.value ? Number(e.target.value) : null })} data-testid="portal-speaker-segment">
          <option value="">Not on a segment yet</option>
          {segs.map((x) => <option key={x.id} value={x.id}>{clockIn(x.startsAt, tz)} · {x.title}{(x.openSeats ?? 0) > 0 ? " (has an open seat)" : ""}</option>)}
        </select>
      </Field>
    </Modal>
  );
}

function AddSponsor({ pid, onClose }: { pid: number; onClose: () => void }) {
  const add = useAddSubmission(pid);
  const [name, setName] = useState("");
  const ok = name.trim().length >= 2;
  return (
    <Modal title="Add a sponsor" onClose={onClose} foot={<Foot err={add.error?.message} busy={add.isPending} ok={ok} done={add.isSuccess} word="Send to our producer" onClose={onClose} onSave={() => add.mutate({ kind: "sponsor", payload: { name: name.trim() } })} />}>
      <Field label="Sponsor"><input className={input} style={{ borderColor: pal.line }} value={name} onChange={(e) => setName(e.target.value)} placeholder="Sponsor's name" data-testid="portal-sponsor-name" /></Field>
      <p className="text-[13px]" style={{ color: pal.muted }}>Once they're on the run of show, add their ad or logo with Add image or video.</p>
    </Modal>
  );
}

function Btn({ onClick, children, testId }: { onClick: () => void; children: ReactNode; testId: string }) {
  return <button type="button" onClick={onClick} className="inline-flex h-8 items-center gap-1.5 rounded-md border bg-white px-2.5 text-[13px] font-semibold hover:bg-[#f7f9fc]" style={{ borderColor: pal.line, color: pal.ink }} data-testid={testId}>{children}</button>;
}
