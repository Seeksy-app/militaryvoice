import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Check, CreditCard, Loader2, Sparkles, Search, Coins, BadgeCheck, Clock, Clapperboard, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { PLANS, ADDONS, FREE_DISCOVERY, CREDIT_PACKS, STUDIO_HOURS, cents } from "@shared/tokens";
import { LIVE_COUNTS, hm, hoursWord, resetDay, useStudioHours } from "@/components/StudioHoursBar";
import { startPlanCheckout, startAddonCheckout, startTokenCheckout, openBillingPortal } from "@/lib/tokens";
import { IconTile } from "@/components/ui/icon-tile";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { askAlex } from "@/components/HelpSearch";
import { CreditsInfo } from "@/components/CreditsInfo";
import { AfterFreeDays, PromoCodeField } from "@/components/PromoCodeField";
import { CreditsLog } from "@/components/CreditsLog";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

type Features = {
  beta: { tokens: number; payments: boolean; unlimited?: boolean };
  /** comp: a gift from us (no Stripe behind it, so no billing page to manage). */
  plan: { key: string; name: string; comp?: boolean; interval: "month" | "year" | "quarter"; credits: number; periodEnd: string; nextCreditsAt?: string | null; status: string } | null;
  /** The Production add-on. via: bought on its own (addon), with Pro in one checkout (package), or switched on by us (comp).
   *  canAdd: an active Pro without it, the only host who can check out Production here. */
  production?: { on: boolean; via: "addon" | "package" | "comp" | null; canAdd: boolean };
};
type DiscoverMe = { member: object | null; discoveryPro?: boolean; verifiedLocked?: boolean; withProPlan?: boolean; reveals: { used: number; allowance: number } | null; searches?: { used: number; allowance: number | null } | null; lookups?: { used: number; allowance: number } | null };

const day = (iso: string) => (iso ? new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" }) : "");
const short = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });

/**
 * Account > Plan & billing: what they're on, what's left, and one button to
 * go up (or to Stripe's page to change or cancel). Everything paid in one place.
 */
