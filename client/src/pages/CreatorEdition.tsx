import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import QRCode from "qrcode";
import { FlipView, FLIP_CSS } from "./CreatorEditionFlip";
import { useRadioSwitch } from "@/lib/radioSwitch";

/**
 * VOICES · The Creator Edition. A 50-page magazine about the platform, at /creator-edition (second pass, 28 Nov 2026).
 *
 * - On a computer the pages are drawn at print size (US Letter, 816 × 1056 CSS px) as spreads and scaled to fit.
 * - On a phone (≤760px) the same pages reflow into one column; the covers and the ads stay whole, scaled to the screen.
 * - ?view=flip turns the same pages into a flip magazine (CreatorEditionFlip.tsx); "Flip view" / "Scroll view" in the top bar.
 * - ?print=1 waits for fonts and pictures and opens print; @page is 8.5in × 11in with no margin, one page per sheet.
 *   public/creator-edition.pdf is made from that print view with headless Chrome.
 * - Type is the site's own: Cabinet Grotesk for headings, General Sans for text (both loaded in index.css).
 *
 * Every number on these pages was checked against the code on 27–28 Nov 2026 (Pricing.tsx, shared/tokens.ts,
 * server/discovery.ts, CreatorProfileSections.tsx, shared/guides.ts, server/myStudio.ts, shared/militaryFares.ts,
 * shared/militaryHotels.ts) and the public /api/magazine (the Podcast Marathon lineup and award). Change a price or a
 * limit there and this page has to change with it. The people in the photographs are invented (made on fal for this
 * issue), except Riccoh (his letter on page 3, Andrew's request 29 Nov), the Marathon hosts and the award winner, who are real and appear at Andrew's request (28 Nov). The
 * product screens show sample shows, people and figures. The five full-page ads are Andrew's own artwork.
 */

const START_URL = "https://www.militaryvoices.io/host/dashboard?start";
const AWARD_URL = "https://www.militaryvoices.io/s/36";
const PRICING_URL = "https://www.militaryvoices.io/pricing";
const IMG = (n: string) => `/edition/${n}`;

// The back cover's sound wave: one gold line across the page, quiet at the edges and loud in the middle.
const WAVE_D = (() => {
  const pts: string[] = [];
  for (let x = 0; x <= 816; x += 3) {
    const t = x / 816;
    const env = Math.pow(Math.sin(Math.PI * t), 1.6) * (0.55 + 0.45 * Math.sin(t * 19 + 1.3));
    const y = 100 + 88 * env * Math.sin(x * 0.115) * Math.cos(x * 0.031);
    pts.push(`${x},${y.toFixed(1)}`);
  }
  return `M${pts.join(" L")}`;
})();

// The Marathon hosts, each person once, in lineup order (from /api/magazine, 28 Nov). Files are edition/faces/NN.jpg.
const FACES = [
  "Riccoh Player", "John McConnell", "Zachary Green", "Joe Yurick", "Enrique Acosta Gonzalez", "Dave Morrow",
  "Annette Whittenberger", "Frank Zaccari", "Trisha Stetzel", "Travis C. Partington", "Dr. Joshua M. Brown", "Ian Sanders",
  "Justin Henderson", "Rob Couture", "Amy Forsythe", "American Warriors", "Shawn Welsh", "Bryan Roof",
  "Laura Torres", "Brittinie Wick", "David Willis", "Rachel Oswalt", "Olivia Nunn", "Mr. Whiskey",
  "Daniel Tobias Flint", "Mario P. Fields", "Edward Andrade", "Greg Bernard", "Theresa Carpenter", "Alison Bell",
];

// The six guides any account can pick (shared/guides.ts).
const GUIDE_FACES: [string, string][] = [["lori", "Lori"], ["marcus", "Marcus"], ["rosa", "Rosa"], ["dan", "Dan"], ["mei", "Mei"], ["jay", "Jay"]];

// The nine sections on every Discovery profile (CreatorProfileSections.tsx).
// The same nine, as a creator reads them about their own profile (pages 28–29); names as Discovery's menu shows them.
// Travel (Andrew, 30 Nov: "put the look and feel of the flights on here"). A real search run by PM on 23 Dec 2026, 3:04 pm
// Eastern, from our own test account: Washington, DC area → San Francisco, Mar 15–21, 2027, active duty, 20 results. These are
// the lowest-priced result from each of three airlines, with the tags and whole-dollar prices the Travel page shows for them
// (perkTags in lib/travelPerks.ts). "Have us call" is marked Coming: calls are off.
const CALL_TAG = "Call for military price";
const TRAVEL_ROWS: { iata: string; airline: string; price: number; legs: [string, string][]; tags: string[] }[] = [
  { iata: "DL", airline: "Delta", price: 567, legs: [["7:08 pm – 12:06 am+1", "DCA → SFO · 1 stop, MSP · 7h 58m"], ["10:40 pm – 8:52 am+1", "SFO → DCA · 1 stop, DTW · 7h 12m"]], tags: [CALL_TAG, "2 free bags (3 in premium)"] },
  { iata: "AS", airline: "Alaska", price: 577, legs: [["6:59 pm – 10:26 pm", "DCA → SFO · Nonstop · 6h 27m"], ["5:57 pm – 5:40 am+1", "SFO → IAD · 1 stop, SEA · 8h 43m"]], tags: [CALL_TAG, "2–5 free bags"] },
  { iata: "UA", airline: "United", price: 587, legs: [["5:39 pm – 8:45 pm", "IAD → SFO · Nonstop · 6h 6m"], ["10:50 pm – 6:55 am+1", "SFO → IAD · Nonstop · 5h 5m"]], tags: ["5% off online", "3 free bags"] },
];
const TRAVEL_LOGOS = ["DL", "UA", "AA", "AS", "HA", "B6", "WN", "F9", "G4", "MX", "XP"];

// p46–47 edits (Andrew, 30 Nov, via PM). The convention stage photo is Andrew's own; caption and alt stay generic.
const LIVE_STAGE_PHOTO = "live-convention.jpg";
const LIVE_HEADLINE = <>Advanced meeting software.<br />More for your attendees <span className="nw">and <em>sponsors.</em></span></>;

// p47 · Military Voices LIVE as six cards (Andrew, 29 Nov: "No more weekly meetings… We increase the ability to get sponsorships. That's the big thing.").
// Cards 1–2 are marked Coming: the client portal is in build and Alex doesn't send yet. Cards 3–6 are ready today.
const LIVE_CARDS: [string, string, boolean][] = [
  ["Your event dashboard", "Agenda, speakers and sponsors in one place. No weekly calls.", true],
  ["SI agents run the details", "Emails, follow-ups and 15‑minute alerts, approved by our team.", true],
  ["We run the show remotely", "The show and the recording, from our remote studio.", false],
  ["A producer on site", "With your two volunteers for the whole event.", false],
  ["We bring the AV crew", "Cameras and audio, with every sponsor placement planned.", false],
  ["More to sell your sponsors", "Reads, logos on screen, presented-by segments, clips and posts.", false],
];

const OWN_SECTIONS: [string, string][] = [
  ["Decision signals", "The numbers a brand decides on"],
  ["Audience quality", "How much of your following is real"],
  ["Growth & trajectory", "Where your account is heading"],
  ["Recent posts", "What you've put out lately"],
  ["Content patterns", "When and how you post"],
  ["Demographics", "Your audience's gender and age"],
  ["Geography & language", "Where your audience lives"],
  ["Brand collaborations", "The brands you've worked with"],
  ["Lookalikes", "Creators with an audience like yours"],
];

const SECTIONS: [string, string][] = [
  ["Decision signals", "The numbers a brand decides on"],
  ["Audience quality", "Who is really watching"],
  ["Growth", "Where the account is heading"],
  ["Recent posts", "What they've put out lately"],
  ["Content patterns", "How they post"],
  ["Demographics", "Gender and age"],
  ["Geography and language", "Where the audience is"],
  ["Brand collaborations", "Who has paid them"],
  ["Lookalikes", "Creators with a like audience"],
];

