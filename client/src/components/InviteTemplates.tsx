// Invite templates (Andrew, 21 Dec 2026: "add the ability to save an invite as a template (so podcaster doesn't have to
// add the same questions every time)"). A template keeps the show, where they record, the note, the questions and the
// booking tick. Never the guest, the date or the link. The menu sits at the top of Invite a guest's form; saving is under it.
import { useEffect, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronDown, FileText, Loader2, Pencil, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";

export type TemplateFields = { showId: number | null; where: string; note: string; questions: string[]; includeBooking: boolean };
export type InviteTemplate = TemplateFields & { id: number; name: string; updatedAt: string };

const KEY = ["/api/host/guest-invite-templates"];
/** The server's own plain sentence (apiRequest puts it in message). A page of code instead: say it simply. */
export const say = (e: unknown) => { const m = ((e as Error).message ?? "").trim(); return !m || /^(\d+:|<|\{)/.test(m) ? "Try again in a moment." : m; };
/** Square-ish corners: Andrew doesn't want pills, and rounded-lg is 16px on this site. */
export const SQ = "rounded-[6px]";
export const statusOf = (e: unknown) => (e as { status?: number }).status ?? 0;
export const WHERE: Record<string, string> = { studio: "MilitaryVoices Studio", zoom: "Zoom", streamyard: "StreamYard", restream: "Restream", obs: "OBS" };

/** "Zoom · 4 questions · a note": what one tap fills in. */
const holds = (t: InviteTemplate) => [WHERE[t.where], t.questions.length ? `${t.questions.length} question${t.questions.length === 1 ? "" : "s"}` : "", t.note.trim() ? "a note" : ""].filter(Boolean).join(" · ") || "Booking page choice only";

/** A question with its answers as buttons, stacked so the words are never cut. The first button is the safe one. */
export type Asking = { title: string; body?: string; actions: { label: string; tone?: "main" | "danger"; run: () => void }[] };
export function AskDialog({ ask, onClose }: { ask: Asking | null; onClose: () => void }) {
  return (
    <Dialog open={!!ask} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="w-[calc(100%-2rem)] max-w-sm gap-0 rounded-xl p-5" data-testid="invite-ask">
        <DialogTitle className="pr-6 text-lg [text-wrap:balance]">{ask?.title}</DialogTitle>
        <DialogDescription className={ask?.body ? "mt-1.5 text-sm [text-wrap:pretty]" : "sr-only"}>{ask?.body || ask?.title}</DialogDescription>
        <div className="mt-4 flex flex-col gap-2">
          {ask?.actions.map((a) => (
            <Button key={a.label} type="button" variant="outline" className={`rounded-[6px] h-10 font-semibold ${a.tone === "main" ? "border-[#053877] bg-[#053877] text-white hover:bg-[#04295a] hover:text-white" : a.tone === "danger" ? "text-red-700 dark:text-red-400" : ""}`} onClick={() => { onClose(); a.run(); }}>{a.label}</Button>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function useInviteTemplates() {
  return useQuery<InviteTemplate[]>({ queryKey: KEY, retry: false, queryFn: async () => (await apiRequest("GET", KEY[0])).json() });
}

/** "Use a template" at the top of the form: one tap fills it in. Rename and delete are on each line. */
export function TemplateMenu({ using, onUse, onRenamed, onDeleted }: { using: { id: number; name: string } | null; onUse: (t: InviteTemplate) => void; onRenamed: (t: InviteTemplate) => void; onDeleted: (id: number) => void }) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [edit, setEdit] = useState<{ id: number; name: string } | null>(null);
  const [gone, setGone] = useState<number | null>(null);
  const list = useInviteTemplates();
  const rename = useMutation({
    mutationFn: async (v: { id: number; name: string }) => (await apiRequest("PATCH", `${KEY[0]}/${v.id}`, { name: v.name.trim() })).json() as Promise<InviteTemplate>,
    onSuccess: (t) => { setEdit(null); onRenamed(t); void qc.invalidateQueries({ queryKey: KEY }); },
    onError: (e) => toast({ title: "Couldn't rename that", description: say(e), variant: "destructive" }),
  });
  const del = useMutation({
    mutationFn: async (id: number) => { await apiRequest("DELETE", `${KEY[0]}/${id}`); return id; },
    onSuccess: (id) => { setGone(null); onDeleted(id); void qc.invalidateQueries({ queryKey: KEY }); },
    onError: (e) => toast({ title: "Couldn't delete that", description: say(e), variant: "destructive" }),
  });
  const rows = list.data ?? [];
  const icon = "inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[6px] text-foreground hover:bg-muted";
  return (
    <Popover open={open} onOpenChange={(o) => { setOpen(o); setEdit(null); setGone(null); }}>
      <PopoverTrigger asChild>
        <button type="button" className="inline-flex h-10 w-full min-w-0 items-center gap-2 rounded-[6px] border border-border bg-background px-3 text-sm font-semibold hover:bg-muted sm:w-auto sm:max-w-full" data-testid="invite-template-menu">
          <FileText className="h-4 w-4 shrink-0 text-[#053877] dark:text-[#8fb5e8]" />
          <span className="min-w-0 truncate">{using ? <><span className="font-medium text-muted-foreground">Template: </span>{using.name}</> : "Use a template"}</span>
          <ChevronDown className="ml-auto h-4 w-4 shrink-0 text-muted-foreground" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[var(--radix-popover-trigger-width)] sm:min-w-[23rem] rounded-xl p-1.5" data-testid="invite-template-list">
        {list.isLoading ? <p className="flex items-center gap-2 p-2.5 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Getting your templates</p>
          : list.isError ? <p className="p-2.5 text-sm">We couldn't get your templates. <button type="button" onClick={() => void list.refetch()} className="font-semibold text-[#053877] underline underline-offset-2 dark:text-[#8fb5e8]">Try again</button></p>
          : !rows.length ? <p className="p-2.5 text-sm text-muted-foreground [text-wrap:pretty]" data-testid="invite-template-none"><b className="text-foreground">No templates yet.</b> Fill in your note and questions, then press <b className="text-foreground">Save as template</b> under the form. Next time, it's one tap.</p>
          : (
            <ul className="max-h-[19rem] overflow-y-auto">
              {rows.map((t) => (
                <li key={t.id} className="border-b border-border/60 last:border-0" data-testid={`invite-template-${t.id}`}>
                  {edit?.id === t.id ? (
                    <form className="flex items-center gap-1.5 p-1.5" onSubmit={(e) => { e.preventDefault(); e.stopPropagation(); if (edit.name.trim()) rename.mutate(edit); }}>
                      <Input value={edit.name} onChange={(e) => setEdit({ id: t.id, name: e.target.value })} maxLength={60} className="h-9 min-w-0" aria-label="Template name" autoFocus />
                      <Button type="submit" size="sm" className="rounded-[6px] h-9" disabled={rename.isPending || !edit.name.trim()}>Save</Button>
                      <Button type="button" size="sm" variant="ghost" className="rounded-[6px] h-9 px-2" onClick={() => setEdit(null)}>Cancel</Button>
                    </form>
                  ) : gone === t.id ? (
                    <div className="flex items-center gap-1.5 p-1.5 pl-2.5">
                      <p className="min-w-0 flex-1 truncate text-sm">Delete <b>{t.name}</b>?</p>
                      <Button type="button" size="sm" variant="outline" className="rounded-[6px] h-9 text-red-700 dark:text-red-400" disabled={del.isPending} onClick={() => del.mutate(t.id)} data-testid={`invite-template-delete-yes-${t.id}`}>Delete</Button>
                      <Button type="button" size="sm" variant="ghost" className="rounded-[6px] h-9 px-2" onClick={() => setGone(null)}>Keep</Button>
                    </div>
                  ) : (
                    <div className="flex items-center gap-0.5 rounded-lg hover:bg-muted/60">
                      <button type="button" onClick={() => { setOpen(false); onUse(t); }} className="min-w-0 flex-1 px-2.5 py-2 text-left" data-testid={`invite-template-use-${t.id}`}>
                        <span className="block break-words text-sm font-semibold [text-wrap:pretty]">{t.name}</span>
                        <span className="block text-xs text-muted-foreground [text-wrap:pretty]">{holds(t)}</span>
                      </button>
                      <button type="button" onClick={() => { setGone(null); setEdit({ id: t.id, name: t.name }); }} className={icon} aria-label={`Rename ${t.name}`}><Pencil className="h-4 w-4" /></button>
                      <button type="button" onClick={() => { setEdit(null); setGone(t.id); }} className={icon} aria-label={`Delete ${t.name}`}><Trash2 className="h-4 w-4" /></button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
      </PopoverContent>
    </Popover>
  );
}

/** Name it and it's saved. Started from a template: change that one, or save a new one. */
export function SaveTemplateDialog({ open, onClose, fields, using, onSaved }: { open: boolean; onClose: () => void; fields: TemplateFields; using: { id: number; name: string } | null; onSaved: (t: InviteTemplate) => void }) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const [name, setName] = useState("");
  const [err, setErr] = useState("");
  useEffect(() => { if (open) { setName(""); setErr(""); } }, [open]);
  const save = useMutation({
    mutationFn: async (id: number | null) => (id ? await apiRequest("PUT", `${KEY[0]}/${id}`, fields) : await apiRequest("POST", KEY[0], { ...fields, name: name.trim() })).json() as Promise<InviteTemplate>,
    onSuccess: (t, id) => { void qc.invalidateQueries({ queryKey: KEY }); onSaved(t); onClose(); toast({ title: id ? "Template updated" : "Template saved", description: "It's under Use a template, at the top of the form." }); },
    onError: (e) => setErr(say(e)),
  });
  const has: ReactNode[] = [WHERE[fields.where] ?? "", fields.questions.length ? `${fields.questions.length} question${fields.questions.length === 1 ? "" : "s"}` : "", fields.note.trim() ? "your note" : ""].filter(Boolean);
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="w-[calc(100%-2rem)] max-w-md gap-0 rounded-xl p-5" data-testid="invite-template-save">
        <DialogTitle className="text-lg">Save as template</DialogTitle>
        <DialogDescription className="mt-1.5 text-sm [text-wrap:pretty]">It keeps {has.length ? <b className="text-foreground">{has.join(", ")}</b> : "your choices"}, plus your show and booking page choice. It leaves out the guest, the date and the link.</DialogDescription>
        {using && (
          <div className="mt-4 border-b border-border pb-4">
            <Button type="button" variant="outline" className="rounded-[6px] h-auto min-h-10 w-full whitespace-normal py-2 font-semibold" disabled={save.isPending} onClick={() => save.mutate(using.id)} data-testid="invite-template-update">Update {using.name}</Button>
          </div>
        )}
        <form className="mt-4" onSubmit={(e) => { e.preventDefault(); e.stopPropagation(); if (name.trim()) save.mutate(null); }}>
          <Label htmlFor="gi-t-name">{using ? "Or save a new one" : "Name it"}</Label>
          <div className="mt-1.5 flex gap-2">
            <Input id="gi-t-name" value={name} onChange={(e) => { setName(e.target.value); setErr(""); }} maxLength={60} placeholder="For example: Veteran authors" autoFocus={!using} aria-invalid={!!err} data-testid="invite-template-name" />
            <Button type="submit" className="rounded-[6px] h-9 shrink-0 bg-[#053877] px-5 font-semibold text-white hover:bg-[#04295a]" disabled={save.isPending || !name.trim()} data-testid="invite-template-save-yes">{save.isPending ? "Saving…" : "Save"}</Button>
          </div>
          {err && <p className="mt-1.5 text-xs font-medium text-red-700 dark:text-red-400" role="alert">{err}</p>}
        </form>
      </DialogContent>
    </Dialog>
  );
}
