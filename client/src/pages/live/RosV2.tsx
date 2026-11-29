import { useMemo, useState, type ReactNode } from "react";
import { Download, Pencil, Play, Plus, Search, Wand2 } from "lucide-react";
import { PART_KIND_LABEL, SESSION_FORMAT_LABEL, seatsFor, type LiveSponsor, type RunOfShow, type Session, type SessionFormat, type SessionPart, type StageDay, type Submission } from "@shared/live";
import { useAddSession, useDecide, useLayoutDay, usePatchPart, usePatchSession, usePutDay, useScriptRead, type Speaker } from "./api";
import { C, clockIn, FONT_MONO, hmIn, zonedIso } from "./ui";
import { CheckBox, condLabel, DARK, fileStatus, LIGHT, MediaDialog, secs, StatusLine, Toggle, type Pal } from "./rosKit";

/**
 * Run of show v2 for one stage's day (Packet C1, the mockup Andrew approved 29 Nov): segments with their five parts,
 * each with its own on/off; the format and seats with "script read" (L1); transitions and breaks between; what the
 * host team added, waiting for MV; and the day line with its tally. v1 sessions on the same day show as plain rows.
 */

/** Light by Day (Andrew, 29 Nov: "hard to look at when it's dark"), the navy at Night: set each time the day draws. */
let pal: Pal = LIGHT;
/** Buttons in the palette: solid navy for the one primary, white with a thin border for the rest. */
function Btn({ children, primary, small, className = "", ...rest }: React.ButtonHTMLAttributes<HTMLButtonElement> & { primary?: boolean; small?: boolean }) {
  return (
    <button type="button" {...rest}
      className={`inline-flex items-center gap-1.5 rounded-md border font-semibold transition disabled:cursor-not-allowed disabled:opacity-50 ${small ? "h-8 px-2.5 text-[13px]" : "h-9 px-3 text-[13.5px]"} ${className}`}
      style={primary ? { background: pal.on, borderColor: pal.on, color: pal.onInk } : { background: pal.card, borderColor: pal.line, color: pal.ink }}>
      {children}
    </button>
  );
}
const isBetween = (x: Session) => x.kind === "transition" || x.kind === "break";
/** When the producer first took it on air (Podcasting's add-only actualStartsAt, set by the console's Take). Read-only;
 *  null for clients and until it's taken. Optional so this builds before the contract lands. */
const onAir = (x: Session) => (x as Session & { actualStartsAt?: string | null }).actualStartsAt ?? null;
export const isV2 = (x: Session) => !!x.format || (isBetween(x) && !!x.parts?.length);

