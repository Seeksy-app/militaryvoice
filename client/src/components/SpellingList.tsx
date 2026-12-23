// "Spelling list" on Podcast → Settings → Show details (Andrew's 22 Dec roadmap via PM: one correction fixes
// everywhere). The words this show spells its own way (guest names, ranks, units, acronyms), with the wrong spellings to
// swap. New transcripts, live captions and clips for the show come out spelled this way. Under it, the recent fixes made
// with "Fix a misspelled name", what each changed, and Undo. Only shows when the account has it (the Marine OCS account
// first). Server: server/spellings.ts and server/nameFix.ts. Engineering's file.
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import { Loader2, Trash2, X } from "lucide-react";

type Word = { to: string; from: string[] };
type Places = { transcript: number; captions: number; episode: number; website: number; clips: number; remade: number };
type Fix = { id: string; at: string; to: string; from: string[]; title: string; undone: string | null; show: { id: number; title: string; added: boolean } | null; places: Places };

const ON = "/api/host/spellings/on";
const LIST = (id: number) => `/api/host/hosting/shows/${id}/spellings`;
const FIXES = "/api/host/name-fixes";
const get = async <T,>(url: string): Promise<T> => (await apiRequest("GET", url)).json();
const split = (s: string) => s.split(",").map((x) => x.trim()).filter(Boolean);
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** "2 transcript lines, 3 episode details, 1 clip": the places a fix changed, in plain words. */
export function placesText(p: Places): string {
  const parts = [
    p.transcript && plural(p.transcript, "transcript line"),
    p.captions && plural(p.captions, "caption line"),
    p.episode && plural(p.episode, "episode detail"),
    p.website && plural(p.website, "website line"),
    p.clips && plural(p.clips, "clip"),
  ].filter(Boolean) as string[];
  return parts.length ? parts.join(", ") : "nothing yet";
}

export function SpellingList({ showId }: { showId: number }) {
  const on = useQuery({ queryKey: [ON], queryFn: () => get<{ on: boolean }>(ON), staleTime: 5 * 60_000 });
  if (!on.data?.on) return null;
  return <SpellingCard showId={showId} />;
}

