// The booking page's own title and picture, On and Off, and the join link in every email (Andrew, 24 Dec 2026).
// Run: MV_METER_DB=postgres://…/mv_meter_test npx tsx --test --test-force-exit script/booking-look.test.ts
// Only against a throwaway local database named mv_meter_test (every database URL is pointed at it, and the name is checked first).
import { test } from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import type { BookingRow } from "../shared/schema.js";
const DB = process.env.MV_METER_DB || "";
for (const k of ["POSTGRES_URL", "POSTGRES_PRISMA_URL", "DATABASE_URL", "POSTGRES_URL_NON_POOLING"]) process.env[k] = DB || "postgres://nobody@127.0.0.1:1/none";
process.env.DOTENV_CONFIG_PATH = "/dev/null"; process.env.SESSION_SECRET ||= "only-for-this-test-0123456789";
const STORE = "https://pictures.test";
process.env.SUPABASE_URL = STORE; process.env.SUPABASE_SECRET_KEY = "only-for-this-test"; delete process.env.RESEND_API_KEY; delete process.env.VERCEL;
const who = (n: string) => [n, "example.com"].join("@");

const { bookingMail, inviteIcs } = await import("../server/booking.js");
const { BOOKING_TITLE, cleanBookingTitle } = await import("../shared/booking.js");

test("a title is one line; empty or the default words follow the default", () => {
  for (const v of ["", "   ", "\n", BOOKING_TITLE, `  ${BOOKING_TITLE} `, undefined, null, 7]) assert.equal(cleanBookingTitle(v), "", String(v));
  assert.equal(cleanBookingTitle("  Come on\n the   show "), "Come on the show");
});

