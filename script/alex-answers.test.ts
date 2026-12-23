// How Alex's how-to answers look (PM for Andrew, 24 Nov 2026: "Yes, fix Alex"): at most 3 numbered steps, about 60
// words, no jargon, no paths typed out, and a "Take me there" button instead.
// Run: npx tsx --test script/alex-answers.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { QUICK_ANSWERS } from "../server/helpArticles.js";
import { shapeAnswer, wordCount, WORD_CAP, KNOWLEDGE, HELP_SLUGS, systemPromptForTest } from "../server/help.js";
import { HELP_GUIDES } from "../client/src/lib/helpGuides.js";

const PROMISE = /\b(an?|real) (person|human)\b|\bshortly\b/i;
const JARGON = /\bfeed address\b|\bRSS\b|\bowner email\b|\bturn the feed away\b/i;
const RAW_PATH = /\/help\/|\/host\/dashboard|https?:\/\//;

test("every canned how-to is short, stepped, plain and path-free", () => {
  assert.ok(QUICK_ANSWERS.length >= 5);
  for (const { q, a } of QUICK_ANSWERS) {
    assert.ok(wordCount(a) <= WORD_CAP, `${q}: ${wordCount(a)} words`);
    const steps = a.split("\n").filter((l) => /^\d+\.\s/.test(l));
    assert.ok(steps.length <= 3 && (steps.length >= 1 || !/^how do i/i.test(q)), `${q}: ${steps.length} steps`);
    assert.doesNotMatch(a, RAW_PATH, q);
    assert.doesNotMatch(a, JARGON, q);
    assert.doesNotMatch(a, PROMISE, q);
    const { text, actions } = shapeAnswer(a);
    assert.doesNotMatch(text, /\[\[/, `${q}: a token left in the words`);
    assert.equal(actions[0]?.label, "Take me there", `${q}: no Take me there`);
  }
});

test("the Spotify/Apple answer is two steps and takes them to Directory", () => {
  const sa = QUICK_ANSWERS.find((x) => /spotify/i.test(x.q) && /apple/i.test(x.q));
  assert.ok(sa, "no Spotify/Apple answer");
  const { text, actions } = shapeAnswer(sa!.a);
  assert.match(text, /^1\. .*\*\*Directory\*\*/m);
  assert.match(text, /^2\. .*\*\*List it\*\*/m);
  assert.deepEqual(actions, [{ label: "Take me there", href: "/host/dashboard/podcast?tab=directories", guide: "directories" }]);
});

test("a dense answer with paths loses them and gets a Read the full guide button", () => {
  const dense =
    "Open /host/dashboard/podcast and pick your show. Your feed address is on the Publishing tab. Full steps at /help/podcast. You can also read https://www.militaryvoices.ai/help/podcast#directories for more.";
  const { text, actions } = shapeAnswer(dense);
  assert.doesNotMatch(text, RAW_PATH, text);
  assert.ok(actions.some((a) => a.label === "Read the full guide" && a.href === "/help/podcast"), JSON.stringify(actions));
  assert.doesNotMatch(text, /Full steps at/);
});

test("tokens become buttons and unknown ones are dropped", () => {
  const { text, actions } = shapeAnswer("1. Open **Library**.\n[[GO:library]]\n[[READ:library]]\n[[GO:nowhere]]");
  assert.equal(text, "1. Open **Library**.");
  assert.deepEqual(actions.map((a) => a.label), ["Take me there", "Read the full guide"]);
  assert.equal(actions[1].href, "/help/library");
  const pub = shapeAnswer("It's on the schedule.\n[[GO:schedule]]");
  assert.deepEqual(pub.actions, [{ label: "Take me there", href: "/schedule" }]);
});

// The help center's articles, from where they are written: the step-by-step ones, and the longer pages with a route of
// their own (not the redirects, and not Radio's while Radio is off).
const app = fs.readFileSync(new URL("../client/src/App.tsx", import.meta.url), "utf8");
const longPages = [...app.matchAll(/<Route path="\/help\/([\w-]+)">\{\(\) => <(\w+)/g)].filter((m) => m[2] !== "Redirect" && m[2] !== "RadioGate").map((m) => m[1]);
const articles = [...HELP_GUIDES.map((g) => g.slug), ...longPages];

test("Read the full guide opens every live help article, step-by-step ones too", () => {
  assert.ok(HELP_GUIDES.length > 30 && longPages.length > 8, `${HELP_GUIDES.length} guides, ${longPages.length} long pages`);
  const p = systemPromptForTest();
  for (const slug of articles) {
    const want = [{ label: "Read the full guide", href: `/help/${slug}` }];
    assert.deepEqual(shapeAnswer(`Here you go.\n[[READ:${slug}]]`).actions, want, slug);
    assert.deepEqual(shapeAnswer(`Here you go. Full steps at /help/${slug}.`).actions, want, `${slug}, typed as a path`);
    assert.ok(p.includes(`  - ${slug}: `), `Alex isn't told about ${slug}`);
  }
  assert.deepEqual([...HELP_SLUGS].sort(), [...articles].sort(), "HELP_PAGES in shared/siteMeta.ts and the articles differ");
});

test("a made-up article gets no button", () => {
  for (const slug of ["not-an-article", "studio-secrets", "find-your-time-slots", "rooms", "constructor"]) {
    const { text, actions } = shapeAnswer(`Here you go.\n[[READ:${slug}]]`);
    assert.deepEqual(actions, [], slug);
    assert.equal(text, "Here you go.");
  }
});

test("the prompt carries the shape rules and the canned answers", () => {
  const p = systemPromptForTest();
  assert.match(p, new RegExp(`About ${WORD_CAP} words`));
  assert.match(p, /at most 3 short numbered steps/);
  assert.match(p, /Never type a path/);
  assert.doesNotMatch(p, /name the page to go to as its path/);
  assert.ok(p.includes(QUICK_ANSWERS[0].a));
  assert.ok(KNOWLEDGE.length > 1000);
});

// ---- What Alex and every agent may answer (Andrew, 21 Dec 2026; server/answerRules.ts) ----
import fs from "node:fs";
import { answerHelp, GET_BACK } from "../server/help.js";
import { OTHERS_PRIVATE_LINE } from "../server/answerRules.js";
import { deskSensitive } from "../server/inboxDesk.js";
import { personEmail, setSessionCookie, setAdminCookie } from "../server/session.js";

const src = (f: string) => fs.readFileSync(new URL(`../server/${f}`, import.meta.url), "utf8");

test("no agent treats 'any money matter' as off limits any more; each carries the same three rules", () => {
  for (const f of ["help.ts", "guide.ts", "inbox.ts"]) {
    assert.doesNotMatch(src(f), /any money matter/, f);
    for (const r of ["PLATFORM_RULE", "moneyRule(", "OTHERS_RULE"]) assert.ok(src(f).includes(r), `${f} lacks ${r}`);
  }
  const p = systemPromptForTest();
  assert.match(p, /Public plan prices, what each plan includes, and credits are platform facts/);
  assert.match(p, /Plan & billing page, with \[\[GO:billing\]\]/);
  assert.ok(p.includes(OTHERS_PRIVATE_LINE));
  assert.match(p, /Don't hand it off and don't suggest the team might share it/);
  assert.match(p, /Don't deflect a platform question/);
  // "Where's my episode on YouTube?" handed off live on 21 Dec: a general answer comes first, signed out or not.
  assert.match(p, /"My" alone doesn't make it an account question: when the knowledge answers it in general/);
  assert.doesNotMatch(p, /a specific person's booking or account/);
  assert.match(p, /Never offer a person, a human or a call/);
});

// The model stands in: what it "says" comes back through answerHelp's own handling, as the chat would get it.
async function asAlex(says: string) {
  const real = globalThis.fetch, key = process.env.ANTHROPIC_API_KEY;
  process.env.ANTHROPIC_API_KEY = "test-key";
  globalThis.fetch = (async () => Response.json({ id: "msg_test", type: "message", role: "assistant", model: "claude-opus-5", stop_reason: "end_turn", stop_sequence: null, content: [{ type: "text", text: says }], usage: { input_tokens: 1, output_tokens: 1 } })) as typeof fetch;
  try { return await answerHelp([{ role: "user", content: "a question" }], { taken: 0, total: 0 }); }
  finally { globalThis.fetch = real; if (key === undefined) delete process.env.ANTHROPIC_API_KEY; else process.env.ANTHROPIC_API_KEY = key; }
}

test("a refund: where it's done, the Plan & billing button, then the approved line and a hand-off", async () => {
  const out = await asAlex("Refunds are on your **Plan & billing** page.\n[[GO:billing]]\n[[PRIVATE]]");
  assert.equal(out.handoff, true);
  assert.match(out.text, /Plan & billing/);
  assert.ok(out.text.endsWith(GET_BACK), out.text);
  assert.deepEqual(out.actions?.map((a) => a.guide), ["billing"]);
  const said = await asAlex("Your invoices are on your **Plan & billing** page. Someone will get back to you as soon as possible.\n[[GO:billing]]\n[[PRIVATE]]");
  assert.equal(said.text.split(GET_BACK).length, 2, "the line once, not twice");
});

test("legal, complaints and press: the approved line alone", async () => {
  const out = await asAlex(`${GET_BACK}\n[[PRIVATE]]`);
  assert.equal(out.text, GET_BACK);
  assert.equal(out.handoff, true);
  assert.equal(out.actions, undefined);
});

test("someone else's numbers: refused plainly, not handed off", async () => {
  const out = await asAlex(OTHERS_PRIVATE_LINE);
  assert.equal(out.handoff, false);
  assert.equal(out.text, OTHERS_PRIVATE_LINE);
  assert.doesNotMatch(out.text, /get back to you|check with the team/i);
});

test("a how-to and a price: answered, no hand-off", async () => {
  const howTo = await asAlex("1. Open **Library**.\n2. Press **Make clips**.\n[[GO:library]]");
  assert.equal(howTo.handoff, false);
  const price = await asAlex("Scale is $19 a month and Pro is $49 a month.\n[[GO:billing]]");
  assert.equal(price.handoff, false);
  assert.match(price.text, /\$19 a month/);
});

test("the Inbox desk: a price question is routine, money details are not", () => {
  assert.equal(deskSensitive("Pro is $49 a month and includes 90 credits.", "How much is Pro? Is it $49?"), null);
  assert.equal(deskSensitive("Here are the steps.", "What does Scale cost per month?"), null);
  for (const theirs of ["I want a refund", "Where's my invoice?", "I was charged twice", "How do I change my payment method?", "When is my payout?", "Can I get a discount?"]) {
    assert.ok(deskSensitive("Here are the steps.", theirs), theirs);
  }
  for (const reply of ["We've issued your refund.", "Your billing date moved.", "Use promo code VET."]) assert.ok(deskSensitive(reply, "hi"), reply);
});

test("their account only to them: an admin viewing as them isn't the person", () => {
  process.env.SESSION_SECRET ||= "test-secret-for-this-run-only";
  const jar: string[] = [];
  const res = { setHeader: (_n: string, v: string) => jar.push(v), append: (_n: string, v: string) => jar.push(v) } as never;
  const cookie = (set: () => void) => { jar.length = 0; set(); return jar[0].split(";")[0]; };
  const host = cookie(() => setSessionCookie(res, "host@example.com"));
  const sameAdmin = cookie(() => setAdminCookie(res, "host@example.com"));
  const otherAdmin = cookie(() => setAdminCookie(res, "team@example.com"));
  const req = (...c: string[]) => ({ headers: { cookie: c.join("; ") } }) as never;
  assert.equal(personEmail(req(host)), "host@example.com");
  assert.equal(personEmail(req(host, sameAdmin)), "host@example.com");
  assert.equal(personEmail(req(host, otherAdmin)), "", "viewing as");
  assert.equal(personEmail(req()), "");
  // Alex's account facts and question filing, the guide's account facts and the chat replies all go by it.
  assert.match(src("helpDesk.ts"), /export const askerEmail = \(req: Request\) => personEmail\(req\);/);
  assert.match(src("guide.ts"), /personEmail\(req\) === email\s*\?\s*runTool\("account_status"/);
  assert.match(src("helpReplies.ts"), /const owner = \(req: Request\) => personEmail\(req\);/);
});