function SpellingCard({ showId }: { showId: number }) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const list = useQuery({ queryKey: [LIST(showId)], queryFn: () => get<{ words: Word[]; max: number }>(LIST(showId)) });
  const fixes = useQuery({ queryKey: [FIXES], queryFn: () => get<{ fixes: Fix[] }>(FIXES) });
  const [to, setTo] = useState("");
  const [wrong, setWrong] = useState("");
  const fail = (e: Error) => toast({ title: "Couldn't save that", description: e.message.replace(/^\d+:\s*/, "").replace(/^\{"message":"(.*)"\}$/, "$1"), variant: "destructive" });
  const words = list.data?.words ?? [];

  const add = useMutation({
    mutationFn: async () => (await apiRequest("POST", LIST(showId), { to, from: split(wrong) })).json() as Promise<{ words: Word[] }>,
    onSuccess: (d) => { qc.setQueryData([LIST(showId)], (o: { max?: number } | undefined) => ({ ...o, words: d.words })); setTo(""); setWrong(""); },
    onError: fail,
  });
  const remove = useMutation({
    mutationFn: async (v: { to: string; from?: string[] }) => (await apiRequest("DELETE", LIST(showId), v)).json() as Promise<{ words: Word[] }>,
    onSuccess: (d) => qc.setQueryData([LIST(showId)], (o: { max?: number } | undefined) => ({ ...o, words: d.words })),
    onError: fail,
  });
  const undo = useMutation({
    mutationFn: async (id: string) => (await apiRequest("POST", `${FIXES}/${id}/undo`)).json() as Promise<{ restored: number; changedSince: number; remadeKept: number[]; listed: boolean }>,
    onSuccess: (d) => {
      qc.invalidateQueries({ queryKey: [FIXES] });
      qc.invalidateQueries({ queryKey: [LIST(showId)] });
      const more = [
        d.changedSince ? `${plural(d.changedSince, "place")} you changed since stayed as you left ${d.changedSince === 1 ? "it" : "them"}.` : "",
        d.remadeKept.length ? `${plural(d.remadeKept.length, "clip video")} made again keep${d.remadeKept.length === 1 ? "s" : ""} the new spelling.` : "",
      ].filter(Boolean).join(" ");
      toast({ title: `Undone: ${plural(d.restored, "place")} put back`, description: more || undefined });
    },
    onError: (e: Error) => toast({ title: "Couldn't undo that", description: e.message.replace(/^\d+:\s*/, ""), variant: "destructive" }),
  });

  const recent = (fixes.data?.fixes ?? []).slice(0, 8);
  return (
    <div className="rounded-2xl border border-border bg-card p-5 shadow-sm" data-testid="spelling-list">
      <h2 className="text-base font-semibold">Spelling</h2>
      <p className="mt-0.5 text-sm text-muted-foreground text-pretty">Words we always spell this way in your transcripts and captions: names, ranks, units and acronyms. New clips for this show use them too.</p>

      <form className="mt-4 grid gap-2 sm:grid-cols-[1fr_1.3fr_auto] sm:items-end" onSubmit={(e) => { e.preventDefault(); if (to.trim()) add.mutate(); }}>
        <label className="block text-xs font-semibold text-muted-foreground">Spell it this way
          <Input value={to} onChange={(e) => setTo(e.target.value)} maxLength={60} placeholder="Word as it should read" className="mt-1 font-normal text-foreground" data-testid="spelling-to" />
        </label>
        <label className="block text-xs font-semibold text-muted-foreground">Wrong spellings to fix (optional)
          <Input value={wrong} onChange={(e) => setWrong(e.target.value)} placeholder="With a comma between each" className="mt-1 font-normal text-foreground" data-testid="spelling-from" />
        </label>
        <Button type="submit" variant="ghost" disabled={!to.trim() || add.isPending} className="h-9 font-semibold text-[#053877] hover:bg-transparent hover:underline dark:text-[#8fb5e8]" data-testid="spelling-add">
          {add.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Add"}
        </Button>
      </form>

      {list.isLoading ? (
        <p className="mt-4 text-sm text-muted-foreground">Loading…</p>
      ) : !words.length ? (
        <p className="mt-4 text-sm text-muted-foreground">No words yet. Add one here, or check "Always spell it this way for this show" when you fix a misspelled name on an episode.</p>
      ) : (
        <ul className="mt-4 divide-y divide-border rounded-xl border border-border" data-testid="spelling-words">
          {words.map((w) => (
            <li key={w.to} className="flex items-start gap-3 px-3 py-2.5">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold">{w.to}</p>
                {w.from.length ? (
                  <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                    <span>Fixes</span>
                    {w.from.map((f) => (
                      <span key={f} className="inline-flex items-center gap-0.5 text-foreground/80">
                        {f}
                        <button type="button" onClick={() => remove.mutate({ to: w.to, from: [f] })} className="-my-1 rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground" aria-label={`Stop fixing ${f}`} title={`Stop fixing ${f}`}><X className="h-3 w-3" /></button>
                      </span>
                    ))}
                  </p>
                ) : (
                  <p className="mt-0.5 text-xs text-muted-foreground">Listened for in new recordings</p>
                )}
              </div>
              <button type="button" onClick={() => remove.mutate({ to: w.to })} className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground" aria-label={`Take ${w.to} off the list`} title="Take off the list" data-testid="spelling-remove"><Trash2 className="h-4 w-4" /></button>
            </li>
          ))}
        </ul>
      )}

      {!!recent.length && (
        <div className="mt-6" data-testid="spelling-fixes">
          <h3 className="text-sm font-semibold">Recent fixes</h3>
          <p className="mt-0.5 text-xs text-muted-foreground">Made with Fix a misspelled name on your episodes. Undo puts back what one fix changed.</p>
          <ul className="mt-2 divide-y divide-border rounded-xl border border-border">
            {recent.map((f) => (
              <li key={f.id} className="flex items-start gap-3 px-3 py-2.5">
                <div className="min-w-0 flex-1">
                  <p className="text-sm"><span className="text-muted-foreground line-through decoration-muted-foreground/60">{f.from.join(", ")}</span> <span aria-hidden>→</span><span className="sr-only">to</span> <span className="font-semibold">{f.to}</span></p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {/ · /.test(f.title) ? f.title : `${new Date(f.at).toLocaleDateString(undefined, { month: "short", day: "numeric" })} · ${f.title || "Episode"}`} · {placesText(f.places)}
                    {f.places.remade ? ` · ${plural(f.places.remade, "clip")} made again` : ""}
                  </p>
                </div>
                {f.undone ? (
                  <span className="shrink-0 py-1 text-xs text-muted-foreground">Undone</span>
                ) : (
                  <button type="button" disabled={undo.isPending} onClick={() => undo.mutate(f.id)} className="shrink-0 py-1 text-sm font-semibold text-[#053877] underline-offset-2 hover:underline disabled:opacity-50 dark:text-[#8fb5e8]" data-testid="spelling-undo">
                    {undo.isPending && undo.variables === f.id ? "Undoing…" : "Undo"}
                  </button>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
