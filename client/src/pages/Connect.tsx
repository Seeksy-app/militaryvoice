// The consent page Claude and ChatGPT open (/connect?req=…; Andrew 28 Nov, spec connector-spec-28nov). Our usual email
// code first when they're signed out, then what the app can and can't do, and Allow / Cancel.
import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Loader2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { apiRequest } from "@/lib/queryClient";
import { LoginCard } from "@/pages/HostDashboard";

type Req = { app: string; appName: string; signedIn: boolean; email?: string; plan?: "growth" | "scale" | "pro"; planOk?: boolean; open?: boolean };
const BADGE: Record<string, string> = { claude: "#C15F3C", chatgpt: "#0F7B5F", "claude-code": "#C15F3C" };
const PLAN: Record<string, string> = { growth: "Growth plan", scale: "Scale plan", pro: "Pro plan" };
const CAN = ["Your episodes and transcripts", "Downloads and stats", "Your clips, posts and calendar", "Your guests (names and dates)", "Discovery searches, from your monthly searches"];
const CANNOT = ["Post, publish, send or spend anything", "See stream keys, passwords or payment details"];

function Shell({ app, children }: { app?: string; children: React.ReactNode }) {
  return (
    <main className="min-h-screen bg-muted/40 px-4 py-10 sm:py-16">
      <div className="mx-auto max-w-[440px] rounded-2xl border border-border bg-card p-6 shadow-sm sm:p-7" data-testid="connect-page">
        <div className="mb-5 flex items-center gap-2.5" aria-hidden>
          <img src="/favicon.png" alt="" className="h-9 w-9 rounded-[10px]" />
          {app && <><span className="tracking-[2px] text-muted-foreground">···</span><span className="grid h-9 w-9 place-items-center rounded-[10px] text-sm font-bold text-white" style={{ background: BADGE[app] ?? "#053877" }}>{app === "chatgpt" ? "G" : "C"}</span></>}
        </div>
        {children}
      </div>
    </main>
  );
}