export function RosV2Day({ ros, pid, tz, day, dayRow, canEdit, canDecide, speakers, sponsors, form, editing, setEditing }: {
  ros: RunOfShow; pid: number; tz: string; day: string; dayRow: StageDay | undefined; canEdit: boolean; canDecide: boolean;
  speakers: Map<number, Speaker>; sponsors: LiveSponsor[]; form: (x: Session) => ReactNode; editing: number | "new" | null; setEditing: (x: number | null) => void;
}) {
  pal = C.scheme === "light" ? LIGHT : DARK;
  const [q, setQ] = useState("");
  const [media, setMedia] = useState<{ session: Session; between: Session | null; partId?: number } | null>(null);
  const all = useMemo(() => ros.sessions.filter((x) => dayIn(x.startsAt, tz) === day), [ros, tz, day]);
  const changed = new Set([...ros.changes.added, ...ros.changes.changed]);
  const waiting = ros.waiting ?? [];
  const needle = q.trim().toLowerCase();
  const rows = needle ? all.filter((x) => [x.title, x.notes, ...x.people.map((p) => p.name), ...(x.parts ?? []).map((p) => p.mediaLabel)].some((v) => v.toLowerCase().includes(needle))) : all;
  const sponsorName = (id: number | null) => sponsors.find((s) => s.id === id)?.name ?? "";

  return (
    <div className="flex flex-col gap-2 rounded-xl p-2.5 sm:p-3" style={{ background: pal.bg, color: pal.ink }} data-testid="ros-v2">
      <DayLine pid={pid} stageId={ros.stageId} tz={tz} day={day} row={dayRow} canEdit={canEdit} sessions={all} />
      <Toolbar pid={pid} ros={ros} tz={tz} day={day} dayRow={dayRow} all={all} q={q} setQ={setQ} canEdit={canEdit} sponsorName={sponsorName} />
      {rows.length === 0 && <p className="rounded-lg border px-3 py-4 text-[13.5px]" style={{ borderColor: pal.line, color: pal.muted, background: pal.card }}>{needle ? `Nothing matches "${q.trim()}".` : canEdit ? "Nothing on this day yet. Set the day's hours, then Lay out the day." : "Nothing on this day yet."}</p>}
      {rows.map((x, i) => {
        const next = rows[i + 1];
        const between = next && isBetween(next) ? next : null;
        const sub = waiting.filter((w) => w.kind === "speaker" ? Number((w.payload as { sessionId?: number }).sessionId) === x.id : w.kind === "media" && Number((w.payload as { sessionId?: number }).sessionId) === x.id);
        const isChanged = !!ros.approvedVersion && changed.has(x.id);
        const body = isBetween(x) && x.parts?.length
          ? <Between x={x} pid={pid} tz={tz} canEdit={canEdit} onMedia={() => setMedia({ session: x, between: null, partId: x.parts![0].id })} changed={isChanged} />
          : x.format
            ? <Segment x={x} pid={pid} tz={tz} canEdit={canEdit} speakers={speakers} sponsorName={sponsorName} changed={isChanged} editing={editing === x.id} onEdit={() => setEditing(editing === x.id ? null : x.id)} onMedia={(partId) => setMedia({ session: x, between, partId })} waiting={sub} canDecide={canDecide} />
            : <V1Row x={x} tz={tz} canEdit={canEdit} changed={isChanged} editing={editing === x.id} onEdit={() => setEditing(editing === x.id ? null : x.id)} />;
        return <div key={x.id}>{body}{/* The session form is the LIVE app's own (Night until the Day/Night switch lands). */}
        {editing === x.id && <div className="mt-1 overflow-hidden rounded-lg border" style={{ borderColor: pal.line, background: C.card, color: C.ink }}>{form(x)}</div>}</div>;
      })}
      {media && <MediaDialog pid={pid} tz={tz} session={media.session} between={media.between} partId={media.partId} host={false} pal={pal} onClose={() => setMedia(null)} />}
    </div>
  );
}

const dayIn = (iso: string, tz: string) => new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso));
const ampm = (iso: string, tz: string) => new Date(iso).toLocaleTimeString("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit" }).toLowerCase();
/** The zone's short name on that day ("CDT" in July, "CST" in December). */
const zoneShort = (tz: string, at: string) => new Intl.DateTimeFormat("en-US", { timeZone: tz, timeZoneName: "short" }).formatToParts(new Date(at)).find((p) => p.type === "timeZoneName")?.value ?? "";

/* ------------------------------------------------------------------ the day line */

