import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import { BrandMark } from "@/components/BrandMark";
import { markStudioReturn } from "@/lib/studioReturn";

// LinkedIn Live (Engineering's API, 4 Dec 2026; PM approved the Go live frames the same day). One connection per
// person: their own profile or a Page they run, because LinkedIn signs in to one or the other. It sits behind a
// switch that starts off: while `can` is false nothing LinkedIn shows anywhere. Go live itself needs no new call:
// the studio's live start includes LinkedIn when it's ready and on.

export type LinkedinStatus = {
  can: boolean; connected: boolean; kind: "member" | "org" | null; name: string;
  pages: { urn: string; name: string }[]; on: boolean; ready: boolean;
  expiresAt: string | null; reconnectSoon: boolean; live: boolean;
};
export const LINKEDIN_KEY = ["/api/host/linkedin"];
export const useLinkedin = () =>
  useQuery<LinkedinStatus>({ queryKey: LINKEDIN_KEY, queryFn: async () => (await apiRequest("GET", "/api/host/linkedin")).json(), retry: false, staleTime: 60_000 });
export const linkedinConnectHref = (kind: "member" | "org", then: "studio" | "integrations") => `/api/host/linkedin/connect?kind=${kind}&then=${then}`;

const day = (d: string) => new Date(d).toLocaleDateString("en-US", { month: "short", day: "numeric" });
const ended = (s: LinkedinStatus) => !!s.expiresAt && new Date(s.expiresAt).getTime() <= Date.now();
// "Your Page · <name>"; on phones only the name, so a long Page name keeps to two lines beside Select.
const who = (s: LinkedinStatus) => <><span className="hidden sm:inline">{s.kind === "org" ? "Your Page · " : "Your profile · "}</span>{s.name || (s.kind === "org" ? "Your Page" : "Your name")}</>;
const NAVY = "#053877";
const link = "whitespace-nowrap text-[13px] font-semibold text-[#053877] underline decoration-[#98a2b3] underline-offset-2 dark:text-white";

/** LinkedIn's answer after the sign-in, as a toast, once (the server adds ?linkedin=…). */
export function useLinkedinConnectResult() {
  const { toast } = useToast();
  const qc = useQueryClient();
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const r = q.get("linkedin");
    if (!r) return;
    q.delete("linkedin");
    window.history.replaceState(null, "", `${window.location.pathname}${q.size ? `?${q}` : ""}${window.location.hash}`);
    void qc.invalidateQueries({ queryKey: LINKEDIN_KEY });
    if (r === "connected") toast({ title: "LinkedIn connected", description: "Pick LinkedIn in Go live and your show goes out there too." });
    else if (r === "choosePage") toast({ title: "Pick your Page", description: "You run more than one LinkedIn Page. Choose one in Go live." });
    else if (r === "noPage") toast({ title: "You don't run a LinkedIn Page", description: "Connect your profile instead.", variant: "destructive" });
    else if (r === "failed") toast({ title: "LinkedIn didn't connect", description: "Try again.", variant: "destructive" });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
}

/** The writes every LinkedIn row shares; each answer is the new status. */
function useLinkedinWrites() {
  const { toast } = useToast();
  const qc = useQueryClient();
  const set = (s: LinkedinStatus) => qc.setQueryData(LINKEDIN_KEY, s);
  const fail = (e: Error) => toast({ title: "That didn't save", description: e.message, variant: "destructive" });
  const toggle = useMutation({ mutationFn: async (on: boolean) => (await apiRequest("PUT", "/api/host/linkedin", { on })).json() as Promise<LinkedinStatus>, onSuccess: set, onError: fail });
  const page = useMutation({ mutationFn: async (urn: string) => (await apiRequest("POST", "/api/host/linkedin/page", { urn })).json() as Promise<LinkedinStatus>, onSuccess: set, onError: fail });
  const disconnect = useMutation({
    mutationFn: async () => (await apiRequest("DELETE", "/api/host/linkedin")).json() as Promise<LinkedinStatus>,
    onSuccess: (s) => { set(s); toast({ title: "LinkedIn disconnected" }); },
    onError: fail,
  });
  return { toggle, page, disconnect, busy: toggle.isPending || page.isPending || disconnect.isPending };
}

