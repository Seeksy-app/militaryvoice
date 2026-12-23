import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarClock, Loader2, Search } from "lucide-react";
import { apiRequest } from "@/lib/queryClient";
import { BriefCard, useBriefAllowance } from "@/components/GuestBrief";
import { useCurrentStudioName, useSetups, useStudioNames } from "@/components/room/Setups";
import { notesStudioChanged } from "@/components/room/Teleprompter";

/**
 * Show (Andrew, 26 Nov: "a dashboard at the top, above the banners… the studio name, the show name, and the upcoming
 * guest"): the studio's first panel, open when it loads. Compact (Andrew's minimalist rule): the studio and its show,
 * then the next guest from Invite a guest, with their brief when one exists. Host only; nothing here is on air.
 */
type NextGuest = { id: number; guestName: string; whenText: string; whenIso: string; briefId: number | null } | null;

const label = "text-[11px] font-semibold uppercase tracking-wide text-[#667085]";
const field = "h-9 w-full rounded-lg border border-[#d0d5dd] bg-white px-2.5 text-[14px] text-[#101828] outline-none focus:border-[#053877] focus:ring-1 focus:ring-[#053877] disabled:bg-[#f9fafb] disabled:text-[#667085]";
const TYPED = "__typed";
const say = (e: unknown) => ((e as Error).message ?? "").replace(/^\d+:\s*/, "").replace(/^\{"message":"|"\}$/g, "") || "That didn't save. Try again.";
const MY_STUDIO = ["/api/host/my-studio"];
const SETUPS = "/api/host/my-studio/setups";

/** What the Show card reads from the Studio's own query (MyStudio fills it; this never fetches it itself). */
type StudioView = { name?: string; showTitle?: string; showTyped?: boolean; studioName?: string; shows?: { id: number; title: string }[]; showId?: number | null; recording: unknown; live: unknown };

/**
 * Edit on the Show card (Andrew via PM, 29 Nov: "please add an Edit to Studio Name and Show"): the same card, inline.
 * The studio name renames the saved studio the card names (Engineering: current.id, else a new saved studio); the show
 * is one of theirs or a name they type, which titles the recording and the broadcast from the next take. While live or
 * recording the show stays put (the server says no, and the logo in the corner follows the show).
 */
