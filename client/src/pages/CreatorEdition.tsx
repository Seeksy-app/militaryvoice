import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import QRCode from "qrcode";

/**
 * VOICES · The Creator Edition (27 Nov 2026). A 32-page magazine about the platform, at /creator-edition.
 *
 * - On a computer the pages are drawn at print size (US Letter, 816 × 1056 CSS px) as spreads and scaled to fit.
 * - On a phone (≤760px) the same pages reflow into one column; the covers stay whole, scaled to the screen.
 * - ?print=1 waits for fonts and pictures and opens print; @page is 8.5in × 11in with no margin, one page per sheet.
 *   public/creator-edition.pdf is made from that print view with headless Chrome.
 *
 * Every number on these pages was checked against the code on 27 Nov 2026 (Pricing.tsx, shared/tokens.ts,
 * server/discovery.ts, server/socialTrial.ts, server/myStudio.ts, shared/militaryFares.ts, shared/militaryHotels.ts).
 * Change a price or a limit there and this page has to change with it. The people in the photographs are invented
 * (made on fal for this issue), and the product screens show sample shows, people and figures; the captions and
 * the colophon say so. Features that weren't live on 27 Nov (Brands kit, Family view, Travel calls, paid tickets,
 * the Studio ticker and music bed) are left out on purpose.
 */

const START_URL = "https://www.militaryvoices.ai/host/dashboard?start";
const IMG = (n: string) => `/edition/${n}`;