test("every email says Virtual, and none loses the join link", () => {
  const b = { id: 1, token: "AbCdEfGh12345678abcdEF", start: "2027-01-06T15:00:00.000Z", end: "2027-01-06T15:30:00.000Z", guestName: "Guest", guestEmail: who("guest"), note: "", guestTz: "America/Chicago", status: "booked", sequence: 0 } as BookingRow;
  const host = { name: "Sample Host", show: "Sample Show" }, meet = "/sample-show/meet", ask = "https://www.militaryvoices.io/guest-invite/x";
  for (const to of ["guest", "host"] as const) for (const kind of ["booked", "moved", "day", "hour"] as const) for (const q of ["", ask]) {
    const m = bookingMail(kind, to, b, host, "sample-show", "America/New_York", q);
    const at = `${kind} to the ${to}${q ? ", questions to do" : ""}`;
    assert.match(m.text, /^Where: Virtual(?: \(https:\S+\))?\. It opens in your browser\. Nothing to install\.$/m, at);
    assert.ok(m.text.includes(meet) && m.html.includes(meet), `${at}: the join link`);
    assert.doesNotMatch(m.text + m.html, /Studio\. It opens|online, in/i, at);
    assert.equal(m.text.includes("Need to change it?"), to === "guest", `${at}: only the guest's copy says it (server/guestReply.ts)`);
  }
  for (const q of ["", ask]) { const ics = inviteIcs(b, host, "sample-show", "PUBLISH", q).replace(/\r\n /g, ""); assert.match(ics, /LOCATION:https:\/\/\S+\/sample-show\/meet/); assert.match(ics, /DESCRIPTION:Meet in Sample Host's Studio: https:\/\/\S+\/sample-show\/meet/); }
});

test("title, picture, On and Off, the page and its link preview", { skip: !DB && "set MV_METER_DB to a throwaway mv_meter_test database" }, async () => {
  const { db, storage, schemaIsReady } = await import("../server/storage.js"), { eq, sql } = await import("drizzle-orm"), s = await import("../shared/schema.js");
  const name = (await db.execute(sql`select current_database() as d`)) as unknown as { rows?: { d: string }[] } & { d: string }[];
  assert.equal((name.rows ?? name)[0].d, "mv_meter_test", "refusing to run anywhere but the throwaway database");
  await schemaIsReady();
  const stored = new Map<string, Buffer>(), sent: string[] = [], real = globalThis.fetch;
  let storeDown = false;
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    const u = String(url instanceof Request ? url.url : url), method = init?.method ?? "GET";
    if (u.startsWith("http://127.0.0.1:")) return real(url, init);
    if (!u.startsWith(STORE)) { sent.push(u); return new Response("{}", { status: 404 }); }
    if (u.includes("/object/public/")) { const f = stored.get(u.split("/object/public/")[1]); return f ? new Response(new Uint8Array(f)) : new Response("", { status: 404 }); }
    if (method === "POST" && /\/object\/signup-photos\//.test(u)) {
      if (storeDown) return Response.json({ message: "down" }, { status: 500 });
      const body = init!.body as unknown; stored.set(u.split("/object/")[1], Buffer.from(body as Uint8Array)); return Response.json({ Key: "x", Id: "x" });
    }
    return u.endsWith("/bucket") ? Response.json([{ name: "signup-photos" }]) : Response.json({});
  }) as typeof fetch;
  const app = (await import("../server/app.js")).default, session = await import("../server/session.js");
  const server = app.listen(0), base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  const ME = who("booking-look"), OTHER = who("booking-look-two"), FACE = "https://pictures.test/me.jpg";
  const jar = (e: string) => { const c = session.shortHostSession(e, 600_000); return c.includes("=") ? c.split(";")[0] : `mv_host_session=${c}`; };
  const call = async (method: string, path: string, body?: unknown, as = ME, ua = "test") => {
    const form = body instanceof FormData, r = await real(base + path, { method, headers: { "user-agent": ua, cookie: jar(as), ...(body && !form ? { "content-type": "application/json" } : {}) }, ...(body ? { body: form ? body : JSON.stringify(body) } : {}) });
    const text = await r.text(); let j: any = {}; try { j = JSON.parse(text); } catch { /* a page or a picture */ }
    return { status: r.status, body: j, text, type: r.headers.get("content-type") ?? "" };
  };
  const wipe = async () => { for (const e of [ME, OTHER]) { await db.delete(s.outboxMail).where(sql`${s.outboxMail.to} in (${e}, ${who("booking-guest")})`); await db.delete(s.bookings).where(eq(s.bookings.hostEmail, e)); await db.delete(s.bookingPages).where(eq(s.bookingPages.email, e)); await db.delete(s.bioPages).where(eq(s.bioPages.email, e)); } };
  const mailBefore = await storage.getSetting("booking:mail");
  const picture = async (w: number, h: number, alpha = false) => { const fd = new FormData(); fd.append("file", new Blob([new Uint8Array(await sharp({ create: { width: w, height: h, channels: 4, background: { r: 20, g: 90, b: 160, alpha: alpha ? 0 : 1 } } }).png().toBuffer())]), "p.png"); return fd; };
  const BOT = "Mozilla/5.0 (compatible; Slackbot-LinkExpanding 1.0)";
  try {
    await wipe();
    const now = new Date().toISOString();
    await db.insert(s.bioPages).values([{ email: ME, handle: "booking-look", displayName: "Sample Host", avatarUrl: FACE, published: true, createdAt: now, updatedAt: now }, { email: OTHER, handle: "booking-look-two", displayName: "Other Host", published: true, createdAt: now, updatedAt: now }]);

    // Untouched: the default words and their profile picture.
    let me = (await call("GET", "/api/host/booking")).body;
    assert.deepEqual([me.title, me.imageUrl, me.host.name, me.host.photo], ["", "", "Sample Host", FACE]);
    await call("PUT", "/api/host/booking", { on: true });
    const seen = async (h = "booking-look") => (await call("GET", `/api/book/${h}`)).body;
    assert.deepEqual([(await seen()).title, (await seen()).photo], [BOOKING_TITLE, FACE]);
    assert.doesNotMatch((await call("GET", "/booking-look/book", undefined, ME, BOT)).text, /og\/book/, "an untouched page keeps today's preview");
    assert.equal((await call("GET", "/og/book/booking-look.jpg")).status, 404);

    // A title: 60 letters is fine, 61 isn't and changes nothing.
    const long = "Talk with me about life after the service and your next step".padEnd(60, "!");
    assert.equal(long.length, 60);
    assert.equal((await call("PUT", "/api/host/booking", { title: long })).body.title, long);
    const over = await call("PUT", "/api/host/booking", { title: long + "x", length: 60 });
    assert.equal(over.status, 400); assert.match(over.body.message, /60 letters/);
    assert.deepEqual([(await seen()).title, (await seen()).length], [long, 30], "a refused save saves none of it");

    // Pictures of any shape come out square; see-through ones get white behind them.
    let mine = "";
    for (const [w, h, a] of [[2400, 300, false], [300, 2400, false], [130, 130, false], [900, 700, true]] as const) {
      const up = await call("POST", "/api/host/booking/image", await picture(w, h, a)); assert.equal(up.status, 200, `${w}x${h} ${up.text}`);
      mine = up.body.url;
      const img = stored.get(mine.split("/object/public/")[1])!, meta = await sharp(img).metadata();
      assert.deepEqual([meta.width, meta.height, meta.format], [800, 800, "jpeg"], `${w}x${h}`);
      if (a) assert.ok((await sharp(img).stats()).channels.every((c) => c.mean > 250), "white, not black");
    }
    assert.equal((await seen()).photo, FACE, "uploading alone changes nothing for guests");
    const junk = new FormData(); junk.append("file", new Blob(["not a picture"]), "x.jpg");
    assert.match((await call("POST", "/api/host/booking/image", junk)).body.message, /couldn't read/);
    storeDown = true; assert.equal((await call("POST", "/api/host/booking/image", await picture(500, 500))).status, 502); storeDown = false;

    // Saved, it's on this page only. Anything we didn't store for this page is refused.
    assert.equal((await call("PUT", "/api/host/booking", { imageUrl: mine })).body.imageUrl, mine);
    assert.equal((await seen()).photo, mine);
    const [bio] = await db.select().from(s.bioPages).where(eq(s.bioPages.email, ME)); assert.deepEqual([bio.avatarUrl, bio.displayName], [FACE, "Sample Host"], "the profile is as it was");
    for (const bad of ["https://example.com/a.jpg", "javascript:alert(1)", mine.replace(STORE, "https://example.com"), mine + "?x"]) assert.equal((await call("PUT", "/api/host/booking", { imageUrl: bad })).status, 400, bad);
    await call("PUT", "/api/host/booking", { on: true }, OTHER);
    assert.equal((await call("PUT", "/api/host/booking", { imageUrl: mine }, OTHER)).status, 400, "another host's picture");
    assert.deepEqual([(await seen("booking-look-two")).title, (await seen("booking-look-two")).photo], [BOOKING_TITLE, null], "no picture at all: initials");

    // On and Off touch nothing else.
    const off = (await call("PUT", "/api/host/booking", { on: false })).body, on = (await call("PUT", "/api/host/booking", { on: true })).body;
    assert.deepEqual([off.on, off.title, off.imageUrl, on.on, on.title, on.imageUrl, on.length], [false, long, mine, true, long, mine, 30]);

    // The link preview shows both, safely.
    await call("PUT", "/api/host/booking", { title: `Say "hi" <b>& more</b>` });
    const card = await call("GET", "/booking-look/book", undefined, ME, BOT);
    assert.match(card.text, /<title>Say &quot;hi&quot; &lt;b&gt;&amp; more&lt;\/b&gt;<\/title>/); assert.match(card.text, /og:image" content="https:\/\/[^"]+\/og\/book\/booking-look\.jpg\?v=/);
    const art = await call("GET", "/og/book/booking-look.jpg"); assert.deepEqual([art.status, art.type], [200, "image/jpeg"]);

    // A booking: the confirmation has the link, and so do the reminders in the queue.
    await storage.setSetting("booking:mail", "on");
    const first = await call("GET", `/api/book/booking-look?tz=America/New_York&month=${new Date(Date.now() + 10 * 86_400_000).toISOString().slice(0, 7)}`);
    const slot = first.body.days.at(-1).slots[0];
    const booked = await call("POST", "/api/book/booking-look", { start: slot, name: "Guest", email: who("booking-guest"), tz: "America/New_York" });
    assert.equal(booked.status, 201, booked.text); assert.match(booked.body.booking.meetUrl, /\/booking-look\/meet$/);
    const queued = await db.select().from(s.outboxMail).where(sql`${s.outboxMail.kind} like ${"booking:%"} and ${s.outboxMail.to} in (${ME}, ${who("booking-guest")})`);
    assert.ok(queued.length >= 2);
    for (const m of queued) { assert.match(m.text, /Where: Virtual\. /); assert.ok(m.text.includes("/booking-look/meet") && m.html.includes("/booking-look/meet"), m.kind); }

    // Back to the defaults.
    me = (await call("PUT", "/api/host/booking", { title: "  ", imageUrl: "" })).body;
    assert.deepEqual([me.title, me.imageUrl, (await seen()).title, (await seen()).photo], ["", "", BOOKING_TITLE, FACE]);
    assert.ok(!sent.some((u) => /resend/.test(u)), "no email left this test");
  } finally { await wipe(); await storage.setSetting("booking:mail", mailBefore ?? ""); globalThis.fetch = real; server.close(); }
});
