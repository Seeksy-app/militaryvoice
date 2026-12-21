// The newsletter writer, end to end, with a stand-in for Claude (nothing is spent, nothing is sent).
//   npx tsx scripts/newsletter-test.ts                    the rules only, no database
//   NL_TEST_DB=postgres://…/nl_test npx tsx scripts/…     also the routes, on a throwaway local database
import express from "express";
import { across, isMemorial, spread, postItem, suggest, tidyPosts, TEMPLATES, checkedAnalysis, checkedText, composeIssue, repeats, hasSource, isVerbatim, itemsFor, linksIn, planIssue, type Item, type Source } from "../server/newsletterPlan.js";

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

// The whole episode, not its first half (OCS, 21 Dec)
const parts = Array.from({ length: 15 }, (_, i) => `Part ${i + 1} has its own point.`);
ok("15 ideas in, 15 kept", checkedAnalysis({ ...good, ideas: parts }, item()).ideas.join() === parts.join());
const forty = checkedAnalysis({ ...good, ideas: Array.from({ length: 40 }, (_, i) => `n${i}`) }, item()).ideas;
ok("too many are thinned evenly, first and last kept", forty.length === 16 && forty[0] === "n0" && forty[15] === "n39" && forty.filter((x) => Number(x.slice(1)) >= 20).length === 8, forty);
ok("thinning never repeats one", new Set(spread(parts, 14)).size === 14);
const long = Array.from({ length: 9000 }, (_, i) => `w${i}`).join(" "), some = across(long, 30_000);
ok("a long transcript is read from start to end", some.length < 30_050 && some.startsWith("w0 ") && some.endsWith(" w8999") && some.split("[…]").length === 3 && / w4500 /.test(some), some.length);
ok("a short one is left whole", across(talk, 30_000) === talk);

// The host's voice, and nothing made up about them
const checkOne = (x: string, s2: Source[] = [src]) => checkedText(x, s2);
const lastPart = checkOne("The last part is the philosophy of command. Keep a copy of everything.");
ok("the line that was wrong is taken out, the rest stays", lastPart.text === "Keep a copy of everything." && lastPart.checks[0]?.includes("how it ends"), lastPart);
ok("so is every way of saying it", ["It ends with a checklist.", "The episode closes on a story.", "In the final section, they talk money.", "It wraps up with advice."].every((x) => checkOne(x).text === ""));
ok("kept when the source says it", checkOne("The last part is the hearing.", [{ item: item({ notes: `${item().notes} The last part is the hearing.` }), analysis: a }]).text === "The last part is the hearing.");
ok("a feeling, a past or a plan nobody mentioned is taken out", ["I love this one.", "I'm so proud of this episode.", "When I was in Iraq, I kept copies.", "I've been thinking about this all week.", "My wife told me the same.", "I’m really looking forward to the next one.", "We hope you like it."].every((x) => checkOne(x).text === "" && checkOne(x).checks.length === 1), ["I love this one.", "I'm so proud of this episode.", "When I was in Iraq, I kept copies.", "I've been thinking about this all week.", "My wife told me the same.", "I’m really looking forward to the next one.", "We hope you like it."].filter((x) => checkOne(x).text));
const plainI = "I put this one out for anyone filing a claim. On my show you'll hear why a copy matters. Keep one of everything.";
ok("plain first person stays, with nothing to check", checkOne(plainI).text === plainI && checkOne(plainI).checks.length === 0, checkOne(plainI));
const guest = checkOne("I served two tours.", [{ item: item({ transcript: `${talk}\nSpeaker 2: I served two tours.` }), analysis: a }]);
ok("said in the episode, but maybe by a guest: kept, with a note", guest.text === "I served two tours." && guest.checks[0]?.startsWith("Check this is true of you"), guest);
ok("sentences aren't cut at a.m., U.S. or a rank", checkOne("Call at 7 a.m. ET. Ask the U.S. Army. It ends with Sgt. Lee calling back. Keep a copy.").text === "Call at 7 a.m. ET. Ask the U.S. Army. Keep a copy.", checkOne("Call at 7 a.m. ET. Ask the U.S. Army. It ends with Sgt. Lee calling back. Keep a copy.").text);
ok("bold questions and paragraphs survive", checkOne("**What do you keep?**\n\nA copy of everything.").text === "**What do you keep?**\n\nA copy of everything.");

