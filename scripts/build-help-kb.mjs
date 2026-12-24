// Alex's knowledge base, from the help articles exactly as visitors read them.
// Loads each page in headless Chrome (they render in the browser), keeps the
// article text and writes server/helpArticles.ts. Re-run after changing any
// help article, FAQ or the podcaster guide, then commit:
//   node scripts/build-help-kb.mjs [origin]
// To build it from this checkout before a release (so new articles reach Alex in the same push), run the client
// (npx vite --port 5199) and pass http://localhost:5199: the text still names www.militaryvoices.io.
import { execFile } from "node:child_process";
import { createServer } from "node:http";
import { writeFileSync } from "node:fs";
import { promisify } from "node:util";

const ORIGIN = (process.argv[2] || "https://www.militaryvoices.io").replace(/\/+$/, "");
const SHOWN = /localhost|127\.0\.0\.1/.test(ORIGIN) ? "www.militaryvoices.io" : ORIGIN.replace(/^https?:\/\//, "");
const CHROME = process.env.CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const PAGES = [
  ["/help/host-your-podcast", "platform"], ["/help/invite-a-guest", "platform"], ["/help/clips-with-captions", "platform"],
  ["/help/connect-youtube", "platform"], ["/help/post-a-clip", "platform"], ["/help/record-in-your-studio", "platform"], ["/help/change-your-plan", "platform"], ["/help/find-a-guest", "platform"],
  ["/help/list-on-apple-and-spotify", "platform"], ["/help/upload-a-video", "platform"], ["/help/smartlink-hero", "platform"], ["/help/connect-zoom", "platform"], ["/help/spotify-stats", "platform"], ["/help/edit-your-episode", "platform"], ["/help/put-back-deleted", "platform"], ["/help/cohost-in-your-studio", "platform"], ["/help/youtube-stream-key", "platform"], ["/help/music-intro-outro", "platform"], ["/help/go-live-from-your-studio", "platform"], ["/help/go-live-on-facebook", "platform"], ["/help/switch-scenes", "platform"], ["/help/booking-page", "platform"], ["/help/trim-a-clip", "platform"], ["/help/take-your-podcast-down", "platform"], ["/help/show-on-youtube", "platform"], ["/help/email-your-fans", "platform"], ["/help/add-a-show", "platform"], ["/help/change-cover-or-hosts", "platform"], ["/help/fix-a-name", "platform"], ["/help/get-your-studio-ready", "platform"], ["/help/save-guest-questions", "platform"], ["/help/find-your-time-slot", "platform"], ["/help/pick-a-clip-thumbnail", "platform"], ["/help/adjust-a-clip-thumbnail", "platform"],
  ["/help/studio", "platform"], ["/help/booth", "platform"], ["/help/library", "platform"], ["/help/postify", "platform"], ["/help/podcast", "platform"],
  ["/help/youtube", "platform"], ["/help/zoom", "platform"], ["/help/send-a-recording", "platform"], ["/help/smartlink", "platform"], ["/help/guests", "platform"], ["/help/stats", "platform"],
  ["/help/account", "platform"], ["/help/credits", "platform"], ["/features", "platform"], ["/faq?all", "platform"], ["/prepare", "marathon"],
];

const text = (html) => {
  const main = html.match(/<main[\s\S]*?<\/main>/i)?.[0] ?? html;
  return main
    .replace(/<(script|style|svg|nav|header|footer|button)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<\/(p|h[1-6]|li|div|section|tr|summary|details)>/gi, "\n").replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&").replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/[ \t]+/g, " ").replace(/ ([.,;:!?)])/g, "$1").replace(/\( /g, "(")
    .split("\n").map((l) => l.trim()).filter(Boolean).join("\n");
};

// The pages are read through a small local relay that never answers /api/radio, which they take as Radio on. So the
// knowledge keeps its Radio parts while Radio is switched off (RADIO_OFF_NOTE in server/help.ts overrides them until
// it's back), and switching Radio back on needs no re-run. The same for a page about a hidden menu item: it's read as an
// account that has them all, and server/hiddenMenu.ts tells Alex who to keep it from. It only ever reads (GET).
const relay = createServer(async (req, res) => {
  if (req.method !== "GET" || req.url.split("?")[0] === "/api/radio") { res.writeHead(503).end(); return; }
  if (req.url === "/api/host/hidden-menu") { res.writeHead(200, { "content-type": "application/json" }).end('{"hidden":[]}'); return; }
  try {
    // From a local client, the page's own data (/api, GET only) still comes from the live site, as it would for a visitor.
    const from = req.url.startsWith("/api/") && SHOWN !== ORIGIN.replace(/^https?:\/\//, "") ? `https://${SHOWN}` : ORIGIN;
    const r = await fetch(from + req.url, { headers: { accept: req.headers.accept ?? "*/*" } });
    res.writeHead(r.status, { "content-type": r.headers.get("content-type") ?? "application/octet-stream" }).end(Buffer.from(await r.arrayBuffer()));
  } catch { res.writeHead(502).end(); }
});
await new Promise((done) => relay.listen(0, "127.0.0.1", done));
const READ_FROM = `http://127.0.0.1:${relay.address().port}`;

const out = [];
for (const [path, kind] of PAGES) {
  const { stdout: html } = await promisify(execFile)(CHROME, ["--headless=new", "--disable-gpu", "--virtual-time-budget=15000", "--dump-dom", READ_FROM + path], { encoding: "utf8", maxBuffer: 50e6 });
  const t = text(html);
  if (t.length < 400) throw new Error(`${path} came back nearly empty (${t.length} chars)`);
  out.push(`=== ${kind === "marathon" ? "THE PODCAST MARATHON (yearly event)" : "MILITARYVOICES.IO PLATFORM"} · ${SHOWN}${path.replace(/\?.*$/, "")} ===\n${t}`);
  console.log(path, t.length, "chars");
}
relay.close();
// Alex's answers to the questions people ask most, in the shape every how-to answer takes (PM for Andrew, 24 Nov:
// "Yes, fix Alex"): at most 3 short numbered steps, buttons and tabs in **bold** exactly as the screen says them,
// no jargon, about 60 words, and a [[GO:<page>]] token the chat turns into a "Take me there" button
// ([[READ:<help article>]] for "Read the full guide"). Never a path in the words. Test: script/alex-answers.test.ts.
const QUICK = [
  { q: "How do I get my podcast on Spotify and Apple?", a: "Two steps, about 5 minutes:\n1. Open your show, then **Directory**.\n2. Press **List it** next to Apple, then next to Spotify.\nIf anything's missing, like a cover or a description, that screen tells you first.\n[[GO:directories]]" },
  { q: "How do I fix a wrong word in my captions?", a: "If it's a name:\n1. Open the episode in **Podcast**.\n2. Press **Fix a misspelled name**.\nYou can't change any other caption word yourself yet. Tell us the clip and the word, and someone will get back to you as soon as possible.\n[[GO:fix-name]]" },
  { q: "How do I make clips from an episode?", a: "1. Open **Pōstify**.\n2. Drop in your video, or press **Clips** on one in your Library.\n3. Press **Start Pōstify**. Nothing starts or is used before that.\nYour captioned clips are ready in a few minutes. Your first episode is free.\n[[GO:postify]]" },
  { q: "How do I pick the picture (thumbnail or frame) for a clip?", a: "1. Under **Pōstify**, open **Clips**. Press **⋯** on your clip, then **Edit clip**.\n2. Press **Thumbnail**. Press a small picture, drag the slider, or press **Upload your own**.\n3. Press **Save thumbnail**. It saves right away.\nAlready scheduled? That post keeps its old picture: delete it from the **Calendar** and post it again.\n[[GO:postify]]" },
  { q: "A head is cut off in my clip or its thumbnail. How do I move or zoom the picture?", a: "1. Under **Pōstify**, open **Clips**. Press **⋯** on your clip, then **Edit clip**.\n2. Press **Picture**. Drag to move the picture, and **Zoom** to get closer.\n3. Press **Update clip**. The new video takes a few minutes and uses no credits.\nIf your clip switches between cameras, only the thumbnail can change.\n[[GO:postify]]" },
  { q: "How do I find my event and my time slot?", a: "1. In the menu, press **Events**.\n2. Next to **You're in an event**, press **Open**.\n3. Your day and time are under the event's name, in your own time zone.\nNo time yet? Press **See times** there and pick one. Nothing there? Sign in with the email you used to take your time.\n[[GO:events]]" },
  { q: "Where are my Marathon recording and clips?", a: "They're in your **Library**. Open the Marathon recording to see its clips and files.\n[[GO:library]]" },
  { q: "How do I connect Zoom?", a: "1. Open **Integrations**.\n2. Press **Connect Zoom** and sign in to Zoom.\n3. Switch on **Auto-import new**.\nYour cloud recordings then come into your Library by themselves.\n[[GO:zoom]]" },
  { q: "How do I add a new episode?", a: "1. Open your show and press **New episode**.\n2. Pick a recording from your Library, or drop in a file.\n3. Add a title, then publish it now or schedule it.\n[[GO:new-episode]]" },
  { q: "Where did my SmartLink go?", a: "SmartLink is now called **Social Bio Link**. It's the same page at the same address, so every link you've shared still works.\n1. Press **Social Bio Link** in the menu.\n[[GO:smartlink]]" },
  { q: "How do I set up my Social Bio Link?", a: "1. Open **Social Bio Link**.\n2. Pick the name for your link.\n3. Work down the steps. Everything saves as you go.\n[[GO:smartlink]]" },
  { q: "How do I play a video during my show?", a: "1. In your studio, press **Present or invite**.\n2. Pick **Video file**, check **I have the rights to use this**, and choose your video.\nIt plays once, with its sound, for everyone in the studio and in the recording, then goes back to your scene.\n[[GO:studio]]" },
  { q: "How do I hide or change my name on screen?", a: "1. In your studio, open **People**.\n2. On your own row, change **Your name on screen**, or switch **Show my name** off.\nIt changes on stage straight away. To hide your show's logo, the host picks **None** under **Media**, then **Logo**.\n[[GO:studio]]" },
  { q: "What's the difference between scenes and people?", a: "**Scenes** are what viewers see. **People** are who's in the room.\n1. Click a scene on the left to put it on stage.\n2. Each scene card says who's on it.\n3. Under the stage, send a guest backstage to keep them off every scene.\n[[GO:studio]]" },
  { q: "How do I stream to Facebook, Twitch or another site?", a: "1. In your studio, press the **+** beside **Record**.\n2. Pick the site, paste its **Stream key**, and press **Add**.\n3. Its circle lights up. Press **Go live** and your show goes there.\nClick a circle to turn that site off for this show.\n[[GO:studio]]" },
  { q: "How do I add a scrolling banner to my show?", a: "1. In your studio, open **Media**.\n2. Under **Scrolling banner**, write your line.\n3. Press **Start it**. It runs along the bottom, in the recording and the live show, until you press **Stop**.\n[[GO:studio]]" },
  { q: "How do I invite a guest to my show?", a: "1. Open your show, then **Invite a guest**.\n2. Add their name and email, when, and where you'll record.\n3. Press **Send the invitation**.\n[[GO:guest-invite]]" },
];

const body = out.join("\n\n").replace(/`/g, "'").replace(/\$\{/g, "$ {");
writeFileSync("server/helpArticles.ts", `// Generated by scripts/build-help-kb.mjs from the live help articles, FAQ and podcaster guide.\n// Don't edit by hand: change the article, deploy, and re-run the script.\nexport const HELP_ARTICLES = \`\n${body}\n\`;\n\n/** Alex's answers to the most-asked how-tos, in the house shape (see QUICK in scripts/build-help-kb.mjs). */\nexport const QUICK_ANSWERS: { q: string; a: string }[] = ${JSON.stringify(QUICK, null, 2)};\n`);
console.log("wrote server/helpArticles.ts", body.length, "chars");