function DayLine({ pid, stageId, tz, day, row, canEdit, sessions }: { pid: number; stageId: number; tz: string; day: string; row: StageDay | undefined; canEdit: boolean; sessions: Session[] }) {
  const [open, setOpen] = useState(false);
  const put = usePutDay(pid, stageId);
  const [f, setF] = useState({ start: "09:00", end: "17:00", seg: 30, tr: 5 });
  const begin = () => { setF({ start: row ? hmIn(row.startsAt, tz) : "09:00", end: row ? hmIn(row.endsAt, tz) : "17:00", seg: row?.segmentMinutes ?? 30, tr: row?.transitionMinutes ?? 5 }); setOpen(true); };
  const segs = sessions.filter((x) => x.format && x.status !== "cancelled").length;
  const t = row?.tally;
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-lg border px-3 py-2 text-[13.5px]" style={{ borderColor: pal.line, background: pal.head }} data-testid="ros-dayline">
      {row ? (
        <span className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <b className="whitespace-nowrap">{ampm(row.startsAt, tz)} – {ampm(row.endsAt, tz)} {zoneShort(tz, row.startsAt)}</b>
          <span className="whitespace-nowrap" style={{ color: pal.muted }}>{row.segmentMinutes}-minute segments</span>
          <span className="whitespace-nowrap" style={{ color: pal.muted }}>{row.transitionMinutes ? `${row.transitionMinutes}-minute transitions` : "No transitions"}</span>
        </span>
      ) : <span style={{ color: pal.muted }}>No hours set for this day.</span>}
      {canEdit && !open && <button type="button" onClick={begin} className="font-semibold hover:underline" style={{ color: pal.link }} data-testid="ros-day-edit">{row ? "Change" : "Set the day's hours"}</button>}
      {t && (
        <span className="ml-auto flex flex-wrap gap-x-1.5 whitespace-nowrap text-[13px]" style={{ color: pal.muted }} data-testid="ros-tally">
          <span>{segs} segment{segs === 1 ? "" : "s"}</span>·<span>{t.seats} seat{t.seats === 1 ? "" : "s"}</span>·<span><b style={{ color: pal.ink }}>{t.named}</b> named</span>·
          <span style={t.toName ? { color: pal.warn } : undefined}><b>{t.toName}</b> to name</span>
          {t.waitingOk > 0 && <>·<span style={{ color: pal.warn }}><b>{t.waitingOk}</b> waiting for your OK</span></>}
        </span>
      )}
      {open && (
        <form className="flex basis-full flex-wrap items-end gap-2 border-t pt-2" style={{ borderColor: pal.line }} onSubmit={(e) => { e.preventDefault(); put.mutate({ day, startsAt: zonedIso(day, f.start, tz), endsAt: zonedIso(day, f.end, tz), segmentMinutes: f.seg, transitionMinutes: f.tr }, { onSuccess: () => setOpen(false) }); }} data-testid="ros-day-form">
          <Lbl t="Starts"><input type="time" value={f.start} onChange={(e) => setF({ ...f, start: e.target.value })} className={fieldCls} style={fieldStyle} /></Lbl>
          <Lbl t="Ends"><input type="time" value={f.end} onChange={(e) => setF({ ...f, end: e.target.value })} className={fieldCls} style={fieldStyle} /></Lbl>
          <Lbl t="Segment length"><select value={f.seg} onChange={(e) => setF({ ...f, seg: Number(e.target.value) })} className={fieldCls} style={fieldStyle}>{[15, 20, 25, 30, 45, 60, 90].map((n) => <option key={n} value={n}>{n} minutes</option>)}</select></Lbl>
          <Lbl t="Transition"><select value={f.tr} onChange={(e) => setF({ ...f, tr: Number(e.target.value) })} className={fieldCls} style={fieldStyle}>{[0, 2, 3, 5, 10, 15].map((n) => <option key={n} value={n}>{n ? `${n} minutes` : "None"}</option>)}</select></Lbl>
          <Btn primary type="submit" disabled={put.isPending || f.end <= f.start}>{put.isPending ? "Saving…" : "Save"}</Btn>
          <Btn onClick={() => setOpen(false)}>Cancel</Btn>
          <span className="basis-full text-[12.5px]" style={{ color: put.error ? pal.bad : pal.muted }}>{put.error?.message ?? (f.end <= f.start ? "The day has to end after it starts." : "Saving moves nothing. Lay out the day to fill it.")}</span>
        </form>
      )}
    </div>
  );
}
const fieldCls = "h-9 rounded-md border px-2.5 text-[13.5px] outline-none";
const fieldStyle = { background: pal.field, borderColor: pal.line, color: pal.ink, colorScheme: pal.scheme } as const;
const Lbl = ({ t, children }: { t: string; children: ReactNode }) => <label className="flex flex-col gap-1"><span className="text-[12px] font-semibold uppercase" style={{ ...condLabel, color: pal.muted }}>{t}</span>{children}</label>;

/* ------------------------------------------------------------------ the toolbar */

