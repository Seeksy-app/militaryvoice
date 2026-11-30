import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, ChevronDown, MoreHorizontal } from "lucide-react";
import { DAYS, type BookingSetup, type Day } from "@shared/booking";
import { apiRequest } from "@/lib/queryClient";
import { field, hhmmLabel, link, quietBtn } from "./bookingUi";

/**
 * Booking page templates (Andrew via PM, 29 Nov: "Let's allow somebody to save a template of a booking page"): a named
 * copy of the hours and the meeting (length, gap, notice, days ahead), never the calendar, the time zone or the link.
 * Pick one to fill the form; Save makes it live, as any change. Up to TEMPLATE_MAX each (the server says 400 at 10,
 * 409 on a name already used). GET/POST /api/host/booking/templates, PATCH/DELETE /api/host/booking/templates/:id.
 */
export type Settings = Pick<BookingSetup, "hours" | "length" | "gap" | "noticeHours" | "daysAhead">;
export type Template = Settings & { id: string; name: string };
/** The list as a plain array or { templates }, ids as strings whether the server sends numbers or not. */
const listOf = (j: unknown): Template[] => {
  const a = Array.isArray(j) ? j : Array.isArray((j as { templates?: unknown })?.templates) ? (j as { templates: unknown[] }).templates : [];
  return (a as (Template & { id: string | number })[]).filter((t) => t && t.hours && t.name).map((t) => ({ ...t, id: String(t.id) }));
};
export const TEMPLATE_MAX = 10;
const KEY = "/api/host/booking/templates";
const say = (e: unknown) => ((e as Error).message ?? "").replace(/^\d+:\s*/, "").replace(/^\{"message":"|"\}$/g, "") || "That didn't save. Try again.";

const SHORT: Record<Day, string> = { mon: "Mon", tue: "Tue", wed: "Wed", thu: "Thu", fri: "Fri", sat: "Sat", sun: "Sun" };
const hour = (v: string) => hhmmLabel(v).replace(":00", "");

/** "Mon–Fri · 9 am–12 pm · 30 min": the days (a run reads as a range), the hours when every day has the same, the length. */
export function summary(t: Settings): string {
  const on = DAYS.filter((d) => t.hours[d].on);
  if (!on.length) return `No days · ${t.length} min`;
  const idx = on.map((d) => DAYS.indexOf(d));
  const run = idx.every((x, i) => i === 0 || x === idx[i - 1] + 1);
  const days = on.length === 7 ? "Every day" : run && on.length > 2 ? `${SHORT[on[0]]}–${SHORT[on[on.length - 1]]}` : on.map((d) => SHORT[d]).join(", ");
  const h = t.hours[on[0]];
  const same = on.every((d) => t.hours[d].from === h.from && t.hours[d].to === h.to);
  return [days, same ? `${hour(h.from)}–${hour(h.to)}` : "", `${t.length} min`].filter(Boolean).join(" · ");
}

/** A starting name from the settings, e.g. "Mon–Fri · 30 min". */
const suggest = (t: Settings) => { const s = summary(t).split(" · "); return `${s[0]} · ${s[s.length - 1]}`; };

export function useTemplates() {
  return useQuery<Template[]>({ queryKey: [KEY], retry: false, queryFn: async () => listOf(await (await apiRequest("GET", KEY)).json()) });
}