function EditCard({ studioName, showTitle, view, onDone, onShow }: { studioName: string; showTitle: string; view: StudioView | undefined; onDone: () => void; onShow?: () => void }) {
  const qc = useQueryClient();
  const setups = useSetups(null);
  const shows = view?.shows ?? [];
  const hosted = shows.find((x) => x.id === view?.showId);
  // No show of theirs matches (no list, an empty one, or a showId outside it): the name they see is a typed one.
  const typedNow = !hosted || (view?.showTyped ?? hosted.title.trim() !== showTitle.trim());
  // No saved studio name yet (studio 13, 29 Nov): start from the name the Studio's header shows.
  const shownName = studioName || view?.name?.trim() || "";
  const [name, setName] = useState(shownName);
  const [pick, setPick] = useState<string>(!hosted || typedNow ? TYPED : String(hosted.id));
  const [typed, setTyped] = useState(typedNow ? showTitle : "");
  const onAir = !!(view?.live || view?.recording);
  const showChanged = pick === TYPED ? typed.trim() !== showTitle.trim() : Number(pick) !== view?.showId || typedNow;
  const nameChanged = name.trim() !== shownName.trim();
  const save = useMutation({
    mutationFn: async () => {
      if (showChanged && !onAir) {
        const body = pick === TYPED ? { showTitle: typed.trim() } : { showId: Number(pick) };
        const v = await (await apiRequest("PATCH", "/api/host/my-studio", body)).json();
        qc.setQueryData(MY_STUDIO, (old: object | undefined) => ({ ...(old ?? {}), ...v }));
        // The Studio's 8 s poll asks with the show it opened on; a different one counts as a pick and would undo this.
        onShow?.();
      }
      if (nameChanged && name.trim()) {
        // Saved studios belong to a show: after a switch, the card may name another one, so ask again first.
        const cur = showChanged ? (await (await apiRequest("GET", SETUPS)).json()).current : setups.data?.current;
        if (cur?.id) await apiRequest("PATCH", `${SETUPS}/${cur.id}`, { name: name.trim() });
        else { await apiRequest("POST", SETUPS, { name: name.trim() }); notesStudioChanged(); }
      }
    },
    onSuccess: onDone,
    onSettled: () => { void qc.invalidateQueries({ queryKey: [SETUPS] }); },
  });
  const canSave = (nameChanged && !!name.trim()) || (showChanged && !onAir && (pick !== TYPED || !!typed.trim()));
  return (
    <form className="rounded-xl border border-[#053877] px-3.5 py-3" onSubmit={(e) => { e.preventDefault(); if (canSave) save.mutate(); }} data-testid="show-panel-edit">
      <label className={label} htmlFor="sp-studio">Studio name</label>
      <input id="sp-studio" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder="Name this studio" className={`${field} mt-1`} autoFocus data-testid="show-panel-edit-name" />
      <label className={`${label} mt-3 block`} htmlFor="sp-show">Show</label>
      {/* No shows of their own (PM, 29 Nov): no picker, just the name box. */}
      {shows.length > 0 ? (
        <>
          <select id="sp-show" value={pick} onChange={(e) => setPick(e.target.value)} disabled={onAir} className={`${field} mt-1`} data-testid="show-panel-edit-show">
            {shows.map((x) => <option key={x.id} value={String(x.id)}>{x.title}</option>)}
            <option value={TYPED}>Type a name</option>
          </select>
          {pick === TYPED && <input value={typed} onChange={(e) => setTyped(e.target.value)} maxLength={80} placeholder="Show name" disabled={onAir} className={`${field} mt-1.5`} aria-label="Show name" data-testid="show-panel-edit-typed" />}
        </>
      ) : <input id="sp-show" value={typed} onChange={(e) => setTyped(e.target.value)} maxLength={80} placeholder="Show name" disabled={onAir} className={`${field} mt-1`} data-testid="show-panel-edit-typed" />}
      <p className="mt-1.5 text-[12px] leading-snug text-[#475467] [text-wrap:pretty]" data-testid="show-panel-edit-hint">{onAir ? "You're live or recording. Change the show after the show." : "Your recordings take the studio name. Your live streams take the show name."}</p>
      {save.error && <p className="mt-1.5 text-[12px] font-medium text-[#b42318]" role="alert">{say(save.error)}</p>}
      <div className="mt-3 flex justify-end gap-2">
        <button type="button" onClick={onDone} disabled={save.isPending} className="h-8 rounded-lg border border-[#d0d5dd] px-3 text-[13px] font-bold text-[#344054] hover:bg-[#f9fafb]" data-testid="show-panel-edit-cancel">Cancel</button>
        <button type="submit" disabled={!canSave || save.isPending} className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#053877] px-4 text-[13px] font-bold text-white disabled:opacity-50" data-testid="show-panel-edit-save">{save.isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}Save</button>
      </div>
    </form>
  );
}

function initials(name: string): string {
  const w = name.trim().split(/\s+/).filter(Boolean);
  return ((w[0]?.[0] ?? "") + (w.length > 1 ? w[w.length - 1][0] : "")).toUpperCase() || "?";
}

/** "Today · 2:00 PM EST", "Tomorrow · …", else "Tue, Dec 1 · …", in the host's own time zone. */
function when(iso: string, text: string): [string, string] {
  const t = Date.parse(iso);
  if (!t) return [text, ""];
  const d = new Date(t);
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(d) - day(new Date())) / 86_400_000);
  const date = diff === 0 ? "Today" : diff === 1 ? "Tomorrow" : d.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" });
  return [date, d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit", timeZoneName: "short" })];
}

