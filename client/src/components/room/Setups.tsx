// Saved studios, Start from a template and Save this setup as… A setup is the studio's scenes, Media and look saved
// under a name. The dashboard's Studios page lists them (components/StudiosBoard.tsx, 28 Nov) and Open loads one;
// there's no picker before the camera check. In the studio, Scenes ⋯ saves today's or adds a template's scenes.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, MoreHorizontal, Pencil, X } from "lucide-react";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { TEMPLATES, freeName, type TemplateId } from "@shared/studioTemplates";
import { LIMITS, newId, type RoomKit, type Scene } from "./look";
import { ScenePicture } from "./ScenesPanel";
import { notesStudioChanged } from "./Teleprompter";

const NAVY = "#053877";
const LOOK_KEY = ["/api/host/room/look"];
const say = (e: unknown) => ((e as Error).message ?? "").replace(/^\d+:\s*/, "").replace(/^\{"message":"|"\}$/g, "") || "Try again in a moment.";
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

type First = Partial<Scene> | null;
type Card = { id: string; name: string; savedAt: string; usedAt: string; auto: boolean; status: "draft" | "recorded" | "live"; active?: boolean; scenes: number; clips: number; first: First };
// id (Engineering, 29 Nov): the saved row the card's name comes from, null when it reads "Last time".
type Current = { id?: string | null; name: string; usedAt: string; scenes: number; clips: number; first: First };
/** studioCount: every saved studio they have, whatever show it's under; `setups` is only the current show's. */
type Setups = { current: Current | null; setups: Card[]; studioCount?: number };
const SETUPS_KEY = "/api/host/my-studio/setups";

export function useSetups(showId: number | null | undefined, enabled = true) {
  return useQuery<Setups>({ queryKey: [SETUPS_KEY, showId ?? null], queryFn: async () => (await apiRequest("GET", SETUPS_KEY)).json(), retry: false, staleTime: 0, enabled });
}

/**
 * The saved studio the room is in now, by name (Andrew, 27 Nov: he renamed his saved studio and the Show panel still read
 * the old name). The server names the open one by its id; only when it isn't on the list, one with today's scenes.
 * "" when there's neither.
 */
export function useCurrentStudioName(enabled = true): string {
  const q = useSetups(null, enabled);
  const n = q.data?.current?.name ?? "";
  return n === "Last time" ? "" : n;
}
/**
 * The studio's name and its show's, for the top bar and the Show panel alike (Andrew, 23 Dec: "the Show name needs to be the
 * same in these two space"). studio is "" when it has none or it's the show's own name: then there's one name, said once.
 */
export function useStudioNames(showTitle: string, enabled = true): { studio: string; show: string } {
  const studio = useCurrentStudioName(enabled).trim(), show = showTitle.trim();
  return !show ? { studio: "", show: studio } : { studio: studio.toLowerCase() === show.toLowerCase() ? "" : studio, show };
}

/**
 * Rename the studio the room is in, only ever by its id (PM, 25 Dec: a fresh copy has the same scenes as its original, so
 * a name matched on scenes could land on the original). The open one is the row the server marks active. With none (never
 * saved, or its row is gone) the room is saved under the name as a studio of its own; another studio is never renamed
 * or written over.
 */
export async function renameOpenStudio(name: string): Promise<void> {
  const list = (await (await apiRequest("GET", SETUPS_KEY)).json()) as Setups;
  const open = list.setups.find((x) => x.active);
  if (open) { await apiRequest("PATCH", `${SETUPS_KEY}/${open.id}`, { name }); return; }
  if (list.setups.some((x) => !x.auto && x.name.toLowerCase() === name.toLowerCase())) throw new Error("You have a studio with that name. Pick another.");
  await apiRequest("POST", SETUPS_KEY, { name });
  notesStudioChanged();
}

