// Which links a Social Bio Link's "Book a meeting" block treats as the host's own booking page (24 Dec 2026: only the
// old .ai address counted, so every block on .io fell back to a plain link). Run: npx tsx --test script/own-booking-link.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { isOwnBooking } from "../shared/booking.js";

test("their own booking page, on the address now and the one before", () => {
  for (const url of ["https://www.militaryvoices.io/thedemoshow/book", "https://militaryvoices.io/TheDemoShow/book/", "https://www.militaryvoices.io/thedemoshow/book?day=2027-01-04", "https://www.militaryvoices.ai/thedemoshow/book", "/thedemoshow/book"]) {
    assert.equal(isOwnBooking(url, "thedemoshow"), true, url);
  }
});

test("anything else stays a plain link", () => {
  for (const url of ["", undefined, "https://calendly.com/thedemoshow/book", "https://www.militaryvoices.io/anothershow/book", "https://www.militaryvoices.io/thedemoshow", "https://www.militaryvoices.io.example.com/thedemoshow/book", "https://notmilitaryvoices.io/thedemoshow/book", "not a link"]) {
    assert.equal(isOwnBooking(url, "thedemoshow"), false, String(url));
  }
  assert.equal(isOwnBooking("https://www.militaryvoices.io//book", ""), false);
});