/** More than one Page and none chosen yet: the choice opens in the row, the first already picked. */
function PagePick({ s, onPick, busy, indent = "sm:pl-[60px]" }: { s: LinkedinStatus; onPick: (urn: string) => void; busy: boolean; indent?: string }) {
  const [urn, setUrn] = useState(s.pages[0]?.urn ?? "");
  return (
    <div className={`mt-3 max-w-md ${indent}`} data-testid="linkedin-pages">
      <p className="text-[13px] font-semibold">Which Page should go live?</p>
      <div className="mt-2 space-y-1.5">
        {s.pages.map((p) => (
          <label key={p.urn} className={`flex cursor-pointer items-center gap-2.5 rounded-xl bg-white px-3 py-2.5 text-sm font-semibold dark:bg-transparent ${urn === p.urn ? "border-2 border-[#053877] px-[11px] py-[9px]" : "border border-[#d0d5dd]"}`}>
            <input type="radio" name="linkedin-page" checked={urn === p.urn} onChange={() => setUrn(p.urn)} className="h-4 w-4 accent-[#053877]" />
            <span className="min-w-0">{p.name}</span>
          </label>
        ))}
      </div>
      <button type="button" onClick={() => onPick(urn)} disabled={!urn || busy} className="mt-2.5 flex h-9 items-center gap-1.5 rounded-xl px-4 text-sm font-bold text-white disabled:opacity-60" style={{ background: NAVY }} data-testid="linkedin-page-use">
        {busy && <Loader2 className="h-4 w-4 animate-spin" />}Use this Page
      </button>
    </div>
  );
}

/** Go live → LinkedIn, under YouTube. Works like YouTube's row: connect once, then Select. */
export function GoLiveLinkedinRow() {
  const { data: s } = useLinkedin();
  const w = useLinkedinWrites();
  if (!s?.can) return null;
  const picking = s.connected && s.kind === "org" && !s.name && s.pages.length > 0;
  const over = s.connected && !picking && ended(s);
  const usable = s.connected && !picking && s.ready;
  const on = usable && s.on;
  const kind = s.kind ?? "member";
  const icon = "flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white ring-1 ring-black/10";
  const sub = !s.connected || (!usable && !picking && !over) ? <span className="whitespace-nowrap">Not connected</span> : picking ? "Pick the Page to go live on" : who(s);
  return (
    <div className={`rounded-2xl border p-4 ${on ? "border-2 border-[#053877] bg-[#f5f8fd] p-[15px]" : "border-[#e4e7ec]"}`} data-testid="golive-linkedin-row">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <div className={icon}><BrandMark brand="linkedin" className="h-6 w-6" /></div>
        <div className="min-w-0 flex-1"><p className="font-semibold">LinkedIn</p><p className="text-pretty text-[13px] text-[#475467]">{sub}</p></div>
        {usable && (
          <button type="button" onClick={() => w.toggle.mutate(!s.on)} disabled={w.busy} aria-pressed={on} className={`h-9 shrink-0 rounded-xl px-3 text-sm font-bold disabled:opacity-60 sm:px-4 ${on ? "text-white" : "border border-[#d0d5dd] bg-white text-[#344054]"}`} style={on ? { background: NAVY } : undefined} data-testid="golive-linkedin">{on ? "Selected" : "Select"}</button>
        )}
        {over && (
          <div className="flex w-full shrink-0 pl-[60px] sm:w-auto sm:pl-0">
            <a href={linkedinConnectHref(kind, "studio")} onClick={() => markStudioReturn("room")} className="flex h-9 items-center whitespace-nowrap rounded-xl px-4 text-sm font-bold text-white" style={{ background: NAVY }} data-testid="golive-linkedin-reconnect">Reconnect LinkedIn</a>
          </div>
        )}
        {!usable && !picking && !over && (
          <div className="flex w-full shrink-0 flex-wrap items-center gap-x-3 gap-y-1 pl-[60px] sm:w-auto sm:flex-col sm:items-end sm:pl-0">
            <a href={linkedinConnectHref("member", "studio")} onClick={() => markStudioReturn("room")} className="flex h-9 items-center whitespace-nowrap rounded-xl px-4 text-sm font-bold text-white" style={{ background: NAVY }} data-testid="golive-linkedin-connect">Connect my profile</a>
            <a href={linkedinConnectHref("org", "studio")} onClick={() => markStudioReturn("room")} className={link} data-testid="golive-linkedin-page">or connect a Page</a>
          </div>
        )}
      </div>
      {picking && <PagePick s={s} onPick={(urn) => w.page.mutate(urn)} busy={w.page.isPending} />}
      {(over || (usable && s.reconnectSoon)) && (
        <p className="mt-2.5 flex flex-wrap items-baseline gap-x-3 gap-y-1 text-[13px] sm:pl-[60px]" data-testid="golive-linkedin-ending">
          <span className="font-semibold text-[#b42318]">{over ? "Your LinkedIn sign-in has ended." : `Your LinkedIn sign-in ends ${day(s.expiresAt!)}.`}</span>
          {!over && <a href={linkedinConnectHref(kind, "studio")} onClick={() => markStudioReturn("room")} className={link}>Reconnect LinkedIn</a>}
        </p>
      )}
    </div>
  );
}