/** The title in the top bar. The host clicks it, types and presses Enter or clicks away; Escape, or no name, keeps the old one. */
export function StudioTitle({ name, editable, className = "" }: { name: string; editable: boolean; className?: string }) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const [text, setText] = useState<string | null>(null);
  const dropped = useRef(false);
  const save = useMutation({
    mutationFn: renameOpenStudio,
    onError: (e) => toast({ title: "Couldn't rename the studio", description: say(e), variant: "destructive" }),
    // Held until the new name has been read back, so the old one doesn't flash.
    onSettled: () => qc.invalidateQueries({ queryKey: [SETUPS_KEY] }),
  });
  const shown = save.isPending ? save.variables ?? name : name;
  const title = `truncate text-[15px] font-bold tracking-tight`;
  if (!editable) return <p className={`${title} ${className}`} title={shown} data-testid="my-studio-name">{shown}</p>;
  if (text === null) {
    return (
      <button type="button" onClick={() => { dropped.current = false; setText(shown); }} disabled={save.isPending} title="Rename this studio" aria-label={`Rename the studio ${shown}`}
        className={`-mx-1.5 flex max-w-full items-center gap-1.5 rounded-md px-1.5 text-left hover:bg-[#f2f4f7] ${className}`} data-testid="my-studio-rename">
        <span className={title} data-testid="my-studio-name">{shown}</span>
        <Pencil className="h-3 w-3 shrink-0 text-[#667085]" aria-hidden />
      </button>
    );
  }
  const done = () => {
    const next = text.replace(/\s+/g, " ").trim();
    setText(null);
    if (!dropped.current && next && next !== name) save.mutate(next);
  };
  return (
    <input autoFocus size={1} value={text} maxLength={60} onChange={(e) => setText(e.target.value)} onFocus={(e) => e.target.select()} onBlur={done} aria-label="Studio name"
      onKeyDown={(e) => {
        if (e.key !== "Enter" && e.key !== "Escape") return;
        e.preventDefault(); e.stopPropagation();
        dropped.current = e.key === "Escape";
        e.currentTarget.blur();
      }}
      className={`-mx-1.5 block h-[22px] w-[calc(100%+12px)] min-w-[150px] max-w-[320px] rounded-md border border-[#053877] bg-white px-[5px] text-[15px] font-bold tracking-tight text-[#101828] outline-none ${className}`} data-testid="my-studio-name-input" />
  );
}

/* ───────────────────────── In the studio: Scenes ⋯ ───────────────────────── */

/** Scenes ⋯ in the studio: Start from a template… and Save this setup as…. */
export function SetupMenuButton({ onTemplate, onSave }: { onTemplate: () => void; onSave: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative">
      <button type="button" onClick={() => setOpen(!open)} aria-label="More for scenes" aria-expanded={open} className={`flex h-8 w-8 items-center justify-center rounded-lg border ${open ? "border-[#053877] bg-[#f5f8fd] text-[#053877]" : "border-[#e4e7ec] bg-white text-[#475467] hover:bg-[#f9fafb]"}`} data-testid="scenes-more"><MoreHorizontal className="h-4 w-4" /></button>
      {open && (
        <Menu onClose={() => setOpen(false)} className="right-0 top-9 w-[188px]">
          <MenuItem onClick={() => { setOpen(false); onTemplate(); }} testId="scenes-template">Start from a template…</MenuItem>
          <MenuItem onClick={() => { setOpen(false); onSave(); }} testId="scenes-save-setup">Save this setup as…</MenuItem>
        </Menu>
      )}
    </div>
  );
}

