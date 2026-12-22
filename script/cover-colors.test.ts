// "From your cover art": the four colors read from a cover must read on every look. Run: npx tsx --test script/cover-colors.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readableBrand, onAccent, ratio } from "../shared/siteLook.js";
import { onColor } from "../shared/bio.js";
import { brandFromPixels } from "../server/siteColors.js";

const solid = (r: number, g: number, b: number, n = 4000) => { const px = new Uint8Array(n * 4); for (let i = 0; i < n; i++) { px[i * 4] = r; px[i * 4 + 1] = g; px[i * 4 + 2] = b; px[i * 4 + 3] = 255; } return px; };
const HEX = /^#[0-9a-f]{6}$/;

test("covers of every color give four #rrggbb colors that read", () => {
  let n = 0;
  for (const rgb of [[200, 30, 30], [30, 90, 200], [240, 210, 20], [20, 160, 70], [150, 40, 190], [255, 120, 0], [60, 60, 200], [250, 240, 60], [10, 200, 220]]) {
    const brand = brandFromPixels(solid(rgb[0], rgb[1], rgb[2]));
    assert.ok(brand, `color found in ${rgb}`);
    const c = readableBrand(brand!);
    for (const v of Object.values(c)) assert.match(v, HEX);
    assert.ok(ratio(c.ink, c.paper) >= 9, `text on the page ${rgb}`);
    assert.ok(ratio(c.ink, c.sand) >= 7, `text on the sand ${rgb}`);
    assert.ok(ratio(c.accent, c.paper) >= 4.5, `accent link ${rgb}`);
    n++;
  }
  assert.equal(n, 9);
});

test("black, white and gray covers have no color to take: null, so the editor says so", () => {
  for (const g of [0, 128, 255]) assert.equal(brandFromPixels(solid(g, g, g)), null);
});

test("readableBrand moves only what it must: a fine set is returned as it came, a pale accent and a pale ink are darkened", () => {
  const fine = { accent: "#053877", ink: "#0b1a33", sand: "#e8dcc4", paper: "#faf7f2" };
  assert.deepEqual(readableBrand(fine), fine);
  const pale = readableBrand({ accent: "#f5d90a", ink: "#9aa0a6", sand: "#e8dcc4", paper: "#faf7f2" });
  assert.ok(ratio(pale.accent, "#faf7f2") >= 4.5 && ratio(pale.ink, "#faf7f2") >= 9);
  assert.equal(pale.sand, "#e8dcc4");
  assert.equal(pale.paper, "#faf7f2");
});

test("a dark paper moves the colors toward white instead", () => {
  const c = readableBrand({ accent: "#111111", ink: "#222222", sand: "#1a1a1a", paper: "#0b0b0b" });
  assert.ok(ratio(c.ink, "#0b0b0b") >= 9 && ratio(c.accent, "#0b0b0b") >= 4.5);
});

test("the words on the accent button read too (4.5:1), on light and dark papers and every cover color", () => {
  for (const paper of ["#faf7f2", "#ffffff", "#0b0b0b", "#1a2233"]) for (const accent of ["#777777", "#808080", "#00a0a0", "#c08000", "#5a5aff", "#f5d90a", "#222222"]) {
    const c = readableBrand({ accent, ink: "#14213d", sand: "#e8dcc4", paper });
    assert.ok(ratio(onAccent(c.accent), c.accent) >= 4.5, `${accent} on ${paper} -> ${c.accent}`);
    assert.ok(ratio(c.accent, paper) >= 4.5, `accent link ${accent} on ${paper}`);
  }
});

test("a pale cover (light yellow, pale mint, pale pink) gives an accent that reads as a link and under its button words", () => {
  for (const rgb of [[250, 240, 120], [170, 235, 200], [250, 190, 210], [255, 230, 80]]) {
    const brand = brandFromPixels(solid(rgb[0], rgb[1], rgb[2]));
    assert.ok(brand, `color found in ${rgb}`);
    const c = readableBrand(brand!);
    assert.ok(ratio(c.accent, c.paper) >= 4.5, `accent link ${rgb}`);
    assert.ok(ratio(onAccent(c.accent), c.accent) >= 4.5, `button words ${rgb}`);
  }
});

test("the words on the accent read with BOTH pickers (looks 4-8's onAccent and Classic/Warm/Bold's onColor), on light and dark papers", () => {
  for (const paper of ["#faf7f2", "#ffffff", "#12151b", "#0b0b0b", "#1a2233"]) for (const accent of ["#c2410c", "#777777", "#00a0a0", "#c08000", "#5a5aff", "#f5d90a", "#222222", "#cf6c43", "#3a7bd5"]) {
    const c = readableBrand({ accent, ink: "#14213d", sand: "#e8dcc4", paper });
    assert.ok(ratio(onAccent(c.accent), c.accent) >= 4.5, `onAccent ${accent} on ${paper} -> ${c.accent}`);
    assert.ok(ratio(onColor(c.accent), c.accent) >= 4.5, `onColor ${accent} on ${paper} -> ${c.accent}`);
    assert.ok(ratio(c.accent, paper) >= 4.5, `link ${accent} on ${paper} -> ${c.accent}`);
  }
});