function Toolbar({ pid, ros, tz, day, dayRow, all, q, setQ, canEdit, sponsorName }: {
  pid: number; ros: RunOfShow; tz: string; day: string; dayRow: StageDay | undefined; all: Session[]; q: string; setQ: (v: string) => void; canEdit: boolean; sponsorName: (id: number | null) => string;
}) {
  const lay = useLayoutDay(pid, ros.stageId);
  const add = useAddSession(pid);
  const [note, setNote] = useState("");
  const last = all.filter((x) => x.status !== "cancelled").at(-1);
  const startAt = last ? Date.parse(last.endsAt) : dayRow ? Date.parse(dayRow.startsAt) : Date.parse(zonedIso(day, "09:00", tz));
  const addOne = (kind: "segment" | "transition") => {
    const mins = kind === "segment" ? dayRow?.segmentMinutes ?? 30 : dayRow?.transitionMinutes || 5;
    add.mutate({ stageId: ros.stageId, startsAt: new Date(startAt).toISOString(), endsAt: new Date(startAt + mins * 60_000).toISOString(), title: kind === "segment" ? "New segment" : "Transition", kind, ...(kind === "segment" ? { format: "solo" as const, seats: 1 } : {}) });
  };
  const csv = () => {
    const out = [["Time", "Ends", "On air", "What", "Title", "Part", "On", "Length", "File", "On stage", "Sponsor"]];
    for (const x of all) {
      const at = onAir(x);
      const base = [clockIn(x.startsAt, tz), clockIn(x.endsAt, tz), at ? clockIn(at, tz) : "", x.format ? SESSION_FORMAT_LABEL[x.format] : x.kind, x.title];
      if (!x.parts?.length) { out.push([...base, "", "", `${x.durationMinutes} min`, "", x.people.map((p) => p.name).join("; "), ""]); continue; }
      for (const p of x.parts) out.push([...base, PART_KIND_LABEL[p.kind], p.on ? "on" : "off", p.kind === "speakers" ? "until done" : secs(p.seconds), p.mediaLabel, p.kind === "speakers" ? x.people.map((y) => y.name).join("; ") : p.onStage, sponsorName(p.sponsorId)]);
    }
    const text = out.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\n");
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([text], { type: "text/csv" })); a.download = `run-of-show-${ros.stageName.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${day}.csv`; a.click(); URL.revokeObjectURL(a.href);
  };
  const err = lay.error ?? add.error;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="relative">
        <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2" style={{ color: pal.muted }} aria-hidden />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search rows or speakers" aria-label="Search rows or speakers" className={`${fieldCls} w-56 pl-8`} style={fieldStyle} data-testid="ros-search" />
      </span>
      {canEdit && (
        <>
          <Btn disabled={!dayRow || lay.isPending} title={dayRow ? "Fills the day's gaps with segments and transitions. It never moves or removes one that's filled in." : "Set the day's hours first."}
            onClick={() => lay.mutate({ day }, { onSuccess: (r) => setNote(r.created.length ? `Added ${r.created.length} row${r.created.length === 1 ? "" : "s"}${r.kept.length ? `, and left ${r.kept.length} filled-in one${r.kept.length === 1 ? "" : "s"} alone` : ""}.` : "Nothing to add: the day is already laid out.") })} data-testid="ros-layout">
            <Wand2 className="h-4 w-4" aria-hidden />{lay.isPending ? "Laying out…" : "Lay out the day"}
          </Btn>
          <Btn disabled={add.isPending} onClick={() => addOne("segment")} data-testid="ros-add-segment"><Plus className="h-4 w-4" aria-hidden />Add segment</Btn>
          <Btn disabled={add.isPending} onClick={() => addOne("transition")} data-testid="ros-add-transition"><Plus className="h-4 w-4" aria-hidden />Add transition</Btn>
        </>
      )}
      <Btn onClick={csv} disabled={!all.length} data-testid="ros-csv"><Download className="h-4 w-4" aria-hidden />CSV</Btn>
      {(note || err) && <span className="text-[13px]" style={{ color: err ? pal.bad : pal.muted }}>{err?.message ?? note}</span>}
    </div>
  );
}

/* ------------------------------------------------------------------ a segment */

