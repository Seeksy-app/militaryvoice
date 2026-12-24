// The same guest's reply, through the whole path: what Alex is told, what is kept of the answer, and the greeting.
// Run: MV_METER_DB=postgres://…/mv_meter_test npx tsx --test script/alex-guest-replies-db.test.ts
// Claude and the email service are never called: fetch is replaced. Runs only against a throwaway local database named
// mv_meter_test (every database URL is pointed at it, and the name is checked before a write). All names are made up.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { InboundEmailRow } from "../shared/schema.js";

const DB = process.env.MV_METER_DB || "";
for (const k of ["POSTGRES_URL", "POSTGRES_PRISMA_URL", "DATABASE_URL", "POSTGRES_URL_NON_POOLING"]) process.env[k] = DB || "postgres://nobody@127.0.0.1:1/none";
process.env.RESEND_API_KEY = "re_not_real";
process.env.ANTHROPIC_API_KEY = "test-key";

test("a guest asks when the episode airs", { skip: !DB && "set MV_METER_DB to a throwaway mv_meter_test database" }, async () => {
  const { db, storage, schemaIsReady } = await import("../server/storage.js");
  const { sql, eq } = await import("drizzle-orm");
  const s = await import("../shared/schema.js");
  const name = (await db.execute(sql`select current_database() as d`)) as unknown as { rows?: { d: string }[] } & { d: string }[];
  assert.equal((name.rows ?? name)[0].d, "mv_meter_test", "refusing to run anywhere but the throwaway database");
  await schemaIsReady();
  const { draftReply, firstNameFor, composeAck } = await import("../server/inbox.js");

  const HOST = "host.reply@example.com", GUEST = "rivers.jordan@example.com", TOKEN = "TestToken1234567890abcd-", HANDLE = "sample-reply-show";
  const wipe = async () => {
    await db.delete(s.bookings).where(eq(s.bookings.hostEmail, HOST));
    await db.delete(s.bioPages).where(eq(s.bioPages.email, HOST));
    for (const h of await db.select({ id: s.hostedShows.id }).from(s.hostedShows).where(eq(s.hostedShows.email, HOST))) await db.delete(s.hostedEpisodes).where(eq(s.hostedEpisodes.showId, h.id));
    await db.delete(s.hostedShows).where(eq(s.hostedShows.email, HOST));
  };
  const before = await storage.getSetting("dx:off");
  const now = new Date().toISOString(), real = globalThis.fetch;
  let told = "", says: Record<string, unknown> = {};
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    if (!String(url instanceof Request ? url.url : url).startsWith("https://api.anthropic.com/")) return new Response("{}", { status: 404 });
    told = JSON.parse(String(init?.body)).messages[0].content;
    return Response.json({ id: "msg_test", type: "message", role: "assistant", model: "claude-sonnet-5", stop_reason: "end_turn", stop_sequence: null, content: [{ type: "text", text: JSON.stringify(says) }], usage: { input_tokens: 1, output_tokens: 1 } });
  }) as typeof fetch;
  try {
    await wipe();
    await storage.setSetting("dx:off", "1");
    await db.insert(s.bioPages).values({ email: HOST, handle: HANDLE, displayName: "Sample Host", published: true, createdAt: now, updatedAt: now });
    const [show] = await db.insert(s.hostedShows).values({ email: HOST, slug: HANDLE, title: "Sample Reply Show", createdAt: now } as typeof s.hostedShows.$inferInsert).returning();
    await db.insert(s.hostedEpisodes).values({ showId: show.id, email: HOST, title: "One", status: "published", publishedAt: "2026-01-01T00:00:00.000Z", audioUrl: "https://example.com/a.mp3", createdAt: now } as unknown as typeof s.hostedEpisodes.$inferInsert);
    await db.insert(s.bookings).values({ pageId: 0, hostEmail: HOST, token: TOKEN, start: now, end: now, guestName: "Jordan Rivers", guestEmail: "Rivers.Jordan@example.com", createdAt: now });

    const subject = "Re: In an hour: Sample Host, Thursday, December 24, 2:00–2:30 PM ET";
    const quote = "On Thu, Dec 24, 2026 at 1:00 PM MilitaryVoices.io <hello@example.com> wrote:\n> In an hour: you're meeting Sample Host\n> Where: online, in Sample Host's Studio.\n> Need to change it? Pick another time or cancel:\n> https://www.militaryvoices.io/" + HANDLE + "/book/b/" + TOKEN;
    const mail = (over: Partial<InboundEmailRow> = {}) => ({ id: 1, resendId: "", toAddr: "hello@example.com", fromEmail: GUEST, fromName: "", subject, bodyText: `When does the episode air? Is there a link to share?\n\n${quote}`, broadcastId: null, receivedAt: now, ...over }) as InboundEmailRow;
    const answer = (ack: string) => ({ category: "question", summary: "", from: "team", subject, reply: "", ack, needsPerson: false, respond: true, topic: "platform" });

    // Alex is told whose show it is and where to listen, and hears nothing of Radio being off.
    const good = `The host picks the day Sample Reply Show puts it out. Once it's out, you can listen and share it here: https://www.militaryvoices.io/${HANDLE}/show`;
    says = answer(good);
    const d = await draftReply(mail(), { verified: false });
    assert.match(told, /replying to our email about a time they booked to be a GUEST/);
    assert.match(told, /The show: "Sample Reply Show"\. Its page: https:\/\/[^\s]+\/sample-reply-show\/show/);
    assert.match(told, /didn't ask about MilitaryVoices Radio, so don't mention it/);
    assert.doesNotMatch(told, /taking a break|off the air/);
    assert.equal(d.ack, good);
    assert.equal(d.needsPerson, true, "it stays in Needs a reply: the message is meant for the host");

    // Tonight's answer can't go out again, even if it's drafted again.
    says = answer("MilitaryVoices Radio is on a break, so there's no air date or link.");
    assert.equal((await draftReply(mail(), { verified: false })).ack, "");

    // The last name first in the address: the name they booked with settles it.
    assert.equal(await firstNameFor(mail()), "Jordan");
    assert.equal(await firstNameFor(mail({ fromEmail: "rivers.taylor@example.com" })), "");
    assert.match(composeAck(mail(), d.ack, await firstNameFor(mail())).text, /^Hi Jordan,\n/);

    // Page down: we can't point them to it, so an answer about the episode becomes the usual line.
    await db.update(s.bioPages).set({ published: false }).where(eq(s.bioPages.email, HOST));
    says = answer("Your episode airs Friday.");
    assert.equal((await draftReply(mail(), { verified: false })).ack, "");
    assert.match(told, /can't tell which show/);

    // The host's own reply isn't a guest's; and a real Radio question still hears that Radio is on a break.
    says = answer("Done.");
    await draftReply(mail({ fromEmail: HOST }), { verified: false });
    assert.doesNotMatch(told, /to be a GUEST/);
    says = answer("MilitaryVoices Radio is taking a break.");
    const r = await draftReply(mail({ subject: "Radio", bodyText: "When can I book a MilitaryVoices Radio session?" }), { verified: false });
    assert.match(told, /MilitaryVoices Radio is taking a break/);
    assert.equal(r.ack, "MilitaryVoices Radio is taking a break.");
  } finally {
    globalThis.fetch = real;
    await wipe();
    await storage.setSetting("dx:off", before ?? "");
  }
});