const CSS = String.raw`
@page { size: 8.5in 11in; margin: 0; }
.ce { --paper:#F6F4EF; --paper2:#ECE8DF; --ink:#0B1020; --muted:#5B6072; --rule:#DAD4C6; --navy:#000741; --navy2:#0B1B4F; --gold:#F0A71F; --gold-ink:#B87A00;
  --head:'Cabinet Grotesk','General Sans',system-ui,sans-serif; --sans:'General Sans','Inter',system-ui,sans-serif;
  background:#D9D6CF; color:var(--ink); font-family:var(--sans); min-height:100vh; -webkit-font-smoothing:antialiased; }
.ce *, .ce *::before, .ce *::after { box-sizing:border-box; margin:0; padding:0; }
.ce img { display:block; max-width:none; }
.ce h1, .ce h2, .ce h3, .ce h4, .ce .bal { text-wrap:balance; }
.ce p, .ce li { text-wrap:pretty; }

/* Top bar (screen only) */
.ce-bar { position:sticky; top:0; z-index:50; display:flex; align-items:center; justify-content:space-between; gap:16px; height:56px; padding:0 20px; background:rgba(246,244,239,.92); backdrop-filter:blur(10px); border-bottom:1px solid var(--rule); }
.ce-bar .t { display:flex; align-items:center; gap:10px; min-width:0; font:600 14px/1 var(--sans); white-space:nowrap; overflow:hidden; }
.ce-bar .t img { height:16px; width:auto; }
.ce-bar .t b { font-weight:600; }
.ce-bar .t span { color:var(--muted); font-weight:500; overflow:hidden; text-overflow:ellipsis; }
.ce-bar .a { display:flex; gap:8px; flex:none; }
.ce-btn { display:inline-flex; align-items:center; height:36px; padding:0 16px; border-radius:999px; font:600 13.5px/1 var(--sans); text-decoration:none; border:1px solid var(--ink); color:var(--ink); background:transparent; white-space:nowrap; }
.ce-btn.gold { background:var(--gold); border-color:var(--gold); color:#000741; }
button.ce-btn { cursor:pointer; font-family:var(--sans); }

/* The table the magazine lies on */
.ce-stack { display:flex; flex-direction:column; align-items:center; gap:44px; padding:40px 0 80px; }
.ce-frame { position:relative; width:calc(var(--w) * var(--s, 1) * 1px); height:calc(1056px * var(--s, 1)); }
.ce-sheet { display:flex; width:calc(var(--w) * 1px); transform:scale(var(--s, 1)); transform-origin:top left; box-shadow:0 30px 60px -20px rgba(20,16,8,.35), 0 8px 18px -6px rgba(20,16,8,.18); }

/* A page */
.pg { position:relative; width:816px; height:1056px; flex:none; overflow:hidden; background:var(--paper); }
.spread .pg:first-child::after { content:""; position:absolute; inset:0 0 0 auto; width:70px; background:linear-gradient(90deg, transparent, rgba(0,0,0,.10)); pointer-events:none; z-index:20; }
.spread .pg:last-child::before { content:""; position:absolute; inset:0 auto 0 0; width:50px; background:linear-gradient(270deg, transparent, rgba(0,0,0,.07)); pointer-events:none; z-index:20; }
.pad { display:flex; flex-direction:column; padding:64px 64px 96px; }
.dark { background:var(--navy); color:#fff; }
.dark2 { background:radial-gradient(120% 80% at 80% 100%, #12286a 0%, #000741 55%, #00031f 100%); color:#fff; }
.night { background:radial-gradient(90% 70% at 30% 100%, #2a0a18 0%, #06060f 60%, #03030a 100%); color:#fff; }
.site-navy { background:#04102b; color:#fff; }
.D { color:#fff; }

/* Type */
.kicker { display:flex; align-items:center; gap:12px; font:600 12px/1 var(--sans); letter-spacing:.22em; text-transform:uppercase; color:var(--gold-ink); }
.kicker::before { content:""; width:28px; height:2px; background:var(--gold); }
.dark .kicker, .dark2 .kicker, .site-navy .kicker, .night .kicker, .D .kicker { color:var(--gold); }
.hd { margin-top:22px; font:800 80px/.96 var(--head); letter-spacing:-.025em; }
.hd em { font-style:normal; color:var(--gold-ink); }
.dark .hd em, .dark2 .hd em, .site-navy .hd em, .night .hd em, .D .hd em { color:var(--gold); }
.hd.xl { font-size:104px; letter-spacing:-.03em; } .hd.l { font-size:90px; } .hd.m { font-size:68px; } .hd.s { font-size:56px; }
.deck { margin-top:20px; max-width:620px; font:400 19.5px/1.5 var(--sans); color:#33374a; }
.dark .deck, .dark2 .deck, .site-navy .deck, .night .deck, .D .deck { color:rgba(255,255,255,.8); }
.cap { font:400 11.5px/1.45 var(--sans); color:var(--muted); }
.dark .cap, .dark2 .cap, .site-navy .cap, .night .cap, .D .cap { color:rgba(255,255,255,.6); }
.folio { position:absolute; left:56px; right:56px; bottom:34px; z-index:6; display:flex; justify-content:space-between; font:500 10.5px/1 var(--sans); letter-spacing:.18em; text-transform:uppercase; color:var(--muted); }
.folio b { font-weight:600; color:var(--ink); }
.dark .folio, .dark2 .folio, .site-navy .folio, .night .folio, .folio.light { color:rgba(255,255,255,.7); }
.dark .folio b, .dark2 .folio b, .site-navy .folio b, .night .folio b, .folio.light b { color:#fff; }
.url { display:inline-flex; gap:1px; align-self:flex-start; margin-top:24px; padding:9px 16px; border-radius:999px; background:var(--ink); color:#fff; font:600 15px/1 var(--sans); }
.url span { color:var(--gold); }
.dark .url, .dark2 .url, .night .url { background:#fff; color:var(--ink); } .dark .url span, .dark2 .url span, .night .url span { color:var(--gold-ink); }
.urlrow { display:flex; align-items:center; gap:14px; flex-wrap:wrap; margin-top:24px; } .urlrow .url { margin-top:0; }
.tag { font:600 11px/1 var(--sans); letter-spacing:.16em; text-transform:uppercase; color:var(--gold-ink); }
.dark .tag, .dark2 .tag, .night .tag { color:var(--gold); }

/* Lists */
.feat > div { padding:16px 0; border-top:1px solid var(--rule); }
.feat > div:last-child { border-bottom:1px solid var(--rule); }
.feat h4 { font:700 19px/1.2 var(--head); }
.feat p { margin-top:5px; font:400 15px/1.45 var(--sans); color:var(--muted); }
.dark .feat > div, .dark2 .feat > div { border-color:rgba(255,255,255,.16); }
.dark .feat p, .dark2 .feat p { color:rgba(255,255,255,.72); }
.ruled { display:grid; gap:24px 28px; }
.ruled > div { border-top:2px solid var(--gold); padding-top:12px; }
.ruled h4 { font:700 19px/1.2 var(--head); }
.ruled p { margin-top:6px; font:400 14.5px/1.45 var(--sans); color:var(--muted); }
.dark .ruled p, .dark2 .ruled p, .site-navy .ruled p, .night .ruled p { color:rgba(255,255,255,.72); }
.c2 { grid-template-columns:1fr 1fr; } .c3 { grid-template-columns:repeat(3, 1fr); }
.steps { display:grid; grid-template-columns:1fr 1fr; gap:0 40px; counter-reset:s; }
.steps > div { position:relative; padding:20px 0 22px 50px; border-top:1px solid var(--rule); counter-increment:s; }
.steps > div::before { content:counter(s); position:absolute; left:0; top:16px; font:800 36px/1 var(--head); color:var(--gold); }
.steps h4 { font:700 19px/1.2 var(--head); }
.steps p { margin-top:5px; font:400 15px/1.45 var(--sans); color:var(--muted); }
.dark .steps > div, .dark2 .steps > div { border-color:rgba(255,255,255,.16); }
.dark .steps p, .dark2 .steps p { color:rgba(255,255,255,.72); }

/* Pictures */
.photo { position:absolute; inset:0; width:100%; height:100%; object-fit:cover; }
.full .grad { position:absolute; inset:0; background:linear-gradient(180deg, rgba(0,0,0,0) 60%, rgba(4,6,22,.74) 100%); }
.full .pcap { position:absolute; left:56px; right:180px; bottom:74px; z-index:4; color:#fff; font:400 12px/1.5 var(--sans); opacity:.9; }
.full .pcap span { opacity:.65; }
.browser { position:relative; border-radius:12px; overflow:hidden; background:#fff; box-shadow:0 34px 60px -22px rgba(0,0,0,.55), 0 0 0 1px rgba(0,0,0,.12); }
.browser .bar { display:flex; align-items:center; gap:6px; height:26px; padding:0 12px; background:#eceef2; }
.browser .bar i { width:9px; height:9px; border-radius:50%; background:#c9ccd3; }
.browser .bar span { margin-left:14px; padding:4px 10px; border-radius:6px; background:#fff; font:500 10.5px/1 var(--sans); color:#6b7080; }
.browser img { width:100%; height:auto; }
.shot { border-radius:16px; box-shadow:0 30px 50px -22px rgba(10,12,30,.45), 0 0 0 1px rgba(0,0,0,.06); width:100%; height:auto; }
.bleed-r { margin-right:-110px; }

/* An ad fills its page */
.adpg { background:#000741; }
.adpg img { position:absolute; inset:0; width:100%; height:100%; object-fit:cover; }
/* "Coming soon" marks for features in an ad that aren't live yet (Andrew, 28 Nov). Sized to the page, so they hold on a phone. */
.adpg { container-type:size; }
.adpg .soon { position:absolute; z-index:2; padding:.55cqw 1.1cqw; border-radius:999px; background:var(--gold); color:#000741; font:700 1.15cqw/1 var(--sans); letter-spacing:.14em; text-transform:uppercase; white-space:nowrap; }
.adpg .soonnote { position:absolute; z-index:2; left:5.9%; right:5.9%; bottom:1.5%; font:400 1.2cqw/1.4 var(--sans); color:rgba(255,255,255,.62); }

/* ---- Cover ---- */
.cover { background:#070a1c; color:#fff; }
.cover .bg, .cover .cut { position:absolute; left:0; top:-170px; width:100%; height:calc(100% + 170px); object-fit:cover; object-position:50% 0; }
.cover .cut { z-index:3; }
.cover .shade { position:absolute; inset:0; z-index:2; background:linear-gradient(180deg, rgba(4,6,22,.55) 0%, rgba(4,6,22,0) 30%, rgba(4,6,22,0) 52%, rgba(4,6,22,.78) 78%, rgba(4,6,22,.95) 100%); }
.cover .shade2 { position:absolute; inset:0; z-index:4; background:linear-gradient(180deg, rgba(4,6,22,0) 62%, rgba(4,6,22,.7) 84%, rgba(4,6,22,.92) 100%); }
.cover .top { position:absolute; top:34px; left:48px; right:48px; z-index:5; display:flex; justify-content:space-between; align-items:center; font:500 11.5px/1 var(--sans); letter-spacing:.2em; text-transform:uppercase; }
.brand { display:flex; align-items:center; gap:10px; font:600 15px/1 var(--sans); letter-spacing:.04em; text-transform:none; }
.brand img { height:18px; width:auto; } .brand b { font-weight:600; } .brand span { color:var(--gold); }
.cover .top .ed { color:var(--gold); letter-spacing:.32em; }
.cover .mast { position:absolute; top:58px; left:0; right:0; z-index:2; text-align:center; color:#fff; }
/* The masthead stacks like the logo (Andrew, 30 Nov: "yes to the masthead"): MILITARY small in gold over a big VOICES, the issue name under it. */
.cover .mast .m1 { display:block; font:800 34px/1 var(--head); letter-spacing:.62em; margin-right:-.62em; text-transform:uppercase; color:var(--gold); }
.cover .mast .m2 { display:block; margin-top:0; font:800 232px/.86 var(--head); letter-spacing:-.035em; }
.cover .issue { position:absolute; top:318px; left:48px; z-index:5; font:800 34px/1 var(--head); letter-spacing:-.01em; color:var(--gold); }
.cover .lines { position:absolute; left:48px; top:400px; width:214px; z-index:5; display:grid; gap:18px; }
.cover .lines div { border-top:1px solid rgba(255,255,255,.35); padding-top:10px; }
.cover .lines small { display:block; margin-bottom:7px; font:600 10.5px/1 var(--sans); letter-spacing:.2em; text-transform:uppercase; color:var(--gold); }
.cover .lines span { display:block; font:700 19px/1.15 var(--head); text-wrap:balance; }
.cover .main { position:absolute; left:48px; right:48px; bottom:84px; z-index:5; }
.cover .main h1 { font:800 88px/.9 var(--head); letter-spacing:-.03em; white-space:nowrap; }
.cover .main h1 em { font-style:normal; color:var(--gold); }
.cover .main p { margin-top:16px; max-width:610px; font:400 18px/1.4 var(--sans); color:rgba(255,255,255,.86); }
.cover .foot { position:absolute; left:48px; right:48px; bottom:34px; z-index:5; display:flex; justify-content:space-between; padding-top:14px; border-top:1px solid rgba(255,255,255,.22); font:500 11.5px/1 var(--sans); letter-spacing:.2em; text-transform:uppercase; color:rgba(255,255,255,.7); }
.cover .foot b { color:#fff; font-weight:600; }

/* ---- Contents, masthead and letter ---- */
.toc-h { margin-top:18px; font:800 60px/1 var(--head); letter-spacing:-.025em; }
.toc { margin-top:24px; display:grid; grid-template-columns:1fr 1fr; gap:0 32px; }
.toc a { display:grid; grid-template-columns:38px 1fr; align-items:baseline; padding:5px 0; border-top:1px solid var(--rule); color:inherit; text-decoration:none; }
.toc a b { font:800 19px/1 var(--head); color:var(--gold-ink); font-variant-numeric:tabular-nums; }
.toc a span { font:700 16px/1.2 var(--head); }
.toc a small { display:block; margin-top:2px; font:400 12.5px/1.3 var(--sans); color:var(--muted); }
.mh { margin-top:auto; padding:18px 20px; border-radius:16px; background:var(--paper2); display:grid; grid-template-columns:1fr 1fr; gap:12px 24px; }
.mh h4 { font:600 10.5px/1 var(--sans); letter-spacing:.18em; text-transform:uppercase; color:var(--gold-ink); }
.mh p { margin-top:5px; font:400 11.5px/1.45 var(--sans); color:#454a5c; }
.mh .copy { grid-column:1 / -1; padding-top:10px; border-top:1px solid var(--rule); font-size:11px; color:var(--muted); }
.toc-photo { margin:-64px -64px 34px; height:400px; position:relative; overflow:hidden; flex:none; }
.toc-photo img { width:100%; height:100%; object-fit:cover; object-position:50% 55%; }
.letter .body { margin-top:28px; }
.rl-top { display:flex; align-items:flex-end; gap:36px; }
.rl-hd { flex:1; min-width:0; padding-bottom:6px; }
.rl-por { flex:none; width:236px; height:295px; border-radius:16px; overflow:hidden; background:var(--navy); }
.rl-por img { width:100%; height:100%; object-fit:cover; object-position:50% 28%; }
.letter .sign small { margin-top:8px; }
.rl-sign, .rl-sign small { text-wrap:balance; } .nw { white-space:nowrap; }
.inset { position:relative; margin-top:36px; height:330px; flex:none; border-radius:16px; overflow:hidden; }
.inset img { width:100%; height:100%; object-fit:cover; object-position:50% 55%; }
.inset figcaption { position:absolute; left:16px; bottom:12px; font:500 11px/1 var(--sans); letter-spacing:.14em; text-transform:uppercase; color:rgba(255,255,255,.78); }
.letter .body p { font:400 19px/1.6 var(--sans); color:#2c3040; }
.letter .body p + p { margin-top:14px; }
.sign { margin-top:auto; font:800 24px/1.2 var(--head); color:var(--navy); }
.sign small { display:block; margin-top:6px; font:500 12px/1 var(--sans); letter-spacing:.18em; text-transform:uppercase; color:var(--muted); }

/* ---- Dashboard: one picture across the spread ---- */
.dshot { position:absolute; top:318px; width:1320px; z-index:2; }
/* Ends at the foot of the page (1056 - 318 - the 26px bar): Chrome leaves out a picture that crosses a page when it prints. */
.dshot img { height:712px; object-fit:cover; object-position:top; }
.dash-l .dshot { left:166px; } .dash-r .dshot { left:-650px; }
.dfade { position:absolute; left:0; right:0; bottom:0; height:230px; z-index:3; background:linear-gradient(180deg, rgba(0,7,65,0), #000741 78%); }
.dash-r .deck { margin-top:0; }
.dash-r .cap { margin-top:12px; }

/* ---- Social Bio Link ---- */
.sl-body { margin-top:30px; display:grid; grid-template-columns:320px 1fr; gap:36px; }
.phones { position:relative; height:480px; }
.dev { position:absolute; width:196px; aspect-ratio:390/844; padding:7px; border-radius:34px; background:#0b0d16; box-shadow:0 30px 50px -20px rgba(10,12,30,.55), 0 0 0 1px rgba(0,0,0,.4); }
.dev img { width:100%; height:100%; object-fit:cover; object-position:top; border-radius:28px; }
.dev .island { position:absolute; top:14px; left:50%; width:64px; height:18px; margin-left:-32px; border-radius:12px; background:#000; z-index:2; }
.dev.d1 { left:0; top:0; z-index:2; } .dev.d2 { left:116px; top:52px; z-index:1; transform:rotate(4deg); }

/* ---- Website ---- */
.site-right { padding:64px 0 96px 56px; display:flex; flex-direction:column; }
.site-right .browser { margin-right:-90px; }
.site-right .big { margin-top:auto; padding-right:64px; font:700 32px/1.2 var(--head); color:#fff; }
.site-right .big em { font-style:normal; color:var(--gold); }
.white { background:#fff; }
.white.site-right .big { color:var(--navy); } .white.site-right .big em { color:var(--gold-ink); }
.bigline { margin-top:34px; font:700 40px/1.15 var(--head); color:var(--navy); text-wrap:balance; } .bigline em { font-style:normal; color:var(--gold-ink); }

/* Features (Andrew, 29 Nov: Wired-style SI articles) */
.ft-hero .grad { background:linear-gradient(180deg, rgba(4,6,22,.25) 0%, rgba(4,6,22,0) 30%, rgba(4,6,22,.35) 50%, rgba(4,6,22,.92) 80%, rgba(4,6,22,.97) 100%); }
.ft-big { position:absolute; left:56px; right:56px; bottom:110px; z-index:5; color:#fff; }
.ft-big .kicker { color:var(--gold); }
.ft-big h2 { margin-top:20px; font:800 94px/.92 var(--head); letter-spacing:-.03em; }
.ft-big h2 em { font-style:normal; color:var(--gold); }
.ft-big p { margin-top:22px; max-width:600px; font:400 20px/1.5 var(--sans); color:rgba(255,255,255,.86); }
.ft-pull { margin-top:22px; padding-left:22px; border-left:3px solid var(--gold); font:700 36px/1.15 var(--head); letter-spacing:-.01em; color:var(--navy); text-wrap:balance; }
.ft-by { margin-top:26px; padding-top:12px; border-top:1px solid var(--rule); font:600 11px/1 var(--sans); letter-spacing:.18em; text-transform:uppercase; color:var(--muted); }
.ft-body { margin-top:26px; columns:2; column-gap:34px; }
.ft-body p { font:400 16.5px/1.64 var(--sans); color:#2c3040; }
.ft-body p + p { margin-top:11px; }
.ft-body p:first-child::first-letter { float:left; margin:6px 10px 0 0; font:800 66px/.8 var(--head); color:var(--gold-ink); }
.ft-body .end { font-weight:600; color:var(--navy); }
.ft-txt .ruled { margin-top:auto; }
.ft-open .hd { margin-top:18px; }
.ft-photo .ft-card { position:absolute; left:56px; right:56px; bottom:96px; z-index:5; padding:24px 26px; border-radius:18px; background:#fff; color:var(--ink); }
.ft-card h4 { font:600 11px/1 var(--sans); letter-spacing:.2em; text-transform:uppercase; color:var(--gold-ink); }
.ft-card ul { margin-top:12px; list-style:none; display:grid; grid-template-columns:1fr 1fr; gap:0 26px; }
.ft-card li { padding:9px 0; border-top:1px solid var(--rule); font:600 15.5px/1.3 var(--head); color:var(--navy); }
.ft-photo .pcap { top:auto; bottom:300px; text-shadow:0 1px 8px rgba(0,0,0,.6); }
.ft-num { margin-top:40px; font:800 214px/.82 var(--head); letter-spacing:-.05em; color:var(--gold); }
.ft-numcap { margin-top:18px; max-width:520px; font:500 19px/1.4 var(--sans); color:rgba(255,255,255,.8); }
.ft-type .hd { margin-top:auto; font-size:100px; }
.ft-type .deck { max-width:600px; }

/* 28–29 · Your own numbers */
.bw-l .bw-shot { margin:40px -64px 0 0; border-radius:12px 0 0 12px; }
.bw-l .bw-cap { margin-top:14px; max-width:560px; }
.bw-r { display:flex; flex-direction:column; background:#fff; }
.bw-top { position:relative; flex:none; height:560px; overflow:hidden; }
.bw-top img { width:100%; height:auto; }
.bw-top::after { content:""; position:absolute; inset:0; background:linear-gradient(180deg, rgba(255,255,255,0) 58%, rgba(255,255,255,.85) 86%, #fff 100%); }
.bw-band { flex:1; display:flex; flex-direction:column; margin-top:-34px; position:relative; z-index:2; padding:0 56px 76px; }
.bw-h { margin-top:12px; font:800 38px/1.05 var(--head); letter-spacing:-.02em; color:var(--navy); text-wrap:balance; }
.bw-sub { margin-top:8px; font:400 16.5px/1.45 var(--sans); color:#33374a; }
.kyw { margin-top:18px; display:grid; grid-template-columns:repeat(3, 1fr); border:1px solid var(--rule); border-radius:14px; overflow:hidden; }
.kyw div { padding:14px 18px; border-left:1px solid var(--rule); } .kyw div:first-child { border-left:0; }
.kyw small { display:block; font:600 10.5px/1 var(--sans); letter-spacing:.16em; text-transform:uppercase; color:var(--muted); }
.kyw b { display:block; margin-top:8px; font:800 38px/1 var(--head); letter-spacing:-.02em; color:var(--navy); font-variant-numeric:tabular-nums; }
.kyw span { display:block; margin-top:5px; font:400 12.5px/1 var(--sans); color:var(--muted); }
.kyw-math { margin-top:12px; padding-left:12px; border-left:2px solid var(--navy); font:400 13.5px/1.45 var(--sans); color:#33374a; } .kyw-math b { font-weight:600; color:var(--ink); }
.nine2 { margin-top:auto; padding-top:14px; border-top:2px solid var(--gold); }
.nine2 h4 { font:600 11px/1 var(--sans); letter-spacing:.18em; text-transform:uppercase; color:var(--gold-ink); }
.nine2 ol { margin-top:10px; list-style:none; display:grid; grid-template-columns:repeat(3, 1fr); gap:7px 18px; }
.nine2 li { font:600 14.5px/1.25 var(--head); color:var(--navy); } .nine2 li i { margin-right:8px; font-style:normal; font-weight:800; color:var(--gold-ink); }

/* Back cover: "Be heard." (Andrew, 29 Nov: concept M2) */
.cover.bk2 { background:radial-gradient(120% 70% at 50% 62%, #0d1f63 0%, #000741 58%, #00031f 100%); }
.bk2 h2 { position:absolute; left:46px; right:46px; top:112px; z-index:3; font:800 218px/.84 var(--head); letter-spacing:-.05em; }
.bk2 h2 em { font-style:normal; color:var(--gold); }
.bk2 .wave { position:absolute; left:0; top:530px; width:816px; height:200px; z-index:2; }
.bk2 .sub { position:absolute; left:48px; right:48px; bottom:84px; z-index:5; display:flex; gap:32px; align-items:flex-end; justify-content:space-between; }
.bk2 .sub p { max-width:470px; font:600 25px/1.3 var(--head); color:#fff; text-wrap:balance; }
.bk2 .sub p span { display:block; margin-top:14px; font:400 16px/1.4 var(--sans); color:rgba(255,255,255,.78); }
.bk2 .sub p b { color:var(--gold); font-weight:600; }
.bk2 .tile { flex:none; width:150px; padding:12px; border-radius:16px; background:#fff; }
.bk2 .tile svg { width:100%; height:auto; display:block; }
.bk2 .tile small { display:block; margin-top:8px; text-align:center; font:600 10px/1 var(--sans); letter-spacing:.14em; text-transform:uppercase; color:var(--navy); }
.mlist { margin-top:26px; list-style:none; padding:0; }
.mlist li { position:relative; padding:11px 0 11px 22px; border-top:1px solid rgba(255,255,255,.16); font:400 16.5px/1.45 var(--sans); color:rgba(255,255,255,.85); }
.mlist li::before { content:""; position:absolute; left:2px; top:20px; width:7px; height:7px; border-radius:50%; background:var(--gold); }
.why { margin-top:22px; padding-left:18px; border-left:3px solid var(--gold); }
.why h4 { font:600 11px/1 var(--sans); letter-spacing:.18em; text-transform:uppercase; color:var(--gold); }
.why p { margin-top:8px; font:400 17px/1.5 var(--sans); color:#fff; }
.award-r .citation { color:#33374a; } .citation + .citation { margin-top:16px; }
.ev-page .half-ph { position:relative; } .ev-cap { position:absolute; left:64px; bottom:14px; font:500 11px/1 var(--sans); letter-spacing:.14em; text-transform:uppercase; color:rgba(255,255,255,.8); text-shadow:0 1px 3px rgba(0,0,0,.5); }

/* ---- Studio ---- */
.st-right .ph { height:400px; overflow:hidden; }
.st-right .ph img { width:100%; height:100%; object-fit:cover; object-position:50% 42%; }
.st-right .browser { margin:64px -60px 0 40px; }
.st-right .phcap { padding:14px 56px 0; }
.inside { padding:26px 56px 0; }
.inside h3 { font:600 11.5px/1 var(--sans); letter-spacing:.22em; text-transform:uppercase; color:var(--gold); }
.inside ul { list-style:none; margin-top:14px; display:grid; grid-template-columns:1fr 1fr; gap:0 36px; }
.inside li { padding:12px 0; border-top:1px solid rgba(255,255,255,.16); font:400 15px/1.4 var(--sans); color:rgba(255,255,255,.78); }
.inside li b { display:block; margin-bottom:2px; font:700 17px/1.2 var(--head); color:#fff; }
.before { margin-top:auto; display:flex; gap:22px; align-items:flex-start; padding:20px 24px; border-radius:16px; background:var(--paper2); }
.before .tag { flex:none; width:132px; padding-top:5px; font-size:10.5px; letter-spacing:.2em; }
.before p { font:400 16px/1.5 var(--sans); color:#3a3d48; } .before p b { color:var(--ink); font-weight:600; }

/* ---- Alex and the guides ---- */
.alex-l { display:flex; flex-direction:column; padding:64px 64px 0; }
.alex-l .por { position:absolute; left:0; bottom:0; width:600px; z-index:1; -webkit-mask-image:linear-gradient(90deg, #000 72%, transparent 100%); mask-image:linear-gradient(90deg, #000 72%, transparent 100%); }
.alex-l .por img { width:100%; height:auto; -webkit-mask-image:linear-gradient(180deg, transparent 0%, #000 18%); mask-image:linear-gradient(180deg, transparent 0%, #000 18%); }
.alex-l .side { position:absolute; right:56px; bottom:120px; width:250px; z-index:3; display:grid; gap:18px; }
.alex-l .side div { border-top:1px solid rgba(255,255,255,.22); padding-top:10px; }
.alex-l .side h4 { font:700 18px/1.2 var(--head); }
.alex-l .side p { margin-top:4px; font:400 13.5px/1.45 var(--sans); color:rgba(255,255,255,.7); }
.guides { margin-top:30px; display:grid; grid-template-columns:repeat(3, 1fr); gap:18px; }
.guides figure { text-align:center; }
.guides img { width:100%; aspect-ratio:1; object-fit:cover; border-radius:20px; background:var(--paper2); }
.guides figcaption { margin-top:8px; font:700 17px/1 var(--head); }

/* ---- Pōstify ---- */
/* Pōstify pp 18–19 and the post on p21, from real screens (30 Nov) */
.ex-ed { margin-top:28px; }
.ex-h { font:800 38px/1.05 var(--head); letter-spacing:-.02em; color:var(--navy); }
.ex-h + .shot { margin-top:18px; }
.ex-h.two { margin-top:30px; }
.ex-card { margin-top:30px; }
.shapes { margin-top:34px; display:flex; align-items:flex-end; gap:18px; }
.shapes figure { position:relative; overflow:hidden; border-radius:14px; box-shadow:0 22px 40px -20px rgba(10,12,30,.5); flex:none; background:#222; }
.shapes img { width:100%; height:100%; object-fit:cover; }
.shapes .v { width:240px; height:427px; } .shapes .v img { object-position:21% 40%; }
.shapes .q { width:212px; height:212px; } .shapes .q img { object-position:76% 34%; }
.shapes .w { width:198px; height:111px; } .shapes .w img { object-position:50% 40%; }
.shapes .cc { text-wrap:balance; position:absolute; left:10px; right:10px; bottom:14px; text-align:center; font:700 14px/1.2 var(--head); color:#fff; text-shadow:0 1px 6px rgba(0,0,0,.7); }
.shapes .w .cc { font-size:10.5px; bottom:8px; }
.shapes .cc span { color:var(--gold); }
.shapes .ratio { position:absolute; top:10px; left:10px; padding:4px 7px; border-radius:6px; background:rgba(0,0,0,.55); font:600 10px/1 var(--sans); letter-spacing:.08em; color:#fff; }
.credits { margin-top:auto; display:grid; grid-template-columns:1fr 1fr; gap:14px; }
.credits div { padding:16px 18px; border-radius:14px; background:rgba(255,255,255,.07); border:1px solid rgba(255,255,255,.12); }
.credits b { display:block; font:600 11px/1 var(--sans); letter-spacing:.18em; text-transform:uppercase; color:var(--gold); }
.credits strong { display:block; margin-top:10px; font:800 30px/1 var(--head); }
.credits p { margin-top:8px; font:400 13.5px/1.45 var(--sans); color:rgba(255,255,255,.72); }

/* ---- Hosting ---- */
.apps { margin-top:26px; display:grid; grid-template-columns:1fr 1fr; gap:0 28px; }
.apps span { padding:8px 0; border-top:1px solid var(--rule); font:500 15px/1.3 var(--sans); }
.apps span:nth-last-child(-n+2) { border-bottom:1px solid var(--rule); }

/* ---- Discovery and brands ---- */
.stat .n { display:block; font:800 128px/.85 var(--head); letter-spacing:-.04em; color:var(--navy); }
.stat .l { display:block; margin-top:12px; max-width:540px; font:500 19px/1.35 var(--sans); color:#2a2d38; text-wrap:balance; }
.bstats { margin-top:34px; display:grid; grid-template-columns:1.5fr 1fr 1fr; gap:20px; }
.bstats div { border-top:2px solid var(--gold); padding-top:12px; }
.bstats strong { display:block; font:800 64px/1 var(--head); letter-spacing:-.03em; }
.bstats span { display:block; margin-top:8px; font:400 14px/1.4 var(--sans); color:rgba(255,255,255,.72); }
.nine { margin-top:auto; display:grid; grid-template-columns:repeat(3, 1fr); gap:12px; }
.nine div { padding:18px 16px; min-height:112px; border-radius:14px; background:rgba(255,255,255,.05); border:1px solid rgba(255,255,255,.12); }
.nine i { display:block; margin-bottom:10px; font:800 13px/1 var(--head); font-style:normal; color:var(--gold); }
.nine b { display:block; font:700 15.5px/1.2 var(--head); color:#fff; }
.nine span { display:block; margin-top:3px; font:400 12.5px/1.35 var(--sans); color:rgba(255,255,255,.62); }
.enrich { margin-top:34px; padding:22px; border-radius:18px; background:#fff; border:1px solid var(--rule); box-shadow:0 24px 44px -26px rgba(10,12,30,.35); }
.enrich .row { display:grid; grid-template-columns:1fr 30px 1.25fr; align-items:center; gap:10px; padding:17px 0; border-top:1px solid #eceae4; }
.enrich .row:first-of-type { border-top:0; }
.enrich .in { font:600 15px/1.2 var(--sans); color:var(--ink); }
.enrich .in small { display:block; margin-top:3px; font:400 12px/1.2 var(--sans); color:var(--muted); }
.enrich .ar { font:400 20px/1 var(--sans); color:var(--gold-ink); text-align:center; }
.enrich .out { display:flex; gap:6px; flex-wrap:wrap; }
.enrich .chip { padding:6px 9px; border-radius:999px; background:var(--paper2); font:600 11.5px/1 var(--sans); color:#333; white-space:nowrap; }
.enrich .chip.g { background:#E7F4EA; color:#1E6B34; }
.enrich .hdr { display:flex; justify-content:space-between; margin-bottom:6px; font:600 11px/1 var(--sans); letter-spacing:.16em; text-transform:uppercase; color:var(--muted); }

/* ---- The Podcast Marathon ---- */
.nmpd { position:absolute; top:52px; right:52px; width:150px; height:auto; z-index:2; }
.mstats { margin-top:30px; display:grid; grid-template-columns:repeat(3, 1fr); gap:20px; }
.mstats div { border-top:2px solid var(--gold); padding-top:10px; }
.mstats strong { display:block; font:800 60px/1 var(--head); letter-spacing:-.03em; }
.mstats span { display:block; margin-top:6px; font:400 14px/1.35 var(--sans); color:rgba(255,255,255,.72); }
.signoff { margin-top:auto; padding:24px 26px; border-radius:18px; background:rgba(255,255,255,.06); border:1px solid rgba(255,255,255,.12); }
.signoff q { text-wrap:balance; display:block; font:700 23px/1.32 var(--head); quotes:none; }
.signoff q::before { content:"“"; color:var(--gold); } .signoff q::after { content:"”"; color:var(--gold); }
.signoff small { display:block; margin-top:12px; font:600 11px/1 var(--sans); letter-spacing:.2em; text-transform:uppercase; color:var(--gold); }
.faces { margin-top:30px; display:grid; grid-template-columns:repeat(6, 1fr); gap:8px; }
.faces img { width:100%; aspect-ratio:4/5; object-fit:cover; object-position:50% 22%; border-radius:12px; background:#0b1b4f; }

/* ---- The award ---- */
.win-ph { height:459px; overflow:hidden; flex:none; position:relative; }
.win-ph img { width:100%; height:100%; object-fit:cover; object-position:50% 35%; }
.win-pad { display:flex; flex-direction:column; flex:1; padding:40px 64px 96px; }
.win-name { margin-top:14px; font:800 36px/1 var(--head); color:var(--gold); }
.win-show { margin-top:8px; font:400 16px/1.4 var(--sans); color:rgba(255,255,255,.75); }
.wq { margin-top:auto; padding-left:22px; border-left:4px solid var(--gold); }
.wq q { text-wrap:balance; display:block; font:700 24px/1.3 var(--head); quotes:none; }
.wq q::before { content:"“"; } .wq q::after { content:"”"; }
.wq small { display:block; margin-top:10px; font:600 13px/1 var(--sans); color:rgba(255,255,255,.6); }
.plaque { display:block; width:330px; height:auto; margin:0 auto; filter:drop-shadow(0 30px 40px rgba(0,0,0,.5)); }
.citation { margin-top:30px; font:400 17px/1.6 var(--sans); color:rgba(255,255,255,.82); }
.qr.win { background:rgba(255,255,255,.06); border-color:rgba(255,255,255,.14); }
.qr.win h4 { color:#fff; } .qr.win p { color:rgba(255,255,255,.72); } .qr.win p b { color:#fff; }
.qr.win .code { padding:8px; border-radius:10px; background:#fff; }

/* ---- Military Voices LIVE ---- */
.live-l { display:flex; flex-direction:column; }
.lv-ph { position:relative; height:370px; flex:none; margin:0; overflow:hidden; }
.lv-ph img { width:100%; height:100%; object-fit:cover; object-position:50% 42%; }
.lv-ph figcaption { position:absolute; left:56px; bottom:16px; font:500 11px/1 var(--sans); letter-spacing:.14em; text-transform:uppercase; color:rgba(255,255,255,.8); text-shadow:0 1px 3px rgba(0,0,0,.5); }
.lv-pad { flex:1; display:flex; flex-direction:column; padding:44px 64px 96px; }
.lv-how { margin-top:auto; display:flex; gap:24px; align-items:flex-start; padding-top:22px; border-top:1px solid rgba(255,255,255,.16); }
.lv-thumb { position:relative; flex:none; margin:0; width:228px; height:128px; border-radius:12px; overflow:hidden; }
.lv-thumb img { width:100%; height:100%; object-fit:cover; object-position:50% 50%; }
.lv-thumb figcaption { position:absolute; left:10px; bottom:8px; font:500 9.5px/1 var(--sans); letter-spacing:.14em; text-transform:uppercase; color:rgba(255,255,255,.85); text-shadow:0 1px 3px rgba(0,0,0,.6); }
.lv-how h4 { font:700 19px/1.2 var(--head); }
.lv-how p { margin-top:6px; font:400 14.5px/1.5 var(--sans); color:rgba(255,255,255,.75); }
.lv-q { margin-top:20px; padding-left:22px; border-left:4px solid var(--gold); }
.lv-q q { display:block; font:700 24px/1.3 var(--head); quotes:none; text-wrap:balance; color:var(--navy); }
.lv-q q::before { content:"\201C"; } .lv-q q::after { content:"\201D"; }
.lv-st { margin-top:20px; display:grid; grid-template-columns:1fr 1fr; gap:0 32px; }
.lv-st h4 { display:flex; align-items:center; gap:8px; font:600 11px/1 var(--sans); letter-spacing:.16em; text-transform:uppercase; color:var(--navy); }
.lv-st h4::before { content:""; width:8px; height:8px; border-radius:50%; background:#1F9D55; }
.lv-st .soon h4 { color:var(--gold-ink); } .lv-st .soon h4::before { background:var(--gold); }
.lv-st ul { margin-top:10px; list-style:none; padding:0; }
.lv-st li { padding:6px 0; border-top:1px solid var(--rule); font:400 14.5px/1.4 var(--sans); color:#33374a; }
.lv-deck { margin-top:10px; font:400 18px/1.45 var(--sans); color:#33374a; text-wrap:balance; }
.lv-cards { margin-top:22px; display:grid; grid-template-columns:1fr 1fr; gap:12px; }
.lv-cards > div { padding:16px 20px 18px; background:#fff; border:1px solid var(--rule); border-radius:14px; }
.lv-cards > div.big { border-top:4px solid var(--gold); padding-top:13px; }
.lv-ch { display:flex; align-items:center; justify-content:space-between; }
.lv-ch i { font:800 22px/1 var(--head); font-style:normal; color:var(--gold-ink); }
.lv-soon { display:inline-flex; align-items:center; gap:7px; font:600 10.5px/1 var(--sans); letter-spacing:.16em; text-transform:uppercase; color:var(--gold-ink); }
.lv-soon::before { content:""; width:8px; height:8px; border-radius:50%; background:var(--gold); }
.lv-cards h4 { margin-top:10px; font:700 21px/1.2 var(--head); color:var(--navy); text-wrap:balance; }
.lv-cards p { margin-top:6px; font:400 14.5px/1.45 var(--sans); color:#33374a; }
.lv-body { color:#fff !important; }
.lv-trio { margin-top:auto; display:grid; grid-template-columns:repeat(3, 1fr); gap:10px; }
.lv-trio img { width:100%; aspect-ratio:4/3; object-fit:cover; border-radius:10px; display:block; }
.lv-studio { margin-top:18px; font:700 28px/1.15 var(--head); color:#fff; text-wrap:balance; }
.lv-studio-p { margin-top:6px; font:400 17px/1.45 var(--sans); color:#fff; }
.live-r .lv-deck, .lv-cards p, .live-r .lv-cta p { color:#000; }
.lv-name { margin-top:14px; font:700 104px/.92 'Barlow Condensed', 'Arial Narrow', Arial, sans-serif; text-transform:uppercase; letter-spacing:.02em; color:#fff; }
.lv-name em { font-style:normal; color:var(--gold); }
.live-l .lv-body { margin-top:16px; max-width:600px; font-size:22px; }
.lv-cards > div { padding:18px 20px 20px; } .lv-cards p { font-size:16px; }
.hd.s.lv-hd { font-size:46px; }
.live-r .lv-cards { flex:1; grid-auto-rows:1fr; margin-bottom:18px; } .live-r .lv-cards h4 { font-size:23px; }
.live-r .qr { margin-top:auto; }
.lv-steps > div { padding:16px 0 18px 50px; } .lv-steps > div::before { top:12px; }
.live-r .lv-cta { padding:16px 20px; gap:20px; } .live-r .lv-cta .code { width:96px; height:96px; } .live-r .lv-cta h4 { font-size:26px; } .live-r .lv-cta p { margin-top:6px; }

/* ---- Keepsake ---- */
.kp-cover { display:block; width:440px; height:auto; margin:40px auto 0; border-radius:6px; transform:rotate(-3deg); box-shadow:0 40px 60px -24px rgba(10,12,30,.55), 0 0 0 1px rgba(0,0,0,.08); }

/* ---- Radio ---- */
.slots { margin-top:30px; display:grid; grid-template-columns:1fr 1fr; gap:14px; }
.slots div { padding:18px 20px; border-radius:16px; background:rgba(255,255,255,.07); border:1px solid rgba(255,255,255,.14); }
.slots strong { display:block; font:800 44px/1 var(--head); }
.slots strong small { font:500 15px/1 var(--sans); margin-left:6px; color:rgba(255,255,255,.7); }
.slots p { margin-top:8px; font:400 14px/1.4 var(--sans); color:rgba(255,255,255,.72); }
.onair { display:inline-flex; align-items:center; gap:8px; font:700 11px/1 var(--sans); letter-spacing:.2em; text-transform:uppercase; color:#fff; }
.onair i { width:9px; height:9px; border-radius:50%; background:#ED1C24; box-shadow:0 0 0 4px rgba(237,28,36,.25); }

/* p49 · Travel, drawn from the live page (30 Nov) */
.tv-r .deck { margin-top:10px; }
.tv-nums { margin-top:12px; } .tv-nums div { display:flex; align-items:baseline; gap:8px; padding-top:6px; } .tv-nums strong { display:inline; font-size:34px; } .tv-nums span { display:inline; margin-top:0; }
.tv-app { margin-top:12px; padding:12px 16px; border-radius:16px; background:#fff; border:1px solid var(--rule); box-shadow:0 24px 44px -28px rgba(10,12,30,.35); }
.tv-bar { display:flex; align-items:center; justify-content:space-between; gap:10px; }
.tv-status, .tv-tabs { display:flex; gap:6px; }
.tv-status span, .tv-tabs span { padding:6px 12px; border-radius:8px; border:1px solid var(--rule); font:700 12px/1 var(--sans); color:var(--navy); white-space:nowrap; }
.tv-status .on, .tv-tabs .on { background:var(--navy); border-color:var(--navy); color:#fff; }
.tv-form { margin-top:10px; display:grid; grid-template-columns:1.5fr 1.2fr .8fr .8fr auto; gap:8px; }
.tv-form span { padding:6px 10px; border-radius:10px; border:1px solid var(--rule); font:700 13.5px/1.2 var(--sans); color:var(--navy); white-space:nowrap; overflow:hidden; }
.tv-form small { display:block; margin-bottom:3px; font:500 10px/1 var(--sans); color:var(--muted); }
.tv-form b { display:flex; align-items:center; padding:0 16px; border-radius:10px; background:var(--gold); font:800 14px/1 var(--sans); color:var(--navy); white-space:nowrap; }
.tv-ex { margin-top:12px; padding-bottom:6px; border-bottom:1px solid var(--rule); font:600 13px/1.3 var(--sans); color:var(--navy); }
.tv-row { display:grid; grid-template-columns:92px 1fr 176px 112px; gap:12px; align-items:center; padding:6px 0; border-bottom:1px solid var(--rule); }
.tv-logo { width:84px; height:20px; object-fit:contain; object-position:left center; }
.tv-legs div + div { margin-top:2px; }
.tv-legs b { display:block; font:700 13px/1.2 var(--sans); color:var(--navy); }
.tv-legs span { display:block; font:400 11.5px/1.25 var(--sans); color:var(--muted); }
.tv-tags span { display:flex; align-items:center; gap:5px; font:600 11.5px/1.3 var(--sans); color:#177245; }
.tv-tags span::before { content:"\2713"; font-weight:800; }
.tv-tags .ask { color:var(--gold-ink); } .tv-tags .ask::before { content:""; flex:none; width:7px; height:7px; margin:0 1px; border-radius:50%; background:var(--gold); }
.tv-price { text-align:right; }
.tv-price b { display:block; font:800 22px/1 var(--head); color:var(--navy); }
.tv-price span { display:block; margin-top:3px; font:500 10.5px/1.25 var(--sans); color:var(--muted); }
.tv-strip { margin-top:8px; }
.tv-strip h5 { font:600 10.5px/1 var(--sans); letter-spacing:.14em; text-transform:uppercase; color:var(--gold-ink); }
.tv-strip div { margin-top:8px; display:flex; align-items:center; justify-content:space-between; gap:8px; }
.tv-strip img { height:13px; width:auto; max-width:50px; min-width:0; flex:0 1 auto; object-fit:contain; }
.tv-call { margin-top:10px; display:flex; align-items:center; gap:12px; padding:8px 14px; border:1px solid var(--rule); border-top:3px solid var(--gold); border-radius:12px; }
.tv-call i { flex:none; display:flex; align-items:center; justify-content:center; width:38px; height:38px; border-radius:50%; background:var(--gold); color:var(--navy); }
.tv-call .lv-soon { font-size:9.5px; } .tv-call h5 { margin-top:4px; font:700 14px/1.3 var(--sans); color:var(--navy); text-wrap:balance; }
.tv-call p { margin-top:3px; font:400 12px/1.4 var(--sans); color:var(--muted); }
.tv-call > b { flex:none; padding:10px 16px; border-radius:10px; background:var(--navy); font:700 13px/1 var(--sans); color:#fff; white-space:nowrap; }
.tv-cap { margin-top:8px; }
/* ---- Events and Travel ---- */
.half-ph { height:450px; overflow:hidden; flex:none; position:relative; }
.half-ph img { width:100%; height:100%; object-fit:cover; }
.half-pad { padding:40px 64px 96px; }
.trav .big { position:absolute; left:56px; right:56px; bottom:120px; z-index:4; color:#fff; }
.trav .big .kicker { color:var(--gold); }
.trav .big h2 { margin-top:18px; font:800 128px/.9 var(--head); letter-spacing:-.035em; }
.trav .big h2 em { font-style:normal; color:var(--gold); }
.trav .grad { background:linear-gradient(180deg, rgba(0,0,0,0) 38%, rgba(4,6,22,.82) 100%); }
.nums { margin-top:28px; display:grid; grid-template-columns:repeat(3, 1fr); gap:20px; }
.nums div { border-top:2px solid var(--gold); padding-top:10px; }
.nums strong { display:block; font:800 64px/1 var(--head); color:var(--navy); letter-spacing:-.03em; }
.nums span { display:block; margin-top:6px; font:500 14px/1.3 var(--sans); color:var(--muted); }

.tsearch { margin-top:22px; padding:18px; border-radius:18px; background:#fff; border:1px solid var(--rule); box-shadow:0 24px 44px -26px rgba(10,12,30,.35); }
.tsearch .tabs { display:inline-flex; gap:4px; padding:4px; border-radius:999px; background:var(--paper2); }
.tsearch .tabs span { padding:7px 16px; border-radius:999px; font:700 13px/1 var(--sans); color:var(--muted); }
.tsearch .tabs .on { background:#fff; color:var(--navy); box-shadow:0 1px 3px rgba(0,0,0,.15); }
.tsearch .fields { margin-top:14px; display:grid; grid-template-columns:repeat(3, 1fr); gap:10px; }
.tsearch .fields span { padding:10px 12px; border-radius:12px; border:1px solid var(--rule); font:500 14px/1.2 var(--sans); color:var(--muted); }
.tsearch .fields small { display:block; margin-bottom:4px; font:600 10.5px/1 var(--sans); letter-spacing:.12em; text-transform:uppercase; color:var(--ink); }
.tsearch .go { margin-top:12px; padding:13px; border-radius:999px; background:var(--gold); text-align:center; font:700 15px/1 var(--sans); color:#000741; }

/* ---- Plans ---- */
.plan { padding:22px 22px 20px; border-radius:18px; background:#fff; border:1px solid var(--rule); }
.plan.growth { background:var(--paper2); border-color:transparent; }
.plan.pro { background:var(--navy); border-color:var(--navy); color:#fff; }
.plan .nm { font:800 32px/1 var(--head); }
.plan .pr { margin-top:10px; font:700 22px/1 var(--sans); }
.plan .pr small { font:500 13px/1.3 var(--sans); color:var(--muted); margin-left:4px; }
.plan.pro .pr small { color:rgba(255,255,255,.7); }
.plan .plus { margin-top:14px; font:600 11px/1 var(--sans); letter-spacing:.16em; text-transform:uppercase; color:var(--gold-ink); }
.plan.pro .plus { color:var(--gold); }
.plan ul { list-style:none; margin-top:10px; }
.plan li { position:relative; padding:8px 0 8px 18px; border-top:1px solid var(--rule); font:400 15px/1.38 var(--sans); }
.plan li::before { content:""; position:absolute; left:2px; top:13px; width:6px; height:6px; border-radius:50%; background:var(--gold); }
.plan.pro li { border-color:rgba(255,255,255,.16); color:rgba(255,255,255,.88); }
.plan li small { display:block; color:var(--muted); font-size:12.5px; }
.plan.pro li small { color:rgba(255,255,255,.6); }
.plan-grid { display:grid; grid-template-columns:1fr 1fr; gap:14px; }
.plan.growth ul { columns:2; column-gap:28px; } .plan.growth li { break-inside:avoid; }
.studio-list { margin-top:28px; }
.studio-list h4 { font:600 11px/1 var(--sans); letter-spacing:.18em; text-transform:uppercase; color:var(--gold-ink); }
.studio-list p { margin-top:10px; font:400 16px/1.6 var(--sans); color:#3a3d48; }
.addons { margin-top:18px; display:grid; grid-template-columns:repeat(3, 1fr); gap:12px; }
.addons div { padding:14px 16px; border-radius:14px; background:var(--paper2); }
.addons b { display:block; font:700 16px/1.2 var(--head); }
.addons strong { display:block; margin-top:6px; font:700 18px/1 var(--sans); color:var(--navy); }
.addons p { margin-top:6px; font:400 13px/1.45 var(--sans); color:var(--muted); }
.orgs { margin-top:14px; display:flex; gap:20px; align-items:center; padding:18px 22px; border-radius:16px; background:var(--navy); color:#fff; }
.orgs h4 { font:800 24px/1.05 var(--head); flex:none; width:150px; }
.orgs p { font:400 14px/1.45 var(--sans); color:rgba(255,255,255,.82); }
.orgs p b { color:var(--gold); font-weight:600; }
.fine { margin-top:12px; font:400 11.5px/1.45 var(--sans); color:var(--muted); }

/* ---- Start and back ---- */
.big-steps { margin-top:34px; counter-reset:b; }
.big-steps > div { position:relative; padding:24px 0 26px 80px; border-top:1px solid var(--rule); counter-increment:b; }
.big-steps > div::before { content:counter(b); position:absolute; left:0; top:16px; font:800 64px/1 var(--head); color:var(--gold); }
.big-steps h4 { font:800 26px/1.15 var(--head); }
.big-steps p { margin-top:8px; font:400 16px/1.5 var(--sans); color:var(--muted); max-width:560px; }
.qr { margin-top:auto; display:flex; gap:24px; align-items:center; padding:22px; border-radius:18px; background:#fff; border:1px solid var(--rule); }
.qr .code { width:132px; height:132px; flex:none; }
.qr .code svg { width:100%; height:100%; display:block; }
.qr h4 { font:800 30px/1.05 var(--head); }
.qr p { margin-top:8px; font:400 15px/1.45 var(--sans); color:var(--muted); }
.qr p b { color:var(--ink); }
.back .grad { position:absolute; inset:0; z-index:2; background:linear-gradient(180deg, rgba(4,6,22,.55) 0%, rgba(4,6,22,0) 22%, rgba(4,6,22,0) 45%, rgba(4,6,22,.86) 74%, rgba(4,6,22,.97) 100%); }
.back .top { position:absolute; top:34px; left:48px; right:48px; z-index:5; display:flex; justify-content:space-between; align-items:center; font:500 11.5px/1 var(--sans); letter-spacing:.2em; text-transform:uppercase; color:#fff; }
.back .main { position:absolute; left:48px; right:48px; bottom:84px; z-index:5; display:flex; gap:28px; align-items:flex-end; justify-content:space-between; color:#fff; }
.back h2 { font:800 96px/.92 var(--head); letter-spacing:-.03em; }
.back h2 em { font-style:normal; color:var(--gold); }
.back .main p { margin-top:16px; font:400 18px/1.4 var(--sans); color:rgba(255,255,255,.86); }
.back .main p b { color:var(--gold); font-weight:600; }
.back .tile { flex:none; width:150px; padding:12px; border-radius:16px; background:#fff; }
.back .tile svg { width:100%; height:auto; display:block; }
.back .tile small { display:block; margin-top:8px; text-align:center; font:600 10px/1 var(--sans); letter-spacing:.14em; text-transform:uppercase; color:var(--navy); }
.back .foot { position:absolute; left:48px; right:48px; bottom:34px; z-index:5; display:flex; justify-content:space-between; padding-top:14px; border-top:1px solid rgba(255,255,255,.22); font:500 11.5px/1 var(--sans); letter-spacing:.2em; text-transform:uppercase; color:rgba(255,255,255,.7); }

/* ---- Phone: one column ---- */
@media screen and (max-width:760px) {
  .ce-bar { padding:0 16px; } .ce-bar .t b, .ce-bar .t span { display:none; }
  .ce-bar .a { gap:6px; } .ce-btn { padding:0 13px; } .ce-btn .lg { display:none; }
  .ce-stack { padding:0; gap:0; } .bigline { font-size:28px; margin-top:20px; }
  .ft-hero { height:620px; } .ft-big { left:20px; right:20px; bottom:30px; } .ft-big h2 { font-size:54px; margin-top:14px; } .ft-big p { font-size:16.5px; margin-top:14px; }
  .ft-pull { font-size:23px; } .ft-body { columns:1; } .ft-body p { font-size:16.5px; }
  .pg.full.ft-photo { height:auto; overflow:visible; } .ft-photo .photo { position:relative; height:420px; } .ft-photo .pcap { top:16px; }
  .ft-photo .ft-card { position:relative; left:auto; right:auto; bottom:auto; margin:0; border-radius:0; } .ft-card ul { grid-template-columns:1fr; }
  .ft-num { font-size:104px; margin-top:24px; } .ft-numcap { font-size:16.5px; } .ft-type .hd { margin-top:40px; font-size:54px; }
  .ce-frame { width:100% !important; height:auto !important; }
  .ce-sheet { display:block; width:auto !important; transform:none !important; box-shadow:none; }
  .pg { width:100%; height:auto; overflow:visible; }
  .spread .pg::after, .spread .pg::before { display:none; }
  .folio { display:none; }
  .pad, .half-pad, .win-pad { height:auto; padding:34px 20px 40px; }
  .hd, .hd.xl, .hd.l, .hd.m { font-size:48px; margin-top:16px; }
  .hd.s { font-size:42px; }
  .deck { font-size:17.5px; margin-top:14px; }
  .full { height:460px; overflow:hidden; }
  .full .pcap { left:20px; right:20px; bottom:18px; }
  .c2, .c3, .steps, .toc, .apps, .slots, .credits, .addons, .sl-body, .inside ul, .plan-grid, .mh, .nine { grid-template-columns:1fr; }
  .tsearch .fields { grid-template-columns:1fr; }
  .nums, .mstats { grid-template-columns:repeat(3, 1fr); gap:12px; } .nums strong, .mstats strong { font-size:38px; }
  .bstats { grid-template-columns:1fr 1fr 1fr; gap:12px; } .bstats strong { font-size:36px; }
  .pad > .ruled, .pad > .steps, .pad > .feat, .half-pad > .ruled { margin-top:28px !important; }
  .mh, .nine, .signoff, .wq, .credits { margin-top:28px; }
  .toc-h { font-size:44px; }
  .toc-photo { margin:-34px -20px 26px; height:240px; }
  .letter .body p { font-size:17px; }
  .sign { margin-top:26px; }
  .rl-top { flex-direction:column; align-items:flex-start; gap:22px; }
  .rl-por { width:200px; height:250px; }
  .inset { height:220px; margin-top:24px; }
  .dash-l .dshot, .dfade { display:none; }
  .dash-r .dshot { position:static; width:100%; margin-top:22px; } .dshot img { height:auto; }
  .dash-r .cap { position:static; margin-top:10px; }
  .sl-body { gap:10px; }
  .phones { width:330px; height:470px; margin:0 auto; }
  .dev { width:190px; } .dev.d2 { left:130px; top:50px; }
  .site-right { padding:34px 20px 40px; } .site-right .browser { margin-right:0; } .site-right .big { margin-top:28px; padding-right:20px; font-size:24px; }
  .st-right { padding-bottom:36px; } .st-right .ph { height:360px; } .st-right .browser { margin:24px 14px 0; } .st-right .phcap { padding:10px 20px 0; } .inside { padding:22px 20px 0; }
  .before { margin-top:26px; flex-direction:column; gap:10px; }
  .alex-l { padding:34px 20px 0; min-height:640px; } .alex-l .por { width:100%; max-width:420px; } .alex-l .side { position:static; width:auto; margin-top:24px; padding-bottom:320px; }
  .guides { gap:12px; }
  .shapes { gap:8px; } .shapes .v { width:118px; height:210px; } .shapes .q { width:110px; height:110px; } .shapes .w { width:104px; height:58px; } .shapes .cc { font-size:12.5px; bottom:8px; } .shapes .w .cc { display:none; }
  .ex-h { font-size:30px; }
  .bleed-r { margin-right:0; } .bw-l .bw-shot { margin:24px 0 0; border-radius:12px; } .bw-top { height:300px; } .bw-band { padding:0 20px 34px; } .bw-h { font-size:28px; } .kyw b { font-size:26px; } .kyw div { padding:12px; } .nine2 { margin-top:24px; } .nine2 ol { grid-template-columns:1fr; }
  .stat .n { font-size:88px; }
  .faces { grid-template-columns:repeat(5, 1fr); gap:6px; }
  .nmpd { width:84px; top:28px; right:20px; } #p30 .hd { max-width:250px !important; }
  .win-ph { height:220px; }
  .plaque { width:220px; }
  .kp-cover { width:240px; }
  .half-ph { height:300px; }
  .trav .big { left:20px; right:20px; bottom:40px; } .trav .big h2 { font-size:64px; }
  .plan.growth ul { columns:1; }
  .orgs { flex-direction:column; align-items:flex-start; gap:8px; } .orgs h4 { width:auto; }
  .qr { margin-top:28px; } .qr .code { width:104px; height:104px; } .qr h4 { font-size:24px; }
  .lv-ph { height:300px; } .lv-ph figcaption { left:20px; }
  .lv-pad { padding:34px 20px 40px; }
  .hd.s.lv-hd { font-size:36px; } .lv-hd br { display:none; } .lv-name { font-size:64px; } .live-l .lv-body { font-size:19px; } .lv-trio { margin-top:26px; gap:8px; } .lv-studio { font-size:24px; } .lv-studio-p { font-size:16px; }
  .lv-q q { font-size:21px; }
  .lv-st { grid-template-columns:1fr; gap:22px; }
  .tv-bar { flex-direction:column; align-items:stretch; } .tv-status span { flex:1; text-align:center; white-space:normal; line-height:1.2; } .tv-tabs span { flex:1; text-align:center; }
  .tv-form { grid-template-columns:1fr 1fr; } .tv-form b { grid-column:1 / -1; justify-content:center; padding:12px; }
  .tv-row { grid-template-columns:1fr auto; gap:8px 12px; } .tv-legs, .tv-tags { grid-column:1 / -1; } .tv-tags { display:flex; flex-wrap:wrap; gap:4px 14px; } .tv-price { grid-row:1; grid-column:2; }
  .tv-strip div { flex-wrap:wrap; justify-content:flex-start; gap:12px 18px; }
  .tv-call { flex-wrap:wrap; } .tv-call > div { flex:1 1 200px; } .tv-call > b { width:100%; text-align:center; }
  .lv-cards { grid-template-columns:1fr; gap:12px; margin-top:22px; } .lv-cards h4 { font-size:20px; } .lv-deck { font-size:17px; }
  .live-r .qr { margin-top:28px; } .live-r .lv-cta { flex-direction:column; align-items:flex-start; gap:14px; }
  .big-steps > div { padding-left:60px; } .big-steps > div::before { font-size:50px; }
  /* The covers and the ads stay whole, scaled to the screen */
  .ce-frame.keep, .adpg { height:calc(1056px * var(--ps, .45)) !important; overflow:hidden; }
  .ce-frame.keep .ce-sheet { display:flex; width:816px !important; transform:scale(var(--ps, .45)) !important; }
  .ce-frame.keep .pg { width:816px; height:1056px; overflow:hidden; }
}

/* ---- Print: one page per sheet, no scaling ---- */
@media print {
  html, body { background:#fff !important; }
  .ce { background:none; min-height:0; }
  .ce-bar { display:none !important; }
  .ce-stack { display:block; padding:0; }
  .ce-frame { width:auto !important; height:auto !important; }
  .ce-sheet { display:block; width:auto !important; transform:none !important; box-shadow:none; }
  .pg { break-after:page; break-inside:avoid; }
  .spread .pg::after, .spread .pg::before { display:none; }
  .ce, .ce * { -webkit-print-color-adjust:exact; print-color-adjust:exact; }
}
`;