const block = "overflow-hidden rounded-lg border";
function Segment({ x, pid, tz, canEdit, speakers, sponsorName, changed, editing, onEdit, onMedia, waiting, canDecide }: {
  x: Session; pid: number; tz: string; canEdit: boolean; speakers: Map<number, Speaker>; sponsorName: (id: number | null) => string; changed: boolean;
  editing: boolean; onEdit: () => void; onMedia: (partId?: number) => void; waiting: Submission[]; canDecide: boolean;
}) {
  const patch = usePatchSession(pid);
  const fmt = x.format!;
  const seats = x.seats ?? 1;
  return (
    <section className={block} style={{ borderColor: changed ? pal.warn : pal.line, background: pal.card, opacity: x.status === "cancelled" ? 0.6 : 1 }} data-testid={`ros-seg-${x.id}`}>
      <header className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b px-3 py-2" style={{ borderColor: pal.line, background: pal.head }}>
        <span className="w-[88px] shrink-0 leading-tight" style={{ fontFamily: FONT_MONO }}>
          <span className="block text-[14px]">{ampm(x.startsAt, tz)}</span>
          <span className="block text-[12px]" style={{ color: pal.muted }}>{x.durationMinutes} min</span>
          {onAir(x) && <span className="block whitespace-nowrap text-[12px]" style={{ color: pal.ok }} data-testid={`ros-onair-${x.id}`}>on air {clockIn(onAir(x)!, tz)}</span>}
        </span>
        <span className={`min-w-0 text-[15px] font-semibold ${x.status === "cancelled" ? "line-through" : ""}`}>{x.title}</span>
        {canEdit ? (
          <span className="flex items-center gap-1.5 text-[13px]">
            <select aria-label="Format" value={fmt} onChange={(e) => { const f = e.target.value as SessionFormat; patch.mutate({ sessionId: x.id, format: f, seats: seatsFor(f)[0] }); }} className="h-7 rounded-md border bg-transparent px-1.5 font-semibold outline-none" style={{ borderColor: pal.line, color: pal.link, colorScheme: pal.scheme }} data-testid={`ros-format-${x.id}`}>
              {(["solo", "fireside"] as const).map((f) => <option key={f} value={f} style={{ background: pal.bg }}>{SESSION_FORMAT_LABEL[f]}</option>)}
            </select>
            <select aria-label="On stage" value={seats} disabled={fmt === "solo"} onChange={(e) => patch.mutate({ sessionId: x.id, seats: Number(e.target.value) })} className="h-7 rounded-md border bg-transparent px-1.5 outline-none disabled:opacity-100" style={{ borderColor: fmt === "solo" ? "transparent" : pal.line, color: pal.muted, colorScheme: pal.scheme, appearance: fmt === "solo" ? "none" : undefined }} data-testid={`ros-seats-${x.id}`}>
              {seatsFor(fmt).map((n) => <option key={n} value={n} style={{ background: pal.bg }}>{n} on stage</option>)}
            </select>
          </span>
        ) : <span className="text-[13px]" style={{ color: pal.link }}>{SESSION_FORMAT_LABEL[fmt]} · {seats} on stage</span>}
        <span className="ml-auto flex items-center gap-2">
          {changed && <span className="text-[12.5px] font-semibold" style={{ color: pal.warn }}>Changed since the client approved</span>}
          {canEdit && <button type="button" onClick={onEdit} aria-label={editing ? "Close" : `Edit ${x.title}`} className="flex h-7 w-7 items-center justify-center rounded-md hover:bg-white/5" style={{ color: pal.muted }} data-testid={`ros-edit-${x.id}`}><Pencil className="h-3.5 w-3.5" aria-hidden /></button>}
        </span>
      </header>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-[minmax(0,.8fr)_minmax(0,1fr)_minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,.9fr)]">
        {(x.parts ?? []).map((p) => <PartCell key={p.id} p={p} x={x} pid={pid} canEdit={canEdit} speakers={speakers} sponsorName={sponsorName} onMedia={() => onMedia(p.id)} />)}
      </div>
      {waiting.map((w) => <Suggestion key={w.id} w={w} canDecide={canDecide} />)}
      {patch.error && <p className="border-t px-3 py-1.5 text-[12.5px]" style={{ borderColor: pal.line, color: pal.bad }}>{patch.error.message}</p>}
    </section>
  );
}

