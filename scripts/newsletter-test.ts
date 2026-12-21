// The newsletter writer, end to end, with a stand-in for Claude (nothing is spent, nothing is sent).
//   npx tsx scripts/newsletter-test.ts                    the rules only, no database
//   NL_TEST_DB=postgres://…/nl_test npx tsx scripts/…     also the routes, on a throwaway local database
import express from "express";
import { postItem, suggest, tidyPosts, TEMPLATES, checkedAnalysis, checkedText, composeIssue, isVerbatim, itemsFor, linksIn, planIssue, type Item, type Source } from "../server/newsletterPlan.js";

let pass = 0, fail = 0;
const ok = (name: string, cond: unknown, seen?: unknown) => { if (cond) pass++; else { fail++; console.log("FAIL", name, seen === undefined ? "" : JSON.stringify(seen)); } };
const ago = (d: number) => new Date(Date.now() - d * 86_400_000).toISOString();
const talk = "Speaker 1: Welcome back. Today we talk about filing a claim after you leave the service. Speaker one here has done it twice.\nSpeaker 2: The first thing I tell every veteran is to keep a copy of everything you send them. I filed in 2014 and waited 11 months.\nSpeaker 1: And that changed how you help people now, at the county office on Main Street.";
const item = (o: Partial<Item> = {}): Item => ({ key: "hosted:1", kind: "episode", title: "Filing your claim", url: "https://www.militaryvoices.io/test/show/filing-h1", publishedAt: ago(2), notes: "How to file a claim, and the mistakes to avoid. Free checklist: https://example.org/checklist and more help from the county office.", transcript: talk, links: ["https://example.org/checklist"], ...o });
const good = { summary: "A guide to filing a claim after service. It covers what to keep.", ideas: ["Keep a copy of everything you send."], quotes: ["The first thing I tell every veteran is to keep a copy of everything you send them."], links: [{ url: "https://example.org/checklist", title: "Free checklist" }], score: 80 };
const t = (id: string) => TEMPLATES.find((x) => x.id === id)!;

