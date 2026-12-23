// Choosing a plan on Pricing while signed out, then back with it still picked (PM, 23 Dec 2026).
// Run: npx tsx --test script/pricingReturn.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { backToPricing, clearPricingReturn, pricingChoiceWaiting, returnedChoice, signInThenPricing } from "../client/src/lib/pricingReturn";

const kept = new Map<string, string>();
const at = (url: string) => {
  const u = new URL(url, "https://www.example.test");
  const w = { gone: "", sessionStorage: { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) },
    location: { search: u.search, pathname: u.pathname, set href(v: string) { w.gone = v; }, replace(v: string) { w.gone = v; } } };
  (globalThis as { window?: unknown }).window = w;
  return w;
};
const choice = { plan: "creator", interval: "year", addons: ["discovery"] } as const;
const choose = () => { kept.clear(); const w = at("/pricing"); signInThenPricing({ ...choice, addons: [...choice.addons] }); return w; };

test("choose, sign in, back with the same choice, once", () => {
  assert.equal(choose().gone, "/host/dashboard?return=/pricing");
  at("/host/dashboard?return=/pricing");
  assert.equal(pricingChoiceWaiting()?.plan, "creator");
  const w = at("/host/dashboard?return=/pricing");
  assert.equal(backToPricing(), true);
  assert.equal(w.gone, "/pricing");
  at("/pricing");
  const c = returnedChoice();
  assert.deepEqual([c?.plan, c?.interval, c?.addons], ["creator", "year", ["discovery"]]);
  clearPricingReturn();
  assert.equal(returnedChoice(), null);
});

test("signing in for anything else goes where it always did", () => {
  for (const url of ["/host/dashboard", "/host/dashboard?return=//evil.example", "/host/dashboard?return=/pricing/../x", "/host/dashboard?return=https://evil.example/pricing"]) {
    choose();
    const w = at(url);
    assert.equal(pricingChoiceWaiting(), null, url);
    assert.equal(backToPricing(), false, url);
    assert.equal(w.gone, "", url);
  }
});

test("opening Pricing without signing in, after 30 minutes, or with a broken note: no choice put back", () => {
  choose(); at("/pricing"); assert.equal(returnedChoice(), null, "never signed in");
  const real = Date.now;
  try { choose(); at("/host/dashboard?return=/pricing"); backToPricing(); Date.now = () => real() + 31 * 60_000; at("/pricing"); assert.equal(returnedChoice(), null, "too old"); } finally { Date.now = real; }
  for (const v of ["{", "null", '{"plan":"nope","addons":[],"signedIn":true,"at":9e15}', '{"plan":"pro","signedIn":true,"at":9e15}']) { kept.set("mv:pricing-return", v); assert.equal(returnedChoice(), null, v); }
});