/** Above the settings: Templates ▾ opens the list; a pick fills the form. Rename and Delete in each row's ⋯. */
export function TemplatesPicker({ onPick }: { onPick: (t: Template) => void }) {
  const qc = useQueryClient();
  const list = useTemplates().data ?? [];
  const [open, setOpen] = useState(false);
  const [menu, setMenu] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const [asking, setAsking] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const shut = () => { setOpen(false); setMenu(null); setRenaming(null); setAsking(null); };
    const close = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) shut(); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") shut(); };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", esc); };
  }, [open]);
  const done = () => { setMenu(null); setRenaming(null); setAsking(null); void qc.invalidateQueries({ queryKey: [KEY] }); };
  const rename = useMutation({ mutationFn: async (r: { id: string; name: string }) => apiRequest("PATCH", `${KEY}/${r.id}`, { name: r.name.trim() }), onSuccess: done });
  const drop = useMutation({ mutationFn: async (id: string) => apiRequest("DELETE", `${KEY}/${id}`), onSuccess: done });
  const err = rename.error ?? drop.error;
  return (
    <div ref={box} className="relative" data-testid="booking-templates">
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className={quietBtn} data-testid="booking-templates-open">
        Templates{list.length > 0 && <span className="tabular-nums text-muted-foreground">{list.length}</span>}<ChevronDown className="h-4 w-4" />
      </button>
      {open && (
        <div className="absolute left-0 z-30 mt-1.5 w-[min(25rem,calc(100vw-2rem))] rounded-xl border border-border bg-white p-1.5 shadow-[0_12px_32px_-12px_rgba(16,24,40,0.35)] dark:bg-[#0b1b33]" data-testid="booking-templates-list">
          {list.length === 0 ? (
            <p className="px-3 py-2.5 text-sm text-muted-foreground [text-wrap:pretty]" data-testid="booking-templates-empty">No templates yet. Set your hours and meeting below, then Save as template to switch back to them any time.</p>
          ) : list.map((t) => (
            <div key={t.id} className="relative">
              {renaming?.id === t.id ? (
                <form className="flex items-center gap-2 px-2 py-1.5" onSubmit={(e) => { e.preventDefault(); if (renaming.name.trim()) rename.mutate(renaming); }}>
                  <input value={renaming.name} onChange={(e) => setRenaming({ ...renaming, name: e.target.value })} maxLength={60} autoFocus aria-label="Template name" className={`${field} h-9`} />
                  <button type="submit" disabled={!renaming.name.trim() || rename.isPending} className="h-9 shrink-0 rounded-lg bg-[#053877] px-3 text-sm font-bold text-white disabled:opacity-50">Save</button>
                  <button type="button" onClick={() => setRenaming(null)} className="h-9 shrink-0 px-1.5 text-sm font-semibold text-muted-foreground">Cancel</button>
                </form>
              ) : asking === t.id ? (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-lg border border-border px-3 py-2 text-sm">
                  <span className="min-w-0 flex-1 font-medium">Delete "{t.name}"?</span>
                  <button type="button" onClick={() => drop.mutate(t.id)} disabled={drop.isPending} className="font-bold text-[#b42318]" data-testid="booking-template-delete-yes">Delete</button>
                  <button type="button" onClick={() => setAsking(null)} className="font-semibold text-muted-foreground">Keep</button>
                </div>
              ) : (
                <div className="flex items-center rounded-lg hover:bg-[#f2f4f7] dark:hover:bg-white/5">
                  <button type="button" onClick={() => { onPick(t); setOpen(false); }} className="min-w-0 flex-1 px-3 py-2 text-left" data-testid={`booking-template-${t.id}`}>
                    <span className="block truncate text-sm font-semibold">{t.name}</span>
                    <span className="block truncate text-[13px] text-muted-foreground">{summary(t)}</span>
                  </button>
                  <button type="button" onClick={() => setMenu(menu === t.id ? null : t.id)} aria-label={`More for ${t.name}`} aria-expanded={menu === t.id} className="mr-1 rounded-md p-1.5 text-muted-foreground hover:bg-black/5 dark:hover:bg-white/10" data-testid={`booking-template-menu-${t.id}`}><MoreHorizontal className="h-4 w-4" /></button>
                </div>
              )}
              {menu === t.id && !renaming && !asking && (
                <div className="absolute right-1 top-full z-40 w-36 rounded-lg border border-border bg-white py-1 shadow-lg dark:bg-[#0b1b33]">
                  <button type="button" onClick={() => { setRenaming({ id: t.id, name: t.name }); setMenu(null); }} className="block w-full px-3 py-1.5 text-left text-sm hover:bg-[#f2f4f7] dark:hover:bg-white/5">Rename</button>
                  <button type="button" onClick={() => { setAsking(t.id); setMenu(null); }} className="block w-full px-3 py-1.5 text-left text-sm text-[#b42318] hover:bg-[#f2f4f7] dark:hover:bg-white/5">Delete</button>
                </div>
              )}
            </div>
          ))}
          {err && <p className="px-3 py-1.5 text-[13px] font-medium text-[#b42318]" role="alert">{say(err)}</p>}
          <p className="mt-1 border-t border-border px-3 pb-1 pt-2 text-[12px] text-muted-foreground">{list.length} of {TEMPLATE_MAX} saved. Picking one fills the form; Save makes it live.</p>
        </div>
      )}
    </div>
  );
}

/** Beside Save: name what's on the form and keep it. Never the calendar, the zone or the link. */
export function SaveAsTemplate({ settings }: { settings: Settings }) {
  const qc = useQueryClient();
  const count = useTemplates().data?.length ?? 0;
  const [name, setName] = useState<string | null>(null);
  const [saved, setSaved] = useState("");
  const add = useMutation({
    mutationFn: async (n: string) => apiRequest("POST", KEY, { name: n, ...settings }),
    onSuccess: (_r, n) => { setName(null); setSaved(n); void qc.invalidateQueries({ queryKey: [KEY] }); },
  });
  const full = count >= TEMPLATE_MAX;
  if (name === null) return (
    <>
      <button type="button" onClick={() => { setSaved(""); add.reset(); setName(suggest(settings)); }} disabled={full} className={quietBtn} data-testid="booking-template-save-open">Save as template</button>
      {full ? <span className="text-[13px] text-muted-foreground">You can keep up to {TEMPLATE_MAX} templates. Delete one first.</span>
        : saved && <span className="inline-flex items-center gap-1 text-[13px] font-medium text-[#14532d] dark:text-emerald-300" data-testid="booking-template-saved"><Check className="h-4 w-4" />Saved "{saved}" to Templates</span>}
    </>
  );
  return (
    <form className="flex w-full flex-wrap items-center gap-2 sm:w-auto" onSubmit={(e) => { e.preventDefault(); if (name.trim()) add.mutate(name.trim()); }} data-testid="booking-template-save-form">
      <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} autoFocus placeholder="Weekday mornings · 30 min" aria-label="Template name" className={`${field} sm:w-64`} data-testid="booking-template-name" />
      <button type="submit" disabled={!name.trim() || add.isPending} className="inline-flex h-10 items-center rounded-lg bg-[#053877] px-4 text-sm font-bold text-white disabled:opacity-50" data-testid="booking-template-save">Save template</button>
      <button type="button" onClick={() => setName(null)} className={`${link} px-1 text-sm`}>Cancel</button>
      <span className="basis-full text-[12px] text-muted-foreground">Keeps your hours and meeting settings. Your calendar and link stay as they are.</span>
      {add.error && <span className="basis-full text-[13px] font-medium text-[#b42318]" role="alert">{say(add.error)}</span>}
    </form>
  );
}