// The second draft's faults (OCS, 21 Dec)
const book: Source = { item: item({ title: "Chapter 4", notes: "Narrated by a guest reader.", transcript: "Speaker 1: Speed is the essence of war. There's only one principle of war, he said. We can win quickly against a larger foe with minimal casualties and limited support. Any decision is generally better than no decision. A good plan violently executed now is better than a perfect plan executed next week. Maneuver warfare is a way of thinking in and about war that should shape our every action. Pitting strength against weakness reduces casualties." }), analysis: { ...a, quotes: ["Any decision is generally better than no decision", "a good plan violently executed now is better than a perfect plan executed next week", "Maneuver warfare is a way of thinking in and about war that should shape our every action"], links: [] } };
const gone = (x: string, why: string, s2 = book) => { const r = checkOne(x, [s2]); return r.text === "" && r.checks.length === 1 && r.checks[0].includes(why); };
const starts = ["It starts with a sergeant major's one principle of war.", "The chapter opens with a story.", "This episode kicks off with Sun Tzu."];
ok("how it starts is taken out", starts.every((x) => gone(x, "how it starts")), starts.filter((x) => !gone(x, "how it starts")));
ok("kept when the source says it", checkOne("It starts with a phone call.", [{ item: item({ notes: `${item().notes} It starts with a phone call.` }), analysis: a }]).text !== "");
const pitch = ["If you want to know how Marines think, this is the source.", "It's a must-listen.", "This one is worth your time.", "You won't want to miss it.", "You’ll love this one.", "It's one of the most important books on war.", "This is the best episode on command."];
ok("praise the source doesn't give is taken out", pitch.every((x) => gone(x, "praises it")), pitch.filter((x) => !gone(x, "praises it")));
const fair = ["Any decision is generally better than none.", "Find the best way through and take it.", "Keep one of everything, and ask what your boss wants.", "What is the source of the delay?", "Start with the paperwork."];
ok("plain advice isn't praise or order", fair.every((x) => checkOne(x, [book]).text === x && !checkOne(x, [book]).checks.length), fair.map((x) => checkOne(x, [book])).filter((r) => r.checks.length));
const strong = checkOne("How do you beat a bigger enemy quickly, without paying for it in casualties?", [book]);
ok("a claim stronger than the source is named, with the source's words", strong.text !== "" && strong.checks.length === 1 && strong.checks[0].includes("“minimal casualties”"), strong);
ok("one as strong as the source isn't", !checkOne("You can win with minimal casualties, and no time to waste.", [book]).checks.length && !checkOne("They did it without casualties.", [{ item: item({ notes: "They did it without any casualties, and with fewer casualties than last time, by moving at night and keeping quiet." }), analysis: a }]).checks.length);
const draft2 = "Any decision is generally better than none. So a good plan carried out hard and now beats a perfect plan next week.\n\nIntent lasts longer than the task.";
const lines = (notes: string, s2: Source) => composeIssue(planIssue(t("podcast-companion"), [s2]).blocks, { hero: "How do Marines fight?", notes });
ok("a quote that repeats a takeaway is left out, the rest stay", (lines(draft2, book).body.match(/^> /gm) ?? []).length === 1 && lines(draft2, book).body.includes("> “Maneuver warfare"), lines(draft2, book).body);
ok("with nothing repeated, all three stay", (lines("Ask for the purpose.", book).body.match(/^> /gm) ?? []).length === 3);
const all3 = lines(`${draft2} Maneuver warfare is a way of thinking that should shape every action.`, book);
ok("all of them repeats: no quotes block, and it says why", !all3.body.includes("Moments worth hearing") && all3.leftOut.some((l) => l.why.includes("already")), all3);
ok("two quotes that say the same count once", repeats("A good plan executed now is better than a perfect plan", ["a good plan violently executed now is better than a perfect plan executed next week"]));
const spread2 = ["Don't wait for certainty before you act.", "The text says doing that surrenders the initiative, and that any decision is generally better than none."];
ok("a takeaway over two sentences still counts", repeats("We must not strive for certainty before we act, for in doing so, we will surrender the initiative and pass up opportunities.", spread2) && !repeats("We cannot rightly expect our subordinates to exercise boldness and initiative in the field when they are accustomed to being over-supervised in garrison.", spread2));
ok("six quotes are kept to choose from", checkedAnalysis({ ...good, quotes: ["Speed is the essence of war", "There's only one principle of war", "Any decision is generally better than no decision", "a good plan violently executed now", "Pitting strength against weakness reduces casualties", "shape our every action pitting strength", "Maneuver warfare is a way of thinking"] }, book.item).quotes.length === 6);
const bare = { ...li({ text: "MilitaryVoices Radio · Monday, Nov 16" }), key: "youtube:1", where: "YouTube" }, tags = { ...li({ text: `Hello ${"#veterans #military #podcast ".repeat(6)}` }), key: "x:tags" };
ok("a title or hashtags alone aren't words", !hasSource(bare) && !hasSource(tags) && hasSource(li()));
ok("so they aren't chosen", itemsFor(t("podcast-companion"), [item(), bare, tags]).length === 1 && itemsFor(t("minimal-digest"), [item(), bare, tags]).length === 1 && !suggest([item(), bare], new Set())?.items.includes("youtube:1"));
ok("unless they pick them", itemsFor(t("podcast-companion"), [item(), bare], { pick: ["hosted:1", "youtube:1"] }).length === 2);