function Frame({ w, keep, label, children }: { w: 816 | 1632; keep?: boolean; label: string; children: ReactNode }) {
  return (
    <div className={`ce-frame ${keep ? "keep" : ""}`} style={{ "--w": w } as CSSProperties} aria-label={label}>
      <div className={`ce-sheet ${w === 1632 ? "spread" : ""}`}>{children}</div>
    </div>
  );
}

function Folio({ n, name, side }: { n: number; name: string; side: "l" | "r" }) {
  return side === "l"
    ? <div className="folio"><span><b>{n}</b> &nbsp; {name}</span><span>Military Voices · Creator Edition</span></div>
    : <div className="folio"><span>Military Voices · Creator Edition</span><span>{name} &nbsp; <b>{n}</b></span></div>;
}

function Browser({ url, src, className = "", style }: { url: string; src: string; className?: string; style?: CSSProperties }) {
  return (
    <div className={`browser ${className}`} style={style}>
      <div className="bar"><i /><i /><i /><span>{url}</span></div>
      <img src={src} alt="" />
    </div>
  );
}

function Ad({ src, alt, id, children }: { src: string; alt: string; id?: string; children?: ReactNode }) {
  return <section className="pg adpg" id={id}><img src={IMG(src)} alt={alt} />{children}</section>;
}

