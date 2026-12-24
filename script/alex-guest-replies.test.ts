// A podcaster's guest answered "In an hour: you're meeting ..." to ask when the episode airs, and Alex told them
// MilitaryVoices Radio is on a break and greeted them by their last name (PM, 24 Dec 2026).
// Every name and address here is made up. Run: npx tsx --test script/alex-guest-replies.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { composeAck, firstNameFor, safeAck, stripQuoted, ALEX_NO_ANSWER } from "../server/inbox.js";
import { aboutRadio, radioNoteFor, RADIO_OFF_NOTE, RADIO_QUIET_NOTE, systemPromptForTest } from "../server/help.js";
import { guestReplyFacts, guestReplyOf } from "../server/guestReply.js";
import { sureFirstName } from "../server/firstName.js";
import type { InboundEmailRow } from "../shared/schema.js";

const mail = (over: Partial<InboundEmailRow>) => ({ id: 1, toAddr: "hello@example.com", subject: "", fromName: "", fromEmail: "guest@example.com", bodyText: "", broadcastId: null, ...over }) as InboundEmailRow;

const REMINDER = "In an hour: Sample Host, Thursday, December 24, 2:00–2:30 PM ET";
const quote = (lines: string[]) => ["On Thu, Dec 24, 2026 at 1:00 PM MilitaryVoices.io <hello@example.com> wrote:", ...lines.map((l) => `> ${l}`)].join("\n");
const TO_GUEST = [
  "In an hour: you're meeting Sample Host", "", "When: Thursday, December 24, 2:00–2:30 PM ET",
  "Where: online, in Sample Host's Studio. It opens in your browser. Nothing to install.",
  "Need to change it? Pick another time or cancel: https://www.militaryvoices.io/sample-show/book/b/AbCdEfGh12345678abcdEF-", "",
  "Open the Studio: https://www.militaryvoices.io/sample-show/meet",
];
const TO_HOST = ["In an hour: you're meeting Sample Guest", "", "Where: online, in your Studio. It opens in your browser. Nothing to install.", "", "Open the Studio: https://www.militaryvoices.io/sample-show/meet"];
// Since 24 Dec Where reads "Virtual" in both copies; older mail keeps the old words.
const now24 = (lines: string[]) => lines.map((l) => l.replace(/^Where: .* Studio\./, "Where: Virtual."));
const ASK = "Thanks, that was fun. When does the episode air, and is there a link I can share?";
const reply = (lines: string[], subject = `Re: ${REMINDER}`) => mail({ subject, bodyText: `${ASK}\n\n${quote(lines)}` });
const quotedOf = (m: InboundEmailRow) => m.bodyText.slice(stripQuoted(m.bodyText).length);

// 1. Radio's note is only for Radio.
test("aired, on air, live and podcast don't make it about Radio; Radio does", () => {
  for (const t of [ASK, "Has it aired yet?", "When does my podcast go live?", "Are we on air at 2?", "Where can people listen live?", "Is this broadcast recorded?"]) assert.equal(aboutRadio(t), false, t);
  for (const t of ["When is MilitaryVoices Radio back?", "How do I book a Radio session?", "Is the station still off?", "My booth won't open", "https://www.militaryvoices.ai/radio/book"]) assert.equal(aboutRadio(t), true, t);
});

test("Ask Alex only gets the Radio-is-off note when they asked about Radio", () => {
  const learned = `Something the team taught Alex.\n\n${RADIO_OFF_NOTE}`;
  const quiet = radioNoteFor(learned, ASK);
  assert.ok(quiet.includes(RADIO_QUIET_NOTE) && !quiet.includes("IS OFF RIGHT NOW") && quiet.startsWith("Something the team taught Alex."));
  assert.equal(radioNoteFor(learned, "Is Radio back on?"), learned);
  assert.equal(radioNoteFor(systemPromptForTest(), ASK), systemPromptForTest(), "nothing else in the prompt changes");
});

test("an answer about Radio never goes out while Radio is off and nobody asked", () => {
  const bad = "MilitaryVoices Radio is on a break, so there's no air date or link.";
  assert.equal(safeAck(bad, { radio: false, guest: null }, true), "");
  assert.equal(safeAck(bad, { radio: true, guest: null }, true), bad);
  assert.equal(safeAck(bad, { radio: false, guest: null }, false), bad, "Radio on: as before");
});

// 2. A guest's reply is known for what it is.
test("a guest's reply to a booking email carries the show's address", () => {
  const m = reply(TO_GUEST);
  assert.deepEqual(guestReplyOf(m, quotedOf(m)), { handle: "sample-show", token: "AbCdEfGh12345678abcdEF-" });
  const since = reply(now24(TO_GUEST));
  assert.deepEqual(guestReplyOf(since, quotedOf(since)), { handle: "sample-show", token: "AbCdEfGh12345678abcdEF-" });
  // Their mail app dropped the links: still a guest, show unknown.
  const bare = reply(now24(TO_GUEST).map((l) => l.replace(/https:\S+/g, "")));
  assert.deepEqual(guestReplyOf(bare, quotedOf(bare)), { handle: "", token: "" });
  // A cancelled time has the booking page only; the subject may be changed; some mail apps don't mark the quote.
  assert.equal(guestReplyOf(mail({ subject: "Re: question" }), "> You can book another time: https://militaryvoices.ai/sample-show/book")?.handle, "sample-show");
  assert.equal(guestReplyOf(mail({ subject: `Re: ${REMINDER}`, bodyText: [ASK, ...TO_GUEST].join("\n") }), "")?.handle, "sample-show");
});

