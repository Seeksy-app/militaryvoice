// The podcast website's settings rules (21 Dec 2026): what a host can send, how it is cleaned, and the colors taken from a cover.
// The routes themselves are checked against a throwaway database (see the notes in server/siteEditor.ts).
// Run: npx tsx --test script/site-config.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanListenUrl, cleanSite, DEFAULT_SITE, SITE_LIMITS } from "../shared/siteConfig.js";
import { brandFromPixels, contrast, PAPER } from "../server/siteColors.js";

test("a patch changes only the fields it names", () => {
  const base = { ...DEFAULT_SITE, showName: "The Next Watch", about: "Stories." };
  const out = cleanSite({ about: "New words." }, base);
  assert.equal(out.showName, "The Next Watch");
  assert.equal(out.about, "New words.");
  assert.deepEqual(out.sections, base.sections);
});

test("unknown fields are dropped and the version is fixed", () => {
  const out = cleanSite({ admin: true, v: 9, __proto__: { x: 1 } }, DEFAULT_SITE) as unknown as Record<string, unknown>;
  assert.equal(out.v, 1);
  assert.equal("admin" in out, false);
});

test("text is cut to its limit, and a headline is one line", () => {
  const out = cleanSite({ showName: "x".repeat(500), about: "y".repeat(5000), headline: "Good stories\n\ndon't end" }, DEFAULT_SITE);
  assert.equal(out.showName.length, SITE_LIMITS.showName);
  assert.equal(out.about.length, SITE_LIMITS.about);
  assert.equal(out.headline, "Good stories don't end");
});

test("colors must be #rrggbb: a bad one keeps the old color", () => {
  const out = cleanSite({ colors: { accent: "#C2410C", ink: "red", sand: "#fff", paper: 12 } }, DEFAULT_SITE);
  assert.equal(out.colors.accent, "#c2410c");
  assert.equal(out.colors.ink, DEFAULT_SITE.colors.ink);
  assert.equal(out.colors.sand, DEFAULT_SITE.colors.sand);
  assert.equal(out.colors.paper, DEFAULT_SITE.colors.paper);
});

test("listen links: https only, a label and an address, no duplicate ids, at most 12", () => {
  const links = [
    { id: "a", label: "Apple Podcasts", url: "https://podcasts.apple.com/x" },
    { id: "a", label: "Spotify", url: "https://open.spotify.com/show/x" },
    { id: "b", label: "Plain http", url: "http://example.com" },
    { id: "c", label: "", url: "https://example.com" },
    { id: "d", label: "Script", url: "javascript:alert(1)" },
    ...Array.from({ length: 20 }, (_, i) => ({ id: `n${i}`, label: `L${i}`, url: `https://example.com/${i}` })),
  ];
  const out = cleanSite({ listen: links }, DEFAULT_SITE).listen;
  assert.equal(out.length <= SITE_LIMITS.listen, true);
  assert.deepEqual(out.slice(0, 2).map((l) => l.label), ["Apple Podcasts", "Spotify"]);
  assert.equal(new Set(out.map((l) => l.id)).size, out.length);
  assert.equal(out.some((l) => !l.url.startsWith("https://")), false);
});

test("a patch without listen keeps the links; an empty list clears them", () => {
  const base = cleanSite({ listen: [{ label: "Apple", url: "https://podcasts.apple.com/x" }] }, DEFAULT_SITE);
  assert.equal(cleanSite({ about: "hi" }, base).listen.length, 1);
  assert.equal(cleanSite({ listen: [] }, base).listen.length, 0);
});

test("logo and hero: https or one of our own paths, nothing else", () => {
  assert.equal(cleanSite({ logoUrl: "https://cdn.example.com/a.png" }, DEFAULT_SITE).logoUrl, "https://cdn.example.com/a.png");
  assert.equal(cleanSite({ logoUrl: "/uploads/a.png" }, DEFAULT_SITE).logoUrl, "/uploads/a.png");
  assert.equal(cleanSite({ heroUrl: "javascript:alert(1)" }, DEFAULT_SITE).heroUrl, "");
  assert.equal(cleanSite({ heroUrl: "data:image/png;base64,AAAA" }, DEFAULT_SITE).heroUrl, "");
});

test("template is one of the eight looks; anything else keeps the old one", () => {
  assert.equal(cleanSite({ template: 2 }, DEFAULT_SITE).template, 2);
  assert.equal(cleanSite({ template: 9 }, { ...DEFAULT_SITE, template: 3 }).template, 3);
  assert.equal(cleanSite({ template: 0 }, { ...DEFAULT_SITE, template: 3 }).template, 3);
  assert.equal(cleanSite({ template: "5" }, { ...DEFAULT_SITE, template: 3 }).template, 5); // a form sends a string
  assert.equal(cleanSite({ template: 4.5 }, { ...DEFAULT_SITE, template: 3 }).template, 3);
  for (let id = 1; id <= 8; id++) assert.equal(cleanSite({ template: id }, DEFAULT_SITE).template, id, `template ${id}`);
  assert.equal(cleanSite({ template: "2" }, DEFAULT_SITE).template, 2);
});

/** A 64x64 picture of one color, as RGBA bytes. */
const solid = (r: number, g: number, b: number, a = 255) => { const px = new Uint8Array(64 * 64 * 4); for (let i = 0; i < px.length; i += 4) { px[i] = r; px[i + 1] = g; px[i + 2] = b; px[i + 3] = a; } return px; };