const SHORT: Record<string, string> = { sponsor_open: "Opening ad", sponsor_close: "Closing ad", intro: "Intro", outro: "Outro", speakers: "Speakers on stage" };
function PartCell({ p, x, pid, canEdit, speakers, sponsorName, onMedia }: { p: SessionPart; x: Session; pid: number; canEdit: boolean; speakers: Map<number, Speaker>; sponsorName: (id: number | null) => string; onMedia: () => void }) {
  const patch = usePatchPart(pid);
  const read = useScriptRead(pid);
  const script = x.scripts.find((s) => s.id === p.scriptId) ?? (p.kind === "intro" || p.kind === "outro" ? x.scripts.find((s) => s.kind === p.kind) : undefined);
  const file = fileStatus(p);
  let main: ReactNode = null; let status: ReactNode = null;
  if (p.kind === "sponsor_open" || p.kind === "sponsor_close") {
    main = p.sponsorId ? `${sponsorName(p.sponsorId) || "Sponsor"} spot` : "No sponsor yet";
    status = file ? <StatusLine s={file} pal={pal} /> : p.sponsorId ? <StatusLine s={{ ok: null, text: "Waiting on their file" }} pal={pal} /> : null;
  } else if (p.kind === "intro" || p.kind === "outro") {
    main = script ? `${script.draftedBy === "alex" ? "Alex's" : "MV's"} ${p.kind}${script.state === "draft" && script.version > 1 ? ", redrafted" : ""}` : `No ${p.kind} yet`;
    status = script ? <StatusLine s={script.state === "approved" ? { ok: true, text: "Client approved" } : script.state === "in_review" ? { ok: null, text: "With the client" } : script.state === "changes_requested" ? { ok: false, text: "Client asked for changes" } : { ok: null, text: script.draftedBy === "alex" ? "New draft, needs MV" : "Draft" }} pal={pal} /> : null;
    if (file) status = <>{status}<StatusLine s={{ ...file, text: `${p.mediaLabel || "File"}: ${file.text.toLowerCase()}` }} pal={pal} /></>;
  }
  const isSpk = p.kind === "speakers";
  const seats = x.seats ?? 1;
  const people = x.people.filter((y) => y.role === "speaker" || y.role === "moderator").slice(0, seats);
  return (
    <div className="min-w-0 border-b px-3 py-2 sm:border-r lg:border-b-0 [&:last-child]:border-r-0" style={{ borderColor: pal.line, background: p.on ? undefined : pal.hatch }} data-testid={`ros-part-${p.kind}-${x.id}`}>
      <div className="flex items-start gap-2">
        <span className="min-w-0 flex-1 text-[11.5px] font-semibold uppercase leading-[18px]" style={{ ...condLabel, color: pal.muted }}>
          <span className="lg:block">{SHORT[p.kind]}</span>
          <span className="whitespace-nowrap normal-case tabular-nums lg:block" style={{ fontFamily: FONT_MONO, letterSpacing: 0 }}><span className="lg:hidden"> · </span>{!p.on ? "off" : isSpk ? "until done" : secs(p.seconds)}</span>
        </span>
        {canEdit && <Toggle on={p.on} set={(on) => patch.mutate({ sessionId: x.id, partId: p.id, on })} label={`${PART_KIND_LABEL[p.kind]} ${p.on ? "on" : "off"}`} pal={pal} disabled={patch.isPending} testId={`ros-part-on-${p.kind}-${x.id}`} />}
      </div>
      {!p.on ? <p className="mt-1 text-[13px]" style={{ color: pal.muted }}>Turned off for this segment</p> : isSpk ? (
        <div className="mt-1 flex flex-col gap-1">
          <div className="flex flex-wrap gap-x-3 gap-y-1">
            {people.map((y) => {
              const s = speakers.get(y.speakerId);
              return (
                <span key={y.speakerId} className="inline-flex items-center gap-1.5 text-[13.5px]">
                  <span className="flex h-5 w-5 items-center justify-center rounded-full text-[10.5px] font-bold" style={{ background: pal.on, color: pal.onInk }} aria-hidden>{y.role === "moderator" ? "M" : `S`}</span>
                  <span className="font-medium">{y.name}</span>
                  {s && !s.bio && !s.photoUrl && <span className="sr-only">(no bio or photo)</span>}
                  <CheckBox on={!!y.scriptRead} set={(v) => read.mutate({ sessionId: x.id, speakerId: y.speakerId, read: v })} pal={pal} disabled={!canEdit || read.isPending} testId={`ros-read-${x.id}-${y.speakerId}`}>
                    <span className="text-[12.5px]" style={{ color: y.scriptRead ? pal.ok : pal.warn }}>{y.scriptRead ? "script read" : "not read"}</span>
                  </CheckBox>
                </span>
              );
            })}
            {Array.from({ length: Math.max(0, seats - people.length) }, (_, i) => (
              <span key={`open-${i}`} className="inline-flex items-center gap-1.5 text-[13.5px]" style={{ color: pal.warn }}>
                <span className="h-5 w-5 rounded-full border border-dashed" style={{ borderColor: pal.muted }} aria-hidden />Seat {people.length + i + 1} to name
              </span>
            ))}
          </div>
          <p className="text-[12.5px]" style={{ color: pal.muted }}>
            {p.mediaUrl ? <>{p.mediaKind === "image" ? "Image" : "Video"} behind them: {p.mediaLabel || "a file"}{p.source === "host_team" ? " (from the host team)" : ""}</> : "Nothing behind them"}
            {canEdit && <> · <button type="button" onClick={onMedia} className="font-semibold hover:underline" style={{ color: pal.link }} data-testid={`ros-media-${x.id}`}>{p.mediaUrl ? "Change" : "Add image or video"}</button></>}
          </p>
          {file && file.ok !== true && <StatusLine s={file} pal={pal} />}
        </div>
      ) : (
        <div className="mt-1 flex flex-col gap-0.5">
          <p className="truncate text-[13.5px] font-medium">{main}</p>
          {status}
          {canEdit && !p.mediaUrl && (p.kind === "sponsor_open" || p.kind === "sponsor_close") && <button type="button" onClick={onMedia} className="w-fit text-[12.5px] font-semibold hover:underline" style={{ color: pal.link }}>Add their file</button>}
        </div>
      )}
      {(patch.error || read.error) && <p className="mt-1 text-[12px]" style={{ color: pal.bad }}>{(patch.error ?? read.error)!.message}</p>}
    </div>
  );
}