/** Adds a template's scenes after the host's own: never on air, a name in use gets a 2, and the studio's limit holds. */
export function TemplatesDialog({ kit, v3, onClose }: { kit: RoomKit; v3: boolean; onClose: () => void }) {
  const { toast } = useToast();
  const room = LIMITS.scenes - (kit.look?.scenes.length ?? 0);
  const add = (id: TemplateId) => {
    const t = TEMPLATES.find((x) => x.id === id)!;
    const all = t.scenes(v3);
    const fit = all.slice(0, Math.max(0, room));
    if (!fit.length) return;
    kit.change((l) => {
      const taken = new Set(l.scenes.map((s) => s.name));
      const last = l.scenes.reduce((m, s) => Math.max(m, s.n), 0);
      const added: Scene[] = fit.map((x, i) => {
        const name = freeName(x.name, taken);
        taken.add(name);
        return { ...x, id: newId(), n: last + 1 + i, name, stage: [], ...(x.boxes ? { boxes: x.boxes.map((b) => ({ ...b })) } : {}), look: { background: l.background } } as Scene;
      });
      return { ...l, scenes: [...l.scenes, ...added] };
    });
    toast({ title: fit.length < all.length ? `Added ${fit.length} of ${all.length} scenes` : `Added ${t.name}`, description: fit.length < all.length ? `Your studio holds ${LIMITS.scenes} scenes. Delete one to make room for more.` : "At the end of your list. Nothing went on air." });
    onClose();
  };
  return (
    <Dialog title="Start from a template" onClose={onClose} testId="templates-dialog">
      <p className="text-sm text-[#475467]">Adds the template's scenes to the end of your list. Your own scenes stay, and nothing goes on air.</p>
      {room <= 0 && <p className="mt-3 rounded-lg bg-[#fffaeb] px-3 py-2 text-sm text-[#93370d]">Your studio holds {LIMITS.scenes} scenes. Delete one to add a template.</p>}
      <div className="mt-4 flex flex-col gap-2.5">
        {TEMPLATES.map((t) => {
          const scenes = t.scenes(v3);
          return (
            <button key={t.id} type="button" onClick={() => add(t.id)} disabled={room <= 0} className="flex items-center gap-3 rounded-xl border border-[#e4e7ec] bg-white p-2.5 text-left hover:border-[#98a2b3] disabled:opacity-50" data-testid={`template-${t.id}`}>
              <span className="h-[54px] w-24 shrink-0 overflow-hidden rounded-md"><ScenePicture s={scenes[0]} /></span>
              <span className="min-w-0">
                <span className="block text-sm font-bold">{t.name} <span className="font-normal text-[#667085]">· {plural(scenes.length, "scene")}</span></span>
                <span className="block text-[13px] text-[#475467]">{t.line}</span>
                <span className="mt-0.5 block truncate text-xs text-[#667085]">{scenes.map((s) => s.name).join(", ")}</span>
              </span>
            </button>
          );
        })}
      </div>
    </Dialog>
  );
}

/** Save this setup as…: keeps today's scenes, Media and look for this show. The same name updates that setup. */
export function SaveSetupDialog({ show, showId, onClose }: { show: string; showId?: number | null; onClose: () => void }) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const q = useSetups(showId);
  const [name, setName] = useState("");
  const [touched, setTouched] = useState(false);
  // Start with the name of the setup they're using, so saving again just updates it.
  useEffect(() => { if (!touched && q.data?.current && q.data.current.name !== "Last time") setName(q.data.current.name); }, [q.data, touched]);
  const same = (q.data?.setups ?? []).some((x) => !x.auto && x.name.toLowerCase() === name.trim().toLowerCase());
  return (
    <NameDialog title="Save this setup" start={name} controlled={{ value: name, set: (v) => { setTouched(true); setName(v); } }} cta="Save setup" testId="save-setup-dialog"
      line={`Keeps today's scenes, Media and look for ${show || "your studio"}. Guests and the practice guest aren't saved.`}
      warn={same ? "You already have a setup with this name. Saving updates it; type a new name to keep both." : ""}
      onClose={onClose}
      onSave={async (n) => {
        const r = await (await apiRequest("POST", SETUPS_KEY, { name: n })).json() as { updated?: boolean };
        void qc.invalidateQueries({ queryKey: [SETUPS_KEY] });
        notesStudioChanged();
        toast({ title: r.updated ? `Updated ${n}` : `Saved ${n}`, description: "It's on your Studios page, under Most recent." });
        onClose();
      }} />
  );
}

/* ───────────────────────── Small pieces ───────────────────────── */

