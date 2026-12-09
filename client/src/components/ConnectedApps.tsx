// Connected apps (Integrations → Coming in; Andrew 28 Nov, spec connector-spec-28nov): Claude and ChatGPT reading the
// creator's show with their OK. Hidden unless the connector is switched on for this account (connector:mode).
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Copy, Loader2, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { apiRequest } from "@/lib/queryClient";

type Conn = { id: number; app: string; name: string; connectedAt: string; lastUsedAt: string };
type Data = { open: boolean; planOk?: boolean; link?: string; apps: Conn[] };

const BADGE: Record<string, string> = { claude: "#C15F3C", chatgpt: "#0F7B5F", "claude-code": "#C15F3C" };
const day = (iso: string) => new Date(iso).toLocaleDateString([], { month: "short", day: "numeric" });
function ago(iso: string): string {
  if (!iso) return "not used yet";
  const m = Math.round((Date.now() - Date.parse(iso)) / 60_000);
  if (m < 2) return "used just now";
  if (m < 60) return `used ${m} minutes ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `used ${h} hour${h === 1 ? "" : "s"} ago`;
  const d = Math.round(h / 24);
  return d > 30 ? "not used in 30 days" : `used ${d} day${d === 1 ? "" : "s"} ago`;
}

export function ConnectedApps() {
  const qc = useQueryClient();
  const { data } = useQuery<Data>({ queryKey: ["/api/host/connected-apps"], queryFn: async () => (await apiRequest("GET", "/api/host/connected-apps")).json(), retry: false });
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(0);
  if (!data?.open) return null;
  const link = data.link ?? "https://www.militaryvoices.io/mcp";
  const copy = async () => { try { await navigator.clipboard.writeText(link); setCopied(true); setTimeout(() => setCopied(false), 1600); } catch { /* the link is on screen to select */ } };
  const disconnect = async (id: number) => {
    setBusy(id);
    try { await apiRequest("DELETE", `/api/host/connected-apps/${id}`); } finally { setBusy(0); void qc.invalidateQueries({ queryKey: ["/api/host/connected-apps"] }); }
  };
  return (
    <div id="section-connected-apps" className="mb-8 scroll-mt-24" data-testid="section-connected-apps">
      <div className="mb-2.5">
        <h3 className="flex items-center gap-2 text-base font-bold text-foreground"><Sparkles className="h-4 w-4" /> Connected apps</h3>
        <p className="mt-0.5 max-w-2xl text-sm text-muted-foreground [text-wrap:pretty]">
          {data.apps.length ? "Claude and ChatGPT reading your show, with your OK." : "Ask your show anything from Claude or ChatGPT."}
          {data.planOk === false && " Comes with Scale and Pro."}
        </p>
      </div>
      <div className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card">
        {data.apps.map((c) => (
          <div key={c.id} className="flex items-center gap-3.5 px-5 py-3.5" data-testid={`row-connected-${c.id}`}>
            <span className="flex w-12 shrink-0 justify-center">
              <span className="grid h-8 w-8 place-items-center rounded-lg text-xs font-bold text-white" style={{ background: BADGE[c.app] ?? "#053877" }} aria-hidden>{c.name.charAt(0)}</span>
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-foreground">{c.name}</p>
              <p className="truncate text-sm text-muted-foreground">Read only · connected {day(c.connectedAt)} · {ago(c.lastUsedAt)}</p>
            </div>
            <Button variant="outline" size="sm" className="h-8 shrink-0 rounded-full px-3 text-xs" disabled={busy === c.id} onClick={() => void disconnect(c.id)} data-testid={`button-disconnect-${c.id}`}>
              {busy === c.id && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Disconnect
            </Button>
          </div>
        ))}
        <div className="px-5 py-3.5">
          <div className="flex items-center gap-2">
            <code className="min-w-0 flex-1 truncate rounded-lg border border-border bg-muted/50 px-3 py-2 text-[13px]" data-testid="text-connector-link">{link}</code>
            <Button size="sm" className="h-9 shrink-0 gap-1.5 rounded-full bg-[#053877] px-4 text-white hover:bg-[#0a4a99]" onClick={() => void copy()} data-testid="button-copy-connector-link">
              {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />} {copied ? "Copied" : "Copy link"}
            </Button>
          </div>
          <ol className="mt-2 list-decimal space-y-0.5 pl-5 text-[13px] text-muted-foreground">
            <li>In Claude: Customize → Connectors → Add custom connector. In ChatGPT Business: Plugins → add a server.</li>
            <li>Paste the link, then press Allow on our page.</li>
          </ol>
        </div>
      </div>
    </div>
  );
}