// Posts about a loss, and older ones
const loss = (text: string) => isMemorial(li({ text }));
ok("a post about a loss is known", ["Honoring the U.S. Soldiers who lost their lives.", "Rest in peace, brother.", "RIP Sgt. Lee", "He passed away on Sunday.", "Today we remember the fallen.", "In memory of my friend", "She died in 2009.", "Gold Star families"].every(loss), ["Honoring the U.S. Soldiers who lost their lives.", "Rest in peace, brother.", "RIP Sgt. Lee", "He passed away on Sunday.", "Today we remember the fallen.", "In memory of my friend", "She died in 2009.", "Gold Star families"].filter((x) => !loss(x)));
ok("an ordinary one isn't", !["I studied for the test.", "He embodied the job.", "Rip the bandage off and file.", "I've fallen behind on email.", "Filing a grievance with the VA", "Take your life back after service.", "What do brands see when they look you up?"].some(loss), ["I studied for the test.", "He embodied the job.", "Rip the bandage off and file.", "I've fallen behind on email.", "Filing a grievance with the VA", "Take your life back after service."].filter(loss));
ok("an episode about a loss is still an episode", !isMemorial(item({ title: "The day he died" })));
const sad = { ...li({ text: "Honoring the U.S. Soldiers who lost their lives." }), key: "x:sad" };
ok("a loss is in no layout, picked or not", itemsFor(t("podcast-companion"), [item(), sad]).length === 1 && itemsFor(t("minimal-digest"), [sad]).length === 0 && itemsFor(t("minimal-digest"), [sad, li()], { pick: ["x:sad", "linkedin:1"] }).length === 1 && itemsFor(t("podcast-companion"), [item(), sad], { pick: ["hosted:1", "x:sad"] }).length === 1);
ok("and is never suggested", suggest([sad], new Set()) === null);
const listed = (d: number) => composeIssue(planIssue(t("podcast-companion"), [src, { item: { ...li(), publishedAt: ago(1) }, analysis: null }, { item: { ...li(), publishedAt: ago(d) }, analysis: null }]).blocks, { hero: "Hi.", notes: "" }).body;
ok("lately, when it is", listed(20).includes("## Also from me lately\n"));
ok("a plain heading when one of them is old", listed(98).includes("## Also from me\n") && !listed(98).includes("lately"), listed(98));
const oldEp: Source = { item: item({ publishedAt: ago(700) }), analysis: a };
ok("calling an old one new is flagged", checkOne("Here is my latest.", [oldEp]).checks.length === 1 && checkOne("Here is my latest.").checks.length === 0);