const CSS = String.raw`
@import url('https://fonts.googleapis.com/css2?family=Fraunces:ital,opsz,wght@0,9..144,300..900;1,9..144,300..900&display=block');
@page { size: 8.5in 11in; margin: 0; }
.ce { --paper:#F4F0E6; --paper2:#EBE5D7; --ink:#11131C; --muted:#5E6271; --rule:#D6CEBC; --navy:#000741; --navy2:#0B1B4F; --gold:#F0A71F; --gold-ink:#B87A00;
  --serif:'Fraunces', Georgia, serif; --sans:'General Sans','Inter',system-ui,sans-serif;
  background:#D9D4C9; color:var(--ink); font-family:var(--sans); min-height:100vh; -webkit-font-smoothing:antialiased; }
.ce *, .ce *::before, .ce *::after { box-sizing:border-box; margin:0; padding:0; }
.ce img { display:block; max-width:none; }
.ce h1, .ce h2, .ce h3, .ce h4, .ce .bal { text-wrap:balance; }
.ce p, .ce li { text-wrap:pretty; }

/* Top bar (screen only) */
.ce-bar { position:sticky; top:0; z-index:50; display:flex; align-items:center; justify-content:space-between; gap:16px; height:56px; padding:0 20px; background:rgba(244,240,230,.92); backdrop-filter:blur(10px); border-bottom:1px solid var(--rule); }
.ce-bar .t { display:flex; align-items:center; gap:10px; min-width:0; font:600 14px/1 var(--sans); white-space:nowrap; overflow:hidden; }
.ce-bar .t img { height:16px; width:auto; }
.ce-bar .t b { font-weight:600; }
.ce-bar .t span { color:var(--muted); font-weight:500; overflow:hidden; text-overflow:ellipsis; }
.ce-bar .a { display:flex; gap:8px; flex:none; }
.ce-btn { display:inline-flex; align-items:center; height:36px; padding:0 16px; border-radius:999px; font:600 13.5px/1 var(--sans); text-decoration:none; border:1px solid var(--ink); color:var(--ink); background:transparent; white-space:nowrap; }
.ce-btn.gold { background:var(--gold); border-color:var(--gold); color:#000741; }

/* The table the magazine lies on */
.ce-stack { display:flex; flex-direction:column; align-items:center; gap:44px; padding:40px 0 80px; }
.ce-frame { position:relative; width:calc(var(--w) * var(--s, 1) * 1px); height:calc(1056px * var(--s, 1)); }
.ce-sheet { display:flex; width:calc(var(--w) * 1px); transform:scale(var(--s, 1)); transform-origin:top left; box-shadow:0 30px 60px -20px rgba(20,16,8,.35), 0 8px 18px -6px rgba(20,16,8,.18); }

/* A page */
.pg { position:relative; width:816px; height:1056px; flex:none; overflow:hidden; background:var(--paper); }
.spread .pg:first-child::after { content:""; position:absolute; inset:0 0 0 auto; width:70px; background:linear-gradient(90deg, transparent, rgba(0,0,0,.10)); pointer-events:none; z-index:20; }
.spread .pg:last-child::before { content:""; position:absolute; inset:0 auto 0 0; width:50px; background:linear-gradient(270deg, transparent, rgba(0,0,0,.07)); pointer-events:none; z-index:20; }
.pad { display:flex; flex-direction:column; padding:64px 64px 96px; }
.grain { background-image:url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='240' height='240'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='.9' numOctaves='2' stitchTiles='stitch'/><feColorMatrix values='0 0 0 0 0.3  0 0 0 0 0.25  0 0 0 0 0.15  0 0 0 .05 0'/></filter><rect width='240' height='240' filter='url(%23n)'/></svg>"); }
.dark { background:var(--navy); color:#fff; }
.dark2 { background:radial-gradient(120% 80% at 80% 100%, #12286a 0%, #000741 55%, #00031f 100%); color:#fff; }
.site-navy { background:#04102b; color:#fff; }

/* Type */
.kicker { display:flex; align-items:center; gap:12px; font:600 12px/1 var(--sans); letter-spacing:.22em; text-transform:uppercase; color:var(--gold-ink); }
.kicker::before { content:""; width:28px; height:2px; background:var(--gold); }
.dark .kicker, .dark2 .kicker, .site-navy .kicker { color:var(--gold); }
.hd { margin-top:24px; font:700 84px/.94 var(--serif); font-variation-settings:"opsz" 144; letter-spacing:-.032em; }
.hd em { font-style:italic; font-weight:400; color:var(--gold-ink); }
.dark .hd em, .dark2 .hd em, .site-navy .hd em { color:var(--gold); }
.hd.xl { font-size:108px; letter-spacing:-.036em; } .hd.l { font-size:92px; } .hd.m { font-size:70px; } .hd.s { font-size:58px; }
.deck { margin-top:22px; max-width:620px; font:400 20.5px/1.44 var(--serif); font-variation-settings:"opsz" 18; color:#2a2d38; }
.dark .deck, .dark2 .deck, .site-navy .deck { color:rgba(255,255,255,.82); }
.cap { font:400 11.5px/1.45 var(--sans); color:var(--muted); }
.dark .cap, .dark2 .cap, .site-navy .cap { color:rgba(255,255,255,.62); }
.folio { position:absolute; left:56px; right:56px; bottom:34px; z-index:6; display:flex; justify-content:space-between; font:500 10.5px/1 var(--sans); letter-spacing:.18em; text-transform:uppercase; color:var(--muted); }
.folio b { font-weight:600; color:var(--ink); }
.dark .folio, .dark2 .folio, .site-navy .folio, .folio.light { color:rgba(255,255,255,.7); }
.dark .folio b, .dark2 .folio b, .site-navy .folio b, .folio.light b { color:#fff; }
.url { display:inline-flex; gap:1px; align-self:flex-start; margin-top:24px; padding:9px 16px; border-radius:999px; background:var(--ink); color:#fff; font:600 15px/1 var(--sans); }
.url span { color:var(--gold); }
.dark .url, .dark2 .url { background:#fff; color:var(--ink); } .dark .url span, .dark2 .url span { color:var(--gold-ink); }
.urlrow { display:flex; align-items:center; gap:14px; flex-wrap:wrap; margin-top:24px; } .urlrow .url { margin-top:0; }
.tag { font:600 11px/1 var(--sans); letter-spacing:.16em; text-transform:uppercase; color:var(--gold-ink); }
.dark .tag, .dark2 .tag { color:var(--gold); }

/* Lists */
.feat > div { padding:16px 0; border-top:1px solid var(--rule); }
.feat > div:last-child { border-bottom:1px solid var(--rule); }
.feat h4 { font:600 17px/1.25 var(--sans); }
.feat p { margin-top:5px; font:400 15px/1.45 var(--sans); color:var(--muted); }
.dark .feat > div, .dark2 .feat > div { border-color:rgba(255,255,255,.16); }
.dark .feat p, .dark2 .feat p { color:rgba(255,255,255,.72); }
.ruled { display:grid; gap:24px 28px; }
.ruled > div { border-top:2px solid var(--gold); padding-top:12px; }
.ruled h4 { font:600 16.5px/1.25 var(--sans); }
.ruled p { margin-top:6px; font:400 14.5px/1.45 var(--sans); color:var(--muted); }
.dark .ruled p, .dark2 .ruled p, .site-navy .ruled p { color:rgba(255,255,255,.72); }
.c2 { grid-template-columns:1fr 1fr; } .c3 { grid-template-columns:repeat(3, 1fr); }
.steps { display:grid; grid-template-columns:1fr 1fr; gap:0 40px; counter-reset:s; }
.steps > div { position:relative; padding:20px 0 22px 54px; border-top:1px solid var(--rule); counter-increment:s; }
.steps > div::before { content:counter(s); position:absolute; left:0; top:15px; font:italic 400 40px/1 var(--serif); font-variation-settings:"opsz" 144; color:var(--gold); }
.steps h4 { font:600 17px/1.25 var(--sans); }
.steps p { margin-top:5px; font:400 15px/1.45 var(--sans); color:var(--muted); }
.dark .steps > div, .dark2 .steps > div { border-color:rgba(255,255,255,.16); }
.dark .steps p, .dark2 .steps p { color:rgba(255,255,255,.72); }
.steps.one { grid-template-columns:1fr; }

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
.bleed-r { margin-right:-110px; } .bleed-l { margin-left:-110px; }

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
.cover .mast { position:absolute; top:68px; left:0; right:0; z-index:2; text-align:center; font:800 222px/1 var(--serif); font-variation-settings:"opsz" 144; letter-spacing:-.04em; color:#fff; }
.cover .lines { position:absolute; left:48px; top:400px; width:210px; z-index:5; display:grid; gap:18px; }
.cover .lines div { border-top:1px solid rgba(255,255,255,.35); padding-top:10px; }
.cover .lines small { display:block; margin-bottom:7px; font:600 10.5px/1 var(--sans); letter-spacing:.2em; text-transform:uppercase; color:var(--gold); }
.cover .lines span { display:block; font:500 18.5px/1.18 var(--serif); font-variation-settings:"opsz" 24; text-wrap:balance; }
.cover .main { position:absolute; left:48px; right:48px; bottom:84px; z-index:5; }
.cover .main h1 { font:700 104px/.9 var(--serif); font-variation-settings:"opsz" 144; letter-spacing:-.035em; }
.cover .main h1 em { font-style:italic; font-weight:400; color:var(--gold); }
.cover .main p { margin-top:16px; max-width:610px; font:400 18px/1.4 var(--sans); color:rgba(255,255,255,.86); }
.cover .foot { position:absolute; left:48px; right:48px; bottom:34px; z-index:5; display:flex; justify-content:space-between; padding-top:14px; border-top:1px solid rgba(255,255,255,.22); font:500 11.5px/1 var(--sans); letter-spacing:.2em; text-transform:uppercase; color:rgba(255,255,255,.7); }
.cover .foot b { color:#fff; font-weight:600; }

/* ---- Contents and letter ---- */
.toc-photo { margin:-64px -64px 30px; height:290px; position:relative; overflow:hidden; flex:none; }
.toc-photo img { width:100%; height:100%; object-fit:cover; object-position:50% 55%; }
.toc-h { margin-top:18px; font:700 60px/1 var(--serif); font-variation-settings:"opsz" 144; letter-spacing:-.03em; }
.toc { margin-top:26px; display:grid; grid-template-columns:1fr 1fr; gap:0 36px; }
.toc a { display:grid; grid-template-columns:40px 1fr; align-items:baseline; padding:10px 0; border-top:1px solid var(--rule); color:inherit; text-decoration:none; }
.toc a b { font:italic 400 22px/1 var(--serif); font-variation-settings:"opsz" 144; color:var(--gold-ink); }
.toc a span { font:600 15px/1.25 var(--sans); }
.toc a small { display:block; margin-top:3px; font:400 13px/1.35 var(--sans); color:var(--muted); }
.letter .body { margin-top:30px; columns:1; }
.letter .body p { font:400 19px/1.58 var(--serif); font-variation-settings:"opsz" 18; color:#262934; }
.letter .body p + p { margin-top:16px; }
.letter .body p:first-child::first-letter { float:left; margin:6px 10px 0 0; font:700 76px/.8 var(--serif); font-variation-settings:"opsz" 144; color:var(--navy); }
.sign { margin-top:30px; font:italic 400 24px/1.2 var(--serif); font-variation-settings:"opsz" 48; color:var(--navy); }
.sign small { display:block; margin-top:6px; font:500 12px/1 var(--sans); font-style:normal; letter-spacing:.18em; text-transform:uppercase; color:var(--muted); }

/* ---- Map ---- */
.chap { padding-top:16px; border-top:1px solid rgba(255,255,255,.22); }
.chap .n { font:italic 400 52px/1 var(--serif); font-variation-settings:"opsz" 144; color:var(--gold); }
.chap h3 { margin-top:10px; font:700 28px/1.05 var(--serif); font-variation-settings:"opsz" 72; letter-spacing:-.01em; }
.chap .pp { margin-top:6px; font:600 10.5px/1 var(--sans); letter-spacing:.2em; text-transform:uppercase; color:rgba(255,255,255,.55); }
.chap ul { list-style:none; margin-top:16px; }
.chap li { display:flex; justify-content:space-between; gap:12px; padding:8px 0; border-top:1px solid rgba(255,255,255,.1); font:400 15px/1.3 var(--sans); color:rgba(255,255,255,.86); }
.chap li b { font-weight:600; color:var(--gold); font-variant-numeric:tabular-nums; }
.map-pull { margin-top:auto; font:400 34px/1.2 var(--serif); font-variation-settings:"opsz" 72; color:#fff; text-wrap:balance; } .map-pull em { color:var(--gold); }
.map-grid { display:grid; grid-template-columns:1fr 1fr; gap:40px 36px; }

/* ---- SmartLink ---- */
.sl-body { margin-top:30px; display:grid; grid-template-columns:320px 1fr; gap:36px; }
.phones { position:relative; height:480px; }
.dev { position:absolute; width:196px; aspect-ratio:390/844; padding:7px; border-radius:34px; background:#0b0d16; box-shadow:0 30px 50px -20px rgba(10,12,30,.55), 0 0 0 1px rgba(0,0,0,.4); }
.dev img { width:100%; height:100%; object-fit:cover; object-position:top; border-radius:28px; }
.dev .island { position:absolute; top:14px; left:50%; width:64px; height:18px; margin-left:-32px; border-radius:12px; background:#000; z-index:2; }
.dev.d1 { left:0; top:0; z-index:2; } .dev.d2 { left:116px; top:52px; z-index:1; transform:rotate(4deg); }

/* ---- Website ---- */
.site-right { padding:64px 0 96px 56px; display:flex; flex-direction:column; }
.site-right .browser { margin-right:-90px; }
.site-right .big { margin-top:auto; padding-right:64px; font:400 30px/1.25 var(--serif); font-variation-settings:"opsz" 48; color:#fff; }
.site-right .big em { color:var(--gold); }

/* ---- Studio ---- */
.st-right .ph { height:400px; overflow:hidden; }
.st-right .ph img { width:100%; height:100%; object-fit:cover; object-position:50% 42%; }
.st-right .browser { margin:-150px -60px 0 40px; }
.st-right .phcap { padding:14px 56px 0; }
.inside { padding:26px 56px 0; }
.inside h3 { font:600 11.5px/1 var(--sans); letter-spacing:.22em; text-transform:uppercase; color:var(--gold); }
.inside ul { list-style:none; margin-top:14px; display:grid; grid-template-columns:1fr 1fr; gap:0 36px; }
.inside li { padding:12px 0; border-top:1px solid rgba(255,255,255,.16); font:400 15px/1.4 var(--sans); color:rgba(255,255,255,.78); }
.inside li b { display:block; margin-bottom:2px; font-weight:600; font-size:16px; color:#fff; }
.before { margin-top:auto; display:flex; gap:22px; align-items:flex-start; padding:20px 24px; border-radius:16px; background:var(--paper2); }
.before .tag { flex:none; width:132px; padding-top:5px; font-size:10.5px; letter-spacing:.2em; }
.before p { font:400 16px/1.5 var(--sans); color:#3a3d48; } .before p b { color:var(--ink); font-weight:600; }

/* ---- Alex ---- */
.alex-left { display:flex; flex-direction:column; justify-content:center; padding:64px 48px 96px; }
.alex-left img { width:100%; height:auto; border-radius:18px; box-shadow:0 30px 60px -24px rgba(0,0,0,.7); }
.alex-left .cap { margin-top:14px; }
.alex-q { margin-bottom:34px; font:italic 400 40px/1.15 var(--serif); font-variation-settings:"opsz" 96; color:#fff; }
.alex-q span { color:var(--gold); }

/* ---- Record anywhere ---- */
.flow { margin-top:auto; padding:22px 24px; border-radius:16px; background:var(--paper2); }
.flow .row { display:flex; align-items:center; gap:7px; flex-wrap:wrap; }
.flow .pill { padding:7px 10px; border-radius:999px; background:#fff; border:1px solid var(--rule); font:600 12px/1 var(--sans); white-space:nowrap; }
.flow .arrow { font:400 18px/1 var(--sans); color:var(--gold-ink); }
.flow .pill.gold { background:var(--gold); border-color:var(--gold); color:#000741; }
.flow .pill.navy { background:var(--navy); border-color:var(--navy); color:#fff; }
.flow .lbl { margin-bottom:12px; }

/* ---- Pōstify ---- */
.shapes { margin-top:36px; display:flex; align-items:flex-end; gap:18px; }
.shapes figure { position:relative; overflow:hidden; border-radius:14px; box-shadow:0 22px 40px -20px rgba(10,12,30,.5); flex:none; background:#222; }
.shapes img { width:100%; height:100%; object-fit:cover; }
.shapes .v { width:190px; height:338px; } .shapes .v img { object-position:46% 40%; }
.shapes .q { width:200px; height:200px; } .shapes .q img { object-position:50% 38%; }
.shapes .w { width:270px; height:152px; } .shapes .w img { object-position:50% 40%; }
.shapes .cc { position:absolute; left:10px; right:10px; bottom:14px; text-align:center; font:700 13px/1.2 var(--sans); color:#fff; text-shadow:0 1px 6px rgba(0,0,0,.7); }
.shapes .cc span { color:var(--gold); }
.shapes .ratio { position:absolute; top:10px; left:10px; padding:4px 7px; border-radius:6px; background:rgba(0,0,0,.55); font:600 10px/1 var(--sans); letter-spacing:.08em; color:#fff; }
.credits { margin-top:auto; display:grid; grid-template-columns:1fr 1fr; gap:14px; }
.credits div { padding:16px 18px; border-radius:14px; background:rgba(255,255,255,.07); border:1px solid rgba(255,255,255,.12); }
.credits b { display:block; font:600 11px/1 var(--sans); letter-spacing:.18em; text-transform:uppercase; color:var(--gold); }
.credits strong { display:block; margin-top:10px; font:700 30px/1 var(--serif); font-variation-settings:"opsz" 96; }
.credits p { margin-top:8px; font:400 13.5px/1.45 var(--sans); color:rgba(255,255,255,.72); }

/* ---- Hosting ---- */
.apps { margin-top:26px; display:grid; grid-template-columns:1fr 1fr; gap:0 28px; }
.apps span { padding:8px 0; border-top:1px solid var(--rule); font:500 15px/1.3 var(--sans); }
.apps span:nth-last-child(-n+2) { border-bottom:1px solid var(--rule); }

/* ---- Discovery ---- */
.herocard { width:500px; height:auto; margin:30px auto 0; -webkit-mask-image:radial-gradient(95% 95% at 50% 50%, #000 82%, transparent 100%); mask-image:radial-gradient(95% 95% at 50% 50%, #000 82%, transparent 100%); }
.stat .n { display:block; font:800 128px/.85 var(--serif); font-variation-settings:"opsz" 144; letter-spacing:-.045em; color:var(--navy); }
.stat .l { display:block; margin-top:12px; max-width:540px; font:500 19px/1.35 var(--sans); color:#2a2d38; text-wrap:balance; }

/* ---- Radio ---- */
.slots { margin-top:30px; display:grid; grid-template-columns:1fr 1fr; gap:14px; }
.slots div { padding:18px 20px; border-radius:16px; background:rgba(255,255,255,.07); border:1px solid rgba(255,255,255,.14); }
.slots strong { display:block; font:700 44px/1 var(--serif); font-variation-settings:"opsz" 144; }
.slots strong small { font:500 15px/1 var(--sans); margin-left:6px; color:rgba(255,255,255,.7); }
.slots p { margin-top:8px; font:400 14px/1.4 var(--sans); color:rgba(255,255,255,.72); }
.onair { display:inline-flex; align-items:center; gap:8px; font:700 11px/1 var(--sans); letter-spacing:.2em; text-transform:uppercase; color:#fff; }
.onair i { width:9px; height:9px; border-radius:50%; background:#ED1C24; box-shadow:0 0 0 4px rgba(237,28,36,.25); }

/* ---- Events and Travel ---- */
.half-ph { height:450px; overflow:hidden; flex:none; position:relative; }
.half-ph img { width:100%; height:100%; object-fit:cover; }
.half-pad { padding:40px 64px 96px; }
.nums { margin-top:26px; display:grid; grid-template-columns:repeat(3, 1fr); gap:20px; }
.nums div { border-top:2px solid var(--gold); padding-top:10px; }
.nums strong { display:block; font:700 56px/1 var(--serif); font-variation-settings:"opsz" 144; color:var(--navy); letter-spacing:-.03em; }
.nums span { display:block; margin-top:6px; font:500 14px/1.3 var(--sans); color:var(--muted); }

/* ---- Plans ---- */
.plan { padding:22px 22px 20px; border-radius:18px; background:#fff; border:1px solid var(--rule); }
.plan.growth { background:var(--paper2); border-color:transparent; }
.plan.pro { background:var(--navy); border-color:var(--navy); color:#fff; }
.plan .nm { font:700 30px/1 var(--serif); font-variation-settings:"opsz" 96; }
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
.addons b { display:block; font:600 14.5px/1.25 var(--sans); }
.addons strong { display:block; margin-top:6px; font:700 18px/1 var(--sans); color:var(--navy); }
.addons p { margin-top:6px; font:400 13px/1.45 var(--sans); color:var(--muted); }
.orgs { margin-top:14px; display:flex; gap:20px; align-items:center; padding:18px 22px; border-radius:16px; background:var(--navy); color:#fff; }
.orgs h4 { font:700 24px/1.05 var(--serif); font-variation-settings:"opsz" 72; flex:none; width:150px; }
.orgs p { font:400 14px/1.45 var(--sans); color:rgba(255,255,255,.82); }
.orgs p b { color:var(--gold); font-weight:600; }
.fine { margin-top:12px; font:400 11.5px/1.45 var(--sans); color:var(--muted); }

/* ---- Start, colophon, back ---- */
.big-steps { margin-top:34px; counter-reset:b; }
.big-steps > div { position:relative; padding:24px 0 26px 86px; border-top:1px solid var(--rule); counter-increment:b; }
.big-steps > div::before { content:counter(b); position:absolute; left:0; top:14px; font:italic 400 72px/1 var(--serif); font-variation-settings:"opsz" 144; color:var(--gold); }
.big-steps h4 { font:700 26px/1.15 var(--serif); font-variation-settings:"opsz" 72; }
.big-steps p { margin-top:8px; font:400 16px/1.5 var(--sans); color:var(--muted); max-width:560px; }
.qr { margin-top:auto; display:flex; gap:24px; align-items:center; padding:22px; border-radius:18px; background:#fff; border:1px solid var(--rule); }
.qr .code { width:132px; height:132px; flex:none; }
.qr .code svg { width:100%; height:100%; display:block; }
.qr h4 { font:700 30px/1.05 var(--serif); font-variation-settings:"opsz" 96; }
.qr p { margin-top:8px; font:400 15px/1.45 var(--sans); color:var(--muted); }
.qr p b { color:var(--ink); }
.colo .mini { font:800 64px/1 var(--serif); font-variation-settings:"opsz" 144; letter-spacing:-.04em; }
.colo .ed { margin-top:10px; font:500 12px/1 var(--sans); letter-spacing:.3em; text-transform:uppercase; color:var(--gold); }
.colo .notes { margin-top:40px; display:grid; gap:22px; }
.colo .notes div { padding-top:12px; border-top:1px solid rgba(255,255,255,.18); }
.colo .notes h4 { font:600 11px/1 var(--sans); letter-spacing:.18em; text-transform:uppercase; color:var(--gold); }
.colo .notes p { margin-top:8px; font:400 14px/1.55 var(--sans); color:rgba(255,255,255,.78); }
.colo .copy { margin-top:auto; font:400 12px/1.5 var(--sans); color:rgba(255,255,255,.6); }
.back .grad { position:absolute; inset:0; z-index:2; background:linear-gradient(180deg, rgba(4,6,22,.55) 0%, rgba(4,6,22,0) 22%, rgba(4,6,22,0) 45%, rgba(4,6,22,.86) 74%, rgba(4,6,22,.97) 100%); }
.back .top { position:absolute; top:34px; left:48px; right:48px; z-index:5; display:flex; justify-content:space-between; align-items:center; font:500 11.5px/1 var(--sans); letter-spacing:.2em; text-transform:uppercase; color:#fff; }
.back .main { position:absolute; left:48px; right:48px; bottom:84px; z-index:5; display:flex; gap:28px; align-items:flex-end; justify-content:space-between; color:#fff; }
.back h2 { font:700 92px/.92 var(--serif); font-variation-settings:"opsz" 144; letter-spacing:-.035em; }
.back h2 em { font-style:italic; font-weight:400; color:var(--gold); }
.back .main p { margin-top:16px; font:400 18px/1.4 var(--sans); color:rgba(255,255,255,.86); }
.back .main p b { color:var(--gold); font-weight:600; }
.back .tile { flex:none; width:150px; padding:12px; border-radius:16px; background:#fff; }
.back .tile svg { width:100%; height:auto; display:block; }
.back .tile small { display:block; margin-top:8px; text-align:center; font:600 10px/1 var(--sans); letter-spacing:.14em; text-transform:uppercase; color:var(--navy); }
.back .foot { position:absolute; left:48px; right:48px; bottom:34px; z-index:5; display:flex; justify-content:space-between; padding-top:14px; border-top:1px solid rgba(255,255,255,.22); font:500 11.5px/1 var(--sans); letter-spacing:.2em; text-transform:uppercase; color:rgba(255,255,255,.7); }

/* ---- Phone: one column ---- */
@media screen and (max-width:760px) {
  .ce-bar { padding:0 16px; } .ce-bar .t b, .ce-bar .t span { display:none; }
  .ce-stack { padding:0; gap:0; }
  .ce-frame { width:100% !important; height:auto !important; }
  .ce-sheet { display:block; width:auto !important; transform:none !important; box-shadow:none; }
  .pg { width:100%; height:auto; overflow:visible; }
  .spread .pg::after, .spread .pg::before { display:none; }
  .folio { display:none; }
  .pad, .half-pad { height:auto; padding:34px 20px 40px; }
  .hd, .hd.xl, .hd.l, .hd.m { font-size:48px; margin-top:16px; }
  .hd.s { font-size:42px; }
  .deck { font-size:18px; margin-top:16px; }
  .full { height:460px; overflow:hidden; }
  .full .pcap { left:20px; right:20px; bottom:18px; }
  .c2, .c3, .steps, .map-grid, .toc, .apps, .slots, .credits, .addons, .sl-body, .inside ul, .nums, .plan-grid { grid-template-columns:1fr; }
  .nums { grid-template-columns:repeat(3, 1fr); gap:12px; } .nums strong { font-size:40px; }
  .ruled > div, .chap { break-inside:avoid; }
  .pad > .ruled, .pad > .steps, .pad > .feat, .half-pad > .ruled { margin-top:28px !important; }
  .toc-photo { margin:-34px -20px 26px; height:220px; }
  .toc-h { font-size:44px; }
  .letter .body p { font-size:18px; }
  .sl-body { gap:10px; }
  .phones { width:330px; height:470px; margin:0 auto; }
  .dev { width:190px; } .dev.d2 { left:130px; top:50px; }
  .site-right { padding:34px 20px 40px; } .site-right .browser { margin-right:0; } .site-right .big { margin-top:28px; padding-right:20px; font-size:24px; }
  .st-right { padding-bottom:36px; } .st-right .ph { height:360px; } .st-right .browser { margin:-80px 14px 0; } .st-right .phcap { padding:10px 20px 0; } .inside { padding:22px 20px 0; }
  .before { margin-top:26px; flex-direction:column; gap:10px; }
  .alex-left { padding:34px 16px 34px; } .alex-q { font-size:30px; margin-bottom:22px; }
  .flow { margin-top:28px; }
  .shapes { gap:8px; } .shapes .v { width:96px; height:171px; } .shapes .q { width:104px; height:104px; } .shapes .w { width:134px; height:75px; } .shapes .cc { font-size:10px; bottom:8px; }
  .credits { margin-top:26px; }
  .bleed-r, .bleed-l { margin-left:0; margin-right:0; }
  .herocard { width:100%; }
  .stat .n { font-size:88px; }
  .half-ph { height:300px; }
  .plan.growth ul { columns:1; }
  .orgs { flex-direction:column; align-items:flex-start; gap:8px; } .orgs h4 { width:auto; }
  .qr { margin-top:28px; } .qr .code { width:104px; height:104px; } .qr h4 { font-size:24px; }
  .big-steps > div { padding-left:64px; } .big-steps > div::before { font-size:56px; }
  .colo .notes { margin-top:28px; } .colo .copy { margin-top:28px; }
  /* The covers stay whole, scaled to the screen */
  .ce-frame.keep { height:calc(1056px * var(--ps, .45)) !important; overflow:hidden; }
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
    ? <div className="folio"><span><b>{n}</b> &nbsp; {name}</span><span>VOICES · The Creator Edition</span></div>
    : <div className="folio"><span>VOICES · The Creator Edition</span><span>{name} &nbsp; <b>{n}</b></span></div>;
}

function Browser({ url, src, className = "", style }: { url: string; src: string; className?: string; style?: CSSProperties }) {
  return (
    <div className={`browser ${className}`} style={style}>
      <div className="bar"><i /><i /><i /><span>{url}</span></div>
      <img src={src} alt="" />
    </div>
  );
}

export default function CreatorEdition() {
  const printing = typeof window !== "undefined" && new URLSearchParams(window.location.search).has("print");
  const [qr, setQr] = useState("");

  useEffect(() => {
    void QRCode.toString(START_URL, { type: "svg", margin: 0, errorCorrectionLevel: "M", color: { dark: "#000741", light: "#ffffff" } }).then(setQr);
  }, []);

  useEffect(() => {
    const prev = document.title;
    document.title = "VOICES · The Creator Edition · MilitaryVoices.ai";
    // Unlisted for now (Andrew, 28 Nov: "private link"): keep it out of search.
    const robots = document.createElement("meta");
    robots.name = "robots";
    robots.content = "noindex, nofollow";
    document.head.appendChild(robots);
    return () => { document.title = prev; robots.remove(); };
  }, []);

  // Scale the spreads to the window (computer), or the covers to the screen (phone).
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
    if (!printing || !qr) return;
    const imgs = Array.from(document.images);
    void Promise.all([document.fonts?.ready, ...imgs.map((i) => (i.complete ? Promise.resolve() : new Promise((r) => { i.onload = i.onerror = () => r(null); })))]).then(() => setTimeout(() => window.print(), 600));
  }, [printing, qr]);

  const qrSvg = <div className="code" dangerouslySetInnerHTML={{ __html: qr }} />;

  return (
    <div className="ce" data-testid="creator-edition">
      <style>{CSS}</style>
      <header className="ce-bar">
        <a href="/" className="t" style={{ color: "inherit", textDecoration: "none" }}>
          <img src="/logo-wave.png" alt="" /><b>MilitaryVoices.ai</b><span>VOICES · The Creator Edition</span>
        </a>
        <div className="a">
          <a className="ce-btn" href="/creator-edition.pdf" download data-testid="creator-edition-pdf">Download PDF</a>
          <a className="ce-btn gold" href="/host/dashboard?start" data-testid="creator-edition-start">Start free</a>
        </div>
      </header>

      <main className="ce-stack">
        {/* 1 · Cover */}
        <Frame w={816} keep label="Cover">
          <section className="pg cover">
            <img className="bg" src={IMG("cover.jpg")} alt="" />
            <div className="shade" />
            <div className="mast">VOICES</div>
            <img className="cut" src={IMG("cover-cut.webp")} alt="" />
            <div className="shade2" />
            <div className="top">
              <div className="brand"><img src="/logo-wave.png" alt="" /><b>MilitaryVoices<span>.ai</span></b></div>
              <div className="ed">The Creator Edition</div>
              <div>Issue 01 · Winter 2026</div>
            </div>
            <div className="lines">
              <div><small>SmartLink · p.6</small><span>The only link your show will ever need</span></div>
              <div><small>Studio · p.10</small><span>Your guest is one link away</span></div>
              <div><small>Pōstify · p.16</small><span>One episode, every shape</span></div>
              <div><small>Radio · p.24</small><span>Take your show live on MilitaryVoices Radio</span></div>
            </div>
            <div className="main">
              <h1>Start the <em>show.</em></h1>
              <p>A studio, a producer, a home for your podcast and one page that ties it all together. Here is everything you get, and how to start today, free.</p>
            </div>
            <div className="foot"><span>Made for military-connected creators</span><b>militaryvoices.ai</b></div>
          </section>
        </Frame>

        {/* 2–3 · Contents and letter */}
        <Frame w={1632} label="Pages 2 and 3: contents and a letter from the team">
          <section className="pg pad grain">
            <div className="toc-photo"><img src={IMG("desk.jpg")} alt="" /></div>
            <div className="kicker">Inside this issue</div>
            <h2 className="toc-h">Contents</h2>
            <nav className="toc">
              {([
                [4, "The map", "Your show, start to finish"],
                [6, "SmartLink", "Everything behind one link"],
                [8, "Your show's website", "A page for every episode"],
                [10, "My Studio", "Your guest is one link away"],
                [12, "Alex", "Meet your producer"],
                [14, "However you record", "Zoom, StreamYard, OBS and more"],
                [16, "Pōstify", "One episode, every shape"],
                [18, "Social desk", "Post it once"],
                [20, "Hosting", "Your feed, your rules"],
                [22, "Discovery", "Find your next guest"],
                [24, "MilitaryVoices Radio", "Get on the air"],
                [26, "Events and Travel", "Take it on the road"],
                [28, "Plans", "Start on Growth, free"],
                [30, "Start today", "Three steps to your first show"],
              ] as [number, string, string][]).map(([n, t, s]) => (
                <a key={n} href={`#p${n}`}><b>{String(n).padStart(2, "0")}</b><span>{t}<small>{s}</small></span></a>
              ))}
            </nav>
            <p className="cap" style={{ marginTop: "auto" }}>Illustrative photograph.</p>
            <Folio n={2} name="Contents" side="l" />
          </section>
          <section className="pg pad grain letter">
            <div className="kicker">From the team</div>
            <h2 className="hd m">Why we built <em>this.</em></h2>
            <div className="body">
              <p>Most podcasters we meet are doing five jobs at once. They book the guest, run the recording, cut the clips, post them everywhere and then try to work out whether anyone listened. Every job lives in a different app, with a different bill.</p>
              <p>We built MilitaryVoices.ai so it all lives in one place, made for the military community: veterans, service members, spouses and families, and everyone who tells their stories. It comes with a producer named Alex, who runs on superintelligence, or SI.</p>
              <p>This edition walks through it the way a show grows. First a link people can find. Then a studio and a guest. Then clips, posts and a feed you own. And then new listeners, guests and sponsors.</p>
              <p>Most of it is free. Start on Growth, our free plan, and add more when your show needs it.</p>
              <p>Thank you for telling these stories. We can't wait to hear yours.</p>
            </div>
            <div className="sign">The MilitaryVoices.ai team<small>militaryvoices.ai</small></div>
            <Folio n={3} name="From the team" side="r" />
          </section>
        </Frame>

        {/* 4–5 · The map */}
        <Frame w={1632} label="Pages 4 and 5: the map">
          <section className="pg pad dark2" id="p4">
            <div className="kicker">The map</div>
            <h2 className="hd l">Your show, start to <em>finish.</em></h2>
            <p className="deck">Six chapters, in the order you'll use them. Every page number takes you to the feature.</p>
            <div className="map-grid" style={{ marginTop: "auto" }}>
              <div className="chap"><div className="n">01</div><h3>Be found</h3><div className="pp">Pages 6–9</div>
                <ul><li>SmartLink<b>6</b></li><li>Ask my show<b>7</b></li><li>Your show's website<b>8</b></li></ul></div>
              <div className="chap"><div className="n">02</div><h3>Record</h3><div className="pp">Pages 10–15</div>
                <ul><li>My Studio<b>10</b></li><li>Invite a guest<b>11</b></li><li>Alex, your SI producer<b>12</b></li><li>Zoom and stream in<b>14</b></li><li>Your Library<b>15</b></li></ul></div>
            </div>
            <Folio n={4} name="The map" side="l" />
          </section>
          <section className="pg pad dark2">
            <div className="map-grid">
              <div className="chap"><div className="n">03</div><h3>Be everywhere</h3><div className="pp">Pages 16–19</div>
                <ul><li>Pōstify clips<b>16</b></li><li>A clean episode<b>17</b></li><li>Social desk<b>18</b></li></ul></div>
              <div className="chap"><div className="n">04</div><h3>Own your show</h3><div className="pp">Pages 20–21</div>
                <ul><li>Hosting and your feed<b>20</b></li><li>The podcast apps<b>21</b></li><li>Move your show<b>21</b></li></ul></div>
              <div className="chap"><div className="n">05</div><h3>Grow</h3><div className="pp">Pages 22–27</div>
                <ul><li>Discovery<b>22</b></li><li>Book a guest, Be a guest<b>23</b></li><li>MilitaryVoices Radio<b>24</b></li><li>Member events<b>26</b></li><li>Travel perks<b>27</b></li></ul></div>
              <div className="chap"><div className="n">06</div><h3>Start</h3><div className="pp">Pages 28–30</div>
                <ul><li>Plans<b>28</b></li><li>Add-ons and Organizations<b>29</b></li><li>Three steps to start<b>30</b></li></ul></div>
            </div>
            <p className="map-pull">Start free on Growth. Every page tells you what's included, and where <em>Scale or Pro</em> adds more.</p>
            <Folio n={5} name="The map" side="r" />
          </section>
        </Frame>

        {/* 6–7 · SmartLink */}
        <Frame w={1632} label="Pages 6 and 7: SmartLink">
          <section className="pg full" id="p6">
            <img className="photo" src={IMG("smartlink.jpg")} alt="" style={{ objectPosition: "40% 50%" }} />
            <div className="grad" />
            <p className="pcap">One address for a business card, a profile and the last line of every episode. <span>Illustrative photograph.</span></p>
            <div className="folio light"><span><b>6</b> &nbsp; SmartLink</span><span>VOICES · The Creator Edition</span></div>
          </section>
          <section className="pg pad grain">
            <div className="kicker">01 · Be found</div>
            <h2 className="hd" style={{ fontSize: 78 }}>Everything you make, behind <em>one link.</em></h2>
            <p className="deck">Put it in every bio and say it at the end of every episode. One page holds your show, your links and your latest episodes, and gives every listener a way to reach you.</p>
            <div className="urlrow"><div className="url">militaryvoices.ai/<span>yourshow</span></div><span className="tag">Free on every plan</span></div>
            <div className="sl-body">
              <div className="phones">
                <div className="dev d1"><div className="island" /><img src={IMG("ui-sl-top.jpg")} alt="" /></div>
                <div className="dev d2"><div className="island" /><img src={IMG("ui-sl-episodes.jpg")} alt="" /></div>
              </div>
              <div className="feat">
                <div><h4>Ask my show</h4><p>Listeners ask a question and get an answer from your own episodes, any time of day.</p></div>
                <div><h4>Say hello in your own voice</h4><p>A talking intro of up to 45 seconds greets everyone who lands on your page.</p></div>
                <div><h4>A website for your show</h4><p>Every episode gets its own page, with notes, a transcript, clips and a "Be a guest" form.</p></div>
                <div><h4>Your photo, studio-ready</h4><p>Cutout lifts you off any background, so your page looks like it was shot in a studio.</p></div>
                <p className="cap" style={{ marginTop: 12 }}>SmartLink pictured with a sample show.</p>
              </div>
            </div>
            <Folio n={7} name="SmartLink" side="r" />
          </section>
        </Frame>

        {/* 8–9 · Show website */}
        <Frame w={1632} label="Pages 8 and 9: your show's website">
          <section className="pg pad grain" id="p8">
            <div className="kicker">01 · Be found</div>
            <h2 className="hd">Your show gets its own <em>website.</em></h2>
            <p className="deck">Every SmartLink comes with a free website for your podcast. It builds itself from your feed, and every episode gets a page of its own.</p>
            <div className="urlrow"><div className="url">militaryvoices.ai/yourshow/<span>show</span></div><span className="tag">Free with SmartLink</span></div>
            <div className="feat" style={{ marginTop: 34 }}>
              <div><h4>A page for every episode</h4><p>Notes on every page, with the transcript and clips when you have them, so listeners can read along and share the moment they loved.</p></div>
              <div><h4>One player, page to page</h4><p>Listeners press play and keep listening as they move around your site.</p></div>
              <div><h4>A way in for guests</h4><p>A "Be a guest" form, so the next interview can find you.</p></div>
              <div><h4>Ready for search</h4><p>Your show and episode pages are listed for search engines to find.</p></div>
              <div><h4>Yours to switch off</h4><p>Don't want a website? Turn it off any time.</p></div>
            </div>
            <Folio n={8} name="Your show's website" side="l" />
          </section>
          <section className="pg site-navy site-right">
            <Browser url="militaryvoices.ai/thelongwatch/show" src={IMG("ui-site.jpg")} />
            <p className="cap" style={{ marginTop: 14 }}>A show website, pictured with a sample show.</p>
            <p className="big">Built from what you already have: <em>your SmartLink, your feed, your clips and your transcripts.</em></p>
            <Folio n={9} name="Your show's website" side="r" />
          </section>
        </Frame>

        {/* 10–11 · My Studio */}
        <Frame w={1632} label="Pages 10 and 11: My Studio">
          <section className="pg pad grain" id="p10">
            <div className="kicker">02 · Record</div>
            <h2 className="hd xl">Your guest is <em>one link</em> away.</h2>
            <p className="deck">No app to install. No account to make. Send one link and your guest checks their camera and mic, types their name and joins you, right in their browser.</p>
            <div className="steps" style={{ marginTop: 36 }}>
              <div><h4>Press Invite guests</h4><p>Your studio copies its link. Send it by text or email.</p></div>
              <div><h4>They open it</h4><p>They check their camera and mic, type their name and press Join.</p></div>
              <div><h4>Keep them backstage</h4><p>They can hear you and talk to you, but they're not in the show yet.</p></div>
              <div><h4>Bring them on stage</h4><p>One press, and they're in the recording and the live show.</p></div>
            </div>
            <div className="before"><span className="tag">Before the show</span><p><b>Invite a guest</b> from your Podcast page. They answer a few questions and send the photo they want shown, so you have it all before the interview.</p></div>
            <Folio n={10} name="My Studio" side="l" />
          </section>
          <section className="pg dark st-right">
            <div className="ph"><img src={IMG("guest.jpg")} alt="" /></div>
            <Browser url="militaryvoices.ai/my-studio" src={IMG("ui-studio.jpg")} />
            <p className="cap phcap">My Studio pictured with sample guests. Illustrative photograph.</p>
            <div className="inside">
              <h3>Also inside My Studio</h3>
              <ul>
                <li><b>Up to 9 people on screen</b>A full panel, side by side, from anywhere.</li>
                <li><b>Go live and record at once</b>YouTube, plus up to six streaming keys.</li>
                <li><b>Scenes and your look</b>Up to 9 scenes, your logo, banners and background.</li>
                <li><b>On every plan</b>Growth, our free plan, includes 2 Studio hours a month.</li>
              </ul>
            </div>
            <Folio n={11} name="My Studio" side="r" />
          </section>
        </Frame>

        {/* 12–13 · Alex */}
        <Frame w={1632} label="Pages 12 and 13: Alex">
          <section className="pg dark2 alex-left" id="p12">
            <p className="alex-q">“Is my audio OK? And when am <span>I on?”</span></p>
            <img src={IMG("ui-greenroom.jpg")} alt="" />
            <p className="cap">The green room at a MilitaryVoices event, pictured with sample guests.</p>
            <Folio n={12} name="Alex" side="l" />
          </section>
          <section className="pg pad grain">
            <div className="kicker">02 · Record</div>
            <h2 className="hd l">Meet Alex, your <em>producer.</em></h2>
            <p className="deck">Alex is the SI producer built into MilitaryVoices.ai. Alex knows how everything here works and runs the live shows we put on, so you can think about your guest, not the clock.</p>
            <div className="feat" style={{ marginTop: 36 }}>
              <div><h4>On the air with you</h4><p>On MilitaryVoices Radio and at our live events, Alex introduces you and keeps the hand-offs moving.</p></div>
              <div><h4>A check before the show</h4><p>Guests joining Radio or an event check their camera and mic with Alex before they go on.</p></div>
              <div><h4>Ask Alex, any time</h4><p>Stuck on something? The Ask Alex button on our site answers in plain words, from our help articles. If Alex can't help, someone will get back to you as soon as possible.</p></div>
            </div>
            <div className="before"><span className="tag">Where you'll meet Alex</span><p>On <b>MilitaryVoices Radio</b>, at our <b>live events</b>, and behind the <b>Ask Alex</b> button on our site.</p></div>
            <Folio n={13} name="Alex" side="r" />
          </section>
        </Frame>

        {/* 14–15 · However you record */}
        <Frame w={1632} label="Pages 14 and 15: however you record">
          <section className="pg full" id="p14">
            <img className="photo" src={IMG("zoom.jpg")} alt="" style={{ objectPosition: "64% 50%" }} />
            <div className="grad" />
            <p className="pcap">Already recording on Zoom? Connect it once. <span>Illustrative photograph.</span></p>
            <div className="folio light"><span><b>14</b> &nbsp; However you record</span><span>VOICES · The Creator Edition</span></div>
          </section>
          <section className="pg pad grain">
            <div className="kicker">02 · Record</div>
            <h2 className="hd m">However you record, it lands in <em>one place.</em></h2>
            <p className="deck">Record in My Studio, on Zoom or in the tool you already use. Every recording comes into your Library, ready for clips and a clean episode.</p>
            <div className="ruled c2" style={{ marginTop: 36 }}>
              <div><h4>Zoom, straight in</h4><p>Connect Zoom once. Every cloud recording comes in on its own.</p></div>
              <div><h4>Stream in from StreamYard or OBS</h4><p>Add MilitaryVoices as a Custom RTMP destination, and the show records into your Library too. 10 hours a month.</p></div>
              <div><h4>Send us a recording</h4><p>Recorded somewhere else? Paste the share link on your Podcast page, with its passcode if it has one. It's kept sealed, and our team brings it in.</p></div>
              <div><h4>Your Library</h4><p>Every show from My Studio is saved as an MP4 the moment you stop.</p></div>
            </div>
            <div className="flow">
              <div className="tag lbl">How it flows</div>
              <div className="row">
                <span className="pill">My Studio</span><span className="pill">Zoom</span><span className="pill">StreamYard, OBS</span><span className="pill">A link</span>
                <span className="arrow">→</span><span className="pill navy">Your Library</span>
                <span className="arrow">→</span><span className="pill gold">Clips and posts</span>
              </div>
            </div>
            <Folio n={15} name="However you record" side="r" />
          </section>
        </Frame>

        {/* 16–17 · Pōstify */}
        <Frame w={1632} label="Pages 16 and 17: Pōstify">
          <section className="pg pad grain" id="p16">
            <div className="kicker">03 · Be everywhere</div>
            <h2 className="hd xl">One episode. Every <em>shape.</em></h2>
            <p className="deck">Pōstify finds the moments that stand up on their own and cuts them into captioned clips. It also gives you a clean episode, with the ums, false starts and dead air taken out.</p>
            <div className="shapes">
              <figure className="v"><img src={IMG("cover.jpg")} alt="" /><span className="ratio">9:16</span><span className="cc">and that's the part <span>nobody</span> asks about.</span></figure>
              <figure className="q"><img src={IMG("guest.jpg")} alt="" /><span className="ratio">1:1</span><span className="cc">I went back for <span>my brothers.</span></span></figure>
              <figure className="w"><img src={IMG("desk.jpg")} alt="" /><span className="ratio">16:9</span><span className="cc">You come home and <span>everyone</span> wants the stories.</span></figure>
            </div>
            <p className="cap" style={{ marginTop: 14 }}>Sample clips, for illustration.</p>
            <div className="steps one" style={{ marginTop: "auto", paddingTop: 20 }}>
              <div><h4>SI picks the moments</h4><p>The ones that stand up on their own, from your episode.</p></div>
              <div><h4>Cut in three shapes</h4><p>Vertical, square and wide, with captions, ready for every platform.</p></div>
            </div>
            <Folio n={16} name="Pōstify" side="l" />
          </section>
          <section className="pg pad dark">
            <Browser url="militaryvoices.ai/postify" src={IMG("ui-postify.jpg")} className="bleed-r" />
            <p className="cap" style={{ marginTop: 14 }}>Pōstify pictured with a sample episode.</p>
            <div className="ruled c2" style={{ marginTop: 34 }}>
              <div><h4>Captioned clips</h4><p>4 an episode on Scale, 6 on Pro. Animated word-by-word captions, or Classic for fewer credits.</p></div>
              <div><h4>A clean episode</h4><p>The ums, false starts and dead air taken out, as MP3 and MP4. Your original is never changed.</p></div>
              <div><h4>Music and titles included</h4><p>Add a track from our library to every clip, and change a title, at no extra cost.</p></div>
              <div><h4>It keeps going</h4><p>Run out of credits and Pōstify carries on, at 60¢ a credit on Scale and 50¢ on Pro, never past the limit you set.</p></div>
            </div>
            <div className="credits">
              <div><b>Scale</b><strong>30 credits</strong><p>a month. About 3 episodes with animated captions, or 6 with Classic.</p></div>
              <div><b>Pro</b><strong>90 credits</strong><p>a month. About 7 episodes with animated captions, or 12 with Classic.</p></div>
            </div>
            <Folio n={17} name="Pōstify" side="r" />
          </section>
        </Frame>

        {/* 18–19 · Social desk */}
        <Frame w={1632} label="Pages 18 and 19: Social desk">
          <section className="pg full" id="p18">
            <img className="photo" src={IMG("social.jpg")} alt="" style={{ objectPosition: "50% 50%" }} />
            <div className="grad" />
            <p className="pcap">Planned on Sunday. Posted all week. <span>Illustrative photograph.</span></p>
            <div className="folio light"><span><b>18</b> &nbsp; Social desk</span><span>VOICES · The Creator Edition</span></div>
          </section>
          <section className="pg pad grain">
            <div className="kicker">03 · Be everywhere</div>
            <h2 className="hd xl">Post it <em>once.</em></h2>
            <p className="deck">Connect your accounts once, then post or schedule every clip from one desk, across Instagram, TikTok, YouTube, X, LinkedIn, Facebook and Threads.</p>
            <img className="shot" src={IMG("ui-social.jpg")} alt="" style={{ marginTop: 34 }} />
            <p className="cap" style={{ marginTop: 12 }}>A sample week and figures, for illustration.</p>
            <div className="ruled c3" style={{ marginTop: "auto" }}>
              <div><h4>Plan the week</h4><p>Schedule clips on the calendar, and they go out on their own.</p></div>
              <div><h4>See what worked</h4><p>Analytics shows how every post did, network by network.</p></div>
              <div><h4>On Scale and Pro</h4><p>Posting to all 7 networks comes with Scale and Pro.</p></div>
            </div>
            <Folio n={19} name="Social desk" side="r" />
          </section>
        </Frame>

        {/* 20–21 · Hosting */}
        <Frame w={1632} label="Pages 20 and 21: hosting">
          <section className="pg pad grain" id="p20">
            <div className="kicker">04 · Own your show</div>
            <h2 className="hd l">Your feed. Your <em>rules.</em></h2>
            <p className="deck">We host your show and its feed, free on every plan, and list it in the MilitaryVoices directory. Publish once, and you're in the apps your listeners already use.</p>
            <div className="apps">
              {["Apple Podcasts", "Spotify", "Amazon Music and Audible", "iHeartRadio", "YouTube Music", "Pocket Casts", "TuneIn", "Deezer", "Player FM", "Castbox", "Podcast Index, which feeds dozens more", "We walk you through each one"].map((a) => <span key={a} style={a.startsWith("We walk") ? { color: "var(--gold-ink)", fontWeight: 600 } : undefined}>{a}</span>)}
            </div>
            <div className="ruled c3" style={{ marginTop: "auto" }}>
              <div><h4>Counts you can trust</h4><p>A download counts once per listener a day, and bots don't count.</p></div>
              <div><h4>Move in, keep your listeners</h4><p>Bring your show from another host with every episode, and we check your old feed points here.</p></div>
              <div><h4>Your history comes too</h4><p>Bring your past numbers from Spotify and Buzzsprout.</p></div>
            </div>
            <Folio n={20} name="Hosting" side="l" />
          </section>
          <section className="pg full">
            <img className="photo" src={IMG("listener.jpg")} alt="" style={{ objectPosition: "50% 50%" }} />
            <div className="grad" />
            <p className="pcap">Wherever they listen, your show is there. <span>Illustrative photograph.</span></p>
            <div className="folio light"><span>VOICES · The Creator Edition</span><span>Hosting &nbsp; <b>21</b></span></div>
          </section>
        </Frame>

        {/* 22–23 · Discovery */}
        <Frame w={1632} label="Pages 22 and 23: Discovery">
          <section className="pg pad dark2" id="p22">
            <div className="kicker">05 · Grow</div>
            <h2 className="hd">Find your next guest, partner or <em>sponsor.</em></h2>
            <p className="deck">Search in plain English. Every profile shows real reach, audience quality and brand history, so you know who is really listening before you reach out.</p>
            <Browser url="militaryvoices.ai/discover" src={IMG("ui-discover-hero.jpg")} style={{ marginTop: 40 }} />
            <p className="cap" style={{ marginTop: 14 }}>militaryvoices.ai/discover, pictured with a sample creator.</p>
            <Folio n={22} name="Discovery" side="l" />
          </section>
          <section className="pg pad grain">
            <div className="stat"><span className="n">800M+</span><span className="l">creator profiles to search across Instagram, YouTube, TikTok, X and Twitch</span></div>
            <Browser url="militaryvoices.ai/discover" src={IMG("ui-discovery.jpg")} className="bleed-r" style={{ marginTop: 34 }} />
            <p className="cap" style={{ marginTop: 12 }}>Sample profiles and figures, for illustration.</p>
            <div className="ruled c2" style={{ marginTop: "auto" }}>
              <div><h4>Ask like you'd ask a friend</h4><p>"Army veterans in outdoors and hunting" comes back as a ranked list.</p></div>
              <div><h4>Nine sections on every profile</h4><p>Decision signals, audience quality, growth, demographics, brand collaborations and lookalikes.</p></div>
              <div><h4>Try it free</h4><p>A free account includes 3 searches and 3 full profiles. Scale and Pro add more each month.</p></div>
              <div><h4>Book a guest, Be a guest</h4><p>On Pro, find people who've been guests on other podcasts, or shows that take guests in your field.</p></div>
            </div>
            <Folio n={23} name="Discovery" side="r" />
          </section>
        </Frame>

        {/* 24–25 · Radio */}
        <Frame w={1632} label="Pages 24 and 25: MilitaryVoices Radio">
          <section className="pg full" id="p24">
            <img className="photo" src={IMG("radio.jpg")} alt="" style={{ objectPosition: "62% 50%" }} />
            <div className="grad" />
            <p className="pcap">Book a slot, send your guests a link, and go on the air. <span>Illustrative photograph.</span></p>
            <div className="folio light"><span><b>24</b> &nbsp; Radio</span><span>VOICES · The Creator Edition</span></div>
          </section>
          <section className="pg pad dark">
            <div className="kicker">05 · Grow</div>
            <h2 className="hd xl">Get on the <em>air.</em></h2>
            <p className="deck">MilitaryVoices Radio is our live station. When it's on air, it runs weekdays from 7 am to 10 pm Eastern, and every slot is a show of your own, produced by Alex.</p>
            <div className="slots">
              <div><strong>30<small>minutes</small></strong><p>24 of them live, with an intro and a thank-you.</p></div>
              <div><strong>60<small>minutes</small></strong><p>54 of them live, for a longer conversation.</p></div>
            </div>
            <div className="steps" style={{ marginTop: 30 }}>
              <div><h4>Pick a slot</h4><p>See the next dates and open slots at militaryvoices.ai/radio/book.</p></div>
              <div><h4>Send your guests their link</h4><p>They join from their browser, with nothing to install.</p></div>
              <div><h4>Alex checks everyone in</h4><p>Camera and mic, before anyone goes on.</p></div>
              <div><h4>You're on the air</h4><p>Listeners tune in at militaryvoices.ai/radio.</p></div>
            </div>
            <div className="onair" style={{ marginTop: "auto" }}><i />Free during the beta</div>
            <Folio n={25} name="Radio" side="r" />
          </section>
        </Frame>

        {/* 26–27 · Events and Travel */}
        <Frame w={1632} label="Pages 26 and 27: member events and Travel">
          <section className="pg grain" id="p26" style={{ display: "flex", flexDirection: "column" }}>
            <div className="half-ph"><img src={IMG("event.jpg")} alt="" style={{ objectPosition: "50% 50%" }} /></div>
            <div className="half-pad" style={{ display: "flex", flexDirection: "column", flex: 1 }}>
              <div className="kicker">05 · Grow</div>
              <h2 className="hd s">Host your own <em>event.</em></h2>
              <p className="deck">Make an event from your dashboard, free. It's live the moment you create it.</p>
              <div className="ruled c2" style={{ marginTop: 28 }}>
                <div><h4>Just you, or a lineup</h4><p>Host it yourself, or bring a lineup of guests.</p></div>
                <div><h4>Online or in person</h4><p>A live show from anywhere, or a room full of people.</p></div>
                <div><h4>Live when you create it</h4><p>No waiting for a review. Share it the same day.</p></div>
                <div><h4>Links you can track</h4><p>Every link you share counts its clicks, so you know what worked.</p></div>
              </div>
              <p className="cap" style={{ marginTop: "auto" }}>Illustrative photograph.</p>
            </div>
            <Folio n={26} name="Events" side="l" />
          </section>
          <section className="pg grain" style={{ display: "flex", flexDirection: "column" }}>
            <div className="half-ph"><img src={IMG("travel.jpg")} alt="" style={{ objectPosition: "50% 45%" }} /></div>
            <div className="half-pad" style={{ display: "flex", flexDirection: "column", flex: 1 }}>
              <div className="kicker">05 · Grow</div>
              <h2 className="hd s">Perks for the <em>road.</em></h2>
              <p className="deck">Your Travel page gathers military and veteran perks in one place, for every signed-in creator.</p>
              <div className="nums">
                <div><strong>14</strong><span>airlines</span></div>
                <div><strong>21</strong><span>hotel brands</span></div>
                <div><strong>10</strong><span>lodging programs</span></div>
              </div>
              <div className="feat" style={{ marginTop: 26 }}>
                <div><h4>Who qualifies, and how to book</h4><p>Each perk says who it's for, how you prove it and where to book.</p></div>
                <div><h4>Fares and bags</h4><p>Military fares where an airline has them, and bag allowances for personal trips and for travel on orders.</p></div>
              </div>
              <p className="cap" style={{ marginTop: "auto" }}>Check each perk's terms with the airline or hotel. Illustrative photograph.</p>
            </div>
            <Folio n={27} name="Travel" side="r" />
          </section>
        </Frame>

        {/* 28–29 · Plans */}
        <Frame w={1632} label="Pages 28 and 29: plans">
          <section className="pg pad grain" id="p28">
            <div className="kicker">06 · Start</div>
            <h2 className="hd l">Pick your <em>plan.</em></h2>
            <p className="deck">Start on Growth, free. Add more when your show needs it.</p>
            <div className="plan growth" style={{ marginTop: 30 }}>
              <div className="nm">Growth</div>
              <div className="pr">Free<small>for as long as you like</small></div>
              <ul style={{ marginTop: 14 }}>
                <li>My Studio, 2 hours a month</li>
                <li>SmartLink and your show's website</li>
                <li>Podcast hosting and the directory</li>
                <li>Publish to the podcast apps</li>
                <li>Ask my show, for your listeners</li>
                <li>Invite a guest</li>
                <li>Zoom recordings, straight in</li>
                <li>Events with Alex, our SI co-host</li>
                <li>Discovery: 3 searches and 3 full profiles</li>
                <li>Travel perks</li>
              </ul>
            </div>
            <div className="studio-list">
              <h4>The whole Studio, on every plan</h4>
              <p>Go live on YouTube, Facebook and more. Up to 9 scenes, 6 logos and 10 banners. Intro and outro videos. Slides up to 60 pages. Guests from a link, and backstage. Screen share with sound. 2 extra cameras. A teleprompter with up to 50 scripts. Setups you can reuse. Mark a clip. Every show saved to your Library.</p>
            </div>
            <Folio n={28} name="Plans" side="l" />
          </section>
          <section className="pg pad grain" style={{ paddingTop: 56 }}>
            <div className="plan-grid">
              <div className="plan">
                <div className="nm">Scale</div>
                <div className="pr">$19.95<small>a month, or $199 a year</small></div>
                <div className="plus">Everything in Growth, plus</div>
                <ul>
                  <li>My Studio, 4 hours a month</li>
                  <li>Post to all your socials<small>YouTube, Instagram, TikTok, Facebook, LinkedIn, X and Threads</small></li>
                  <li>30 Pōstify credits a month<small>About 3 episodes animated, or 6 Classic</small></li>
                  <li>4 captioned clips an episode</li>
                  <li>A clean episode, MP3 and MP4</li>
                  <li>Music and title edits</li>
                  <li>Discovery each month<small>10 searches, 5 full profiles, 10 contact emails</small></li>
                  <li>Extra credits 60¢ each</li>
                </ul>
              </div>
              <div className="plan pro">
                <div className="nm">Pro</div>
                <div className="pr">$49<small>a month, paid every 3 months: $147</small></div>
                <div className="plus">Everything in Scale, plus</div>
                <ul>
                  <li>My Studio, 10 hours a month</li>
                  <li>90 Pōstify credits a month<small>About 7 episodes animated, or 12 Classic</small></li>
                  <li>6 clips an episode</li>
                  <li>Book a guest and Be a guest</li>
                  <li>Discovery Pro included<small>100 searches, 25 full profiles, 50 contact emails a month</small></li>
                  <li>Verified creators included</li>
                  <li>Extra credits 50¢ each</li>
                </ul>
              </div>
            </div>
            <div className="tag" style={{ marginTop: 22 }}>Add-ons</div>
            <div className="addons" style={{ marginTop: 10 }}>
              <div><b>Discovery Pro</b><strong>$50 a month</strong><p>100 searches, 25 full profiles and 50 contact emails a month.</p></div>
              <div><b>Verified creators</b><strong>$10 a month</strong><p>Creators who've been on a MilitaryVoices event lineup, with their real numbers.</p></div>
              <div><b>Production</b><strong>$195 a month</strong><p>With Pro, paid every 3 months: $585. We produce up to 2 episodes a week. Nothing posts until you've seen it.</p></div>
            </div>
            <div className="orgs">
              <h4>Organizations: let's talk.</h4>
              <p>We can produce and stream your event with an on-site crew, license the platform to your organization and bring creators to your audience. <b>Contact us at militaryvoices.ai/pricing.</b></p>
            </div>
            <p className="fine">Prices in US dollars, as of 27 November 2026. Today's prices are at militaryvoices.ai/pricing.</p>
            <Folio n={29} name="Plans" side="r" />
          </section>
        </Frame>

        {/* 30–31 · Start and colophon */}
        <Frame w={1632} label="Pages 30 and 31: start in three steps, and the colophon">
          <section className="pg pad grain" id="p30">
            <div className="kicker">Start today</div>
            <h2 className="hd m">Three steps to your first <em>show.</em></h2>
            <div className="big-steps">
              <div><h4>Make your free account</h4><p>Go to militaryvoices.ai and press Start free. We email you a code to sign in, so there's no password to remember.</p></div>
              <div><h4>Set up your SmartLink</h4><p>Add your photo, your show and your links. Your page is live at militaryvoices.ai/yourname.</p></div>
              <div><h4>Open My Studio and invite your guest</h4><p>Press Invite guests, send the link, and press record.</p></div>
            </div>
            <div className="qr">
              {qrSvg}
              <div><h4>Scan to start free</h4><p>Or go to <b>militaryvoices.ai</b> and press Start free.</p></div>
            </div>
            <Folio n={30} name="Start today" side="l" />
          </section>
          <section className="pg pad dark colo">
            <div className="mini">VOICES</div>
            <div className="ed">The Creator Edition · Issue 01 · Winter 2026</div>
            <div className="notes">
              <div><h4>About the photographs</h4><p>The photographs in this edition are illustrative. The people in them were created for this issue. They are not customers, and nothing here is a testimonial.</p></div>
              <div><h4>About the screens</h4><p>The product screens are real MilitaryVoices.ai pages, pictured with sample shows, people and figures.</p></div>
              <div><h4>Prices and plans</h4><p>Prices, plans and limits are as of 27 November 2026 and can change. Today's are at militaryvoices.ai/pricing.</p></div>
              <div><h4>Trademarks</h4><p>Apple Podcasts, Spotify, Amazon Music, Audible, iHeartRadio, YouTube, Zoom, StreamYard, OBS, Instagram, TikTok, X, LinkedIn, Facebook, Threads, Twitch and Buzzsprout are trademarks of their owners.</p></div>
              <div><h4>Say hello</h4><p>hello@militaryvoices.ai · militaryvoices.ai</p></div>
            </div>
            <p className="copy">© 2026 OHIOWA Management Group LLC, the company behind MilitaryVoices.ai. All rights reserved.</p>
            <Folio n={31} name="Colophon" side="r" />
          </section>
        </Frame>

        {/* 32 · Back cover */}
        <Frame w={816} keep label="Back cover">
          <section className="pg back cover">
            <img className="photo" src={IMG("back.jpg")} alt="" style={{ objectPosition: "45% 40%" }} />
            <div className="grad" />
            <div className="top">
              <div className="brand"><img src="/logo-wave.png" alt="" /><b>MilitaryVoices<span>.ai</span></b></div>
              <div>VOICES · The Creator Edition</div>
            </div>
            <div className="main">
              <div>
                <h2>Your show starts <em>here.</em></h2>
                <p>Start free at <b>militaryvoices.ai</b></p>
              </div>
              <div className="tile"><div dangerouslySetInnerHTML={{ __html: qr }} /><small>Scan to start</small></div>
            </div>
            <div className="foot"><span>Illustrative photograph</span><span>militaryvoices.ai</span></div>
          </section>
        </Frame>
      </main>
    </div>
  );
}