export function ShowPanel({ showTitle: given, onShow, onPrompter }: { showTitle: string; onShow?: () => void; /** Computers only, where the teleprompter is. */ onPrompter?: (name: string, text: string) => Promise<void> }) {
  // The Studio line is the saved studio they're in, as named on the Studio page; never the room's own stored name,
  // which nobody can rename (it read "Veteran Benefits Podcast" under a studio renamed "Next Mile Podcast", 27 Nov).
  const studioName = useCurrentStudioName();
  const qc = useQueryClient();
  // The Studio's own query (never fetched from here): an edit saved into it updates the header line at once.
  const view = useQuery<StudioView>({ queryKey: MY_STUDIO, enabled: false, queryFn: async () => (await apiRequest("GET", "/api/host/my-studio")).json() }).data;
  const [editing, setEditing] = useState(false);
  const showTitle = view?.showTitle || given;
  const next = useQuery<NextGuest>({ queryKey: ["/api/host/guest-invites/next"], staleTime: 60_000, queryFn: async () => (await apiRequest("GET", "/api/host/guest-invites/next")).json() });
  const allowance = useBriefAllowance();
  const [brief, setBrief] = useState(false);
  const g = next.data;
  const hasBrief = !!g?.briefId && allowance.data?.on === true;
  // One name when the studio is named after its show: the same rule as the top bar.
  const names = useStudioNames(showTitle), same = !names.studio;
  return (
    <div className="flex flex-col gap-3 p-4" data-testid="show-panel">
      {editing ? <EditCard studioName={studioName} showTitle={showTitle} view={view} onDone={() => setEditing(false)} onShow={onShow} /> : (
        <div className="relative rounded-xl border border-[#e4e7ec] px-3.5 py-3">
          <button type="button" onClick={() => setEditing(true)} className="absolute right-3 top-2.5 text-[13px] font-bold text-[#053877] hover:underline" data-testid="show-panel-edit-open">Edit</button>
          {!same && <><div className={label}>Studio</div><div className="pr-10 text-[15px] font-bold text-[#101828]" data-testid="show-panel-studio">{names.studio}</div></>}
          <div className={`${same ? "" : "mt-2 "}${label}`}>Show</div>
          <div className={`${same ? "pr-10 " : ""}text-[15px] font-bold text-[#101828]`} data-testid="show-panel-show">{names.show}</div>
        </div>
      )}
      <div className="rounded-xl border border-[#e4e7ec] px-3.5 py-3">
        <div className={label}>Next guest</div>
        {next.isLoading ? (
          <div className="mt-1 h-10" />
        ) : !g ? (
          <div className="mt-1 flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-sm text-[#475467]" data-testid="show-panel-no-guest">No guest booked yet.
            <a href="/host/dashboard/guests" className="font-bold text-[#053877] hover:underline">Invite a guest</a>
          </div>
        ) : (
          // The time is one unbroken line under the name (PM, 26 Nov: never break at the "·"); when the row is too
          // narrow for it and the button, the button drops to the next line instead. In a panel too narrow for it beside
          // the photo, it starts under the photo (PM, 23 Dec: at 1024 it ran past the card).
          <div className="[container-type:inline-size]">
            <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-2" data-testid="show-panel-guest">
              <div className="grid max-w-full grid-cols-[40px_minmax(0,1fr)] items-center gap-x-2.5">
                <span className="row-span-2 flex h-10 w-10 items-center justify-center rounded-full bg-[#eef3fb] text-sm font-bold text-[#053877] [@container(max-width:254px)]:row-span-1" aria-hidden>{initials(g.guestName)}</span>
                <div className="truncate text-[15px] font-bold text-[#101828]">{g.guestName}</div>
                <div className="flex items-center gap-1 whitespace-nowrap text-[13px] text-[#475467] [@container(max-width:254px)]:col-span-2 [@container(max-width:254px)]:mt-1.5"><CalendarClock className="h-3.5 w-3.5 shrink-0 [@container(max-width:210px)]:hidden" />{(() => { const [d, t] = when(g.whenIso, g.whenText); return t ? `${d} · ${t}` : d; })()}</div>
              </div>
              {hasBrief && (
                <button type="button" onClick={() => setBrief(!brief)} aria-expanded={brief} className="ml-auto flex shrink-0 items-center gap-1 rounded-lg border border-[#d0d5dd] px-2 py-1.5 text-[13px] font-bold text-[#053877] hover:bg-[#f9fafb]" data-testid="show-panel-brief">
                  <Search className="h-3.5 w-3.5" />{brief ? "Hide brief" : "Guest brief"}
                </button>
              )}
            </div>
          </div>
        )}
      </div>
      {hasBrief && brief && g?.briefId && <BriefCard id={g.briefId} onPrompter={onPrompter} onGone={() => { setBrief(false); void qc.invalidateQueries({ queryKey: ["/api/host/guest-invites/next"] }); }} />}
    </div>
  );
}