const svgQr = (url: string) => QRCode.toString(url, { type: "svg", margin: 0, errorCorrectionLevel: "M", color: { dark: "#000741", light: "#ffffff" } });

export default function CreatorEdition() {
  // The Radio spread (36–37) and its mentions leave while Radio is off; the other pages keep their numbers.
  const radioOn = useRadioSwitch() === "on";
  // Printed page numbers run straight through (PM, 23 Dec): while the Radio spread (36–37) is out, everything after it moves up two.
  const pn = (n: number) => (radioOn || n < 36 ? n : n - 2);
  // Barlow Condensed for the LIVE spread's name, the Production Command look (Andrew, 30 Nov). Loaded only here.
  useEffect(() => {
    if (document.getElementById("ce-barlow")) return;
    const l = document.createElement("link");
    l.id = "ce-barlow"; l.rel = "stylesheet";
    l.href = "https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@700&display=swap";
    document.head.appendChild(l);
  }, []);
  const printing = typeof window !== "undefined" && new URLSearchParams(window.location.search).has("print");
  const [qr, setQr] = useState("");
  const [qrAward, setQrAward] = useState("");
  const [qrPricing, setQrPricing] = useState("");
  const [flip, setFlip] = useState(() => typeof window !== "undefined" && !printing && new URLSearchParams(window.location.search).get("view") === "flip");
  const stackRef = useRef<HTMLElement>(null);
  const toggleFlip = () => {
    const url = new URL(window.location.href);
    if (flip) { url.searchParams.delete("view"); url.hash = ""; } else url.searchParams.set("view", "flip");
    window.history.replaceState(window.history.state, "", url);
    setFlip(!flip);
    window.scrollTo(0, 0);
  };

  useEffect(() => {
    void svgQr(START_URL).then(setQr);
    void svgQr(AWARD_URL).then(setQrAward);
    void svgQr(PRICING_URL).then(setQrPricing);
  }, []);

  useEffect(() => {
    const prev = document.title;
    document.title = "Military Voices · Creator Edition · MilitaryVoices.io";
    // Unlisted for now (Andrew, 28 Nov: "private link"): keep it out of search.
    const robots = document.createElement("meta");
    robots.name = "robots";
    robots.content = "noindex, nofollow";
    document.head.appendChild(robots);
    return () => { document.title = prev; robots.remove(); };
  }, []);

  // Scale the spreads to the window (computer), or the covers and ads to the screen (phone).
  useEffect(() => {
    const fit = () => {
      const el = document.documentElement;
      const w = el.clientWidth || window.innerWidth;
      el.style.setProperty("--s", String(Math.min(1, (w - 64) / 1632)));
      el.style.setProperty("--ps", String(w / 816));
    };
    fit();
    window.addEventListener("resize", fit);
    return () => {
      window.removeEventListener("resize", fit);
      document.documentElement.style.removeProperty("--s");
      document.documentElement.style.removeProperty("--ps");
    };
  }, []);

  useEffect(() => {
    if (!printing || !qr || !qrAward || !qrPricing) return;
    const imgs = Array.from(document.images);
    void Promise.all([document.fonts?.ready, ...imgs.map((i) => (i.complete ? Promise.resolve() : new Promise((r) => { i.onload = i.onerror = () => r(null); })))]).then(() => setTimeout(() => window.print(), 600));
  }, [printing, qr, qrAward, qrPricing]);

  const qrSvg = <div className="code" dangerouslySetInnerHTML={{ __html: qr }} />;

  return (
    <div className={`ce ${flip ? "flipping" : ""}`} data-testid="creator-edition">
      <style>{CSS + FLIP_CSS}</style>
      <header className="ce-bar">
        <a href="/" className="t" style={{ color: "inherit", textDecoration: "none" }}>
          <img src="/logo-wave.png" alt="" /><b>MilitaryVoices.io</b><span>Military Voices · Creator Edition</span>
        </a>
        <div className="a">
          <button type="button" className="ce-btn" onClick={toggleFlip} data-testid="creator-edition-view">{flip ? "Scroll view" : "Flip view"}</button>
          <a className="ce-btn" href="/creator-edition.pdf" download data-testid="creator-edition-pdf"><span className="lg">{"Download\u00a0"}</span>PDF</a>
          <a className="ce-btn gold" href="/host/dashboard?start" data-testid="creator-edition-start">Start free</a>
        </div>
      </header>

      <main className={`ce-stack ${flip ? "flip" : ""}`} ref={stackRef}>
        {/* 1 · Cover */}
        <Frame w={816} keep label="Cover">
          <section className="pg cover">
            <img className="bg" src={IMG("cover.jpg")} alt="" />
            <div className="shade" />
            <div className="mast"><span className="m1">Military</span><span className="m2">VOICES</span></div>
            <img className="cut" src={IMG("cover-cut.webp")} alt="" />
            <div className="shade2" />
            <div className="top">
              <div className="brand"><img src="/logo-wave.png" alt="" /><b>MilitaryVoices<span>.io</span></b></div>
              <div>Issue 01 · First Quarter 2027</div>
            </div>
            <div className="issue">Creator <span className="nw">Edition</span></div>
            <div className="lines">
              <div><small>Social Bio Link · p.6</small><span>Everything you make, behind one shareable link</span></div>
              <div><small>Your numbers · p.28</small><span>Get your own data, or bring it with you</span></div>
              <div><small>Podcast Day · p.30</small><span>Faces of National Military Podcast Day</span></div>
              <div><small>Award · p.32</small><span>Excellence in Storytelling</span></div>
            </div>
            <div className="main">
              <h1>Share your <em className="nw">story.</em></h1>
              <p>A studio, a producer, a home for your podcast and one link that ties it all together. Here is everything you get, and how to start today, free.</p>
            </div>
            <div className="foot"><span>Made for military-connected creators</span><b>militaryvoices.io</b></div>
          </section>
        </Frame>

        {/* 2–3 · Contents and letter */}
        <Frame w={1632} label="Pages 2 and 3: contents and a letter from Riccoh">
          <section className="pg pad">
            <div className="kicker">Inside this issue</div>
            <h2 className="toc-h">Contents</h2>
            <nav className="toc">
              {([
                [4, "Your dashboard", "Your whole show, on one screen"],
                [6, "Social Bio Link", "Everything behind one link"],
                [8, "Your show's website", "A page for every episode"],
                [10, "Your studio", "Your guest is one link away"],
                [12, "Alex and your guide", "Meet your SI producer"],
                [16, "However you work", "Keep the tools you use"],
                [18, "Pōstify", "One episode, every shape"],
                [20, "Social media", "Post it once"],
                [22, "Hosting", "Your feed, your rules"],
                [26, "Discovery", "Find your next guest"],
                [28, "Your own numbers", "Get your data, or bring it"],
                [30, "National Military Podcast Day", "Faces of the day"],
                [32, "Excellence in Storytelling", "Our 2026 award"],
                [34, "The keepsake", "VOICES of the Military"],
                [35, "Events", "Host your own"],
                ...(radioOn ? [[36, "MilitaryVoices Radio", "Get on the air"]] : []),
                [38, "The producer who never sleeps", "Feature: SI on the night shift"],
                [40, "Every episode, every shape", "Feature: one recording, everywhere"],
                [42, "Found in the noise", "Feature: being found"],
                [45, "Start today", "Three steps to your first show"],
                [46, "Military Voices LIVE", "For organizations"],
                [48, "Travel", "Perks for the road"],
              ] as [number, string, string][]).map(([n, t, s]) => (
                <a key={n} href={`#p${pn(n)}`}><b>{String(pn(n)).padStart(2, "0")}</b><span>{t}<small>{s}</small></span></a>
              ))}
            </nav>
            <div className="mh">
              <div><h4>The photographs</h4><p>Most are illustrative, and the people in them were created for this issue. Riccoh, the National Military Podcast Day hosts and our award winner are real.</p></div>
              <div><h4>The screens</h4><p>Real MilitaryVoices.io pages, pictured with sample shows, people and figures.</p></div>
              <div><h4>Say hello</h4><p>hello@militaryvoices.ai · militaryvoices.io</p></div>
              <p className="copy">© 2027 OHIOWA Management Group LLC, the company behind MilitaryVoices.io. All rights reserved. Apple Podcasts, Spotify, Amazon Music, Audible, iHeartRadio, YouTube, Zoom, StreamYard, OBS, Instagram, TikTok, X, LinkedIn, Facebook, Threads, Twitch and Buzzsprout are trademarks of their owners.</p>
            </div>
            <Folio n={2} name="Contents" side="l" />
          </section>
          <section className="pg pad letter">
            {/* Andrew, 29 Nov: the letter on this page is now from Riccoh, with his newest photo (also on About us); text from PM's draft. */}
            <div className="rl-top">
              <div className="rl-hd">
                <div className="kicker">From our founding partner</div>
                <h2 className="hd m">A letter from <em>Riccoh.</em></h2>
              </div>
              <div className="rl-por"><img src="/riccoh-player-suit.jpg" alt="Colonel Riccoh Player, USMC (Ret.)" /></div>
            </div>
            <div className="body">
              <p>For thirty-three years I wore the uniform of the United States Marine Corps, and when I took it off I kept the mission: telling the stories of the people I served with. That road led me to documentary film, a 2019 Emmy, and, over the past three years, deep into podcasting, TV management, and content distribution.</p>
              <p>In that time I've watched AI change what one creator can do. A veteran with a laptop and a story can now record, edit, transcribe, clip and publish work that used to need a full production crew, and reach listeners far beyond their own circle.</p>
              <p>But too many military and veteran creators still lose hours to the friction in between: one tool to record, another to edit, another to host, another to post, and a bill for each. MilitaryVoices.io brings it all into one place built for our community: a studio to record and go live, hosting and distribution, clips and posts for every channel, and an audience that wants to hear our stories. You bring the story. We'll help you get it heard.</p>
            </div>
            <div className="sign rl-sign">Colonel Riccoh Player, <span className="nw">USMC (Ret.)</span><small>Founding &amp; Operating Partner, <span className="nw">MilitaryVoices.io</span></small></div>
            <Folio n={3} name="A letter from Riccoh" side="r" />
          </section>
        </Frame>

        {/* 4–5 · Your dashboard: one picture across both pages */}
        <Frame w={1632} label="Pages 4 and 5: your dashboard">
          <section className="pg pad dark dash-l" id="p4">
            <div className="kicker">Your dashboard</div>
            <h2 className="hd m">Your whole show, on <em>one screen.</em></h2>
            <Browser url="militaryvoices.io/host/dashboard" src={IMG("ui-dashboard.jpg")} className="dshot" />
            <div className="dfade" />
            <Folio n={4} name="Your dashboard" side="l" />
          </section>
          <section className="pg pad dark dash-r">
            <p className="deck">Sign in and it's all here: the accounts you've connected, shortcuts to what you use most, and every show, recording, clip and post you've made. Ask Alex from the box at the top.</p>
            <p className="cap">Your dashboard, pictured with a sample show.</p>
            <Browser url="militaryvoices.io/host/dashboard" src={IMG("ui-dashboard.jpg")} className="dshot" />
            <div className="dfade" />
            <Folio n={5} name="Your dashboard" side="r" />
          </section>
        </Frame>

        {/* 6–7 · SmartLink */}
        <Frame w={1632} label="Pages 6 and 7: Social Bio Link">
          <section className="pg full" id="p6">
            <img className="photo" src={IMG("smartlink.jpg")} alt="" style={{ objectPosition: "40% 50%" }} />
            <div className="grad" />
            <p className="pcap">One link for a business card, a profile and the last line of every episode. <span>Illustrative photograph.</span></p>
            <div className="folio light"><span><b>6</b> &nbsp; Social Bio Link</span><span>Military Voices · Creator Edition</span></div>
          </section>
          <section className="pg pad">
            <div className="kicker">Social Bio Link</div>
            <h2 className="hd" style={{ fontSize: 74 }}>Everything you make, behind one <em>shareable link.</em></h2>
            <p className="deck">Put it in every bio and say it at the end of every episode. It holds your show, your links and your latest episodes, and gives every listener a way to reach you.</p>
            <div className="urlrow"><div className="url">militaryvoices.io/<span>yourshow</span></div><span className="tag">Free on every plan</span></div>
            <div className="sl-body">
              <div className="phones">
                <div className="dev d1"><div className="island" /><img src={IMG("ui-sl-top.jpg")} alt="" /></div>
                <div className="dev d2"><div className="island" /><img src={IMG("ui-sl-episodes.jpg")} alt="" /></div>
              </div>
              <div className="feat">
                <div><h4>Ask my show</h4><p>Listeners ask a question and get an answer from your own episodes, any time of day.</p></div>
                <div><h4>Say hello in your own voice</h4><p>A talking intro of up to 45 seconds greets everyone who opens your link.</p></div>
                <div><h4>Your photo, studio-ready</h4><p>Cutout lifts you off any background, so you look like you were shot in a studio.</p></div>
                <p className="cap" style={{ marginTop: 12 }}>Social Bio Link pictured with a sample show.</p>
              </div>
            </div>
            <Folio n={7} name="Social Bio Link" side="r" />
          </section>
        </Frame>

        {/* 8–9 · Show website */}
        <Frame w={1632} label="Pages 8 and 9: your show's website">
          <section className="pg pad" id="p8">
            <div className="kicker">Your show's website</div>
            <h2 className="hd">Your show gets its own <em>website.</em></h2>
            <p className="deck">Every Social Bio Link comes with a free website for your podcast. It builds itself from your feed, and every episode gets a page of its own.</p>
            <div className="urlrow"><div className="url">militaryvoices.io/yourshow/<span>show</span></div><span className="tag">Free with Social Bio Link</span></div>
            <div className="feat" style={{ marginTop: 34 }}>
              <div><h4>A page for every episode</h4><p>Notes on every page, with the transcript and clips when you have them.</p></div>
              <div><h4>One player, page to page</h4><p>Listeners press play and keep listening as they move around your site.</p></div>
              <div><h4>A way in for guests</h4><p>A "Be a guest" form, so the next interview can find you.</p></div>
              <div><h4>Ready for search</h4><p>Your show and episode pages are listed for search engines to find.</p></div>
            </div>
            <Folio n={8} name="Your show's website" side="l" />
          </section>
          {/* Andrew, 29 Nov: a white page here, so the dark site screenshot stands apart from page 8. */}
          <section className="pg white site-right">
            <Browser url="militaryvoices.io/thelongwatch/show" src={IMG("ui-site.jpg")} />
            <p className="cap" style={{ marginTop: 14 }}>A show website, pictured with a sample show.</p>
            <p className="big">Built from what you already have: <em>your Social Bio Link, your feed, your clips and your&nbsp;transcripts.</em></p>
            <Folio n={9} name="Your show's website" side="r" />
          </section>
        </Frame>

        {/* 10–11 · Your studio */}
        <Frame w={1632} label="Pages 10 and 11: your studio">
          <section className="pg pad" id="p10">
            <div className="kicker">Your studio</div>
            <h2 className="hd xl">Your guest is <em>one link</em> away.</h2>
            <p className="deck">You get your own online studio, built into MilitaryVoices.io, to record or go live. There's no app to install and no account to make: send one link and your guest joins you, right in their browser.</p>
            <div className="steps" style={{ marginTop: 36 }}>
              <div><h4>Press Invite guests</h4><p>Your studio copies its link. Send it by text or email.</p></div>
              <div><h4>They open it</h4><p>They check their camera and mic, type their name and press Join.</p></div>
              <div><h4>Keep them backstage</h4><p>They can hear you, and unmute to talk to you, but they're not in the show yet.</p></div>
              <div><h4>Bring them on stage</h4><p>One press, and they're in the recording and the live show.</p></div>
            </div>
            <div className="before"><span className="tag">Before the show</span><p><b>Invite a guest</b> from your Guests page. They answer a few questions and send the photo they want shown.</p></div>
            <Folio n={10} name="Your studio" side="l" />
          </section>
          {/* Andrew, 29 Nov: the guest photo behind the screenshot is gone; the studio itself leads the page. */}
          <section className="pg dark st-right">
            <Browser url="militaryvoices.io/my-studio" src={IMG("ui-studio.jpg")} />
            <p className="cap phcap">The studio, pictured with sample guests.</p>
            <div className="inside">
              <h3>Also inside your studio</h3>
              <ul>
                <li><b>Up to 9 people on screen</b>A full panel, side by side, from anywhere.</li>
                <li><b>Go live and record at once</b>YouTube, plus up to six streaming keys.</li>
                <li><b>Scenes and your look</b>Up to 9 scenes, your logo, banners and background.</li>
                <li><b>Backstage for guests</b>They wait off camera until you bring them on.</li>
                <li><b>Slides and screen share</b>Share your screen with sound, or slides up to 60 pages.</li>
                <li><b>A teleprompter</b>Up to 50 scripts, on screen while you talk.</li>
                <li><b>Saved as you go</b>Every show is in your Library the moment you stop.</li>
                <li><b>Free to start</b>Every account includes Studio hours each month.</li>
              </ul>
            </div>
            <Folio n={11} name="Your studio" side="r" />
          </section>
        </Frame>

        {/* 12–13 · Alex and your guide */}
        <Frame w={1632} label="Pages 12 and 13: Alex and your own guide">
          <section className="pg night alex-l" id="p12">
            <div className="kicker">Meet Alex</div>
            <h2 className="hd l">Your SI <em>producer.</em></h2>
            <p className="deck" style={{ maxWidth: 560 }}>Alex is the superintelligence, or SI, built into MilitaryVoices.io. Alex runs our live shows, so you can think about your guest, not the clock.</p>
            <div className="por"><img src="/mag/alex-portrait.jpg" alt="Alex, the MilitaryVoices SI producer" /></div>
            <div className="side">
              <div><h4>On the air with you</h4><p>{radioOn ? "On MilitaryVoices Radio and at our events," : "At our events,"} Alex introduces you and keeps the hand-offs moving.</p></div>
              <div><h4>A check before you go on</h4><p>Guests check their camera and mic with Alex first.</p></div>
              <div><h4>Ask Alex, any time</h4><p>Type what you'd like to do, and Alex answers in plain words.</p></div>
            </div>
            <Folio n={12} name="Alex" side="l" />
          </section>
          <section className="pg pad">
            <div className="kicker">And a guide for every account</div>
            <h2 className="hd m">Your own guide, with a face and a <em>voice.</em></h2>
            <p className="deck">Every account can pick its own SI guide. Ask how to do anything, and your guide points you to it.</p>
            <div className="guides">
              {GUIDE_FACES.map(([id, name]) => (
                <figure key={id}><img src={`/guides/${id}-older.webp`} alt="" /><figcaption>{name}</figcaption></figure>
              ))}
            </div>
            <div className="before"><span className="tag">Pick yours</span><p>Six guides, each with a <b>younger and an older look</b> and a voice of their own. Change your guide any time.</p></div>
            <Folio n={13} name="Your guide" side="r" />
          </section>
        </Frame>

        {/* 14–15 · Ads */}
        <Frame w={1632} label="Pages 14 and 15: advertisements">
          <Ad src="ad-yvb-served.jpg" alt="YourVABenefits: you served, you earned it" id="p14" />
          <Ad src="ad-zoom.jpg" alt="Connect Zoom to MilitaryVoices.io" />
        </Frame>

        {/* 16–17 · However you record */}
        <Frame w={1632} label="Pages 16 and 17: however you record">
          <section className="pg full" id="p16">
            <img className="photo" src={IMG("zoom.jpg")} alt="" style={{ objectPosition: "64% 50%" }} />
            <div className="grad" />
            <p className="pcap">Already recording on Zoom? Connect it once. <span>Illustrative photograph.</span></p>
            <div className="folio light"><span><b>16</b> &nbsp; However you work</span><span>Military Voices · Creator Edition</span></div>
          </section>
          <section className="pg pad">
            {/* Andrew, 29 Nov: simpler. Keep your host and your streaming tools; we pull the recordings in, then the clips. */}
            <div className="kicker">However you work</div>
            <h2 className="hd m">Keep the tools you use. We'll do the <em>rest.</em></h2>
            <p className="deck">You don't have to switch anything to start. Keep your podcast host and your streaming setup, and send your recordings our way for clips, a clean episode and posts.</p>
            {/* The desk photo, moved here from the old page 3 letter (Andrew, 29 Nov: "use it on another page"). */}
            <figure className="inset"><img src={IMG("desk.jpg")} alt="" /><figcaption>Illustrative photograph</figcaption></figure>
            <div className="ruled c2" style={{ marginTop: "auto" }}>
              <div><h4>Your host, or ours</h4><p>Stay with Buzzsprout, Podbean or Spotify for Creators, and we read your feed. Or let us host your show, free.</p></div>
              <div><h4>StreamYard, OBS or Restream</h4><p>Keep streaming the way you do. Add us as a custom RTMP destination, and every show records to us too.</p></div>
              <div><h4>Zoom, straight in</h4><p>Connect Zoom once, and every cloud recording comes in on its own.</p></div>
              <div><h4>Then the clips</h4><p>Whatever lands with us can become captioned clips and a clean episode. Turn the page.</p></div>
            </div>
            <Folio n={17} name="However you work" side="r" />
          </section>
        </Frame>

        {/* 18–19 · Pōstify (Andrew via PM and LIVE, 30 Nov: "Let's just make it up. Just build it."). Example screens built as UI, not
            captured: a made-up show (The Long Ruck), made-up people (generated photographs, no real faces) and sample numbers,
            each screen marked Sample. Built from scratchpad mock.mjs; the caption-style row follows his reference. */}
        <Frame w={1632} label="Pages 18 and 19: Pōstify">
          <section className="pg pad" id="p18">
            <div className="kicker">Pōstify</div>
            <h2 className="hd l">One episode. Every <em>shape.</em></h2>
            <p className="deck">Here it is on a made-up show: a 38-minute video interview with an Army veteran. Pōstify cleans it, picks the moments and cuts the clips on its <span className="nw">own.</span></p>
            <Browser url="militaryvoices.io/postify" src={IMG("ex-editor.jpg")} className="ex-ed" />
            <p className="cap" style={{ marginTop: 14 }}>The episode in Pōstify, with the ums, false starts and dead air marked and taken out. Your original stays as it was. A sample screen: the show, the people and the numbers are made <span className="nw">up.</span></p>
            <Folio n={18} name="Pōstify" side="l" />
          </section>
          <section className="pg pad white">
            <h3 className="ex-h">Six clips, cut on their <span className="nw">own.</span></h3>
            <img className="shot" src={IMG("ex-film.jpg")} alt="Six clips from the sample episode, each with its title, the show's name and word-by-word captions" />
            <h3 className="ex-h two">Then pick how the captions <span className="nw">look.</span></h3>
            <img className="shot" src={IMG("ex-styles.jpg")} alt="Five caption styles on one clip, Headline picked, above the controls for color, font, size, words per line, position, outline and animation" />
            <p className="cap" style={{ marginTop: 14 }}>Every clip comes in 9:16, 1:1 and 16:9, with its title, the show's name and word-by-word captions in your colors. Sample <span className="nw">screens.</span></p>
            <Folio n={19} name="Pōstify" side="r" />
          </section>
        </Frame>

        {/* 20–21 · Social media */}
        <Frame w={1632} label="Pages 20 and 21: social media">
          <section className="pg full" id="p20">
            <img className="photo" src={IMG("social.jpg")} alt="" style={{ objectPosition: "50% 50%" }} />
            <div className="grad" />
            <p className="pcap">Planned on Sunday. Posted all week. <span>Illustrative photograph.</span></p>
            <div className="folio light"><span><b>20</b> &nbsp; Social media</span><span>Military Voices · Creator Edition</span></div>
          </section>
          <section className="pg pad">
            <div className="kicker">Social media</div>
            <h2 className="hd xl">Post it <em>once.</em></h2>
            <p className="deck">Connect your accounts once, then post or schedule every clip from one place, across Instagram, TikTok, YouTube, X, LinkedIn, Facebook and Threads.</p>
            {/* Andrew via PM and LIVE, 30 Nov: the clip's results card, made up like pp 18–19 (sample numbers, marked Sample). */}
            <img className="shot ex-card" src={IMG("ex-card.jpg")} alt="One clip's results: the vertical clip with its captions beside views, likes, comments and engagement, the YouTube, Instagram and X tabs, its title, description and the full episode" />
            <p className="cap" style={{ marginTop: 12 }}>One clip after it went out: views, likes and comments on each network, beside the full episode it came from. Sample numbers from a made-up <span className="nw">show.</span></p>
            <div className="ruled c3" style={{ marginTop: "auto" }}>
              <div><h4>Plan the week</h4><p>Schedule clips on the calendar, and they go out on their own.</p></div>
              <div><h4>See what worked</h4><p>See how every post did, network by network.</p></div>
              <div><h4>Connect once</h4><p>Link each account one time, and every clip can go out from here.</p></div>
            </div>
            <Folio n={21} name="Social media" side="r" />
          </section>
        </Frame>

        {/* 22–23 · Hosting */}
        <Frame w={1632} label="Pages 22 and 23: hosting">
          <section className="pg pad" id="p22">
            <div className="kicker">Hosting</div>
            <h2 className="hd l">Your feed. Your <em>rules.</em></h2>
            <p className="deck">We host your show and its feed, free on every plan, and list it in the MilitaryVoices directory. Publish once, and you're in the apps your listeners already use.</p>
            <div className="apps">
              {["Apple Podcasts", "Spotify", "Amazon Music and Audible", "iHeartRadio", "YouTube Music", "Pocket Casts", "TuneIn", "Deezer", "Player FM", "Castbox", "Podcast Index, which feeds dozens more", "We walk you through each one"].map((a) => <span key={a} style={a.startsWith("We walk") ? { color: "var(--gold-ink)", fontWeight: 600 } : undefined}>{a}</span>)}
            </div>
            <div className="ruled c3" style={{ marginTop: "auto" }}>
              <div><h4>Counts you can trust</h4><p>A download counts once per listener a day, and bots don't count.</p></div>
              <div><h4>Move in, keep your listeners</h4><p>Bring your show from another host with every episode.</p></div>
              <div><h4>Your history comes too</h4><p>Bring your past numbers from Spotify and Buzzsprout.</p></div>
            </div>
            <Folio n={22} name="Hosting" side="l" />
          </section>
          <section className="pg full">
            <img className="photo" src={IMG("listener.jpg")} alt="" style={{ objectPosition: "50% 50%" }} />
            <div className="grad" />
            <p className="pcap">Wherever they listen, your show is there. <span>Illustrative photograph.</span></p>
            <div className="folio light"><span>Military Voices · Creator Edition</span><span>Hosting &nbsp; <b>23</b></span></div>
          </section>
        </Frame>

        {/* 24–25 · Ads */}
        <Frame w={1632} label="Pages 24 and 25: advertisements">
          <Ad src="ad-smartlink.jpg" alt="Social Bio Link: one link for everything you make">
            {/* The brands media kit isn't live yet (BRANDS_LIVE is false). */}
            <span className="soon" style={{ right: "7.4%", top: "68.9%" }}>Coming soon</span>
            <p className="soonnote">Coming soon: the brands media kit is on our roadmap and isn't available yet. Everything else here is live today.</p>
          </Ad>
          <Ad src="ad-yvb-buddy.jpg" alt="YourVABenefits: write a VA buddy letter" />
        </Frame>

        {/* 26–27 · Discovery */}
        <Frame w={1632} label="Pages 26 and 27: Discovery">
          <section className="pg pad dark2" id="p26">
            <div className="kicker">Discovery</div>
            <h2 className="hd">Find your next guest, partner or <em>sponsor.</em></h2>
            <p className="deck">Search in plain English. Every profile shows real reach, audience quality and brand history, so you know who is really listening before you reach out.</p>
            <Browser url="militaryvoices.io/discover" src={IMG("ui-discover-hero.jpg")} style={{ marginTop: 40 }} />
            <p className="cap" style={{ marginTop: 14 }}>militaryvoices.io/discover, pictured with a sample creator.</p>
            <Folio n={26} name="Discovery" side="l" />
          </section>
          <section className="pg pad">
            <div className="kicker">For creators</div>
            <h2 className="hd s">Ask like you'd ask a <em>friend.</em></h2>
            <p className="deck">"Army veterans in outdoors and hunting" comes back as a ranked list, with the real numbers behind each name.</p>
            <Browser url="militaryvoices.io/discover" src={IMG("ui-discovery.jpg")} className="bleed-r" style={{ marginTop: 30 }} />
            <p className="cap" style={{ marginTop: 12 }}>Sample profiles and figures, for illustration.</p>
            <div className="ruled c2" style={{ marginTop: "auto" }}>
              <div><h4>Book a guest</h4><p>Find people who've been guests on other podcasts in your field.</p></div>
              <div><h4>Be a guest</h4><p>Find the shows that take guests like you.</p></div>
              <div><h4>Try it free</h4><p>Every free account includes 3 searches and 3 full profiles.</p></div>
              <div><h4>Verified creators</h4><p>Creators who've been on a MilitaryVoices event lineup, with their real numbers.</p></div>
            </div>
            <Folio n={27} name="Discovery" side="r" />
          </section>
        </Frame>

        {/* 28–29 · Your own numbers (Andrew, 29 Nov: these pages are about the creator getting their own data, or bringing it with them,
            shown on a real profile: Brittinie Wick's, as Discovery showed it on 29 Nov 2026). Bring-in claims are HelpStats.tsx's: the
            Spotify for Creators upload and the Buzzsprout key. */}
        <Frame w={1632} label="Pages 28 and 29: your own numbers">
          <section className="pg pad dark2 bw-l" id="p28">
            <div className="kicker">Your own numbers</div>
            <h2 className="hd l">Your numbers, in your <em>hands.</em></h2>
            <p className="deck">Brands ask creators for proof. Here you can open your own full profile, the same one a brand sees: your real reach, and who is really listening.</p>
            <Browser url="militaryvoices.io/discover" src={IMG("ui-bw-signals.jpg")} className="bw-shot" />
            <p className="cap bw-cap">Brittinie Wick, an Air Force veteran and host of Women Serve Too, as Discovery shows her. Real figures, November 2026.</p>
            <Folio n={28} name="Your own numbers" side="l" />
          </section>
          {/* Andrew, 29 Nov: the whole Discovery screen here, and the nine sections every profile holds; no stats-import copy. */}
          <section className="pg bw-r">
            <div className="bw-top"><img src={IMG("ui-bw-audience.jpg")} alt="Brittinie Wick's Audience quality section in Discovery" /></div>
            <div className="bw-band">
              <div className="kicker">Know your worth</div>
              <h3 className="bw-h">And know what to charge <span className="nw">a brand.</span></h3>
              <p className="bw-sub">Your profile works out what to ask for one sponsored post, and shows how it got there.</p>
              {/* Worked out with lib/worth.ts (Know your worth, live 29 Nov): 3,200 typical Reel views × $130 per 1,000, OpenSponsorship's paid deals; feed post ÷ 1.25 and Story × 0.5 (Later). */}
              <div className="kyw">
                <div><small>Reel</small><b>$416</b><span>$381–$448</span></div>
                <div><small>Feed post</small><b>$333</b><span>$305–$358</span></div>
                <div><small>Story</small><b>$166</b><span>$152–$179</span></div>
              </div>
              <p className="kyw-math"><b>How we got $416:</b> 3,200 typical Reel views × $130 per 1,000 views, what brands paid in 1,527 <span className="nw">real deals (OpenSponsorship).</span></p>
              <p className="cap" style={{ marginTop: 8 }}>An example: a creator with 25,000 Instagram followers. A starting point for the conversation, not a quote.</p>
              <div className="nine2">
                <h4>Nine sections on every profile</h4>
                <ol>{OWN_SECTIONS.map(([t], k) => <li key={t}><i>{String(k + 1).padStart(2, "0")}</i>{t}</li>)}</ol>
              </div>
            </div>
            <Folio n={29} name="Your own numbers" side="r" />
          </section>
        </Frame>

        {/* 30–31 · National Military Podcast Day */}
        <Frame w={1632} label="Pages 30 and 31: National Military Podcast Day">
          <section className="pg pad dark2" id="p30">
            <img className="nmpd" src="/nmpd-logo.png" alt="National Military Podcast Day" />
            <div className="kicker">Live, all day</div>
            <h2 className="hd m" style={{ maxWidth: 520 }}>National Military Podcast <em>Day.</em></h2>
            <p className="deck">On Monday, October 5, 2026, military and veteran podcasts went out live, back to back, from 7 am to 11 pm Eastern.</p>
            <div className="mstats">
              <div><strong>32</strong><span>live segments, 30 minutes each</span></div>
              <div><strong>16</strong><span>hours nonstop</span></div>
              <div><strong>1</strong><span>SI co-host, Alex</span></div>
            </div>
            {/* Andrew, 29 Nov: say plainly what we did, and why it matters. */}
            <ul className="mlist">
              <li>Each show handed straight to the next, live on air, from 7 am to 11 pm Eastern.</li>
              <li>Alex, our SI co-host, introduced every show and kept the hand-offs moving.</li>
            </ul>
            <div className="why">
              <h4>Why it matters</h4>
              <p>It shows that live distribution like this can run on very little overhead, so more stories get told without a high cost to the host or the podcaster.</p>
            </div>
            <div className="signoff">
              <q>Thank you to every podcaster who took the stage today… But most of all, thank you, the viewer, for taking the time to listen to a military voice.</q>
              <small>Alex · SI co-host, signing off</small>
            </div>
            <Folio n={30} name="National Military Podcast Day" side="l" />
          </section>
          <section className="pg pad">
            <div className="kicker">The voices of the day</div>
            <h2 className="hd m">Faces of the <em>day.</em></h2>
            <div className="faces">
              {FACES.map((n, i) => <img key={n} src={IMG(`faces/${String(i + 1).padStart(2, "0")}.jpg`)} alt={n} title={n} />)}
            </div>
            <p className="cap" style={{ marginTop: 16 }}>{FACES.join(" · ")}.</p>
            <Folio n={31} name="National Military Podcast Day" side="r" />
          </section>
        </Frame>

        {/* 32–33 · The award */}
        <Frame w={1632} label="Pages 32 and 33: Excellence in Storytelling">
          <section className="pg dark" id="p32" style={{ display: "flex", flexDirection: "column" }}>
            <div className="win-ph"><img src="/home/onair-rachel.jpg" alt="Rachel Oswalt on air on National Military Podcast Day" /></div>
            <div className="win-pad">
              <div className="kicker">National Military Podcast Day · Award</div>
              <h2 className="hd m">Excellence in <em>Storytelling.</em></h2>
              <div className="win-name">Rachel Oswalt</div>
              <p className="win-show">Navy veteran and host of Your Story Doesn't End Here, the military mental health podcast.</p>
              <div className="wq">
                <q>I was simultaneously avoiding myself, and I did that for years after leaving the military, and it felt like such a good thing for me.</q>
                <small>Rachel Oswalt, on air</small>
              </div>
            </div>
            <Folio n={32} name="Award" side="l" />
          </section>
          <section className="pg pad award-r">
            <img className="plaque" src="/email/award-plaque-cutout.png" alt="The 2026 Excellence in Storytelling plaque" />
            <p className="citation">Rachel Oswalt, Navy veteran and host of Your Story Doesn't End Here, returned after a long hiatus to speak with unscripted honesty about intention, dopamine-chasing, identity, and why healing could not happen in the environment that hurt her.</p>
            <p className="citation">Rather than announcing a comeback, she shared the lessons behind her silence. Her willingness to reflect openly, and to connect her personal reckoning to a broader conversation about belonging in the veteran community, made this segment stand out.</p>
            <div className="qr">
              <div className="code" dangerouslySetInnerHTML={{ __html: qrAward }} />
              <div><h4>Hear <span className="nw">her segment</span></h4><p>Scan, or go to <b>militaryvoices.io/s/36</b></p></div>
            </div>
            <Folio n={33} name="Award" side="r" />
          </section>
        </Frame>

        {/* 34–35 · Keepsake and Events */}
        <Frame w={1632} label="Pages 34 and 35: the keepsake magazine and member events">
          <section className="pg pad" id="p34">
            <div className="kicker">The keepsake magazine</div>
            <h2 className="hd m">VOICES of the <em>Military.</em></h2>
            <p className="deck">Every show from National Military Podcast Day in one keepsake edition, with a player for each episode. Free to read.</p>
            <div className="urlrow"><div className="url">militaryvoices.io/<span>magazine</span></div></div>
            <img className="kp-cover" src="/home/voices-cover.jpg" alt="The cover of VOICES of the Military" />
            <Folio n={34} name="The keepsake" side="l" />
          </section>
          {/* Andrew, 29 Nov: Events has to jump out. A dark page against the keepsake, one big promise, four plain facts. */}
          <section className="pg dark ev-page" id="p35" style={{ display: "flex", flexDirection: "column" }}>
            <div className="half-ph"><img src={IMG("event.jpg")} alt="" style={{ objectPosition: "50% 50%" }} /><span className="ev-cap">Illustrative photograph</span></div>
            <div className="half-pad" style={{ display: "flex", flexDirection: "column", flex: 1 }}>
              <div className="kicker">Events · Free on every account</div>
              <h2 className="hd m">Your event, live the day you make <em>it.</em></h2>
              <p className="deck">Make an event from your dashboard and share it the same day. Host it yourself or bring a lineup, online or in a room full of people.</p>
              <div className="ruled c2" style={{ marginTop: "auto" }}>
                <div><h4>Just you, or a lineup</h4><p>Host it yourself, or bring a lineup of guests.</p></div>
                <div><h4>Online or in person</h4><p>A live show from anywhere, or a room full of people.</p></div>
                <div><h4>No waiting for review</h4><p>It's live the moment you create it.</p></div>
                <div><h4>Links you can track</h4><p>Every link you share counts its clicks.</p></div>
              </div>
            </div>
            <Folio n={35} name="Events" side="r" />
          </section>
        </Frame>

        {/* 36–37 · Radio */}
        {radioOn && <Frame w={1632} label="Pages 36 and 37: MilitaryVoices Radio">
          <section className="pg full" id="p36">
            <img className="photo" src={IMG("radio.jpg")} alt="" style={{ objectPosition: "62% 50%" }} />
            <div className="grad" />
            <p className="pcap">Book a slot, send your guests a link, and go on the air. <span>Illustrative photograph.</span></p>
            <div className="folio light"><span><b>36</b> &nbsp; Radio</span><span>Military Voices · Creator Edition</span></div>
          </section>
          <section className="pg pad dark">
            <div className="kicker">MilitaryVoices Radio</div>
            <h2 className="hd xl">Get on the <em>air.</em></h2>
            <p className="deck">MilitaryVoices Radio is our live station for military and veteran voices. It runs weekdays from 7 am to 10 pm Eastern, and every slot is a show of your own, produced by Alex.</p>
            <div className="slots">
              <div><strong>30<small>minutes</small></strong><p>24 of them live, with an intro and a thank-you.</p></div>
              <div><strong>60<small>minutes</small></strong><p>54 of them live, for a longer conversation.</p></div>
            </div>
            <div className="steps" style={{ marginTop: 30 }}>
              <div><h4>Pick a slot</h4><p>See the next dates and open slots at militaryvoices.io/radio/book.</p></div>
              <div><h4>Send your guests their link</h4><p>They join from their browser, with nothing to install.</p></div>
              <div><h4>Alex checks everyone in</h4><p>Camera and mic, before anyone goes on.</p></div>
              <div><h4>You're on the air</h4><p>Listeners tune in at militaryvoices.io/radio.</p></div>
            </div>
            {/* Andrew, 29 Nov: say much more about the station itself. */}
            <div className="ruled c3" style={{ marginTop: 30 }}>
              <div><h4>On air since November 16</h4><p>The station opened on November 16, 2026, with a launch week of live shows.</p></div>
              <div><h4>Live or recorded</h4><p>Go on live, or send a recorded episode to play in your slot, with Alex's intro and outro.</p></div>
              <div><h4>Never dead air</h4><p>When no one is booked, replays from National Military Podcast Day fill the time.</p></div>
            </div>
            <div className="onair" style={{ marginTop: "auto" }}><i />Free during the beta · Share it: militaryvoices.io/radio</div>
            <Folio n={37} name="Radio" side="r" />
          </section>
        </Frame>}

        {/* 38–43 · Features (Andrew, 29 Nov: three Wired-style SI articles, picked from the pitches). Every claim is something on these pages
            or live on the platform today; no invented numbers, and the people in the photographs were created for this issue. */}
        <Frame w={1632} label={`Pages ${pn(38)} and ${pn(39)}: The producer who never sleeps`}>
          <section className="pg full ft-hero" id={`p${pn(38)}`}>
            <img className="photo" src={IMG("feat-night.jpg")} alt="" style={{ objectPosition: "50% 30%" }} />
            <div className="grad" />
            <div className="ft-big">
              <div className="kicker">Feature · Superintelligence</div>
              <h2>The producer who <span className="nw">never <em>sleeps.</em></span></h2>
              <p>Big shows have a producer to book the guests, watch the clock and write it all up afterward. Small shows had the host, on their own. Now they have superintelligence, or SI.</p>
            </div>
            <p className="pcap" style={{ top: 40, bottom: "auto" }}><span>Illustrative photograph.</span></p>
            <div className="folio light"><span><b>{pn(38)}</b> &nbsp; Feature</span><span>Military Voices · Creator Edition</span></div>
          </section>
          <section className="pg pad white ft-txt">
            <p className="ft-pull">Speed is the machine's job. Judgment stays with the person whose name is on the show.</p>
            <div className="ft-body">
              <p>Every podcast that sounds effortless has someone behind it doing the unglamorous work. Somebody books the guest and sends the link. Somebody checks the mic before the red light goes on, keeps an eye on the clock, writes the notes afterward and turns an hour of talk into something people will find. On a network show, that somebody is a producer. On most military and veteran shows, it's the host, after a full day of everything else.</p>
              <p>That's the work MilitaryVoices.io hands to Alex, our SI producer. {radioOn ? "On MilitaryVoices Radio," : "At our events,"} Alex checks every guest's camera and mic before they go on, introduces the show and keeps the hand-offs moving. The clock never cuts anyone off: the show moves on when the host is done.</p>
              <p>Then the recording stops, and the second shift starts. Pōstify writes the transcript, finds the moments that stand on their own and cuts them into captioned clips in three shapes. It cleans the ums, false starts and dead air out of a copy of the episode. Your show's website gets a page for it, with the notes, the transcript and the clips.</p>
              <p>What SI doesn't do is publish without asking. Clips wait in Pōstify until you've looked at them, and nothing goes to your social accounts without your say.</p>
              <p>And when it's late and you can't find a setting, Ask Alex sits at the top of your dashboard. Type what you want to do, and the answer comes back in plain words.</p>
              <p className="end">The producer who never sleeps doesn't replace the host. It's how the host gets some sleep.</p>
            </div>
            <div className="ruled c3">
              <div><h4>Before the show</h4><p>Guests check their camera and mic with Alex.</p></div>
              <div><h4>After the show</h4><p>A transcript, clips and a clean episode, made for you.</p></div>
              <div><h4>Before it goes out</h4><p>You look first. Nothing posts without your say.</p></div>
            </div>
            <Folio n={pn(39)} name="The producer who never sleeps" side="r" />
          </section>
        </Frame>

        <Frame w={1632} label={`Pages ${pn(40)} and ${pn(41)}: Every episode, every shape`}>
          <section className="pg pad white ft-open" id={`p${pn(40)}`}>
            <div className="kicker">Feature · One recording</div>
            <h2 className="hd m">Every episode, every <em>shape.</em></h2>
            <p className="deck">A recording used to become one file and one link. Now the same hour can be a feed, a website, a week of clips and an answer to a listener's question.</p>
            <div className="ft-body" style={{ marginTop: 26 }}>
              <p>For most of podcasting's history, an episode had one shape: an audio file in a feed. You uploaded it, shared a link and hoped. The people who might have loved it scrolled past, because an hour of audio asks a lot of a stranger on a phone.</p>
              <p>Clips changed that. A short moment with good captions asks for almost nothing, and it travels where the full episode never would. The catch was the work: someone had to find the moment, cut it, caption it word by word and resize it for every platform.</p>
              <p>On MilitaryVoices.io, the recording can come from your studio, from Zoom, from StreamYard, OBS or Restream, or from the podcast host you already use. Pōstify finds the strongest moments and cuts them vertical, square and wide, with word-by-word captions and music from our library if you want it. It makes a clean copy of the episode as MP3 and MP4, and never touches your original.</p>
              <p>Then the episode goes out in every shape at once. The feed carries it to Apple Podcasts, Spotify and the other apps. Your show's website gives it a page, ready for search engines. The Social media page posts or schedules the clips, and on your Social Bio Link, Ask my show answers listeners' questions from your own episodes.</p>
              <p className="end">The story doesn't change. It just gets more ways in.</p>
            </div>
            <Folio n={pn(40)} name="Every episode, every shape" side="l" />
          </section>
          <section className="pg full ft-photo">
            <img className="photo" src={IMG("feat-shapes.jpg")} alt="" style={{ objectPosition: "50% 40%" }} />
            <div className="grad" />
            <p className="pcap"><span>Illustrative photograph.</span></p>
            <div className="ft-card">
              <h4>One recording becomes</h4>
              <ul>
                <li>An episode in every podcast app</li>
                <li>A web page with its transcript</li>
                <li>Captioned clips in 9:16, 1:1 and 16:9</li>
                <li>A clean episode, as MP3 and MP4</li>
                <li>Posts on seven social networks</li>
                <li>Answers for your listeners</li>
              </ul>
            </div>
            <div className="folio light"><span>Military Voices · Creator Edition</span><span>Feature &nbsp; <b>{pn(41)}</b></span></div>
          </section>
        </Frame>

        <Frame w={1632} label={`Pages ${pn(42)} and ${pn(43)}: Found in the noise`}>
          <section className="pg pad dark2 ft-type" id={`p${pn(42)}`}>
            <div className="kicker">Feature · Discovery</div>
            <div className="ft-num">800M+</div>
            <p className="ft-numcap">creator profiles across Instagram, YouTube, TikTok, X and Twitch, read by superintelligence, or SI.</p>
            <h2 className="hd">Found in the <em>noise.</em></h2>
            <p className="deck">The hard part isn't making something good. It's being found, and finding the right people to make it with.</p>
            <Folio n={pn(42)} name="Found in the noise" side="l" />
          </section>
          <section className="pg pad ft-txt">
            <p className="ft-pull">There's no algorithm for a good story. There's no excuse for one going unheard.</p>
            <div className="ft-body">
              <p>Ask a podcaster what's hardest and it's rarely the talking. It's the email to a guest who never answers, the sponsor who wants numbers you don't have, and the sense that the right listeners are out there, just not here.</p>
              <p>Most of that has been guesswork. A big following can be mostly bots, or people who stopped paying attention years ago. And the creators who would make perfect guests are spread across five platforms, under handles you'd never think to search.</p>
              <p>Discovery on MilitaryVoices.io turns the guessing into a search. It draws on more than 800 million creator profiles. You ask in plain English, SI comes back with a ranked list, and every profile shows real reach, audience quality and the brands a creator has worked with.</p>
              <p>For a host, that means finding guests who've already been on podcasts in your field, or the shows that take guests like you. For a sponsor, it means seeing how much of a following is real before spending a dollar, then finding more creators with an audience like it.</p>
              <p>Then the other half: being found. Every show we host is listed in the MilitaryVoices directory. Your show's website puts every episode where search engines can find it, with a Be a guest form for the next interview.</p>
              <p className="end">The noise isn't going anywhere. Now there's a way through it.</p>
            </div>
            <div className="ruled c2">
              <div><h4>Try it free</h4><p>3 searches and 3 full profiles on every free account.</p></div>
              <div><h4>Verified creators</h4><p>Creators from a MilitaryVoices event lineup carry their real numbers.</p></div>
            </div>
            <Folio n={pn(43)} name="Found in the noise" side="r" />
          </section>
        </Frame>

        {/* 44–45 · Ad and Start */}
        <Frame w={1632} label={`Pages ${pn(44)} and ${pn(45)}: an advertisement, and start in three steps`}>
          <Ad src="ad-yvb-itf.jpg" alt="YourVABenefits: protect your start date with an Intent to File" id={`p${pn(44)}`} />
          <section className="pg pad" id={`p${pn(45)}`}>
            <div className="kicker">Start today</div>
            <h2 className="hd m">Three steps to your first <em>show.</em></h2>
            <div className="big-steps">
              <div><h4>Make your free account</h4><p>Go to militaryvoices.io and press Start free. We email you a code to sign in, so there's no password to remember.</p></div>
              <div><h4>Set up your Social Bio Link</h4><p>Add your photo, your show and your links. Your link is live at militaryvoices.io/yourname.</p></div>
              <div><h4>Open your studio and invite your guest</h4><p>It's online and built in, with nothing to install. Press Invite guests, send the link, and press record.</p></div>
            </div>
            <div className="qr">
              {qrSvg}
              <div><h4>Scan to start free</h4><p>Or go to <b>militaryvoices.io</b> and press Start free.</p></div>
            </div>
            <Folio n={pn(45)} name="Start today" side="r" />
          </section>
        </Frame>

        {/* 46–47 · Military Voices LIVE (Andrew, 29 Nov: a sales article for organizations). Every line is from the LIVE plan session's fact pack:
            the service is described as how we produce an event, what isn't built yet is marked Coming, no organization is named as a client,
            there are no audience numbers and no price. */}
        <Frame w={1632} label={`Pages ${pn(46)} and ${pn(47)}: Military Voices LIVE, for organizations`}>
          <section className="pg dark live-l" id={`p${pn(46)}`}>
            <figure className="lv-ph"><img src={IMG("live-stage.jpg")} alt="" /><figcaption>Illustrative photograph</figcaption></figure>
            <div className="lv-pad">
              <div className="kicker">For organizations</div>
              <h2 className="lv-name">Military Voices <em>LIVE</em></h2>
              <p className="deck lv-body">We run your stage show start to finish. You bring two volunteers, the stage and the <span className="nw">chairs.</span></p>
              <div className="lv-trio">
                <img src={IMG("live-control.jpg")} alt="A producer at a switcher in a broadcast control room" />
                <img src={IMG(LIVE_STAGE_PHOTO)} alt="Two chairs on a convention exhibitor stage" />
                <img src={IMG("live-camera.jpg")} alt="A camera operator filming a stage in an expo hall" />
              </div>
              <h4 className="lv-studio">Produced from our remote <span className="nw">studio</span></h4>
            </div>
            <Folio n={pn(46)} name="Military Voices LIVE" side="l" />
          </section>
          <section className="pg pad live-r">
            <div className="kicker">How it works</div>
            <h2 className="hd s lv-hd">{LIVE_HEADLINE}</h2>
            <div className="lv-cards">
              {LIVE_CARDS.map(([t, d, soon], k) => (
                <div key={t} className={k === 5 ? "big" : undefined}>
                  <div className="lv-ch"><i>{String(k + 1).padStart(2, "0")}</i>{soon && <span className="lv-soon">Coming</span>}</div>
                  <h4>{t}</h4>
                  <p>{d}</p>
                </div>
              ))}
            </div>
            <div className="qr lv-cta">
              <div className="code" dangerouslySetInnerHTML={{ __html: qrPricing }} />
              <div><h4>Let's talk.</h4><p>Go to <b>militaryvoices.io/pricing</b> and press Contact us, or write to <b>hello@militaryvoices.ai</b>.</p></div>
            </div>
            <Folio n={pn(47)} name="Military Voices LIVE" side="r" />
          </section>
        </Frame>

        {/* 48–49 · Travel (Andrew, 29 Nov: Travel goes at the end) */}
        <Frame w={1632} label={`Pages ${pn(48)} and ${pn(49)}: Travel`}>
          <section className="pg full trav" id={`p${pn(48)}`}>
            <img className="photo" src={IMG("travel.jpg")} alt="" style={{ objectPosition: "50% 45%" }} />
            <div className="grad" />
            <div className="big">
              <div className="kicker">Travel</div>
              <h2>Perks for the <em>road.</em></h2>
            </div>
            <p className="pcap"><span>Illustrative photograph.</span></p>
            <div className="folio light"><span><b>{pn(48)}</b> &nbsp; Travel</span><span>Military Voices · Creator Edition</span></div>
          </section>
          <section className="pg pad tv-r">
            <div className="kicker">Travel</div>
            <h2 className="hd m">Find the best fares and hotels, with <em>SI.</em></h2>
            <p className="deck">Tell Travel where you're going. It finds flights and hotels for your trip and puts your military perk on every result. On every account, free.</p>
            <div className="nums tv-nums">
              <div><strong>15</strong><span>airlines</span></div>
              <div><strong>21</strong><span>hotel brands</span></div>
              <div><strong>10</strong><span>lodging programs</span></div>
            </div>
            <div className="tv-app">
              <div className="tv-bar">
                <div className="tv-status"><span>Veteran or retiree</span><span className="on">Active duty, Guard or Reserve</span></div>
                <div className="tv-tabs"><span className="on">Flights</span><span>Hotels</span></div>
              </div>
              <div className="tv-form">
                <span><small>From</small>Washington, DC area</span>
                <span><small>To</small>San Francisco</span>
                <span><small>Depart</small>Mar 15</span>
                <span><small>Return</small>Mar 21</span>
                <b>Find Flights</b>
              </div>
              <p className="tv-ex">Example: Washington, DC area → San <span className="nw">Francisco · Mar 15–21, 2027</span></p>
              {TRAVEL_ROWS.map((r) => (
                <div className="tv-row" key={r.price}>
                  <img className="tv-logo" src={`/logos/airlines/${r.iata}.svg`} alt={r.airline} />
                  <div className="tv-legs">
                    {r.legs.map(([t, d]) => <div key={t}><b>{t}</b><span>{d}</span></div>)}
                  </div>
                  <div className="tv-tags">{r.tags.map((t) => <span key={t} className={t === CALL_TAG ? "ask" : undefined}>{t}</span>)}</div>
                  <div className="tv-price"><b>${r.price}</b><span>round trip, bags included</span></div>
                </div>
              ))}
              <div className="tv-strip">
                <h5>Verified military benefits, airline by airline</h5>
                <div>{TRAVEL_LOGOS.map((c) => <img key={c} src={`/logos/airlines/${c}.svg`} alt={c} />)}</div>
              </div>
              <div className="tv-call">
                <i aria-hidden="true"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z" /></svg></i>
                <div>
                  <span className="lv-soon">Coming</span>
                  <h5>Pick up to 3 flights and we'll call for their military fare.</h5>
                  <p>When an airline's military fare is phone-only, our automated caller asks for it and reports back. It never books, pays or gives your details.</p>
                </div>
                <b>Have us call</b>
              </div>
            </div>
            <p className="cap tv-cap">Three of the 20 results from a real search on Dec 23, 2026: the lowest price from each of three airlines. Prices change. Check each perk's terms with the airline or <span className="nw">hotel.</span></p>
            <Folio n={pn(49)} name="Travel" side="r" />
          </section>
        </Frame>

        {/* 50 · Back cover: a full-page ad (Andrew, 29 Nov: concept M2, "Be heard.") */}
        <Frame w={816} keep label="Back cover">
          <section className="pg cover bk2">
            <div className="top">
              <div className="brand"><img src="/logo-wave.png" alt="" /><b>MilitaryVoices<span>.io</span></b></div>
              <div>Military Voices · Creator Edition</div>
            </div>
            <h2>Be <em>heard.</em></h2>
            <svg className="wave" viewBox="0 0 816 200" preserveAspectRatio="none" aria-hidden="true"><path d={WAVE_D} fill="none" stroke="#F0A71F" strokeWidth="3" strokeLinejoin="round" strokeLinecap="round" /></svg>
            <div className="sub">
              <p>The studio, the SI producer and the audience for military and veteran creators.<span>Start free at <b>militaryvoices.io</b></span></p>
              <div className="tile"><div dangerouslySetInnerHTML={{ __html: qr }} /><small>Scan to start</small></div>
            </div>
            <div className="foot"><span>Made for military-connected creators</span><span>militaryvoices.io</span></div>
          </section>
        </Frame>
      </main>
      {flip && <FlipView key={String(radioOn)} stackRef={stackRef} />}
    </div>
  );
}
