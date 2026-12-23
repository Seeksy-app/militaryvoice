import { useEffect, useId, useState } from "react";
import { Check, Loader2, Ticket } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { apiRequest } from "@/lib/queryClient";
import { PLANS, QUARTERLY_ONLY, cents, type PlanKey } from "@shared/tokens";
import { promoCodeOf } from "@shared/promoCodes";
import { CODE_REFUSED, savedPromoCode, savePromoCode } from "@/lib/tokens";

/** Under a plan's button while a code is applied: what the card is charged after the free days, and how often. */
export function AfterFreeDays({ code, plan, yearly = false }: { code: string; plan: PlanKey; yearly?: boolean }) {
  const promo = promoCodeOf(code);
  if (!promo) return null;
  const p = PLANS[plan];
  const then = QUARTERLY_ONLY.includes(plan) && "quarterCents" in p ? `${cents(p.quarterCents)} every 3 months` : yearly ? `${cents(p.yearCents)} a year` : `${cents(p.cents)} a month`;
  return <p className="mt-2 text-center text-xs text-muted-foreground" data-testid={`plan-${plan}-code-note`}>{promo.trialDays} days free, then {then}.</p>;
}

type Applied = { code: string; line: string };

/**
 * "Have a code?" on the plans (shared/promoCodes.ts; ALEX, Andrew via PM, 23 Dec 2026). A code that works is kept in
 * this browser, so the plan buttons send it to checkout (startPlanCheckout), even after signing in. /pricing?code=ALEX
 * applies it on arrival. A code kept from before that can't be used any more (it ended, or they've used it) is dropped
 * without a word: they didn't just type it. onChange: the applied code, or "" (the page greys the add-ons, which a code never covers).
 * wide: the applied box fills its card, in line with the plans under it.
 */
export function PromoCodeField({ onChange, wide = false }: { onChange?: (code: string) => void; wide?: boolean }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [applied, setApplied] = useState<Applied | null>(null);

  async function apply(code: string, quiet = false) {
    const typed = code.trim();
    if (!typed) return setError("Type your code first.");
    setBusy(true);
    setError("");
    try {
      const got = (await (await apiRequest("POST", "/api/promo/code", { code: typed })).json()) as Applied;
      savePromoCode(got.code);
      setApplied(got);
      onChange?.(got.code);
    } catch (e) {
      // Our own server or their connection failing says nothing about a kept code: keep it, and checkout asks again.
      const answered = [404, 409, 410].includes((e as { status?: number }).status ?? 0);
      if (quiet && !answered) return;
      if (!quiet) setError(answered ? (e as Error).message : "We couldn't check your code just now. Try again in a moment.");
      savePromoCode("");
      onChange?.("");
    } finally {
      setBusy(false);
    }
  }

  function remove() {
    savePromoCode("");
    setApplied(null);
    setValue("");
    setOpen(true);
    onChange?.("");
  }

  useEffect(() => {
    const fromLink = new URLSearchParams(window.location.search).get("code") ?? "";
    if (fromLink) {
      setOpen(true);
      setValue(fromLink.slice(0, 40));
      void apply(fromLink);
    } else if (savedPromoCode()) {
      void apply(savedPromoCode(), true);
    }
    // Checkout said no (signed out on this page, the code looked fine; the account had used it): say so here too.
    const refused = (e: Event) => {
      setApplied(null);
      setOpen(true);
      setError(String((e as CustomEvent).detail || "That code can't be used."));
      onChange?.("");
    };
    window.addEventListener(CODE_REFUSED, refused);
    return () => window.removeEventListener(CODE_REFUSED, refused);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (applied) {
    return (
      <div className={`mx-auto flex items-start gap-3 rounded-2xl border border-emerald-600/40 bg-card p-4 text-sm ${wide ? "" : "max-w-xl"}`} role="status" data-testid="promo-applied">
        <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-hidden />
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-3">
            <p className="font-semibold text-foreground">Code {applied.code} applied</p>
            <button type="button" onClick={remove} className="tap-44 shrink-0 text-sm font-medium text-muted-foreground underline-offset-4 hover:text-foreground hover:underline" data-testid="promo-remove">Remove</button>
          </div>
          <p className="mt-0.5 text-muted-foreground [text-wrap:balance]">{applied.line}</p>
        </div>
      </div>
    );
  }

  if (!open) {
    return (
      <div className="flex justify-center">
        <button type="button" onClick={() => setOpen(true)} className="tap-44 inline-flex items-center gap-1.5 text-sm font-medium text-primary underline-offset-4 hover:underline" data-testid="promo-open">
          <Ticket className="h-4 w-4" aria-hidden /> Have a code?
        </button>
      </div>
    );
  }

  return (
    <form className="mx-auto max-w-sm" onSubmit={(e) => { e.preventDefault(); void apply(value); }} data-testid="promo-form">
      <label htmlFor={`${id}code`} className="text-sm font-semibold text-foreground">Have a code?</label>
      <div className="mt-1.5 flex gap-2">
        <Input id={`${id}code`} maxLength={40} value={value} onChange={(e) => { setValue(e.target.value); setError(""); }} autoComplete="off" autoCapitalize="characters" spellCheck={false} placeholder="Your code" className="h-10 rounded-full uppercase placeholder:normal-case" aria-invalid={!!error} aria-describedby={error ? `${id}error` : undefined} data-testid="promo-input" />
        <Button type="submit" variant="outline" disabled={busy} className="h-10 shrink-0 gap-2 rounded-full" data-testid="promo-apply">
          {busy && <Loader2 className="h-4 w-4 animate-spin" />} Apply
        </Button>
      </div>
      {error && <p id={`${id}error`} className="mt-1.5 text-sm text-destructive" role="alert" data-testid="promo-error">{error}</p>}
    </form>
  );
}