// The email
const plan = planIssue(t("podcast-companion"), [src]);
const mail = composeIssue(plan.blocks, { hero: "What do you do first?", notes: "" });
ok("an empty answer leaves the block out", mail.leftOut.some((l) => l.block === "What's in it for you") && !mail.body.includes("What's in it"));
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
  let reads2: any = good;
  useAsk(async (q) => { asked.push(q); if (writes instanceof Error) throw writes; return { data: q.system.startsWith("You read") ? reads2 : writes, input: 1000, output: 200 }; });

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
  // What was kept under the old reading rules is read again, whole.
  const crypto = await import("node:crypto");
  const [, title, notes, said2] = asked.find((q) => q.system.startsWith("You read"))!.prompt.match(/Title: (.*)\nPublished: .*\n\nNotes:\n([\s\S]*)\n\nWeb addresses in the notes:[\s\S]*\n\nTranscript:\n([\s\S]*)\n<\/source>/)!;
  const sigOf = (v: string) => crypto.createHash("sha256").update([v, "claude-sonnet-5-5", title, notes, said2].join("\u0000")).digest("hex").slice(0, 32);
  const [kept] = await db.select().from(s.newsletterItems);
  ok("a reading kept under the first rules doesn't match any more", kept.sig === sigOf("3") && kept.sig !== sigOf("2"));
  await db.update(s.newsletterItems).set({ sig: sigOf("1") });
  reads2 = { ...good, ideas: parts }; asked.length = 0;
  const again = await call("/api/host/newsletter/draft", host, { ...pick, items: [...pick.items, "facebook:cut-off-id"] });
  ok("an older reading is done again, and the writer gets every part", asked.length === 2 && parts.every((x) => asked[1].prompt.includes(x)), asked[1]?.prompt.slice(0, 900));
  ok("a pick we can't find is said, not dropped quietly", again.j.checks?.some((x: string) => x.includes("couldn't find 1 of the 3")), again.j.checks);
  await db.update(s.newsletterIssues).set({ createdAt: ago(3) }).where(eq(s.newsletterIssues.id, 1));
  asked.length = 3;
  writes = { subject: "Lately", preheader: "", blocks: [{ key: "intro", text: "One thing from me lately." }, { key: "learned", text: "Write everything down." }] };
  const only = await call("/api/host/newsletter/draft", host, { template: "minimal-digest", items: ["linkedin:55"] });
  ok("a digest from posts alone: one ask, nothing to read first", only.status === 200 && asked.length === 4 && asked[3].prompt.includes("A LinkedIn post by the host") && !only.j.leftOut.some((l: any) => l.block === "What I put out"), only.j);
  ok("the writer's told not to sell, overstate or say how it starts", ["Don't praise, rate or sell it", "exactly as strong as the source", "how it starts or ends", "name them once in the whole email"].every((x) => asked[1].system.includes(x)));
  const said3 = asked.length;
  writes = { subject: "A must-listen on claims", preheader: "Keep a copy of everything.", blocks: [{ key: "hero", text: "What do you do first?" }, { key: "notes", text: "" }] };
  await db.update(s.newsletterIssues).set({ createdAt: ago(3) }).where(eq(s.newsletterIssues.id, 2));
  const sold = await call("/api/host/newsletter/draft", host, { template: "podcast-companion", items: pick.items });
  ok("the subject follows the same rules, and falls back to the title", sold.status === 200 && sold.j.campaign.subject === "Filing your claim" && sold.j.campaign.preheader === "Keep a copy of everything." && sold.j.checks.some((x: string) => x.includes("praises it")) && asked.length === said3 + 1, sold.j);
  writes = { subject: "x", preheader: "", blocks: [] };
  const before = (await db.select().from(s.creatorCampaigns)).length;
  ok("nothing worth writing: no draft, and it says so", (await call("/api/host/newsletter/draft", host, pick)).status === 400 && (await db.select().from(s.creatorCampaigns)).length === before);
  writes = new Error("down");
  ok("the AI being down is a plain message", (await call("/api/host/newsletter/draft", host, pick)).status === 502);
  ok("five a day", (await call("/api/host/newsletter/draft", host, pick)).status === 429);
  const cost = (await call("/api/admin/newsletter", host)).j.issues;
  ok("tokens and dollars per draft", cost.length === 7 && cost[6].inputTokens === 2000 && cost[6].outputTokens === 400 && cost[6].dollars === 0.008, cost);
  ok("no email left the building", (await db.select().from(s.creatorCampaignSends)).length === 0 && (await db.select().from(s.creatorCampaigns).where(eq(s.creatorCampaigns.status, "draft"))).length === before);
  void storage;
  server.close();
}
console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