/** Something the host team added, waiting for MV (Approve, Decline). */
function Suggestion({ w, canDecide }: { w: Submission; canDecide: boolean }) {
  const decide = useDecide();
  const what = w.kind === "speaker" ? `${(w.payload as { name?: string }).name ?? "A speaker"}${(w.payload as { bio?: string }).bio ? ", with a bio" : ""}` : w.kind === "media" ? `a file, ${(w.payload as { mediaLabel?: string }).mediaLabel || "for a part"}` : "a sponsor";
  return (
    <div className="flex flex-wrap items-center gap-2 border-t px-3 py-2 text-[13.5px]" style={{ borderColor: pal.line, background: pal.head, boxShadow: `inset 3px 0 0 ${pal.warn}` }} data-testid={`ros-waiting-${w.id}`}>
      <span className="min-w-0 flex-1"><b>The host team added {what}.</b> <span style={{ color: pal.muted }}>It waits for you before it goes on the run of show.</span></span>
      {canDecide && w.approvalId && (
        <>
          <Btn small disabled={decide.isPending} onClick={() => decide.mutate({ id: w.approvalId!, decision: "changes_requested", note: "" })} data-testid={`ros-decline-${w.id}`}>Decline</Btn>
          <Btn small primary disabled={decide.isPending} onClick={() => decide.mutate({ id: w.approvalId!, decision: "approved", note: "" })} data-testid={`ros-approve-${w.id}`}>Approve</Btn>
        </>
      )}
      {decide.error && <span className="basis-full text-[12.5px]" style={{ color: pal.bad }}>{decide.error.message}</span>}
    </div>
  );
}

/* ------------------------------------------------------------------ transitions and breaks */