test("a booking reply with no link is still a booking reply, show unknown", () => {
  for (const s of [REMINDER, REMINDER.replace("In an hour", "Tomorrow"), REMINDER.replace("In an hour", "Booked"), REMINDER.replace("In an hour", "Moved")]) assert.deepEqual(guestReplyOf(mail({ subject: `Re: ${s}`, bodyText: ASK }), ""), { handle: "", token: "" }, s);
});

test("a host's reply, our own pages and other mail are not a guest's reply", () => {
  const host = reply(TO_HOST);
  assert.equal(guestReplyOf(host, quotedOf(host)), null);
  const since = reply(now24(TO_HOST));
  assert.match(since.bodyText, /Where: Virtual\. It opens/);
  assert.equal(guestReplyOf(since, quotedOf(since)), null, "Where reads Virtual in the host's copy too");
  assert.equal(guestReplyOf(mail({ subject: "Re: New booking: Sample Guest, Thursday, December 24, 2:00 PM ET", bodyText: "ok" }), ""), null);
  assert.equal(guestReplyOf(mail({ subject: "Re: Your Radio show" }), "> https://www.militaryvoices.io/radio/book"), null);
  assert.equal(guestReplyOf(mail({ subject: "Booking page help", bodyText: "My page https://www.militaryvoices.io/sample-show/book is blank" }), ""), null);
  assert.equal(guestReplyOf(mail({ subject: "Tomorrow: can we talk", bodyText: ASK }), ""), null);
});

test("Alex is told the host picks the day and the show's page is where to listen", () => {
  const facts = guestReplyFacts({ title: "Sample Show", url: "https://www.militaryvoices.io/sample-show/show" });
  assert.match(facts, /the host picks the release day/);
  assert.match(facts, /https:\/\/www\.militaryvoices\.io\/sample-show\/show/);
  assert.match(facts, /Never give or guess a date/);
  assert.match(guestReplyFacts(null), /can't tell which show/);
});

test("when the show isn't known, an answer about the episode becomes the usual line; a how-to still goes", () => {
  const unknown = { radio: false, guest: { show: null } };
  for (const a of ["Your episode airs Friday.", "It will be released soon.", "You can listen on the show's page.", "It goes live next week."]) assert.equal(safeAck(a, unknown, true), "", a);
  const howTo = "Open the link in your email. It opens in your browser, with nothing to install.";
  assert.equal(safeAck(howTo, unknown, true), howTo);
  assert.ok(composeAck(mail({ subject: `Re: ${REMINDER}` }), "", "").text.includes(ALEX_NO_ANSWER));
});

// 4. A first name, or "Hi there,".
test("the greeting is a first name, or Hi there when we aren't sure", () => {
  const at = (fromName: string, fromEmail = "someone@example.com") => sureFirstName({ fromName, fromEmail });
  for (const [name, want] of [
    ["Jordan Rivers", "Jordan"], ["JORDAN RIVERS", "Jordan"], ["Rivers, Jordan", "Jordan"], ["RIVERS, JORDAN T SGT USARMY (USA)", "Jordan"], ["Dr. Jordan Rivers", "Jordan"],
    ["SFC Jordan Rivers", "Jordan"], ["Jordan Rivers, PhD", "Jordan"], ["Mary-Ann Rivers", "Mary-Ann"], ["\"Jordan Rivers\"", "Jordan"], ["José Rivers", "José"],
    // Not sure:
    ["", ""], ["Rivers", ""], ["Dr. Rivers", ""], ["SFC Rivers", ""], ["Col. Rivers, Ret", ""], ["J. Rivers", ""], ["The Sample Podcast", ""], ["Sample Media Group", ""], ["someone@example.com", ""], ["Rivers, PhD", ""],
  ]) assert.equal(at(name), want, JSON.stringify(name));
  // An address on its own never decides it: last.first@ looks like first.last@.
  assert.equal(at("", "rivers.jordan@example.com"), "");
  assert.equal(at("Rivers", "rivers.jordan@example.com"), "");
  assert.equal(at("Rivers", "rivers92@example.com"), "");
  // What they typed when they booked settles it.
  const booked = [{ name: "Jordan Rivers", theirs: true }];
  assert.equal(sureFirstName({ fromName: "", fromEmail: "rivers.jordan@example.com" }, booked), "Jordan");
  assert.equal(sureFirstName({ fromName: "Rivers", fromEmail: "x@example.com" }, booked), "Jordan");
  // A producer books for the host: the host's name isn't the writer's unless the address carries it.
  assert.equal(sureFirstName({ fromName: "", fromEmail: "producer@example.com" }, [{ name: "Jordan Rivers", theirs: false }]), "");
});

test("the email says Hi there, never a last name", () => {
  assert.match(composeAck(mail({ fromName: "Rivers", fromEmail: "rivers.jordan@example.com" }), "It's ready.").text, /^Hi there,\n/);
  assert.match(composeAck(mail({}), "It's ready.", "").text, /^Hi there,\n/);
  assert.match(composeAck(mail({}), "It's ready.", "Jordan").html, /^<p>Hi Jordan,<\/p>/);
  assert.equal(typeof firstNameFor, "function");
});