export function PlanBilling() {
  const { toast } = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const [log, setLog] = useState(false);
  const [code, setCode] = useState("");
  const features = useQuery<Features>({ queryKey: ["/api/host/features"] });
  const me = useQuery<DiscoverMe>({ queryKey: ["/api/discover/me"] });
  // Back from buying Production (?production=<checkout session>): confirm it with Stripe, then show it on.
  useEffect(() => {
    const url = new URL(window.location.href);
    const sid = url.searchParams.get("production");
    if (!sid) return;
    url.searchParams.delete("production");
    window.history.replaceState(null, "", url.pathname + url.search);
    apiRequest("POST", "/api/host/addon/confirm", { sessionId: sid })
      .then(() => toast({ title: "Production is on", description: "Up to 2 episodes a week. Nothing posts until you've seen it." }))
      .catch((e: Error) => toast({ title: "Paid, switching it on", description: e.message, variant: "destructive" }))
      .finally(() => {
        void queryClient.invalidateQueries({ queryKey: ["/api/host/features"] });
        void queryClient.invalidateQueries({ queryKey: ["/api/host/voiced"] });
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const go = async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    try { await fn(); } catch (e) { toast({ title: "That didn't open", description: (e as Error).message?.replace(/^\d+:\s*/, "") || "Try again in a moment.", variant: "destructive" }); setBusy(null); }
  };
  if (features.isLoading) return <div className="flex justify-center py-16"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>;
  const plan = features.data?.plan;
  const onPlan = !!plan && ["active", "trialing", "past_due"].includes(plan.status);
  const credits = features.data?.beta.tokens ?? 0;
  const pro = !!me.data?.discoveryPro;
  const withPlan = !!me.data?.withProPlan;
  const reveals = me.data?.reveals;
  const spin = (k: string) => busy === k && <Loader2 className="h-4 w-4 animate-spin" />;
  // Production (PM for Andrew, 19 Dec): on, or Add for a Pro host, or a plain line for Scale. Free hosts buy it on Pricing.
  const prod = features.data?.production;
  const scale = onPlan && plan!.key === "creator";
  // A gifted Pro can't check out Production (no Stripe plan to add it to): we switch it on for them.
  const giftPro = onPlan && plan!.key === "pro" && !!plan!.comp;
  const P = ADDONS.production;

  return (
    <div className="mx-auto max-w-3xl space-y-5" data-testid="plan-billing">
      <h1 className="text-2xl font-bold tracking-tight">Plan &amp; billing</h1>

      {/* The plan: the big one, first. */}
      <section className="rounded-2xl border border-border bg-card p-5 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="text-sm text-muted-foreground">Your plan</p>
            {/* The plan names everywhere else (6 Oct): Growth is the free one. */}
            <p className="mt-1 text-xl font-bold">{onPlan ? plan!.name : "Growth"}{onPlan && plan!.comp && <span className="ml-2 rounded-full bg-emerald-600/10 px-2 py-0.5 align-middle text-xs font-semibold text-emerald-700 dark:text-emerald-400">Gift</span>}</p>
            <p className="mt-1 text-sm text-muted-foreground">
              {onPlan && plan!.status === "past_due"
                ? <span className="font-medium text-foreground" data-testid="billing-past-due">Your last payment didn't go through. Update your card to keep your plan.</span>
                : onPlan && plan!.comp
                ? `${plan!.credits} credits a month, on us${plan!.periodEnd ? ` until ${day(plan!.periodEnd)}` : ""}.${plan!.nextCreditsAt ? ` Next ${plan!.credits} on ${short(plan!.nextCreditsAt)}.` : ""}`
                : onPlan
                ? `${plan!.credits} credits a month${plan!.interval === "year" ? ", paid yearly" : ""}${plan!.periodEnd ? `${plan!.status === "trialing" ? " · free until" : " · renews"} ${day(plan!.periodEnd)}` : ""}`
                : features.data?.beta.unlimited ? "Free, always, and a tester's unlimited credits on top." : "Free, always: your Social Bio Link, podcast hosting and Ask my show."}
            </p>
          </div>
          {onPlan && !plan!.comp && (
            <Button variant="outline" onClick={() => void go("portal", openBillingPortal)} disabled={busy !== null} className="gap-2 rounded-full" data-testid="billing-manage">
              {spin("portal") || <CreditCard className="h-4 w-4" />} Manage billing
            </Button>
          )}
        </div>
        {!onPlan && <div className="mt-5"><PromoCodeField onChange={setCode} wide /></div>}
        {!onPlan && (
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {Object.values(PLANS).map((p) => (
              <div key={p.key} className={`flex flex-col rounded-xl border p-4 ${"popular" in p ? "border-[#053877] ring-1 ring-[#053877]/30" : "border-border"}`} data-testid={`billing-plan-${p.key}`}>
                <div className="flex items-baseline justify-between gap-2">
                  <p className="font-semibold">{p.name}</p>
                  <p className="text-sm"><span className="text-lg font-bold">{cents(p.cents)}</span>/month</p>
                </div>
                <ul className="mt-2 flex-1 space-y-1 text-sm text-muted-foreground">
                  <li className="flex gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />{p.credits} credits a month for clips and clean episodes</li>
                  <li className="flex gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />{p.clipsPerEpisode} clips an episode</li>
                  <li className="flex gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />{hoursWord(STUDIO_HOURS[p.key])} a month to record or go live</li>
                  <li className="flex gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />Take the MilitaryVoices.io bar off your Social Bio Link</li>
                </ul>
                <Button onClick={() => void go(p.key, () => startPlanCheckout(p.key))} disabled={busy !== null} className="mt-4 gap-2 rounded-full bg-[#053877] text-white hover:bg-[#0a4a99]" data-testid={`billing-upgrade-${p.key}`}>
                  {spin(p.key) || <Sparkles className="h-4 w-4" />} Upgrade to {p.name}
                </Button>
                <AfterFreeDays code={code} plan={p.key} />
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Credits: what's left, and a top-up. */}
      <section className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-border bg-card p-5 shadow-sm">
        <div className="flex min-w-0 items-center gap-3">
          <IconTile icon={Coins} />
          <div className="min-w-0">
            <p className="flex items-center gap-1 font-semibold">{credits} credit{credits === 1 ? "" : "s"} <CreditsInfo /></p>
            <p className="text-sm text-muted-foreground">For clips, clean episodes and contact emails past your monthly ones. They don't run out. <button type="button" onClick={() => setLog(true)} className="font-medium text-[#053877] hover:underline dark:text-white" data-testid="billing-credits-log">See where your credits went</button></p>
          </div>
        </div>
        <Button variant="outline" onClick={() => { const pk = CREDIT_PACKS.find((x) => "popular" in x) ?? CREDIT_PACKS[0]; void go("pack", () => startTokenCheckout(pk.key)); }} disabled={busy !== null} className="gap-2 rounded-full" data-testid="billing-buy-credits">
          {spin("pack")} Buy 50 credits · $35
        </Button>
      </section>

      <Dialog open={log} onOpenChange={setLog}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle className="text-lg">Where your credits went</DialogTitle>
            <DialogDescription>You have {credits} credit{credits === 1 ? "" : "s"} now.</DialogDescription>
          </DialogHeader>
          <div className="max-h-[60vh] overflow-y-auto">{log && <CreditsLog />}</div>
        </DialogContent>
      </Dialog>

      <StudioHoursCard />

      {/* Discovery Pro: its own monthly add-on, or included with the Pro plan. */}
      <section className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-border bg-card p-5 shadow-sm">
        <div className="flex min-w-0 items-center gap-3">
          <IconTile icon={Search} />
          <div className="min-w-0">
            <p className="font-semibold">{ADDONS.discovery.name}{withPlan ? ` · included with ${PLANS.pro.name}` : pro ? " · on" : ""}</p>
            <p className="text-sm text-muted-foreground">
              {pro ? `${ADDONS.discovery.searches} searches, ${ADDONS.discovery.lookups} full profiles and ${ADDONS.discovery.reveals} contact emails a month${withPlan ? ", and Verified creators" : ""}` : `${ADDONS.discovery.searches} searches, ${ADDONS.discovery.lookups} full profiles, ${ADDONS.discovery.reveals} contact emails and Verified creators, for ${cents(ADDONS.discovery.cents)}/month`}
              {me.data?.searches?.allowance ? ` · ${Math.max(0, me.data.searches.allowance - me.data.searches.used)} searches` : ""}
              {me.data?.lookups ? ` · ${Math.max(0, me.data.lookups.allowance - me.data.lookups.used)} profiles` : ""}
              {reveals ? ` · ${Math.max(0, reveals.allowance - reveals.used)} contacts left this month` : ""}
            </p>
          </div>
        </div>
        {withPlan ? null : pro ? (
          <Button variant="outline" onClick={() => void go("portal-d", openBillingPortal)} disabled={busy !== null} className="gap-2 rounded-full" data-testid="billing-manage-discovery">{spin("portal-d")} Manage</Button>
        ) : (
          <Button onClick={() => void go("discovery", () => startAddonCheckout("discovery"))} disabled={busy !== null} className="gap-2 rounded-full bg-[#053877] text-white hover:bg-[#0a4a99]" data-testid="billing-add-discovery">{spin("discovery")} Add {ADDONS.discovery.name}</Button>
        )}
      </section>

      {(prod?.on || prod?.canAdd || scale || giftPro) && (
        <section className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-border bg-card p-5 shadow-sm" data-testid="billing-production">
          <div className="flex min-w-0 items-center gap-3">
            <IconTile icon={Clapperboard} />
            <div className="min-w-0">
              {prod?.on ? (
                <>
                  <p className="font-semibold">{P.name} · on</p>
                  <p className="text-pretty text-sm text-muted-foreground">Up to 2 episodes a week, up to 60 minutes each: the intro, outro and music, a guest card, and four clips. Nothing posts until you've seen it.{prod.via === "comp" ? "" : " Production ends when Pro ends."}</p>
                </>
              ) : prod?.canAdd ? (
                <>
                  <p className="font-semibold">{P.name}</p>
                  <p className="text-sm">{cents(P.cents)} a month, billed {cents(P.quarterCents)} every 3 months. Production ends when Pro ends.</p>
                  <p className="mt-1 text-pretty text-sm text-muted-foreground">Up to 2 episodes a week, up to 60 minutes each: we add the intro, outro and music, a guest card, and four clips. Nothing posts until you've seen it. Stop it any time and keep Pro.</p>
                </>
              ) : giftPro ? (
                <>
                  <p className="font-semibold">{P.name}</p>
                  <p className="text-pretty text-sm text-muted-foreground">Up to 2 episodes a week, up to 60 minutes each: we add the intro, outro and music, a guest card, and four clips. Your {PLANS.pro.name} plan is a gift, so we switch Production on for you. Ask Alex for it.</p>
                </>
              ) : (
                <>
                  <p className="font-semibold">{P.name} · {cents(P.cents)}/month, with {PLANS.pro.name}</p>
                  <p className="text-pretty text-sm text-muted-foreground">Production comes with {PLANS.pro.name}. Move to {PLANS.pro.name} in <strong className="font-semibold text-foreground">Manage billing</strong>, then add Production here.</p>
                </>
              )}
            </div>
          </div>
          {prod?.on ? (
            prod.via === "addon" || prod.via === "package" ? (
              <Button variant="outline" onClick={() => void go("portal-p", openBillingPortal)} disabled={busy !== null} className="gap-2 rounded-full" data-testid="billing-manage-production">{spin("portal-p")} Manage</Button>
            ) : null
          ) : giftPro ? (
            <Button variant="outline" onClick={() => askAlex("Please switch on Production for my gift Pro plan.")} className="gap-2 rounded-full" data-testid="billing-ask-production">Ask Alex</Button>
          ) : prod?.canAdd ? (
            <Button onClick={() => void go("production", () => startAddonCheckout("production"))} disabled={busy !== null} className="gap-2 rounded-full bg-[#053877] text-white hover:bg-[#0a4a99]" data-testid="billing-add-production">{spin("production") || <Plus className="h-4 w-4" />} Add {P.name}</Button>
          ) : null}
        </section>
      )}

      {/* Verified creators: $10 on its own, included with Pro and Discovery Pro. */}
      {!pro && (
        <section className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-border bg-card p-5 shadow-sm" data-testid="billing-verified">
          <div className="flex min-w-0 items-center gap-3">
            <IconTile icon={BadgeCheck} />
            <div className="min-w-0">
              <p className="font-semibold">{ADDONS.verified.name}{me.data?.withProPlan ? ` · included with ${PLANS.pro.name}` : me.data?.verifiedLocked === false ? " · on" : ""}</p>
              <p className="text-sm text-muted-foreground">{ADDONS.verified.blurb} {me.data?.withProPlan ? "" : `${cents(ADDONS.verified.cents)}/month, or included with ${PLANS.pro.name} and ${ADDONS.discovery.name}.`}</p>
            </div>
          </div>
          {me.data?.withProPlan ? null : me.data?.verifiedLocked === false ? (
            <Button variant="outline" onClick={() => void go("portal-v", openBillingPortal)} disabled={busy !== null} className="gap-2 rounded-full">{spin("portal-v")} Manage</Button>
          ) : (
            <Button onClick={() => void go("verified", () => startAddonCheckout("verified"))} disabled={busy !== null} className="gap-2 rounded-full bg-[#053877] text-white hover:bg-[#0a4a99]" data-testid="billing-add-verified">{spin("verified")} Add {ADDONS.verified.name}</Button>
          )}
        </section>
      )}

      <p className="text-center text-sm text-muted-foreground">Compare everything on the <a href="/pricing" className="font-medium text-[#053877] hover:underline dark:text-white">pricing page</a>.</p>
    </div>
  );
}

/** Studio hours this month (25 Nov 2026): recording or live in their own Studio. */
function StudioHoursCard() {
  const { data: h } = useStudioHours();
  if (!h) return null;
  const pct = h.capMin ? Math.min(100, Math.round((h.usedMin / h.capMin) * 100)) : 0;
  const tone = h.over ? "bg-[#d92d20]" : h.near ? "bg-[#f79009]" : "bg-[#053877]";
  return (
    <section className="rounded-2xl border border-border bg-card p-5 shadow-sm" data-testid="billing-studio-hours">
      <div className="flex min-w-0 items-center gap-3">
        <IconTile icon={Clock} />
        <div className="min-w-0 flex-1">
          <p className="font-semibold">Studio hours</p>
          <p className="text-sm text-muted-foreground">
            {h.capMin === null
              ? `${hm(h.usedMin)} this month. Unlimited for your account.`
              : `${hm(h.usedMin)} of ${hm(h.capMin)} used this month. ${h.over ? "Used up" : `${hm(h.leftMin ?? 0)} left`}; they come back on ${resetDay(h.resetsAt)}.`}
          </p>
        </div>
      </div>
      {h.capMin !== null && (
        <>
          <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-muted" aria-hidden><div className={`h-full rounded-full ${tone}`} style={{ width: `${pct}%` }} /></div>
          <p className="mt-2 text-xs text-muted-foreground">
            Counted while your Studio records or is live. {LIVE_COUNTS}{h.upgradeTo ? ` ${h.upgradeTo.name} has ${hoursWord(h.upgradeTo.hours)} a month.` : ""}
          </p>
        </>
      )}
    </section>
  );
}
