// Saved studios, Start from a template and Save this setup as… A setup is the studio's scenes, Media and look saved
// under a name. Since 27 Nov (Andrew: "Build A (rows)") the dashboard's Studio page lists them as rows and Open loads
// one; there's no picker before the camera check. In the studio, Scenes ⋯ saves today's or adds a template's scenes.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, MoreHorizontal, X } from "lucide-react";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { TEMPLATES, freeName, type TemplateId } from "@shared/studioTemplates";
import { LIMITS, newId, type RoomKit, type Scene } from "./look";
import { ScenePicture } from "./ScenesPanel";

const NAVY = "#053877";
const LOOK_KEY = ["/api/host/room/look"];
const say = (e: unknown) => ((e as Error).message ?? "").replace(/^\d+:\s*/, "").replace(/^\{"message":"|"\}$/g, "") || "Try again in a moment.";
const day = (iso: string) => (!iso ? "" : new Date(iso).toDateString() === new Date().toDateString() ? "Today" : new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" }));
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

type First = Partial<Scene> | null;
type Card = { id: string; name: string; savedAt: string; usedAt: string; auto: boolean; status: "draft" | "recorded" | "live"; active?: boolean; scenes: number; clips: number; first: First };
type Current = { name: string; usedAt: string; scenes: number; clips: number; first: First };
type Setups = { current: Current | null; setups: Card[] };
const SETUPS_KEY = "/api/host/my-studio/setups";

export function useSetups(showId: number | null | undefined) {
  return useQuery<Setups>({ queryKey: [SETUPS_KEY, showId ?? null], queryFn: async () => (await apiRequest("GET", SETUPS_KEY)).json(), retry: false, staleTime: 0 });
}

/**
 * The saved studio the room is in now, by name: the one whose scenes match today's (Andrew, 27 Nov: he renamed his saved
 * studio and the Show panel still read the old name). "" when today's look isn't a saved studio (or was changed since).
 */
export function useCurrentStudioName(): string {
  const q = useSetups(null);
  const n = q.data?.current?.name ?? "";
  return n === "Last time" ? "" : n;
}

/* ───────────────────────── Saved studios (the dashboard's Studios page) ───────────────────────── */

type Status = Card["status"];
const PILL: Record<Status | "live-now" | "recording-now", { label: string; cls: string }> = {
  "live-now": { label: "Live now", cls: "bg-[#d92d20] text-white" },
  "recording-now": { label: "Recording", cls: "bg-[#d92d20] text-white" },
  live: { label: "Live", cls: "bg-[#fee4e2] text-[#b42318]" },
  recorded: { label: "Recorded", cls: "bg-[#ecfdf3] text-[#027a48]" },
  draft: { label: "Draft", cls: "bg-[#f2f4f7] text-[#475467] dark:bg-white/10 dark:text-white/80" },
};
function StatusPill({ k }: { k: keyof typeof PILL }) {
  return (
    <span className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[11.5px] font-semibold ${PILL[k].cls}`} data-testid="studio-status">
      {(k === "live-now" || k === "recording-now") && <span className="h-1.5 w-1.5 rounded-full bg-white" aria-hidden />}{PILL[k].label}
    </span>
  );
}
const isUntitled = (name: string) => /^Untitled studio( \d+)?$/.test(name);

/**
 * The Studios page's list (Andrew, 28 Nov: "Yes, build it" to exports/studios-mockup): every studio with its status
 * (Draft until it's recorded or goes live), its date and Open. The one the room is in opens straight back in, even
 * live or recording; any other loads first, so not while live or recording. A studio is made by a template below.
 */
export function SavedStudios({ live, recording }: { live: boolean; recording: boolean }) {
  const q = useSetups(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [menu, setMenu] = useState("");
  const [renaming, setRenaming] = useState<Card | null>(null);
  const [deleting, setDeleting] = useState<Card | null>(null);
  const list = q.data?.setups ?? [];
  const locked = live || recording;
  if (q.isError) return <p className="text-sm text-muted-foreground">Your studios show here once you've opened one.</p>;
  const open = async (c: Card) => {
    if (c.active) { window.location.href = "/my-studio"; return; }
    setBusy(c.id); setError("");
    try { await apiRequest("POST", `${SETUPS_KEY}/${c.id}/use`); window.location.href = "/my-studio"; }
    catch (e) { setError(say(e)); setBusy(""); }
  };
  const act = async (fn: () => Promise<unknown>) => {
    setError("");
    try { await fn(); await q.refetch(); } catch (e) { setError(say(e)); }
  };
  const cols = "sm:grid-cols-[minmax(0,1fr)_104px_84px_96px]";
  return (
    <section className="space-y-1.5" data-testid="saved-studios">
      <h2 className="text-[13px] font-semibold text-muted-foreground">Saved studios</h2>
      {error && <p className="rounded-xl bg-[#fef3f2] px-4 py-2.5 text-sm font-medium text-[#b42318]" role="alert">{error}</p>}
      <div className="rounded-[14px] border border-border bg-card">
        {q.isLoading ? (
          <div className="flex h-24 items-center justify-center"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>
        ) : !list.length ? (
          <p className="px-4 py-3.5 text-sm text-muted-foreground" data-testid="saved-studios-empty">None yet. Pick a template below, or start blank, and it shows here as a draft.</p>
        ) : <>
          <div className={`hidden gap-3 border-b border-border px-4 py-2 text-xs text-muted-foreground sm:grid ${cols}`}>
            <span>Name</span><span>Status</span><span>Date</span><span />
          </div>
          {list.map((c) => {
            const k: keyof typeof PILL = c.active && live ? "live-now" : c.active && recording ? "recording-now" : c.status ?? "draft";
            const when = day(c.usedAt || c.savedAt);
            const off = locked && !c.active;
            return (
              <div key={c.id} className={`grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 border-b border-border px-3 py-2 last:border-b-0 sm:gap-3 sm:px-4 ${cols}`} data-testid="saved-studio">
                <span className="min-w-0">
                  <span className={`block truncate text-sm font-semibold ${isUntitled(c.name) ? "text-muted-foreground" : ""}`} title={c.name}>{c.name}</span>
                  <span className="mt-0.5 flex items-center gap-2 text-xs text-muted-foreground sm:hidden"><StatusPill k={k} />{when}</span>
                </span>
                <span className="hidden sm:block"><StatusPill k={k} /></span>
                <span className="hidden text-sm text-muted-foreground sm:block">{when}</span>
                <span className="flex items-center justify-end gap-0.5">
                  <button type="button" onClick={() => void open(c)} disabled={off || !!busy} title={off ? "You're live or recording. Open another studio after the show." : undefined}
                    className="flex h-9 items-center gap-1 px-2 text-sm font-bold text-[#053877] hover:underline disabled:opacity-50 disabled:no-underline dark:text-white" data-testid="saved-studio-open">
                    {busy === c.id && <Loader2 className="h-3.5 w-3.5 animate-spin" />}Open
                  </button>
                  <span className="relative">
                    <button type="button" onClick={() => setMenu(menu === c.id ? "" : c.id)} aria-label={`More for ${c.name}`} aria-expanded={menu === c.id} className="flex h-9 w-9 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted" data-testid="saved-studio-more"><MoreHorizontal className="h-4 w-4" /></button>
                    {menu === c.id && (
                      <Menu onClose={() => setMenu("")} className="right-0 top-10 w-36">
                        <MenuItem onClick={() => { setMenu(""); setRenaming(c); }} testId="setup-rename">Rename</MenuItem>
                        <MenuItem onClick={() => { setMenu(""); void act(() => apiRequest("POST", `${SETUPS_KEY}/${c.id}/duplicate`)); }} testId="setup-duplicate">Duplicate</MenuItem>
                        <MenuItem onClick={() => { setMenu(""); setDeleting(c); }} danger testId="setup-delete">Delete</MenuItem>
                      </Menu>
                    )}
                  </span>
                </span>
              </div>
            );
          })}
        </>}
      </div>

      {renaming && (
        <NameDialog title="Rename" start={isUntitled(renaming.name) ? "" : renaming.name} cta="Rename" onClose={() => setRenaming(null)}
          onSave={async (name) => { await apiRequest("PATCH", `${SETUPS_KEY}/${renaming.id}`, { name }); await q.refetch(); setRenaming(null); }} />
      )}
      {deleting && (
        <Dialog title={`Delete ${deleting.name}?`} onClose={() => setDeleting(null)}>
          <p className="text-sm text-[#475467]">This studio goes from your list for good. Your recordings stay in your Library.</p>
          <div className="mt-5 flex justify-end gap-2">
            <button type="button" onClick={() => setDeleting(null)} className="h-10 rounded-xl border border-[#d0d5dd] bg-white px-4 text-sm font-semibold">Cancel</button>
            <button type="button" onClick={() => { const c = deleting; setDeleting(null); void act(() => apiRequest("DELETE", `${SETUPS_KEY}/${c.id}`)); }} className="h-10 rounded-xl bg-[#d92d20] px-4 text-sm font-bold text-white" data-testid="setup-delete-go">Delete</button>
          </div>
        </Dialog>
      )}
    </section>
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
              <span className="h-[54px] w-24 shrink-0 overflow-hidden rounded-md"><ScenePicture s={scenes[0]} scale={0.7} /></span>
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
        toast({ title: r.updated ? `Updated ${n}` : `Saved ${n}`, description: "It's under Saved studios on your Studios page." });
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