function Dialog({ title, onClose, children, testId }: { title: string; onClose: () => void; children: ReactNode; testId?: string }) {
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); }; window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k); }, [onClose]);
  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-[rgba(16,24,40,0.45)] p-4" onClick={onClose}>
      <div role="dialog" aria-modal aria-label={title} className="w-full max-w-[460px] rounded-2xl bg-white p-5 shadow-[0_24px_48px_rgba(16,24,40,0.24)]" onClick={(e) => e.stopPropagation()} data-testid={testId}>
        <div className="mb-2 flex items-start gap-3">
          <h2 className="flex-1 text-balance text-lg font-bold">{title}</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="-mr-1 -mt-1 flex h-8 w-8 items-center justify-center rounded-lg text-[#667085] hover:bg-[#f2f4f7]"><X className="h-5 w-5" /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

function NameDialog({ title, start, line, warn, cta, onSave, onClose, controlled, testId }: {
  title: string; start: string; line?: string; warn?: string; cta: string; onSave: (name: string) => Promise<void>; onClose: () => void;
  controlled?: { value: string; set: (v: string) => void }; testId?: string;
}) {
  const [own, setOwn] = useState(start);
  const value = controlled ? controlled.value : own;
  const set = controlled ? controlled.set : setOwn;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { input.current?.focus(); input.current?.select(); }, []);
  const save = async () => {
    const n = value.replace(/\s+/g, " ").trim();
    if (!n) { setError("Give it a name."); return; }
    setBusy(true); setError("");
    try { await onSave(n.slice(0, 60)); } catch (e) { setError(say(e)); setBusy(false); }
  };
  return (
    <Dialog title={title} onClose={onClose} testId={testId}>
      {line && <p className="text-sm text-[#475467]">{line}</p>}
      <label htmlFor="setup-name" className="mt-4 block text-sm font-semibold">Name</label>
      <input id="setup-name" ref={input} value={value} onChange={(e) => set(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") void save(); }} maxLength={60} placeholder="e.g. Interview with a guest" className="mt-1.5 h-11 w-full rounded-xl border border-[#d0d5dd] bg-white px-3.5 text-[15px] outline-none focus:border-[#053877] focus:ring-2 focus:ring-[#053877]/15" data-testid="setup-name" />
      {warn && <p className="mt-2 text-[13px] text-[#93370d]" data-testid="setup-name-warn">{warn}</p>}
      {error && <p className="mt-2 text-sm font-medium text-[#b42318]">{error}</p>}
      <div className="mt-5 flex justify-end gap-2">
        <button type="button" onClick={onClose} className="h-10 rounded-xl border border-[#d0d5dd] bg-white px-4 text-sm font-semibold">Cancel</button>
        <button type="button" onClick={() => void save()} disabled={busy} className="flex h-10 items-center gap-1.5 rounded-xl px-4 text-sm font-bold text-white disabled:opacity-60" style={{ background: NAVY }} data-testid="setup-name-save">{busy && <Loader2 className="h-4 w-4 animate-spin" />}{cta}</button>
      </div>
    </Dialog>
  );
}

function Menu({ onClose, className, children }: { onClose: () => void; className: string; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // Outside the menu and its own button's box (the button toggles it itself).
    const away = (e: PointerEvent) => { if (!(box.current?.parentElement ?? box.current)?.contains(e.target as Node)) onClose(); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    // Next tick, so the click that opened it doesn't close it.
    const t = window.setTimeout(() => window.addEventListener("pointerdown", away), 0);
    window.addEventListener("keydown", esc);
    return () => { clearTimeout(t); window.removeEventListener("pointerdown", away); window.removeEventListener("keydown", esc); };
  }, [onClose]);
  return <div ref={box} role="menu" className={`absolute z-20 w-40 rounded-xl border border-[#e4e7ec] bg-white p-1.5 shadow-[0_12px_24px_rgba(16,24,40,0.16)] ${className}`}>{children}</div>;
}

function MenuItem({ onClick, danger, children, testId }: { onClick: () => void; danger?: boolean; children: ReactNode; testId?: string }) {
  return <button type="button" role="menuitem" onClick={onClick} className={`block w-full rounded-lg px-2.5 py-2 text-left text-sm hover:bg-[#f5f8fd] ${danger ? "text-[#b42318]" : "text-[#101828]"}`} data-testid={testId}>{children}</button>;
}
