// The five extra looks (templates 4 to 8) must read on any brand colors a host picks: text, quiet text, links and button
// text all keep their contrast. Run: npx tsx --test script/site-look.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { moreLook, ratio, type MoreKind } from "../shared/siteLook.js";

const KINDS: MoreKind[] = [4, 5, 6, 7, 8];
const hexes = ["#000000", "#ffffff", "#053877", "#c2410c", "#f5d90a", "#e11d48", "#16a34a", "#7c3aed", "#808080", "#faf7f2", "#0b1a33", "#e8dcc4", "#ffff00", "#00ffff", "#123456"];
const sets: { accent: string; ink: string; sand: string; paper: string }[] = [
  { accent: "#053877", ink: "#0b1a33", sand: "#e8dcc4", paper: "#faf7f2" }, // the default
  { accent: "#c2410c", ink: "#14213d", sand: "#efe3cf", paper: "#faf6ef" }, // The Next Watch
  { accent: "#ffffff", ink: "#ffffff", sand: "#ffffff", paper: "#ffffff" }, // everything white
  { accent: "#000000", ink: "#000000", sand: "#000000", paper: "#000000" }, // everything black
  { accent: "#f5d90a", ink: "#f5d90a", sand: "#f5d90a", paper: "#222222" }, // yellow on a dark paper
];
for (const a of hexes) for (const i of ["#0b1a33", "#ffffff", "#808080", "#f5d90a"]) for (const p of ["#faf7f2", "#000000", "#808080", "#123456"]) sets.push({ accent: a, ink: i, sand: "#e8dcc4", paper: p });

test("on every look and any colors: text, quiet text, links and button text read", () => {
  let n = 0;
  for (const kind of KINDS) for (const c of sets) {
    const L = moreLook(kind, c);
    const at = `look ${kind} ${JSON.stringify(c)}`;
    assert.ok(ratio(L.fg, L.bg) >= 7, `text on page ${ratio(L.fg, L.bg).toFixed(2)} ${at}`);
    assert.ok(ratio(L.dim, L.bg) >= 4.5, `quiet text ${ratio(L.dim, L.bg).toFixed(2)} ${at}`);
    assert.ok(ratio(L.link, L.bg) >= 4.5, `link ${ratio(L.link, L.bg).toFixed(2)} ${at}`);
    // Buttons are bold 15px or more: WCAG calls that large text (3:1); white or near-black always gives at least about 4.4.
    assert.ok(ratio(L.onAccent, L.accent) >= 4.3, `button text ${ratio(L.onAccent, L.accent).toFixed(2)} ${at}`);
    assert.ok(ratio(L.fg, L.panel) >= 7 && ratio(L.dim, L.panel) >= 4.2, `on a card ${at}`);
    n++;
  }
  assert.ok(n > 400);
});

test("Night is dark, the others are light, and every color is a #rrggbb", () => {
  for (const kind of KINDS) {
    const L = moreLook(kind, sets[0]);
    assert.equal(L.dark, kind === 5);
    for (const v of [L.bg, L.fg, L.dim, L.panel, L.line, L.accent, L.link, L.onAccent, L.veil]) assert.match(v, /^#[0-9a-f]{6}$/);
  }
});