// Checks against the source
ok("a real line is verbatim, whatever the punctuation", isVerbatim("the first thing I tell every veteran — is to keep a copy", talk));
ok("a tidied line is not", !isVerbatim("The first thing I tell all veterans is to keep a copy", talk));
ok("a short scrap is not a quote", !isVerbatim("keep a copy", talk));
const a = checkedAnalysis({ ...good, quotes: [...good.quotes, "Never give up on the claim, no matter what they say to you."], links: [...good.links, { url: "https://made-up.example/book", title: "A book" }], score: 900 }, item());
ok("made-up quotes are dropped", a.quotes.length === 1, a.quotes);
ok("links not in the notes are dropped", a.links.length === 1 && a.links[0].url === "https://example.org/checklist", a.links);
ok("score is held to 100", a.score === 100);
ok("a broken answer gives an empty analysis", checkedAnalysis("nonsense", item()).quotes.length === 0);
ok("a quote across a change of speaker's label still needs the words together", !isVerbatim("waited 11 months Speaker 1 and that changed", talk.replace(/^[^\n:]{1,40}: /gm, "")));
ok("links come out of HTML once each", linksIn('<a href="https://x.org/a?b=1&amp;c=2">x</a> https://x.org/a?b=1&c=2, https://y.org.').join() === "https://x.org/a?b=1&c=2,https://y.org");
const src: Source = { item: item(), analysis: a };
const c = checkedText('He waited 11 months in 2014.\n\nHe said "you should never trust the first letter they send".\n\nIt took 37 calls. See [this](https://evil.example/x) or https://evil.example/y {{Last_Name}}', [src]);
ok("a paragraph with an invented quote is taken out", !c.text.includes("never trust") && c.checks.some((x) => x.includes("quote")), c);
ok("web addresses and merge tags are taken out", !/evil|\{\{/.test(c.text) && c.text.includes("See this or"), c.text);
ok("a number not in the source is flagged, the real ones aren't", c.checks.some((x) => x.includes("37") && !x.includes("2014") && !x.includes("11")), c.checks);
ok("the time of day it came out doesn't vouch for a number", checkedText("It took 37 calls.", [{ item: item({ publishedAt: "2026-12-19T17:37:37.037Z" }), analysis: a }]).checks.length === 1);

// Blocks with nothing behind them
const thin: Source = { item: item({ notes: "", transcript: "", links: [] }), analysis: null };
const p0 = planIssue(t("podcast-companion"), [thin]);
ok("no source: nothing to write, and it says so", !p0.ready && p0.blocks.every((b) => b.block.make === "button") && p0.leftOut.length === 5, p0.leftOut);
const noExtras = planIssue(t("podcast-companion"), [{ item: item(), analysis: { ...a, quotes: [], links: [] } }]);
ok("no quote and no links: only those two are left out", noExtras.ready && noExtras.leftOut.map((l) => l.block).join() === "Moments worth hearing,Mentioned in this episode,Also from me lately", noExtras.leftOut);
const mixed = planIssue(t("minimal-digest"), [thin, src]);
ok("a digest writes only from the ones with a source", mixed.blocks.filter((b) => b.block.make === "write").every((b) => b.from.length === 1 && b.from[0] === src));
ok("no page: no button", planIssue(t("spotlight-qa"), [{ item: item({ url: "" }), analysis: a }]).leftOut.some((l) => l.block === "Hear the whole thing"));

// What an issue is about
const many = [item({ key: "a", publishedAt: ago(40) }), item({ key: "b", publishedAt: ago(3) }), item({ key: "p", kind: "post", publishedAt: ago(1) })];
ok("newest episode, not a newer post", itemsFor(t("podcast-companion"), many)[0].key === "b");
ok("the one they picked", itemsFor(t("podcast-companion"), many, { pick: ["a"] })[0].key === "a");
ok("a pick that isn't theirs is nothing", itemsFor(t("podcast-companion"), many, { pick: ["zzz"] }).length === 0);
ok("a digest keeps to its days", itemsFor(t("minimal-digest"), many).map((i) => i.key).join() === "b,p");

// Posts
const li = (o: object = {}) => postItem("linkedin", "LinkedIn", { id: "1", text: "What do brands see when they look you up?\nOur new page puts it all in one place, with your shows and your numbers. #podcast https://x.org", url: "https://www.linkedin.com/feed/update/urn:li:share:1", at: ago(1), ...o })!;
ok("a post's first line is its title", li().title === "What do brands see when they look you up?" && li().key === "linkedin:1", li().title);
ok("a title isn't cut at a.m.", li({ text: "The new season opens Monday, November 16, at 7 a.m. ET. Around the world, military families are listening in and calling us." }).title.endsWith("7 a.m. ET."), li({ text: "The new season opens Monday, November 16, at 7 a.m. ET. Around the world, military families are listening in and calling us." }).title);
ok("LinkedIn's names and hashtags read as words", postItem("linkedin", "LinkedIn", { id: "2", text: "Thanks @[Sam Lee](urn:li:person:9) for coming {hashtag|\\#|veterans}", url: "", at: ago(1) })!.notes === "Thanks Sam Lee for coming #veterans");
ok("a post with no words or no date is skipped", !li({ text: "#one #two https://x.org" }) && !li({ at: "" }));
const ig = { ...li({ id: "7" }), key: "instagram:7", where: "Instagram", notes: li().notes.slice(0, 95) };
ok("the same post on two networks counts once, fullest wording kept", tidyPosts([ig, li()], []).map((i) => i.key).join() === "linkedin:1");
ok("a video that's only the episode's title is the episode", tidyPosts([li({ text: "Filing your claim!" })], [item()]).length === 0);
const flood = [...Array.from({ length: 30 }, (_, n) => ({ ...li(), key: `x:${n}`, publishedAt: ago(1 + n / 100) })), item({ key: "e", publishedAt: ago(9) })];
const mix = itemsFor(t("minimal-digest"), flood);
ok("many posts don't push an episode out", mix.length === 10 && mix[0].key === "e", mix.map((i) => i.key));
ok("an episode layout adds three posts, and none where the layout has no place for them", itemsFor(t("podcast-companion"), flood).length === 4 && itemsFor(t("spotlight-qa"), flood).length === 1);
ok("their picks are used exactly", itemsFor(t("minimal-digest"), flood, { pick: ["x:3", "e"] }).length === 2);
ok("next issue: the new episode first", suggest(flood, new Set())?.template === "podcast-companion" && suggest(flood, new Set())?.items[0] === "e");
ok("next issue: posts alone make a digest, used ones don't count", suggest(flood, new Set(["e", "x:0"]))?.template === "minimal-digest" && !suggest(flood, new Set(["e", "x:0"]))?.items.includes("x:0"));
ok("nothing new: no suggestion", suggest(flood, new Set(flood.map((i) => i.key))) === null);

// The email
const plan = planIssue(t("podcast-companion"), [src]);
const mail = composeIssue(plan.blocks, { hero: "What do you do first?", notes: "" });
ok("an empty answer leaves the block out", mail.leftOut.some((l) => l.block === "What's in it") && !mail.body.includes("What's in it"));
ok("greeting, quote, link and button in the editor's format", mail.body.startsWith("Hi {{First_Name}},") && mail.body.includes("> “The first thing") && mail.body.includes("- [Free checklist](https://example.org/checklist)") && mail.body.endsWith("[[Listen to the episode]](https://www.militaryvoices.io/test/show/filing-h1)"), mail.body);

const DB = process.env.NL_TEST_DB;
if (DB) {
  if (!/@?(localhost|127\.0\.0\.1)[:/]/.test(DB)) throw new Error("NL_TEST_DB must be on this machine.");
  // POSTGRES_URL wins over DATABASE_URL, so all three point at the throwaway one.
  process.env.POSTGRES_URL = process.env.POSTGRES_PRISMA_URL = process.env.DATABASE_URL = DB;
  delete process.env.ANTHROPIC_API_KEY;
  delete process.env.RESEND_API_KEY;
  // A stand-in for Upload-Post: no real account is read, and anything but reading posts is refused.
  process.env.UPLOAD_POST_API_KEY = "test";
  const real = globalThis.fetch, reads: URL[] = [];
  globalThis.fetch = (async (u: any, init?: any) => {
    const url = new URL(String(u));
    if (url.hostname !== "api.upload-post.com") return real(u, init);
    if (url.pathname !== "/api/uploadposts/media" || (init?.method ?? "GET") !== "GET") throw new Error(`not allowed: ${url.pathname}`);
    reads.push(url);
    if (url.searchParams.get("platform") === "x") return new Response("{}", { status: 500 });
    return Response.json({ success: true, media: [{ id: "55", caption: "Three things I wish I knew before I got out. One: write everything down, and keep it somewhere safe.", media_type: "IMAGE", permalink: "https://www.linkedin.com/feed/update/urn:li:share:55", timestamp: ago(1).replace("Z", "+00:00") }] });
  }) as typeof fetch;
  const { db, storage, schemaIsReady } = await import("../server/storage.js");
  const { sql, eq } = await import("drizzle-orm");
  const s = await import("../shared/schema.js");
  const { registerNewsletter, useAsk } = await import("../server/newsletter.js");
  const { requireHostSession, shortHostSession, setAdminCookie, getAdminEmail } = await import("../server/session.js");
  const [{ d }] = (await db.execute(sql`SELECT current_database() AS d`)) as unknown as { d: string }[];
  if (d !== "nl_test") throw new Error(`Wrong database: ${d}`);
  await schemaIsReady();
  const rls = (await db.execute(sql`SELECT relname, relrowsecurity AS on FROM pg_class WHERE relname IN ('newsletter_items','newsletter_issues')`)) as unknown as { on: boolean }[];
  ok("both tables are made, with row level security on", rls.length === 2 && rls.every((r) => r.on), rls);

  const host = "host@example.com", other = "other@example.com", at = new Date().toISOString();
  const [show] = await db.insert(s.hostedShows).values({ email: host, slug: "test-show", title: "The Test Show", createdAt: at } as any).returning();
  await db.insert(s.bioPages).values({ email: host, handle: "test", published: true, createdAt: at, updatedAt: at } as any);
  const ep = (o: object) => ({ showId: show.id, title: "Filing your claim", description: `<p>${item().notes.replace("https://example.org/checklist", '<a href="https://example.org/checklist">the checklist</a>')}</p>`, notesFormat: "html", audioUrl: "https://example.org/a.mp3", status: "published", publishedAt: ago(2), createdAt: at, ...o });
  const [e1] = await db.insert(s.hostedEpisodes).values(ep({}) as any).returning();
  const [e2] = await db.insert(s.hostedEpisodes).values(ep({ title: "Bare one", description: "", publishedAt: ago(1) }) as any).returning();
  await db.insert(s.hostedEpisodes).values(ep({ title: "Not out yet", status: "draft" }) as any);
  await db.insert(s.showTranscripts).values({ email: host, episodeKey: `hosted:${e1.id}`, title: "x", audioUrl: "x", status: "done", lines: JSON.stringify(talk.split("\n").map((l, i) => [i * 10, i * 10 + 9, l.slice(0, 9), l.slice(11)])), createdAt: at });

  const linked = (li: object) => JSON.stringify([{ platform: "linkedin", username: "", displayName: "Test page", url: "", image: "", ...li }, { platform: "x", username: "test", displayName: "test", url: "", image: "" }]);
  await storage.upsertProfile(host, { uploadPostUsername: "mv-test", socialAccounts: linked({ pageId: "123" }) } as any);
  await storage.upsertProfile(other, { uploadPostUsername: "mv-other", socialAccounts: linked({}) } as any);

  const app = express(); app.use(express.json());
  registerNewsletter(app, requireHostSession, (req, res, next) => (getAdminEmail(req) ? next() : res.status(401).end()));
  const server = app.listen(0); const base = `http://127.0.0.1:${(server.address() as any).port}`;
  let admin = ""; setAdminCookie({ append: (_: string, v: string) => { admin = v.split(";")[0]; } } as any, "admin@example.com");
  const call = async (path: string, who: string, body?: object, asAdmin = true) => { const r = await fetch(base + path, { method: body ? "POST" : "GET", headers: { "Content-Type": "application/json", cookie: [who && shortHostSession(who), asAdmin && admin].filter(Boolean).join("; ") }, body: body && JSON.stringify(body) }); return { status: r.status, j: (await r.json().catch(() => ({}))) as any }; };

  const asked: { system: string; prompt: string }[] = [];
  let writes: any = { subject: "Before you file", preheader: "Keep a copy", blocks: [{ key: "hero", text: "What do you do first?" }, { key: "notes", text: "Keep copies. It took 11 months." }] };
  useAsk(async (q) => { asked.push(q); if (writes instanceof Error) throw writes; return { data: q.system.startsWith("You read") ? good : writes, input: 1000, output: 200 }; });

  ok("off by default, even for an admin", (await call("/api/host/newsletter", host)).j.on === false && (await call("/api/host/newsletter/draft", host, { template: "podcast-companion" })).status === 404 && asked.length === 0);
  ok("signed out is refused", (await call("/api/host/newsletter", "", undefined, false)).status === 401);
  const setOnly = (accounts: unknown) => call("/api/admin/newsletter/mode", host, { mode: "only", accounts });
  ok("\"only\" needs real accounts, and changes nothing without them", (await setOnly([])).status === 400 && (await setOnly(["mv-test", "mv-nobody"])).status === 400 && (await call("/api/admin/newsletter", host)).j.mode === "off");
  ok("only this account", (await setOnly(["mv-test"])).j.mode === "only" && (await call("/api/admin/newsletter", host)).j.only.join() === "mv-test");
  ok("it's on for them, with no admin needed", (await call("/api/host/newsletter", host, undefined, false)).j.on === true);
  ok("and off for everyone else, an admin too", (await call("/api/host/newsletter", other)).j.on === false && (await call("/api/host/newsletter/draft", other, { template: "podcast-companion" })).status === 404 && asked.length === 0);
  ok("only an admin flips the switch", (await call("/api/admin/newsletter/mode", host, { mode: "everyone" }, false)).status === 401 && (await call("/api/admin/newsletter/mode", host, { mode: "admin" })).j.mode === "admin");
  ok("admin mode stays closed to a podcaster alone", (await call("/api/host/newsletter", host, undefined, false)).j.on === false);
  const g = (await call("/api/host/newsletter", host)).j;
  ok("lists their published episodes and whether each can be written from", g.on && g.episodes.length === 2 && g.episodes.find((e: any) => e.key === `hosted:${e1.id}`).ready && !g.episodes.find((e: any) => e.key === `hosted:${e2.id}`).ready, g.episodes);
  ok("lists their posts, and says which account couldn't be read", g.posts.length === 1 && g.posts[0].key === "linkedin:55" && g.accounts.find((a: any) => a.platform === "x").note.includes("couldn't read X"), g);
  ok("LinkedIn is always asked for their own page", reads.filter((u) => u.searchParams.get("platform") === "linkedin").every((u) => u.searchParams.get("page_urn") === "123" && u.searchParams.get("user") === "mv-test"));
  ok("suggests the next issue", g.next?.template === "podcast-companion" && g.next.items.join() === `hosted:${e1.id},linkedin:55`, g.next);
  reads.length = 0;
  const og = (await call("/api/host/newsletter", other)).j;
  ok("a personal LinkedIn isn't read, and says why", og.posts.length === 0 && og.accounts[0].note.includes("company pages") && !reads.some((u) => u.searchParams.get("platform") === "linkedin"), og.accounts);
  const pick = { template: "podcast-companion", items: [`hosted:${e1.id}`, "linkedin:55"] };
  const dry = await call("/api/host/newsletter/draft", host, { ...pick, check: true });
  ok("a check costs nothing", dry.j.items?.[0].ready && dry.j.items[0].links === 1 && asked.length === 0, dry);
  ok("a bare title is refused before any spend", (await call("/api/host/newsletter/draft", host, { ...pick, items: [`hosted:${e2.id}`] })).status === 400 && asked.length === 0);
  ok("someone else can't write from it", (await call("/api/host/newsletter/draft", other, pick)).status === 400 && asked.length === 0);

  const one = await call("/api/host/newsletter/draft", host, pick);
  ok("writes a campaign draft, theirs, unsent", one.status === 200 && one.j.campaign.status === "draft" && one.j.campaign.ownerEmail === host && one.j.campaign.sentAt === "" && one.j.campaign.subject === "Before you file", one);
  ok("the post is listed with its link and network", one.j.campaign?.bodyText.endsWith("## Also from me lately\n\n- [Three things I wish I knew before I got out.](https://www.linkedin.com/feed/update/urn:li:share:55) (LinkedIn)"), one.j.campaign?.bodyText);
  ok("says what it was drawn from", one.j.drawnFrom?.map((d: any) => d.where).join() === "Podcast,LinkedIn", one.j.drawnFrom);
  ok("used pieces are marked and not suggested again", await call("/api/host/newsletter", host).then((r) => r.j.next === null && r.j.posts[0].used && r.j.lastAt));
  ok("with the button to its public page", /\[\[Listen to the episode\]\]\(https:\/\/[^)]+\/test\/show\/filing-your-claim-h\d+\)/.test(one.j.campaign?.bodyText ?? ""), one.j.campaign?.bodyText);
  ok("one read, one write", asked.length === 2, asked.length);
  await call("/api/host/newsletter/draft", host, pick);
  ok("the second time the read is free", asked.length === 3, asked.length);
  writes = { subject: "Lately", preheader: "", blocks: [{ key: "intro", text: "One thing from me lately." }, { key: "learned", text: "Write everything down." }] };
  const only = await call("/api/host/newsletter/draft", host, { template: "minimal-digest", items: ["linkedin:55"] });
  ok("a digest from posts alone: one ask, nothing to read first", only.status === 200 && asked.length === 4 && asked[3].prompt.includes("A LinkedIn post by the host") && !only.j.leftOut.some((l: any) => l.block === "What I put out"), only.j);
  writes = { subject: "x", preheader: "", blocks: [] };
  const before = (await db.select().from(s.creatorCampaigns)).length;
  ok("nothing worth writing: no draft, and it says so", (await call("/api/host/newsletter/draft", host, pick)).status === 400 && (await db.select().from(s.creatorCampaigns)).length === before);
  writes = new Error("down");
  ok("the AI being down is a plain message", (await call("/api/host/newsletter/draft", host, pick)).status === 502);
  ok("five a day", (await call("/api/host/newsletter/draft", host, pick)).status === 429);
  const cost = (await call("/api/admin/newsletter", host)).j.issues;
  ok("tokens and dollars per draft", cost.length === 5 && cost[4].inputTokens === 2000 && cost[4].outputTokens === 400 && cost[4].dollars === 0.008, cost[4]);
  ok("no email left the building", (await db.select().from(s.creatorCampaignSends)).length === 0 && (await db.select().from(s.creatorCampaigns).where(eq(s.creatorCampaigns.status, "draft"))).length === before);
  void storage;
  server.close();
}
console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
