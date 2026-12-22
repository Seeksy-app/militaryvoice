// The Website editor's ready-made color sets must read everywhere: raw on Classic and Warm (which draw the four colors as
// they are), and through shared/siteLook.ts on looks 4 to 8. Run: npx tsx --test script/site-palettes.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { moreLook, ratio, type MoreKind } from "../shared/siteLook.js";
import { onColor } from "../shared/bio.js";
import { DEFAULT_SITE } from "../shared/siteConfig.js";
import { SITE_PALETTES, colorWarnings, normalizeHex, sameColors } from "../client/src/lib/sitePalettes.js";

test("every set reads as it is: text on page and on cards, button text, links and accent bars", () => {
  for (const { name, colors: c } of SITE_PALETTES) {
    for (const v of Object.values(c)) assert.match(v, /^#[0-9a-f]{6}$/, name);
    assert.ok(ratio(c.ink, c.paper) >= 7, `${name} text on page ${ratio(c.ink, c.paper).toFixed(2)}`);
    assert.ok(ratio(c.ink, c.sand) >= 7, `${name} text on a card ${ratio(c.ink, c.sand).toFixed(2)}`);
    assert.ok(ratio(onColor(c.accent), c.accent) >= 4.5, `${name} button text ${ratio(onColor(c.accent), c.accent).toFixed(2)}`);
    assert.ok(ratio(c.accent, c.paper) >= 4.5, `${name} accent on page ${ratio(c.accent, c.paper).toFixed(2)}`);
  }
});

test("every set passes siteLook on looks 4 to 8", () => {
  for (const kind of [4, 5, 6, 7, 8] as MoreKind[]) for (const { name, colors } of SITE_PALETTES) {
    const L = moreLook(kind, colors);
    const at = `${name} on look ${kind}`;
    assert.ok(ratio(L.fg, L.bg) >= 7, `text ${at}`);
    assert.ok(ratio(L.dim, L.bg) >= 4.5, `quiet text ${at}`);
    assert.ok(ratio(L.link, L.bg) >= 4.5, `link ${at}`);
    assert.ok(ratio(L.onAccent, L.accent) >= 4.3, `button text ${at}`);
    assert.ok(ratio(L.fg, L.panel) >= 7 && ratio(L.dim, L.panel) >= 4.2, `card ${at}`);
  }
});

test("about eight sets, plain names, the first is the default, no two alike", () => {
  assert.ok(SITE_PALETTES.length >= 6 && SITE_PALETTES.length <= 10);
  assert.ok(sameColors(SITE_PALETTES[0].colors, DEFAULT_SITE.colors));
  assert.equal(new Set(SITE_PALETTES.map((p) => JSON.stringify(p.colors))).size, SITE_PALETTES.length);
  for (const p of SITE_PALETTES) assert.doesNotMatch(p.name, /official|seal|emblem|USMC|U\.S\./i);
});

test("hex box: #rrggbb, rrggbb and #abc are kept lower-case; anything else is refused", () => {
  assert.equal(normalizeHex("#1A2B3C"), "#1a2b3c");
  assert.equal(normalizeHex("1a2b3c"), "#1a2b3c");
  assert.equal(normalizeHex("#ABC"), "#aabbcc");
  assert.equal(normalizeHex(" abc "), "#aabbcc");
  for (const bad of ["", "#", "#12", "#1234", "#12345", "#1234567", "#ggg000", "navy", "rgb(0,0,0)", "##123456"]) assert.equal(normalizeHex(bad), null, bad);
});

test("hard-to-read notes: none for any set, one for each kind of trouble", () => {
  for (const p of SITE_PALETTES) assert.deepEqual(colorWarnings(p.colors), [], p.name);
  const base = SITE_PALETTES[0].colors;
  assert.deepEqual(colorWarnings({ ...base, ink: "#aabbcc" }), ["Hard to read: try a darker Text color."]);
  assert.deepEqual(colorWarnings({ ...base, ink: "#222222", paper: "#333333" }), ["Hard to read: try a lighter Text color."]);
  assert.deepEqual(colorWarnings({ ...base, sand: "#3a3a3a" }), ["Hard to read on cards: try a lighter Sand color."]);
  assert.deepEqual(colorWarnings({ ...base, accent: "#808080" }), ["Button words are hard to read: try a darker Accent color."]);
  assert.equal(colorWarnings({ ...base, ink: "#aabbcc", accent: "#808080" }).length, 2);
});
