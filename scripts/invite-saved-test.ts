// Invite templates and drafts, through the site's own routes, on a throwaway local database. No email leaves this computer.
//   INVITE_TEST_DB=postgres://…/nl_test npx tsx scripts/invite-saved-test.ts
import express from "express";
const DB = process.env.INVITE_TEST_DB ?? "";
if (!/@?(localhost|127\.0\.0\.1)[:/]/.test(DB)) throw new Error("INVITE_TEST_DB must be on this machine.");
for (const k of Object.keys(process.env)) if (/KEY|SECRET|TOKEN|URL|PASSWORD/i.test(k)) delete process.env[k];
process.env.POSTGRES_URL = process.env.POSTGRES_PRISMA_URL = process.env.DATABASE_URL = DB;
process.env.SESSION_SECRET = "test-secret-for-this-run-only"; process.env.RESEND_API_KEY = "test";
const real = globalThis.fetch;
type Sent = { to: string[]; subject: string; html: string; text: string };
const sent: Sent[] = [];
let mail: "ok" | "fail" | "throw" | "slow" = "ok";
globalThis.fetch = (async (u: any, i?: any) => {
  const url = new URL(String(u?.url ?? u));
  if (url.hostname === "127.0.0.1") return real(u, i);
  if (url.pathname.endsWith("/emails")) {
    if (mail === "slow") await new Promise((r) => setTimeout(r, 400));
    if (mail === "throw") throw new Error("network down");
    if (mail === "fail") return Response.json({ message: "no" }, { status: 500 });
    sent.push(JSON.parse(i.body)); return Response.json({ id: `m${sent.length}` });
  }
  throw new Error(`no outside calls in this test: ${url.hostname}`);
}) as typeof fetch;