test("colors from a cover: a burnt-orange cover gives an orange accent that reads on paper", () => {
  const b = brandFromPixels(solid(200, 85, 30));
  assert.ok(b);
  assert.ok(contrast(b!.accent, PAPER) >= 4.5, `accent ${b!.accent} is too light on paper`);
  const [r, g, bl] = [1, 3, 5].map((i) => parseInt(b!.accent.slice(i, i + 2), 16));
  assert.ok(r > g && g > bl, `accent ${b!.accent} should be orange`);
  assert.equal(b!.paper, PAPER);
});

test("colors from a cover: a grey, white or see-through cover has no brand color", () => {
  assert.equal(brandFromPixels(solid(128, 128, 128)), null);
  assert.equal(brandFromPixels(solid(250, 250, 250)), null);
  assert.equal(brandFromPixels(solid(200, 85, 30, 0)), null);
});

test("colors from a cover: a mostly-grey cover with a bold stripe takes the stripe", () => {
  const px = solid(120, 120, 120);
  for (let i = 0; i < px.length / 4 / 3; i++) { px[i * 4] = 20; px[i * 4 + 1] = 90; px[i * 4 + 2] = 200; }
  const b = brandFromPixels(px);
  assert.ok(b);
  const [r, , bl] = [1, 3, 5].map((i) => parseInt(b!.accent.slice(i, i + 2), 16));
  assert.ok(bl > r, `accent ${b!.accent} should be blue`);
});

test("a listen link pasted from an email is unwrapped, or dropped when it can't be", () => {
  const real = "https://music.amazon.com/podcasts/abc-123/the-next-watch";
  const enc = "https://q4k0kx5j.r.us-east-1.awstrack.me/L0/" + encodeURIComponent(real) + "/1/0100019abc-def-000000/Zx9_sig=412";
  assert.equal(cleanListenUrl(enc), real);
  const plain = "https://q4k0kx5j.r.us-east-1.awstrack.me/L0/" + real + "/1/0100019abc-def-000000/Zx9_sig=412";
  assert.equal(cleanListenUrl(plain), real);
  assert.equal(cleanListenUrl("https://www.google.com/url?q=" + encodeURIComponent(real) + "&sa=D"), real);
  assert.equal(cleanListenUrl("https://l.facebook.com/l.php?u=" + encodeURIComponent(real)), real);
  assert.equal(cleanListenUrl("https://abc.awstrack.me/nothing-here"), "", "a tracker with no address in it is dropped");
  assert.equal(cleanListenUrl("https://u1234.ct.sendgrid.net/ls/click?upn=xyz"), "", "an opaque tracker is dropped");
  assert.equal(cleanListenUrl(real), real, "a plain link is untouched");
  assert.equal(cleanListenUrl("http://music.amazon.com/x"), "", "http is refused");
  const out = cleanSite({ listen: [{ id: "a", label: "Amazon Music", url: enc }, { id: "b", label: "Tracked", url: "https://abc.awstrack.me/zzz" }] }, DEFAULT_SITE);
  assert.deepEqual(out.listen.map((l) => l.url), [real]);
});

test("the main picture's placement is kept with its picture, and goes when the picture changes or is removed", () => {
  const fit = { mode: "fill" as const, zoom: 1.5, x: 0.2, y: 0.8, dx: 0, dy: 0 }, a = "https://example.com/a.jpg", b = "https://example.com/b.jpg";
  const placed = cleanSite({ heroUrl: a, heroFit: fit }, DEFAULT_SITE);
  assert.deepEqual(placed.heroFit, fit);
  assert.deepEqual(cleanSite({ about: "New words." }, placed).heroFit, fit, "another change leaves it");
  assert.deepEqual(cleanSite({ heroUrl: a }, placed).heroFit, fit, "the same picture sent again keeps it");
  assert.equal(cleanSite({ heroUrl: b }, placed).heroFit, null, "a new picture starts on the automatic rule");
  assert.equal(cleanSite({ heroUrl: "" }, placed).heroFit, null, "no picture, no placement");
  assert.equal(cleanSite({ heroFit: null }, placed).heroFit, null, "Reset");
  assert.equal(cleanSite({ heroFit: fit }, DEFAULT_SITE).heroFit, null, "with no picture of their own it has to say which one it's for");
  const onCover = cleanSite({ heroFit: { ...fit, src: a } }, DEFAULT_SITE);
  assert.deepEqual([onCover.heroUrl, onCover.heroFit], ["", { ...fit, src: a }], "their cover, placed, without saving it as their picture");
  assert.deepEqual(cleanSite({ about: "New words." }, onCover).heroFit, onCover.heroFit);
  assert.equal(cleanSite({ heroFit: { ...fit, src: "javascript:x" } }, DEFAULT_SITE).heroFit, null);
  for (const src of [`https://example.com/${"a".repeat(900)}.jpg`, "http://example.com/cover.jpg"]) assert.equal(cleanSite({ heroFit: { ...fit, src } }, DEFAULT_SITE).heroFit?.src, src, "a feed's cover, whole");
  assert.equal(cleanSite({ heroFit: { ...fit, src: `https://example.com/${"a".repeat(2000)}` } }, DEFAULT_SITE).heroFit, null);
  assert.equal(cleanSite({ heroUrl: b }, onCover).heroFit, null, "their own picture after that starts fresh");
  assert.deepEqual(cleanSite({ heroUrl: a, heroFit: { ...fit, src: b } }, DEFAULT_SITE).heroFit, fit, "src is only for a picture that isn't theirs");
  const old = { ...DEFAULT_SITE, heroUrl: a } as Record<string, unknown>; delete old.heroFit;
  assert.equal(cleanSite(old, DEFAULT_SITE).heroFit, null, "a website saved before this keeps the automatic rule");
});
