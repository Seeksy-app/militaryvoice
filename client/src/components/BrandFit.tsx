import { useEffect, useRef, useState } from "react";
import { useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { ExternalLink, Loader2, Mail } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { apiRequest } from "@/lib/queryClient";

/**
 * Podcast Settings → Sponsors → "Brands that fit your show" (Andrew, 3 Dec: "Yes, build it").
 * Brands already advertising on what the podcaster's episodes cover, best fit first, from Engineering's
 * GET /api/host/brands-fit (weekly, shared searches). "Pitch them" opens the server's draft, which the
 * podcaster edits and sends from their own email (mailto, blank recipient): we never send, and we never
 * look up a brand's contact. Nothing shows while the launch switch is off or the server can't answer.
 */
export type FitBrand = {
  id: string; name: string; fit: string; topics: string[]; adsRunning: number; active: boolean;
  ad: { text: string; imageUrl: string | null; adLibraryUrl: string };
  pageUrl: string; logoUrl: string | null; website: string; facebookUrl?: string;
  quote: { text: string; number: number; title: string } | null;
  pitchedAt: string | null; pitch: { subject: string; body: string };
};
export type BrandsFit = {
  on: boolean; show?: { title: string; artwork: string }; transcribed?: number; needed?: number;
  state?: "transcripts" | "reading" | "searching" | "ready" | "none"; message?: string;
  brands?: FitBrand[]; lastUpdated?: string | null;
  // Paging (Engineering, 4 Dec): brands is the slice [offset, offset+limit); more = offset+limit < total.
  total?: number; offset?: number; limit?: number; more?: boolean;
};
export const BRANDS_FIT_KEY = ["/api/host/brands-fit"];
const KEY = BRANDS_FIT_KEY;
/** Set by the dashboard's Brands shortcut: once the section is on screen, scroll to it. */
export const BRANDFIT_SCROLL_KEY = "mv:brandfit-scroll";
export const fetchBrandsFit = async (): Promise<BrandsFit> => (await apiRequest("GET", "/api/host/brands-fit")).json();
// The first 10 come from the shared query above; each "Show more" asks for the next PAGE. The pages sit
// under the same key prefix, so the invalidate after a pitch refreshes every page on screen.
const FIRST = 10, PAGE = 20;
const fetchPage = async (offset: number): Promise<BrandsFit> => (await apiRequest("GET", `/api/host/brands-fit?offset=${offset}&limit=${PAGE}`)).json();

// "2026-12-03" or a full time → "Dec 3" (a bare date is read as that day, not UTC midnight).
const day = (d: string) => new Date(/^\d{4}-\d{2}-\d{2}$/.test(d) ? `${d}T12:00:00` : d).toLocaleDateString("en-US", { month: "short", day: "numeric" });
// Solid, dark initials (no pastels), picked from the name so a brand keeps its colour week to week.
const TONES = ["#0b3a6e", "#1f2937", "#14532d", "#7a1f1f", "#3f3f46", "#1e3a8a", "#134e4a", "#4a3728", "#713f12", "#0f172a"];
const tone = (name: string) => TONES[Array.from(name).reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7) % TONES.length];
// "… in 6 episodes" stays on one line, so "episodes." never sits alone.
const fitText = (fit: string) => {
  const w = fit.replace(/\.\s*$/, "");
  const i = w.lastIndexOf(" in ");
  return i < 0 ? `${w}.` : <>{w.slice(0, i)} <span className="whitespace-nowrap">{w.slice(i + 1)}.</span></>;
};
// What each waiting state says when the server sends no sentence of its own.
const WAIT: Record<"transcripts" | "reading" | "searching" | "none", [string, string]> = {
  transcripts: ["Not enough episodes to match yet", "We find brands from what's said in your episodes. Each episode you publish here gets its words written out on its own, and brands show up within a week."],
  reading: ["Reading your episodes", "This takes about a minute."],
  searching: ["Looking for brands", "We look for brands once a week. Yours show here after the next search."],
  none: ["No brands to show this week", "We didn't find brands advertising on what your show covers. We look again every week, and new episodes give us more to match on."],
};