let pass = 0, fail = 0;
const ok = (name: string, cond: unknown, seen?: unknown) => { if (cond) pass++; else { fail++; console.log("FAIL", name, seen === undefined ? "" : JSON.stringify(seen)?.slice(0, 500)); } };
const { db, storage, schemaIsReady } = await import("../server/storage.js");
const { sql } = await import("drizzle-orm");
const s = await import("../shared/schema.js");
const [{ d }] = (await db.execute(sql`SELECT current_database() AS d`)) as unknown as { d: string }[];
if (d !== "nl_test") throw new Error(`Wrong database: ${d}`);
await schemaIsReady();
const { requireHostSession, shortHostSession, setAdminCookie } = await import("../server/session.js");
const { registerGuestInvites } = await import("../server/guestInvites.js");
const { registerGuestBrief } = await import("../server/guestBrief.js");
const app = express(); app.use(express.json());
registerGuestInvites(app, requireHostSession); registerGuestBrief(app, requireHostSession, (_q, r) => { r.status(401).end(); });
const server = app.listen(0, "127.0.0.1"); await new Promise((r) => server.once("listening", r));
const base = `http://127.0.0.1:${(server.address() as any).port}`;
const host = "host@example.com", other = "other@example.com", at = new Date().toISOString();
const call = async (method: string, path: string, body?: object, who = host) => {
  const r = await fetch(base + path, { method, headers: { "Content-Type": "application/json", ...(who ? { cookie: String(shortHostSession(who)) } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const t = await r.text(); let j: any = null; try { j = JSON.parse(t); } catch { j = t; } return { status: r.status, j };
};
const T = "/api/host/guest-invite-templates", D = "/api/host/guest-invite-drafts", I = "/api/host/guest-invites";
const n = async (table: string) => Number(((await db.execute(sql.raw(`select count(*)::int n from ${table}`))) as any)[0].n);

const rls = (await db.execute(sql`SELECT relrowsecurity AS on FROM pg_class WHERE relname IN ('guest_invite_templates','guest_invite_drafts')`)) as unknown as { on: boolean }[];
ok("both tables are made, with row level security on", rls.length === 2 && rls.every((r) => r.on), rls);
await storage.upsertProfile(host, { hostName: "Sam Host", podcastName: "The Test Show" } as any);
const [a, b] = await db.insert(s.hostedShows).values([{ email: host, slug: "test-show", title: "The Test Show", createdAt: at }, { email: host, slug: "second-show", title: "Second Show", createdAt: at }] as any).returning();
const [theirs] = await db.insert(s.hostedShows).values({ email: other, slug: "their-show", title: "Their Show", createdAt: at } as any).returning();
// The table as it is on the live site before this version, with one guest who has answered
await db.execute(sql`CREATE TABLE guest_invites (id SERIAL PRIMARY KEY, token TEXT NOT NULL UNIQUE, owner_email TEXT NOT NULL, guest_email TEXT NOT NULL, guest_name TEXT NOT NULL DEFAULT '', when_text TEXT NOT NULL DEFAULT '', when_iso TEXT NOT NULL DEFAULT '', zoom_link TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'invited', answers TEXT NOT NULL DEFAULT '', photo_key TEXT NOT NULL DEFAULT '', used_rec INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, invited_at TEXT NOT NULL DEFAULT '', answered_at TEXT NOT NULL DEFAULT '')`);
await db.execute(sql`insert into guest_invites (token, owner_email, guest_email, status, created_at, answered_at) values ('old1', ${host}, 'old@guest.example', 'answered', ${at}, ${at})`);
const old = (await call("GET", I)).j[0];
ok("answers from before this version count as read", !!old.answersSeenAt && old.notSent === false, old);
await db.execute(sql`delete from guest_invites`);

// ---- templates ----
const form = { showId: b.id, where: "zoom", note: "Thanks for coming on.", questions: ["What did you do?", " ", "What's next?"], includeBooking: true };
const guest = { guestName: "Pat Guest", guestEmail: "pat@guest.example", linkedin: "linkedin.com/in/pat", briefId: 7, whenIso: "2027-01-05T18:00:00.000Z", whenText: "Tuesday", zoomLink: "https://zoom.example/j/123", linkLater: true, bookingId: 3 };
const t1 = await call("POST", T, { name: "  Weekly   guest ", ...form, ...guest });
ok("a template is saved", t1.status === 201 && t1.j.name === "Weekly guest" && t1.j.showId === b.id && t1.j.where === "zoom" && t1.j.note === form.note && t1.j.includeBooking === true && t1.j.questions.join("|") === "What did you do?|What's next?", t1);
const raw = JSON.stringify((await db.execute(sql`select * from guest_invite_templates`)));
ok("with nothing of the guest, the date or the link, even when they're sent", !/pat|guest\.example|linkedin|zoom\.example|2027|Tuesday/i.test(raw + JSON.stringify(t1.j)), raw);
const dup = await call("POST", T, { name: "weekly GUEST", note: "x" });
ok("a second with that name is refused, naming the first", dup.status === 409 && dup.j.id === t1.j.id, dup);
const over = await call("PUT", `${T}/${t1.j.id}`, { ...form, note: "New note", includeBooking: false, where: "nonsense" });
ok("saving over it changes it and keeps its name", over.status === 200 && over.j.name === "Weekly guest" && over.j.note === "New note" && over.j.includeBooking === false && over.j.where === "" && (await n("guest_invite_templates")) === 1, over);
const t2 = await call("POST", T, { name: "Another", where: "booth", showId: theirs.id, questions: Array.from({ length: 14 }, (_, i) => `Q${i}`) });
ok("at most 10 questions, never someone else's show, and no booth", t2.j.questions.length === 10 && t2.j.showId === null && t2.j.where === "", t2);
ok("renaming to a name in use is refused", (await call("PATCH", `${T}/${t2.j.id}`, { name: "Weekly guest" })).j.id === t1.j.id);
const ren = await call("PATCH", `${T}/${t2.j.id}`, { name: "Quick chat", note: "sneaky" });
ok("renaming changes only the name", ren.j.name === "Quick chat" && ren.j.note === "" && ren.j.questions.length === 10, ren);
ok("a name is needed", (await call("POST", T, { note: "x" })).status === 400 && (await call("PATCH", `${T}/${t2.j.id}`, { name: " " })).status === 400);
ok("the list is by name", (await call("GET", T)).j.map((x: any) => x.name).join() === "Quick chat,Weekly guest");
ok("another account sees none of them and can't change them", (await call("GET", T, undefined, other)).j.length === 0 && (await call("PUT", `${T}/${t1.j.id}`, form, other)).status === 404 && (await call("PATCH", `${T}/${t1.j.id}`, { name: "Mine" }, other)).status === 404 && (await call("DELETE", `${T}/${t1.j.id}`, undefined, other)).status === 200 && (await n("guest_invite_templates")) === 2);
ok("two accounts can use the same name", (await call("POST", T, { name: "Weekly guest" }, other)).status === 201);
ok("signed out is refused", (await call("GET", T, undefined, "")).status === 401 && (await call("POST", D, guest, "")).status === 401);
ok("deleting one", (await call("DELETE", `${T}/${t2.j.id}`)).j.ok && (await call("GET", T)).j.length === 1);
ok("an odd id is just not found", (await call("PUT", `${T}/abc`, form)).status === 404 && (await call("PUT", `${T}/99999999999`, form)).status === 404);

// ---- drafts ----
const all = { ...guest, ...form };
const half = await call("POST", D, { guestEmail: "pat@gue" });
ok("half a form is saved as it is", half.status === 201 && half.j.guestEmail === "pat@gue" && half.j.whenIso === "" && half.j.showId === null && half.j.sending === false, half);
ok("an empty form isn't", (await call("POST", D, { showId: b.id, includeBooking: true, questions: [""] })).status === 400);
const up = await call("PUT", `${D}/${half.j.id}`, all);
const same = (x: any) => x.guestName === guest.guestName && x.guestEmail === guest.guestEmail && x.linkedin === guest.linkedin && x.whenIso === guest.whenIso && x.zoomLink === guest.zoomLink && x.linkLater === true && x.bookingId === 3 && x.briefId === 7 && x.showId === b.id && x.where === "zoom" && x.note === form.note && x.includeBooking === true && x.questions.length === 2;
ok("saving again updates the same draft, with everything on the form", up.status === 200 && up.j.id === half.j.id && same(up.j) && (await n("guest_invite_drafts")) === 1, up);
ok("the list and opening one give all of it back", same((await call("GET", D)).j[0]) && same((await call("GET", `${D}/${half.j.id}`)).j));
ok("its private link isn't shown", !("token" in up.j) && !/token/.test(JSON.stringify((await call("GET", D)).j)));
ok("a draft emails nobody and is no invitation", sent.length === 0 && (await n("guest_invites")) === 0 && (await call("GET", I)).j.length === 0);
const [{ token }] = (await db.execute(sql`select token from guest_invite_drafts`)) as unknown as { token: string }[];
ok("the guest's page doesn't know it", (await call("GET", `/api/public/guest-invite/${token}`, undefined, "")).status === 404);
ok("another account can't open, change, delete or send it", (await call("GET", `${D}/${half.j.id}`, undefined, other)).status === 404 && (await call("PUT", `${D}/${half.j.id}`, all, other)).status === 404 && (await call("DELETE", `${D}/${half.j.id}`, undefined, other)).status === 200 && (await call("POST", I, { ...all, linkLater: false, draftId: half.j.id }, other)).j.code === "draft-gone" && sent.length === 0 && (await n("guest_invite_drafts")) === 1);

// ---- a draft and its brief ----
const brief = async () => ((await db.execute(sql`insert into guest_briefs (owner_email, guest_name, created_at, updated_at) values (${host}, 'Pat Guest', '2026-01-01T00:00:00.000Z', ${at}) returning id`)) as any)[0].id as number;
const has = async (id: number) => ((await db.execute(sql`select 1 from guest_briefs where id=${id}`)) as any).length === 1;
const b1 = await brief(), b2 = await brief();
const d1 = await call("POST", D, { ...all, briefId: b1 }), d2 = await call("POST", D, { ...all, briefId: b1 });
await call("POST", "/api/host/guest-brief", { guestName: "Lee Someone", linkedin: "linkedin.com/in/lee" });
ok("clearing out old look-ups keeps a draft's", (await has(b1)) && !(await has(b2)), [await has(b1), await has(b2)]);
await call("DELETE", `${D}/${d1.j.id}`);
ok("a brief stays while another draft has it", await has(b1));
await call("DELETE", `${D}/${d2.j.id}`);
ok("and goes with the last one", !(await has(b1)));
const b3 = await brief(), d3 = await call("POST", D, { ...all, briefId: b3 });
await call("DELETE", `/api/host/guest-brief/${b3}`);
ok("\"Not them?\" takes it off a draft", (await call("GET", `${D}/${d3.j.id}`)).j.briefId === null);
await call("DELETE", `${D}/${d3.j.id}`);

// ---- sending one ----
const b4 = await brief();
const id = half.j.id, send = { guestName: guest.guestName, guestEmail: guest.guestEmail, linkedin: guest.linkedin, whenText: "Tuesday, January 5", whenIso: guest.whenIso, zoomLink: guest.zoomLink, note: form.note, questions: form.questions, showId: b.id, briefId: b4, draftId: id };
await call("PUT", `${D}/${id}`, { ...all, briefId: b4 });
const kept = async () => (await call("GET", `${D}/${id}`)).j;
ok("the usual checks still apply, and the draft stays", (await call("POST", I, { ...send, guestEmail: "pat@gue" })).status === 400 && (await call("POST", I, { ...send, zoomLink: "" })).status === 400 && (await kept()).sending === false && (await n("guest_invites")) === 0);
for (const how of ["fail", "throw"] as const) {
  mail = how;
  const r = await call("POST", I, send);
  const k = await kept();
  ok(`an email that doesn't go (${how}) loses nothing and leaves no invitation`, r.status === 502 && !r.j.invite && k.guestName === "Pat Guest" && k.sending === false && k.briefId === b4 && (await has(b4)) && (await n("guest_invites")) === 0 && sent.length === 0, [r, k]);
}
mail = "slow";
const taps = [call("POST", I, send), call("POST", I, send), call("POST", I, send)];
await new Promise((r) => setTimeout(r, 200));
const during = [await call("PUT", `${D}/${id}`, all), await call("DELETE", `${D}/${id}`)];
const got = await Promise.all(taps);
ok("three taps send one email", got.filter((r) => r.status === 201).length === 1 && got.filter((r) => r.status === 409 && r.j.code === "draft-sending").length === 2 && sent.length === 1 && (await n("guest_invites")) === 1, got);
ok("it can't be changed or deleted meanwhile", during.every((r) => r.status === 409 && r.j.code === "draft-sending"), during);
mail = "ok";
const inv = got.find((r) => r.status === 201)!.j;
ok("the draft is gone, and its brief went with the invitation", (await call("GET", `${D}/${id}`)).status === 404 && (await has(b4)) && inv.briefId === b4 && (await call("GET", D)).j.length === 0, inv);
ok("the guest's link is the draft's own", inv.link?.endsWith(`/guest-invite/${token}`) && sent[0].html.includes(token) && sent[0].to[0] === guest.guestEmail, inv.link);
const again = await call("POST", I, send);
ok("sending it again sends nothing", again.status === 409 && again.j.code === "draft-gone" && sent.length === 1, again);

// Cut off after the invitation was made, before we heard about the email
const cut = await call("POST", D, all);
await db.execute(sql`update guest_invite_drafts set sending_at=${new Date(Date.now() - 11 * 60_000).toISOString()}, invite_id=${inv.id} where id=${cut.j.id}`);
const unsure = await call("POST", I, { ...send, draftId: cut.j.id });
ok("one that may have gone isn't sent twice", unsure.status === 409 && unsure.j.code === "draft-unsure" && sent.length === 1, unsure);
ok("it can still be deleted", (await call("DELETE", `${D}/${cut.j.id}`)).status === 200 && (await n("guest_invite_drafts")) === 0);
const early = await call("POST", D, all);
await db.execute(sql`update guest_invite_drafts set sending_at=${new Date(Date.now() - 11 * 60_000).toISOString()} where id=${early.j.id}`);
ok("one cut off before that can be sent", (await call("POST", I, { ...send, draftId: early.j.id })).status === 201 && sent.length === 2);

// An ordinary invite, as before
const plain = await call("POST", I, { ...send, draftId: undefined });
ok("an invite with no draft still sends", plain.status === 201 && sent.length === 3, plain);
mail = "fail";
const lost = await call("POST", I, { ...send, draftId: undefined });
ok("and when its email fails, the invitation says so", lost.status === 502 && lost.j.invite?.notSent === true && (await call("GET", `${I}/${lost.j.invite.id}`)).j.notSent === true && plain.j.notSent === false, lost);
const was = lost.j.invite;
await call("POST", `${I}/${was.id}/resend`, {});
ok("still so after another try fails", (await call("GET", `${I}/${was.id}`)).j.notSent === true);
await call("POST", `${I}/${plain.j.id}/resend`, {});
const same2 = (await call("GET", `${I}/${plain.j.id}`)).j;
ok("one that went keeps its date when sending it again fails", same2.notSent === false && same2.invitedAt === plain.j.invitedAt, same2);
await call("POST", `${I}/${plain.j.id}/resend`, { guestEmail: "new@guest.example" });
ok("but a new address that failed has nothing yet", (await call("GET", `${I}/${plain.j.id}`)).j.notSent === true);
mail = "ok";
const re = await call("POST", `${I}/${was.id}/resend`, {});
ok("and sending it again clears it", re.status === 200 && re.j.notSent === false && (await call("GET", `${I}/${was.id}`)).j.notSent === false && sent.length === 4, re);
mail = "ok";

// ---- "See their answers" ----
const fd = new FormData(); fd.set("name", "Pat Guest"); fd.set("consent", "yes"); fd.set("q0", "Lots.");
await db.execute(sql`update guest_invites set photo_key='show-assets/x.jpg' where id=${inv.id}`);
const ans = await fetch(`${base}/api/public/guest-invite/${token}`, { method: "POST", body: fd });
await new Promise((r) => setTimeout(r, 300));
const told = sent.find((m) => /answered your interview questions/.test(m.subject));
ok("the answers email opens that guest's answers", ans.status === 200 && told?.to[0] === host && told.html.includes(`/host/dashboard/guests?answers=${inv.id}"`) && told.text.includes(`/host/dashboard/guests?answers=${inv.id}`) && !told.html.includes("/host/dashboard/podcast"), told?.text);

const one = async (who = host) => call("GET", `${I}/${inv.id}`, undefined, who);
const n1 = await one();
ok("new answers show as new, and one invitation opens on its own", n1.status === 200 && n1.j.status === "answered" && n1.j.answersSeenAt === "" && n1.j.answers.custom[0].a === "Lots.", n1);
ok("another account can't open it or mark it", (await one(other)).status === 404 && (await call("POST", `${I}/${inv.id}/answers-seen`, {}, other)).j.ok && (await one()).j.answersSeenAt === "");
let adminCookie = ""; setAdminCookie({ append: (_: string, v: string) => { adminCookie = v.split(";")[0]; } } as any, "staff@example.com");
await fetch(`${base}${I}/${inv.id}/answers-seen`, { method: "POST", headers: { cookie: `${shortHostSession(host)}; ${adminCookie}` } });
ok("we don't mark them read when we look at the account", !!adminCookie && (await one()).j.answersSeenAt === "");
await call("POST", `${I}/${inv.id}/answers-seen`, {});
ok("the host opening them does", !!(await one()).j.answersSeenAt);
const fd2 = new FormData(); fd2.set("name", "Pat Guest"); fd2.set("consent", "yes"); fd2.set("q0", "More.");
await fetch(`${base}/api/public/guest-invite/${token}`, { method: "POST", body: fd2 });
ok("answering again makes them new", (await one()).j.answersSeenAt === "");
ok("the other addresses still answer", (await call("GET", `${I}/bookings`)).status !== 404 && (await call("GET", `${I}/sender`)).status === 200);

// ---- limits ----
await db.execute(sql`insert into guest_invite_drafts (owner_email, token, form, created_at, updated_at) select ${host}, 't' || g, '{}', ${at}, ${at} from generate_series(1, 50) g`);
const full = await call("POST", D, all);
ok("50 drafts at most, and they don't count as invitations sent", full.status === 400 && /50 drafts/.test(full.j.message) && (await call("POST", I, { ...send, draftId: undefined })).status === 201, full);
await db.execute(sql`insert into guest_invites (token, owner_email, guest_email, created_at) select 'x' || g, ${host}, 'a@b.example', ${at} from generate_series(1, 20) g`);
const [{ id: any1 }] = (await db.execute(sql`select id from guest_invite_drafts limit 1`)) as unknown as { id: number }[];
ok("the 20-a-day limit still holds for a draft, which stays", (await call("POST", I, { ...send, draftId: any1 })).status === 429 && (await call("GET", `${D}/${any1}`)).j.sending === false);

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