/** Go live counts LinkedIn as somewhere to go when it's ready and selected. */
export const linkedinOn = (s?: LinkedinStatus) => !!(s?.can && s.connected && s.ready && s.on);

/** Integrations → Live streaming: LinkedIn Live, with Disconnect (the privacy policy promises it). */
export function LinkedinLiveRow() {
  const { data: s } = useLinkedin();
  const w = useLinkedinWrites();
  useLinkedinConnectResult();
  if (!s?.can) return null;
  const picking = s.connected && s.kind === "org" && !s.name && s.pages.length > 0;
  const over = s.connected && !picking && ended(s);
  const usable = s.connected && !picking && s.ready;
  const kind = s.kind ?? "member";
  const primary = "flex h-9 items-center whitespace-nowrap rounded-full bg-[#053877] px-5 text-[13px] font-bold text-white shadow-sm hover:bg-[#042c5e]";
  const ghost = "flex h-8 items-center gap-1.5 whitespace-nowrap rounded-full border border-[#d0d5dd] bg-white px-3.5 text-xs font-semibold text-[#344054] hover:bg-[#f9fafb] disabled:opacity-60";
  const line = !s.connected || (!usable && !picking && !over)
    ? "Go live on your own profile or a Page you run. Sign in once, and it lasts 60 days."
    : picking
      ? "Pick the Page to go live on."
      : `${s.kind === "org" ? "Connected to your Page" : "Connected to your profile"}, ${s.name || (s.kind === "org" ? "Your Page" : "Your name")}.${!over && s.expiresAt && !s.reconnectSoon ? ` Your sign-in lasts until ${day(s.expiresAt)}.` : ""}`;
  return (
    <section className="px-5 py-4" data-testid="linkedin-live-row">
      <div className="flex flex-wrap items-center gap-x-3.5 gap-y-2">
        <span className="flex w-12 shrink-0 justify-center"><BrandMark brand="linkedin" tile /></span>
        <div className="min-w-0 flex-1 basis-[180px]">
          <div className="text-sm font-semibold text-card-foreground">LinkedIn Live</div>
          <p className="text-pretty text-[13px] text-muted-foreground">{line}</p>
        </div>
        {!s.connected || (!usable && !picking && !over) ? (
          <div className="flex flex-col items-end gap-1">
            <a href={linkedinConnectHref("member", "integrations")} className={primary} data-testid="linkedin-connect">Connect my profile</a>
            <a href={linkedinConnectHref("org", "integrations")} className={link} data-testid="linkedin-connect-page">or connect a Page</a>
          </div>
        ) : (
          <div className="flex items-center gap-2">
            {over && <a href={linkedinConnectHref(kind, "integrations")} className={primary} data-testid="linkedin-reconnect">Reconnect LinkedIn</a>}
            <button type="button" onClick={() => { if (window.confirm("Disconnect LinkedIn? Your shows stop going live there until you connect again.")) w.disconnect.mutate(); }} disabled={w.busy} className={ghost} data-testid="linkedin-disconnect">
              {w.disconnect.isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}Disconnect
            </button>
          </div>
        )}
      </div>
      <div className="sm:pl-[62px]">
        {picking && <PagePick s={s} onPick={(urn) => w.page.mutate(urn)} busy={w.page.isPending} indent="" />}
        {(over || (usable && s.reconnectSoon)) && (
          <p className="mt-2 flex flex-wrap items-baseline gap-x-3 gap-y-1 text-[13px]" data-testid="linkedin-ending">
            <span className="font-semibold text-[#b42318]">{over ? "Your LinkedIn sign-in has ended. Reconnect to go live there again." : `Your LinkedIn sign-in ends ${day(s.expiresAt!)}.`}</span>
            {!over && <a href={linkedinConnectHref(kind, "integrations")} className={link}>Reconnect LinkedIn</a>}
          </p>
        )}
        {usable && !s.reconnectSoon && (
          <p className="mt-1.5 text-[13px] text-muted-foreground">
            LinkedIn ends a live video at 4 hours.{" "}
            <a href={linkedinConnectHref(s.kind === "org" ? "member" : "org", "integrations")} className={link} data-testid="linkedin-switch">{s.kind === "org" ? "Use your profile instead" : "Use a Page instead"}</a>
          </p>
        )}
      </div>
    </section>
  );
}