function Between({ x, pid, tz, canEdit, onMedia, changed }: { x: Session; pid: number; tz: string; canEdit: boolean; onMedia: () => void; changed: boolean }) {
  const patch = usePatchPart(pid);
  const p = x.parts![0];
  const file = fileStatus(p);
  return (
    <section className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-dashed px-3 py-2" style={{ borderColor: changed ? pal.warn : pal.line, background: p.on ? "transparent" : pal.hatch }} data-testid={`ros-between-${x.id}`}>
      <span className="w-[88px] shrink-0 leading-tight" style={{ fontFamily: FONT_MONO }}>
        <span className="block text-[14px]">{ampm(x.startsAt, tz)}</span>
        <span className="block text-[12px]" style={{ color: pal.muted }}>{x.durationMinutes} min</span>
      </span>
      <span className="text-[14px] font-semibold">{x.kind === "break" ? "Break" : "Transition"}</span>
      <span className="flex h-6 w-8 shrink-0 items-center justify-center rounded" style={{ background: p.mediaUrl ? "#0b2a55" : "transparent", border: p.mediaUrl ? undefined : `1px dashed ${pal.muted}`, color: "#fff" }} aria-hidden><Play className="h-3 w-3" fill="currentColor" /></span>
      <span className="order-last min-w-0 basis-full text-[13.5px] sm:order-none sm:basis-0 sm:flex-1">
        {p.mediaUrl ? <>{p.mediaLabel || "Video"} plays on stage</> : <span style={{ color: pal.warn }}>No video yet</span>}
        <span style={{ color: pal.muted }}>{x.kind === "transition" ? " · the stage clears, then the next speakers come on with the intro" : ""} · late running comes out of here first</span>
        {canEdit && <> · <button type="button" onClick={onMedia} className="font-semibold hover:underline" style={{ color: pal.link }} data-testid={`ros-between-media-${x.id}`}>{p.mediaUrl ? "Change" : "Add a video"}</button></>}
        {file && file.ok !== true && <span className="ml-2"><StatusLine s={file} pal={pal} /></span>}
      </span>
      {changed && <span className="text-[12.5px] font-semibold" style={{ color: pal.warn }}>Changed since the client approved</span>}
      <span className="ml-auto flex items-center gap-2 text-[13px] sm:ml-0" style={{ color: pal.muted }}>
        {canEdit ? <Toggle on={p.on} set={(on) => patch.mutate({ sessionId: x.id, partId: p.id, on })} label={`${x.kind === "break" ? "Break" : "Transition"} ${p.on ? "on" : "off"}`} pal={pal} disabled={patch.isPending} testId={`ros-between-on-${x.id}`} /> : null}
        {p.on ? "On" : "Off"}
      </span>
      {patch.error && <span className="basis-full text-[12.5px]" style={{ color: pal.bad }}>{patch.error.message}</span>}
    </section>
  );
}

/* ------------------------------------------------------------------ a v1 session on a v2 day */

function V1Row({ x, tz, canEdit, changed, editing, onEdit }: { x: Session; tz: string; canEdit: boolean; changed: boolean; editing: boolean; onEdit: () => void }) {
  return (
    <section className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border px-3 py-2" style={{ borderColor: changed ? pal.warn : pal.line, background: pal.card, opacity: x.status === "cancelled" ? 0.6 : 1 }} data-testid={`ros-v1-${x.id}`}>
      <span className="w-[88px] shrink-0 leading-tight" style={{ fontFamily: FONT_MONO }}>
        <span className="block text-[14px]">{ampm(x.startsAt, tz)}</span>
        <span className="block text-[12px]" style={{ color: pal.muted }}>{x.durationMinutes} min</span>
      </span>
      <span className={`min-w-0 flex-1 text-[14.5px] font-semibold ${x.status === "cancelled" ? "line-through" : ""}`}>{x.title}{x.mvOnly && <span className="ml-2 text-[12.5px] font-normal" style={{ color: pal.muted }}>MV and crew only</span>}</span>
      <span className="text-[13px]" style={{ color: pal.muted }}>{x.people.map((p) => p.name).join(", ") || "Nobody on stage"}</span>
      {changed && <span className="text-[12.5px] font-semibold" style={{ color: pal.warn }}>Changed since the client approved</span>}
      {canEdit && <button type="button" onClick={onEdit} aria-label={editing ? "Close" : `Edit ${x.title}`} className="flex h-7 w-7 items-center justify-center rounded-md hover:bg-white/5" style={{ color: pal.muted }}><Pencil className="h-3.5 w-3.5" aria-hidden /></button>}
    </section>
  );
}