export function BrandFit() {
  const q = useQuery<BrandsFit>({
    queryKey: KEY, queryFn: fetchBrandsFit, staleTime: 5 * 60_000, retry: false,
    refetchInterval: (query) => (query.state.data?.state === "reading" ? 10_000 : false),
  });
  const [pitch, setPitch] = useState<FitBrand | null>(null);
  const [pages, setPages] = useState(0);
  const offsets = Array.from({ length: pages }, (_, i) => FIRST + i * PAGE);
  const more = useQueries({ queries: offsets.map((o) => ({ queryKey: [...KEY, "page", o], queryFn: () => fetchPage(o), staleTime: 5 * 60_000, retry: false })) });
  const box = useRef<HTMLDivElement>(null);
  const d = q.data;
  const shown = !!(d?.on && d.state);
  useEffect(() => {
    if (!d) return;
    let want = false;
    try { want = !!sessionStorage.getItem(BRANDFIT_SCROLL_KEY); sessionStorage.removeItem(BRANDFIT_SCROLL_KEY); } catch { /* fine */ }
    if (!want || !shown) return;
    // A beat for the spots above to lay out, so the heading lands at the top.
    const t = window.setTimeout(() => box.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 250);
    return () => window.clearTimeout(t);
  }, [d, shown]);
  if (!shown || !d) return null;
  // Pitched and restored brands always come back, so the same brand can sit in two slices: keep the first.
  const seen = new Set<string>();
  const brands = [d.brands ?? [], ...more.map((m) => m.data?.brands ?? [])].flat().filter((b) => !seen.has(b.id) && !!seen.add(b.id));
  const last = pages ? more[pages - 1] : null;
  const loading = !!last?.isFetching && !last.data;
  const hasMore = last ? (last.isError ? true : !!last.data?.more) : !!d.more;
  const total = Math.max(d.total ?? 0, brands.length);
  const ready = d.state === "ready" && brands.length > 0;
  const wait = ready ? null : d.state === "ready" ? "none" : d.state;
  const have = d.transcribed ?? 0, need = d.needed ?? 3;
  return (
    <div ref={box} className="scroll-mt-20 rounded-2xl border border-border bg-card p-5 shadow-sm" data-testid="brandfit">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 className="text-sm font-semibold">Brands that fit your show</h2>
        {ready && <p className="text-xs text-muted-foreground">Updated weekly{d.lastUpdated ? ` · Last updated ${day(d.lastUpdated)}` : ""}</p>}
      </div>
      <p className="mt-0.5 max-w-2xl text-pretty text-sm text-muted-foreground">Brands already paying to advertise on the topics your show covers. Best fit first, from what you and your guests talk about.</p>
      {wait ? (
        <div className="mt-4 rounded-xl border border-dashed border-border p-5" data-testid={`brandfit-${wait}`}>
          <p className="flex items-center gap-2 text-sm font-semibold">{wait === "reading" && <Loader2 className="h-4 w-4 animate-spin text-[#053877]" />}{WAIT[wait][0]}</p>
          <p className="mt-1 max-w-xl text-pretty text-sm text-muted-foreground">{d.message?.trim() || WAIT[wait][1]}</p>
          {wait === "transcripts" && (
            <div className="mt-3 flex items-center gap-3">
              <div className="h-1.5 w-40 overflow-hidden rounded-full bg-muted"><div className="h-full bg-[#053877]" style={{ width: `${need ? Math.min(100, Math.round((have / need) * 100)) : 0}%` }} /></div>
              <span className="text-xs tabular-nums text-muted-foreground">{have} of {need} episodes</span>
            </div>
          )}
        </div>
      ) : (
        <>
          <ul className="mt-2 divide-y divide-border">
            {brands.map((b) => <BrandRow key={b.id} b={b} onPitch={() => setPitch(b)} />)}
          </ul>
          {hasMore && (
            <div className="mt-1 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-border pt-3.5" data-testid="brandfit-more-row">
              <p className="text-xs tabular-nums text-muted-foreground">{last?.isError ? "Couldn't load more brands. Try again." : `${brands.length} of ${total} brands`}</p>
              <Button
                variant="outline"
                disabled={loading}
                onClick={() => (last?.isError ? void last.refetch() : setPages((n) => n + 1))}
                className="h-8 gap-1.5 rounded-lg px-3 lg:h-9 lg:px-4"
                data-testid="brandfit-more"
              >
                {loading && <Loader2 className="h-4 w-4 animate-spin" />}{last?.isError ? "Try again" : "Show more"}
              </Button>
            </div>
          )}
        </>
      )}
      <PitchDialog key={pitch?.id ?? ""} b={pitch} onClose={() => setPitch(null)} />
    </div>
  );
}

/** Their logo from Facebook, or the first letter when there's none or the link has expired. */
function Logo({ b }: { b: FitBrand }) {
  const [broken, setBroken] = useState(false);
  if (b.logoUrl && !broken) return <img src={b.logoUrl} alt="" loading="lazy" onError={() => setBroken(true)} className="h-10 w-10 shrink-0 rounded-lg border border-border object-cover" />;
  return <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-base font-bold text-white" style={{ background: tone(b.name) }} aria-hidden>{b.name.trim()[0]?.toUpperCase()}</span>;
}