export default function Connect() {
  const qc = useQueryClient();
  const token = useMemo(() => new URLSearchParams(window.location.search).get("req") ?? "", []);
  const key = ["/api/host/connect/request", token];
  const { data, error, isLoading } = useQuery<Req>({ queryKey: key, queryFn: async () => (await apiRequest("GET", `/api/host/connect/request?req=${encodeURIComponent(token)}`)).json(), retry: false, enabled: !!token });
  const [busy, setBusy] = useState<"" | "allow" | "deny">("");
  const [err, setErr] = useState("");

  const answer = async (allow: boolean) => {
    setErr("");
    setBusy(allow ? "allow" : "deny");
    try {
      const r = (await (await apiRequest("POST", "/api/host/connect/approve", { req: token, allow })).json()) as { redirect?: string };
      if (r.redirect) { window.location.href = r.redirect; return; }
      setErr("That didn't go through. Please try again.");
    } catch (e) {
      setErr((e as Error).message || "That didn't go through. Please try again.");
    }
    setBusy("");
  };
  const signOut = async () => { await apiRequest("POST", "/api/host/logout").catch(() => undefined); void qc.resetQueries({ predicate: (q) => String(q.queryKey[0]).startsWith("/api/host") }); };

  if (!token || error) {
    return (
      <Shell>
        <h1 className="text-balance text-[19px] font-bold leading-snug">This link has expired</h1>
        <p className="mt-2 text-sm text-muted-foreground [text-wrap:pretty]">Go back to Claude or ChatGPT and connect MilitaryVoices again. The link it opens works for 10 minutes.</p>
      </Shell>
    );
  }
  if (isLoading || !data) return <Shell><div className="flex justify-center py-10"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div></Shell>;

  if (!data.signedIn) {
    return (
      <Shell app={data.app}>
        <h1 className="mb-1 text-balance text-[19px] font-bold leading-snug">Sign in to connect {data.appName}</h1>
        <p className="mb-4 text-sm text-muted-foreground [text-wrap:pretty]">We'll email you a code. Then you choose what {data.appName} can see.</p>
        <LoginCard pending={null} />
      </Shell>
    );
  }
  const who = (
    <p className="mt-2 text-xs text-muted-foreground">
      Signed in as <b className="font-semibold text-foreground">{data.email}</b> · {PLAN[data.plan ?? "growth"]} ·{" "}
      <button type="button" className="underline" onClick={() => void signOut()} data-testid="button-connect-signout">Not you?</button>
    </p>
  );

  if (!data.open) {
    return (
      <Shell app={data.app}>
        <h1 className="text-balance text-[19px] font-bold leading-snug">Not open on your account yet</h1>
        {who}
        <p className="mt-3 text-sm text-muted-foreground [text-wrap:pretty]">Connecting Claude and ChatGPT is coming to Scale and Pro. We'll let you know when it's ready.</p>
        <Button variant="outline" className="mt-5 h-10 w-full rounded-full" disabled={!!busy} onClick={() => void answer(false)} data-testid="button-connect-back">Go back to {data.appName}</Button>
      </Shell>
    );
  }
  if (!data.planOk) {
    return (
      <Shell app={data.app}>
        <h1 className="text-balance text-[19px] font-bold leading-snug">{data.appName} needs a Scale or Pro plan</h1>
        {who}
        <p className="mt-4 rounded-xl border border-border bg-muted/50 px-3.5 py-3 text-[13px] [text-wrap:pretty]">Ask your show anything from ChatGPT or Claude: episodes, stats, clips, guests. It comes with Scale and Pro.</p>
        <div className="mt-5 flex gap-2">
          <Button variant="outline" className="h-10 rounded-full px-5" disabled={!!busy} onClick={() => void answer(false)} data-testid="button-connect-notnow">Not now</Button>
          <Button asChild className="h-10 flex-1 rounded-full bg-[#053877] text-white hover:bg-[#0a4a99]"><a href="/pricing" data-testid="link-connect-plans">See plans</a></Button>
        </div>
      </Shell>
    );
  }
  return (
    <Shell app={data.app}>
      <h1 className="text-balance text-[19px] font-bold leading-snug">{data.appName} wants to use your MilitaryVoices account</h1>
      {who}
      <p className="mt-5 text-xs font-semibold text-muted-foreground">It will be able to read</p>
      <ul className="mt-1.5 space-y-1.5">{CAN.map((x) => <li key={x} className="flex items-start gap-2 text-[13px]"><Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-700 dark:text-emerald-400" />{x}</li>)}</ul>
      <p className="mt-4 text-xs font-semibold text-muted-foreground">It can't</p>
      <ul className="mt-1.5 space-y-1.5">{CANNOT.map((x) => <li key={x} className="flex items-start gap-2 text-[13px]"><X className="mt-0.5 h-3.5 w-3.5 shrink-0 text-destructive" />{x}</li>)}</ul>
      {err && <p className="mt-4 text-xs font-medium text-destructive" role="alert">{err}</p>}
      <div className="mt-5 flex gap-2">
        <Button variant="outline" className="h-10 rounded-full px-5" disabled={!!busy} onClick={() => void answer(false)} data-testid="button-connect-cancel">{busy === "deny" && <Loader2 className="h-4 w-4 animate-spin" />} Cancel</Button>
        <Button className="h-10 flex-1 rounded-full bg-[#053877] text-white hover:bg-[#0a4a99]" disabled={!!busy} onClick={() => void answer(true)} data-testid="button-connect-allow">{busy === "allow" && <Loader2 className="h-4 w-4 animate-spin" />} Allow</Button>
      </div>
      <p className="mt-4 border-t border-border pt-3 text-[11.5px] text-muted-foreground">Turn it off any time in Integrations → Connected apps.</p>
    </Shell>
  );
}
