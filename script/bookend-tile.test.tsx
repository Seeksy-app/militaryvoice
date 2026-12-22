// The Intro and Outro tiles (22 Dec 2026, Andrew via PM): a filled tile has a visible × that takes it off this episode;
// after that the empty tile offers the show's own back in one press. Markup only: the layout at 390 is checked in a browser.
// Run: npx tsx --test script/bookend-tile.test.tsx
import { test } from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { VoicedInfo } from "../client/src/components/BookendTile";

// The app's own build uses the automatic JSX runtime; tsx here compiles the classic one, which wants React in scope.
(globalThis as { React?: unknown }).React = React;
const { BookendTile, voicedBookend } = await import("../client/src/components/BookendTile");

const voiced: VoicedInfo = { on: true, voiceName: "Matilda", outroName: "Your closing theme", introSec: 8, outroSec: 12 };
const noop = () => {};

test("a filled tile shows its name, its length and a Remove × that is always there", () => {
  const html = renderToStaticMarkup(<BookendTile label="Intro" value={voicedBookend("Intro", voiced)} onChange={noop} voiced={voiced} />);
  assert.match(html, /Matilda/);
  assert.match(html, /0:08/);
  assert.match(html, /aria-label="Remove the intro from this episode"/);
  assert.match(html, /data-testid="bookend-intro-x"/);
  assert.doesNotMatch(html, /hidden group-hover|opacity-0 group-hover/, "never hover-only");
  const out = renderToStaticMarkup(<BookendTile label="Outro" value={voicedBookend("Outro", voiced)} onChange={noop} voiced={voiced} />);
  assert.match(out, /aria-label="Remove the outro from this episode"/);
  assert.match(out, /0:12/);
});

test("an empty tile is the dashed + Intro box, with no ×", () => {
  const html = renderToStaticMarkup(<BookendTile label="Intro" value={null} onChange={noop} voiced={null} />);
  assert.match(html, /bookend-intro-add/);
  assert.doesNotMatch(html, /bookend-intro-x|Add your intro/);
});

test("after a removal, the tile offers the show's own back in one press", () => {
  const html = renderToStaticMarkup(<BookendTile label="Intro" value={null} off onChange={noop} voiced={voiced} />);
  assert.match(html, /Add your intro/);
  assert.match(html, /data-testid="bookend-intro-restore"/);
  assert.match(html, /aria-label="Add your intro back to this episode"/);
  // With nothing saved to bring back, a removed tile is the plain empty one.
  const none = renderToStaticMarkup(<BookendTile label="Outro" value={null} off onChange={noop} voiced={null} />);
  assert.match(none, /bookend-outro-add/);
  assert.doesNotMatch(none, /restore/);
});
