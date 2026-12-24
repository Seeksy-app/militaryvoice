import test from "node:test";
import assert from "node:assert/strict";
import { cardImageOk } from "../server/directories";

test("a card's picture is an https link or a picture on our site, and nothing else", () => {
  for (const v of ["https://files.test/art/cover.jpg", "/show-logo.jpg", "/logos/show-1.webp"]) assert.ok(cardImageOk(v), v);
  for (const v of ["http://files.test/a.jpg", "javascript:alert(1)", "//files.test/a.jpg", "/page", "data:image/png;base64,AA", 'https://files.test/a.jpg" onload="x', "cover.jpg"]) assert.ok(!cardImageOk(v), v);
});