function BrandRow({ b, onPitch }: { b: FitBrand; onPitch: () => void }) {
  const [imgBroken, setImgBroken] = useState(false);
  const ad = (b.ad?.text ?? "").replace(/\s*\n+\s*/g, " ").trim();
  const ads = b.pageUrl || b.ad?.adLibraryUrl;
  return (
    <li className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-x-3 gap-y-2.5 py-3.5 lg:grid-cols-[auto_minmax(0,1fr)_minmax(0,1.15fr)_auto] lg:gap-x-5" data-testid="brandfit-row">
      <Logo b={b} />
      <div className="min-w-0">
        <p className="text-sm font-semibold leading-tight">{b.name}</p>
        <p className="mt-0.5 text-pretty text-[13px] leading-snug text-foreground/85">{fitText(b.fit)}</p>
        <p className="mt-0.5 text-xs text-muted-foreground">{b.adsRunning} {b.adsRunning === 1 ? "ad" : "ads"} running on Facebook and Instagram{b.pitchedAt ? ` · You pitched them ${day(b.pitchedAt)}` : ""}</p>
      </div>
      <div className="col-span-3 flex min-w-0 gap-3 rounded-lg border border-border bg-muted/30 p-2.5 lg:col-span-1 lg:col-start-3 lg:row-start-1">
        {b.ad?.imageUrl && !imgBroken ? <img src={b.ad.imageUrl} alt="" loading="lazy" onError={() => setImgBroken(true)} className="h-14 w-14 shrink-0 rounded-md object-cover" /> : null}
        <div className="min-w-0">
          {ad && <p className="line-clamp-3 text-pretty text-xs leading-snug text-foreground/85">“{ad}”</p>}
          {ads && <a href={ads} target="_blank" rel="noreferrer" className="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-[#053877] hover:underline dark:text-[#8fb5e8]" data-testid="brandfit-ads">See their ads <ExternalLink className="h-3 w-3" /></a>}
        </div>
      </div>
      <div className="col-start-3 row-start-1 lg:col-start-4">
        <Button onClick={onPitch} className="h-8 rounded-lg bg-[#053877] px-3 text-white hover:bg-[#0a4a99] lg:h-9 lg:px-4" data-testid="brandfit-pitch">Pitch them</Button>
      </div>
    </li>
  );
}

function PitchDialog({ b, onClose }: { b: FitBrand | null; onClose: () => void }) {
  const qc = useQueryClient();
  const [to, setTo] = useState("");
  const [subject, setSubject] = useState(b?.pitch?.subject ?? "");
  const [body, setBody] = useState(b?.pitch?.body ?? "");
  const open = () => {
    if (!b) return;
    window.location.href = `mailto:${encodeURIComponent(to.trim())}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
    // Only so the row can say "You pitched them": nothing is sent from here.
    void apiRequest("POST", "/api/host/brands-fit/pitched", { id: b.id, pitched: true }).then(() => qc.invalidateQueries({ queryKey: KEY })).catch(() => {});
    onClose();
  };
  const label = "block text-xs font-semibold text-muted-foreground";
  const link = "font-semibold text-[#053877] hover:underline dark:text-[#8fb5e8]";
  const ads = b?.pageUrl || b?.ad?.adLibraryUrl;
  return (
    <Dialog open={!!b} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92vh] max-w-xl overflow-y-auto" data-testid="brandfit-dialog">
        <DialogHeader>
          <DialogTitle>Pitch {b?.name}</DialogTitle>
          <DialogDescription>We wrote this from your show's numbers and an episode. Change anything, then send it from your own email.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <label className={label}>To
            <Input type="email" value={to} onChange={(e) => setTo(e.target.value)} className="mt-1" placeholder="Their partnerships email" data-testid="brandfit-to" />
            <span className="mt-1 block font-normal">
              {b?.website
                ? <>Not sure? It's often on the contact page at <a href={`https://${b.website}`} target="_blank" rel="noreferrer" className={link}>{b.website}</a>.</>
                : b?.facebookUrl
                  ? <>Not sure? Message them on their <a href={b.facebookUrl} target="_blank" rel="noreferrer" className={link}>Facebook page</a> and ask who handles sponsors.</>
                  : <>Not sure? Open <a href={ads} target="_blank" rel="noreferrer" className={link}>their ads</a>, go to their Facebook page and ask who handles sponsors.</>}
            </span>
          </label>
          <label className={label}>Subject<Input value={subject} onChange={(e) => setSubject(e.target.value)} className="mt-1" data-testid="brandfit-subject" /></label>
          <label className={label}>Email<Textarea value={body} onChange={(e) => setBody(e.target.value)} rows={13} className="mt-1 text-sm leading-relaxed" data-testid="brandfit-body" /></label>
        </div>
        <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:items-center sm:justify-end">
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button onClick={open} disabled={!body.trim()} className="gap-1.5 bg-[#053877] text-white hover:bg-[#0a4a99]" data-testid="brandfit-send"><Mail className="h-4 w-4" /> Open in my email</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
