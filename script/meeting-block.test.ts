// When a Social Bio Link's "Book a meeting" block shows (24 Dec 2026: two live pages had a heading that led nowhere).
// Run: npx tsx --test script/meeting-block.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { meetingBlock, type BookingAnswer } from "../shared/booking.js";

const OWN = "https://www.militaryvoices.io/thedemoshow/book", H = "thedemoshow";
const every: BookingAnswer[] = ["waiting", "open", "off", "failed"];

test("no link: hidden, whatever their booking page is doing", () => {
  for (const b of every) for (const url of ["", "   ", undefined, "calendly.com/demo", "/thedemoshow/book", "https://"]) assert.equal(meetingBlock(url, H, b), "hidden", `${url} ${b}`);
});

test("an outside link: shows, whatever their booking page is doing", () => {
  for (const b of every) for (const url of ["https://calendly.com/demo/30min", "https://www.militaryvoices.io/anothershow/book"]) assert.equal(meetingBlock(url, H, b), "link", `${url} ${b}`);
});

test("their own booking page, on: shows the days", () => {
  assert.equal(meetingBlock(OWN, H, "open"), "days");
  assert.equal(meetingBlock("https://www.militaryvoices.ai/thedemoshow/book", H, "open"), "days");
});

test("their own booking page, off (or turned off later): hidden", () => {
  assert.equal(meetingBlock(OWN, H, "off"), "hidden");
});

test("the open times couldn't be read: the button still shows", () => {
  assert.equal(meetingBlock(OWN, H, "failed"), "button");
});

test("still waiting for the answer: nothing yet, then whatever the answer is", () => {
  assert.equal(meetingBlock(OWN, H, "waiting"), "hidden");
});
