// A draft reply for mail that came in to hello@.
//
// A podcaster who writes back gets an answer from a person; this writes the
// first version so the person edits and presses send rather than starting
// from a blank page. It knows who wrote in, what they were sent, where they
// are on the day, and which half-hours are open — and it never confirms a
// change it cannot make. Two voices: Riccoh, host to host, for anything about
// a slot, a swap, co-hosting or a favour; the team for logistics, files,
// links and technical questions.
import Anthropic from "@anthropic-ai/sdk";
import { storage } from "./storage.js";
import { aboutRadio, KNOWLEDGE } from "./help.js";
import { hiddenNoteFor } from "./hiddenMenu.js";
import { ABOUT_THE_EPISODE, guestReplyFacts, guestReplyOf, guestShowOf, namesBookedBy, type GuestShow } from "./guestReply.js";
import { sureFirstName } from "./firstName.js";
import { accountFactsFor, ACCOUNT_RULES, senderVerified } from "./accountFacts.js";
import { OTHERS_RULE, PLATFORM_RULE, moneyRule } from "./answerRules.js";
import type { InboundEmailRow } from "../shared/schema.js";

export interface InboundDraft {
  category: "scheduling" | "materials" | "question" | "cancel" | "thanks" | "other";
  summary: string;
  from: "riccoh" | "team";
  subject: string;
  reply: string;
  /** One to three sentences answering what they asked, for the automatic
   *  acknowledgement — or empty when nothing in the context answers it. */
  ack: string;
  /** False for mail no person wrote to us: newsletters, sales pitches, notifications. Alex doesn't answer those. */
  respond: boolean;
  /** False when "ack" fully answers them and nothing is left for a person to do. */
  needsPerson: boolean;
  /** The yearly event, or the year-round platform: decides the email's frame and voice. */
  topic: "marathon" | "platform";
}

/** One conversation: the subject without its Re:/Fwd: prefixes. */
export const threadKey = (subject: string) => subject.replace(/^\s*((re|fwd?|aw)\s*:\s*)+/i, "").trim().toLowerCase();

const ET = "America/New_York";

/**
 * The part they typed. A reply from a mail client carries the whole email it
 * answers underneath, quoted; the drafter choked on it and the panel showed
 * a wall of our own words. Everything from the first "On … wrote:" line, or
 * the first quoted line, is the quote.
 */
export function stripQuoted(text: string): string {
  return splitQuoted(text).said;
}
/** What they typed, and the email they're answering underneath it. */
function splitQuoted(text: string): { said: string; quoted: string } {
  const lines = text.replace(/\r/g, "").split("\n");
  let cut = lines.length;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i].trim();
    if (/^>/.test(l) || /^On .{6,120} wrote:$/.test(l) || /^-{2,}\s*Original Message\s*-{2,}$/i.test(l) || /^From: .+$/.test(l) && i + 1 < lines.length && /^(Sent|Date): /.test(lines[i + 1].trim())) { cut = i; break; }
  }
  return { said: lines.slice(0, cut).join("\n").trim(), quoted: lines.slice(cut).join("\n") };
}

/** What a message is about, worked out before Alex writes a word (PM, 24 Dec 2026). */
export interface MailAbout {
  /** They, or the email they're answering, brought up MilitaryVoices Radio. */
  radio: boolean;
  /** They're a guest answering a booking or reminder email; `show` when we can tell whose show it is. */
  guest: { show: GuestShow | null } | null;
}
export async function mailAbout(m: InboundEmailRow): Promise<MailAbout> {
  const { said, quoted } = splitQuoted(m.bodyText);
  const reply = m.toAddr === "Help chat" ? null : guestReplyOf(m, quoted);
  const found = reply ? await guestShowOf(reply, m.fromEmail).catch((e) => { console.error("guest reply:", (e as Error).message); return { show: null, isHost: false }; }) : null;
  const guest = found && !found.isHost ? { show: found.show } : null;
  // Our booking email isn't about Radio, whatever the host's name is, so there only their own words count.
  if (reply) return { radio: aboutRadio(said), guest };
  const sent = m.broadcastId ? (await storage.listSentBroadcasts()).find((b) => b.id === m.broadcastId) : undefined;
  return { radio: aboutRadio([m.subject, m.bodyText, sent?.subject ?? "", sent?.bodyText ?? ""].join("\n")), guest };
}

function at(startAtUtc: string, slotMinutes: number, slot: number): string {
  return new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZone: ET })
    .format(new Date(Date.parse(startAtUtc) + slot * slotMinutes * 60_000));
}

/**
 * Everything the drafter is allowed to know, as plain lines. Anything about the sender themselves (their slot, their
 * Radio sessions and booth links, what we emailed them, this conversation, their account) only when the sender is
 * verified (senderVerified in accountFacts.ts: their From is an account and its DKIM passed). A From line alone can
 * be forged, and Alex's first reply goes out automatically (PM, 18 Dec 2026).
 */
export async function inboundContext(m: InboundEmailRow, verified = false, about?: MailAbout): Promise<string> {
  const { radio, guest } = about ?? (await mailAbout(m));
  const ev = await storage.getFeaturedEvent();
  const lines: string[] = [];
  const day = new Intl.DateTimeFormat("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric", timeZone: ET }).format(new Date(ev.startAtUtc));
  lines.push("Marathon facts (only for questions about the event):");
  lines.push(`Event: ${ev.name}. Day: ${day}. First show ${at(ev.startAtUtc, ev.slotMinutes, 0)} Eastern. Slots are ${ev.slotMinutes} minutes.`);
  const all = await storage.listSignups(ev.id);
  const total = Math.floor((ev.durationHours * 60) / ev.slotMinutes);
  const taken = new Set(all.filter((s) => s.status !== "cancelled").map((s) => s.slotIndex));
  const open = Array.from({ length: total }, (_, i) => i).filter((i) => !taken.has(i)).map((i) => at(ev.startAtUtc, ev.slotMinutes, i));
  lines.push(open.length ? `Open half-hours on the day (Eastern): ${open.join(", ")}.` : "No half-hours are open on the day.");
  const mine = verified ? all.filter((s) => s.email.trim().toLowerCase() === m.fromEmail.trim().toLowerCase()).sort((a, b) => b.id - a.id) : [];
  if (!verified) {
    lines.push("We can't confirm who sent this email, so you know nothing about the sender's own bookings or account: any question about them gets \"someone will get back to you as soon as possible\".");
  } else if (mine.length) {
    const s = mine[0];
    lines.push(`Sender is on the lineup: ${s.hostName}, "${s.podcastName}", slot ${at(ev.startAtUtc, ev.slotMinutes, s.slotIndex)} Eastern, status ${s.status}.`);
  } else {
    lines.push("Sender has no booking on the lineup.");
  }
  // MilitaryVoices Radio (launch week 16–20 Nov 2026): its sessions are not the Marathon's slots.
  const radioOff = (await storage.getSetting("dx:off")) === "1";
  // Off, and nobody asked: not a word about it. Alex told a guest Radio was on a break when they asked when their episode airs.
  if (radioOff && !radio) lines.push("They didn't ask about MilitaryVoices Radio, so don't mention it. When a show airs, comes out or goes live is about that podcaster's own show, never about Radio.");
  else try {
    const ids = JSON.parse((await storage.getSetting("dx:events")) ?? "[]") as number[];
    const me = m.fromEmail.trim().toLowerCase();
    const sessions: string[] = [];
    for (const id of ids) {
      const rev = await storage.getEventById(id);
      if (!rev) continue;
      for (const s of (await storage.listSignups(id)).filter((x) => verified && x.status !== "cancelled" && x.email.trim().toLowerCase() === me)) {
        const startMs = Date.parse(rev.startAtUtc) + s.slotIndex * rev.slotMinutes * 60_000;
        const endMs = startMs + (s.slotSpan || 1) * rev.slotMinutes * 60_000;
        const dayLabel = new Intl.DateTimeFormat("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: ET }).format(new Date(startMs));
        const clock = (ms: number) => new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZone: ET }).format(new Date(ms));
        sessions.push(`${dayLabel}, ${clock(startMs)} to ${clock(endMs)} Eastern, "${s.podcastName}", booth https://www.militaryvoices.io/booth/${s.id}`);
      }
    }
    lines.push("MilitaryVoices Radio facts (for anything about Radio, its sessions or its booth; this is not the Marathon):");
    // Switched off (Andrew, 14 Dec 2026): site_settings "dx:off", see radioOff in digitalExperience.ts.
    if (radioOff) lines.push("MilitaryVoices Radio is taking a break: it is off the air and takes no bookings. This overrides anything else said about Radio. Never give a return date, never invite anyone to book or listen, and never say a booked session will air. Past recordings are still in the host's Library.");
    else lines.push("Radio is the live station for military and veteran voices, Monday to Friday, 7 am to 10 pm Eastern. Launch week is 16 to 20 November 2026. A free 30 or 60 minute session is booked at https://www.militaryvoices.io/radio/book, and the lineup is at https://www.militaryvoices.io/radio. Customers call where they go on air their Radio show (the dashboard menu says Radio, the button says Enter Radio); say \"your Radio show\", never \"booth\". It opens one hour before a session: sign in with the email booked with and press Radio in the menu, or use the link from the reminder. Join 10 minutes early to check the microphone; the camera is optional. At the start time a three-minute countdown runs, the radio manager plays a short introduction, then the host is live; the bar at the top turns red and says ON AIR with the time remaining. A guest joins with the Copy guest link button there. How it works: https://www.militaryvoices.io/help/booth.");
    if (verified) lines.push(sessions.length ? `Sender's Radio sessions: ${sessions.join("; ")}.` : "Sender has no Radio session booked.");
  } catch { /* the Marathon facts above still stand */ }
  if (guest) lines.push(guestReplyFacts(guest.show));
  const hidden = await hiddenNoteFor(verified ? m.fromEmail : "");
  if (hidden) lines.push(hidden);
  const sent = await storage.listSentBroadcasts();
  if (verified) {
    const hist = await storage.getContactHistory(m.fromEmail);
    const subjects = hist.sends.map((x) => sent.find((b) => b.id === x.broadcastId)?.subject).filter(Boolean) as string[];
    if (subjects.length) lines.push(`Emails we sent them, latest last: ${subjects.slice(-5).join(" | ")}.`);
  }
  if (m.broadcastId) {
    const b = sent.find((x) => x.id === m.broadcastId);
    if (b) lines.push(`They are replying to our email "${b.subject}", which said: ${b.bodyText.slice(0, 700)}`);
  }
  // Their own account (accountFacts.ts), read-only.
  if (verified) {
    const facts = await accountFactsFor(m.fromEmail).catch((e) => { console.error("account facts:", (e as Error).message); return ""; });
    if (facts) lines.push(`${ACCOUNT_RULES}\n${facts}`);
  }
  // Earlier in this same conversation, oldest first, so a follow-up is answered in context.
  const earlier = !verified ? [] : (await storage.listInboundByEmail(m.fromEmail))
    .filter((r) => r.id !== m.id && threadKey(r.subject) === threadKey(m.subject) && Date.parse(r.receivedAt) <= Date.parse(m.receivedAt || new Date().toISOString()))
    .reverse().slice(-4);
  if (earlier.length) {
    lines.push("Earlier in this conversation (oldest first):");
    for (const r of earlier) {
      lines.push(`- They wrote: ${(stripQuoted(r.bodyText) || r.bodyText).slice(0, 600)}`);
      if (r.ackText) lines.push(`- Alex replied: ${r.ackText.slice(0, 600)}`);
      if (r.replyText && r.replyFrom !== "alex") lines.push(`- A person on the team replied: ${r.replyText.slice(0, 600)}`);
    }
  }
  return lines.join("\n");
}

export async function draftReply(m: InboundEmailRow, opts: { verified?: boolean } = {}): Promise<InboundDraft> {
  // Who wrote it, checked fresh every time (webhook and Admin's redraft alike). A help-chat row has no email to check.
  const verified = opts.verified ?? (m.toAddr === "Help chat" ? false : await senderVerified(m.fromEmail, m.resendId).catch(() => false));
  const about = await mailAbout(m);
  const context = await inboundContext(m, verified, about);
  const client = new Anthropic();
  const system = `You draft replies for MilitaryVoices.io, a year-round platform for military and veteran podcasters and creators (Rooms, Studio, the Library, Pōstify, podcast hosting, Social Bio Link (called SmartLink until 23 December 2026), Discovery), which also runs The Podcast Marathon, a yearly one-day livestream of military and veteran shows (the last one was 5 October and is over). It also runs MilitaryVoices Radio, the live station for military and veteran voices, Monday to Friday, 7 am to 10 pm Eastern; its launch week is 16 to 20 November 2026. Someone on the team reads, edits and sends your "reply" draft; it is not sent automatically.

First decide "topic": "marathon" when they're asking about the event — a slot, the agenda, show day, their segment, reminders, the day's sponsors — and "platform" for everything else (recording, their studio (once called Rooms), the Studio console, the Library, Pōstify, clips, posting, their podcast, Social Bio Link, their account). Never answer a platform question with Marathon details. MilitaryVoices Radio (its sessions, times, the booth, guests, the lineup, replays) is "platform", never "marathon". If unsure, "platform".

Voices:
- "riccoh": Riccoh Player, USMC retired, the host of the Marathon. Host to host. Only for Marathon matters: a slot, a time change, a swap, co-hosting, an interview, a favour, a complaint about the day. Warm, direct, short sentences. Signs "Riccoh".
- "team": everything else. Plain and helpful. Signs "The Podcast Marathon team" on Marathon matters and "The MilitaryVoices.io team" on the platform.

Rules:
- 8th-grade reading level. Short. No corporate phrases. The event is "The Podcast Marathon"; the platform is "MilitaryVoices.io"; the station is "MilitaryVoices Radio" and its time slots are "sessions". Never call anything about Radio "the Marathon".
- Use only the facts in the context. Never invent times, links, names or promises.
- Never say a change is done. Say what will happen and who will confirm ("I'll move you and confirm by tomorrow").
- If they ask to cancel, acknowledge it kindly, do not argue, and say someone on the team will confirm.
${PLATFORM_RULE}
${moneyRule(" (https://www.militaryvoices.io/host/dashboard/billing)", 'Set "needsPerson" to true.')}
${OTHERS_RULE}
- If they ask a question you cannot answer from the context, say someone will get back to them as soon as possible. Never promise "a person", "a human", a call, or a time ("shortly", "today").
- Give times in Eastern and, when the sender's signature shows another zone, in theirs too.
- Address them by first name only when you're sure of it: they signed with it, or it's the first of two names. A lone name, a name after a rank or title, or a name that's only in their address may be a last name: write "Hi there," instead. End with the signature line only.

Also write "ack": one to three plain sentences, team voice, no greeting and no sign-off, that answer what they asked using only the context or the site knowledge below — the part of Alex's first reply that goes out the moment their mail arrives. When the site knowledge has the steps, give them and name the page as a full link (https://www.militaryvoices.io/help/library and so on). If neither answers it, or they asked to cancel or change a slot, or it's about a charge or refund, or it's about their account and the context has no YOUR ACCOUNT facts that answer it, make "ack" an empty string so the reply only says someone will get back to them as soon as possible. Say "SI", never "AI"; write Pōstify with the ō.

When the context shows earlier messages in this conversation, this is a follow-up: "ack" answers their newest message in light of what was already said, without repeating it.

Also set "needsPerson": false only when "ack" fully answers them and nothing is left for a person to do (no change to make, no account or booking to check, no decision, no complaint); true otherwise.

Also set "respond": false when no person wrote this to us — a newsletter, a marketing or sales pitch, a cold outreach selling a service, a notification, a receipt — and true for anyone asking, answering, thanking or telling us something.

Site knowledge (what the help desk knows):
${KNOWLEDGE}

Return JSON only: {"category":"scheduling|materials|question|cancel|thanks|other","summary":"one line on what they want","from":"riccoh|team","subject":"Re: ...","reply":"the email body, plain text","ack":"...","needsPerson":true,"respond":true,"topic":"platform|marathon"}`;
  const said = stripQuoted(m.bodyText) || m.bodyText;
  const user = `Context:\n${context}\n\nInbound email\nFrom: ${m.fromName ? `${m.fromName} <${m.fromEmail}>` : m.fromEmail}\nSubject: ${m.subject}\n\n${said.slice(0, 4000)}`;
  const res = await client.messages.create({
    model: "claude-sonnet-5",
    max_tokens: 3000,
    // The same long prompt (with the whole help desk) every time: cached, so it's quick and cheap.
    system: [{ type: "text", text: system, cache_control: { type: "ephemeral" } }],
    messages: [{ role: "user", content: user }],
  });
  const text = res.content.map((c) => ("text" in c ? c.text : "")).join("");
  const json = text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1);
  const parsed = JSON.parse(json) as Partial<InboundDraft>;
  const radioOff = !about.radio && (await storage.getSetting("dx:off")) === "1";
  const ack = safeAck(String(parsed.ack ?? "").trim().slice(0, 900), about, radioOff);
  const cats = ["scheduling", "materials", "question", "cancel", "thanks", "other"] as const;
  return {
    category: (cats as readonly string[]).includes(parsed.category ?? "") ? (parsed.category as InboundDraft["category"]) : "other",
    summary: String(parsed.summary ?? "").slice(0, 300),
    from: parsed.from === "riccoh" ? "riccoh" : "team",
    subject: String(parsed.subject ?? (m.subject.startsWith("Re:") ? m.subject : `Re: ${m.subject}`)).slice(0, 200),
    reply: String(parsed.reply ?? "").trim(),
    ack,
    respond: parsed.respond !== false,
    // A guest's message is usually meant for the host, so it stays in Needs a reply even when Alex answered it.
    needsPerson: parsed.needsPerson !== false || !ack || (!!about.guest && parsed.category !== "thanks"),
    topic: parsed.topic === "marathon" ? "marathon" : "platform",
  };
}

/**
 * The last look at Alex's answer before it goes out on its own. Two answers never leave, whatever was drafted: one that
 * brings up Radio while it's off and nobody asked, and one about a guest's episode when we can't tell which show it is.
 * Blank means the usual line, "Someone will get back to you as soon as possible."
 */
export function safeAck(ack: string, about: MailAbout, radioIsOff: boolean): string {
  if (radioIsOff && !about.radio && aboutRadio(ack)) return "";
  if (about.guest && !about.guest.show && ABOUT_THE_EPISODE.test(ack)) return "";
  return ack;
}

/**
 * Podcasters and sponsors: anyone we already hold a record for, or a
 * podcaster answering one of our emails about their show from another
 * address (Dr. Brown signed up with one and replied from his business one).
 */
export async function isKnownSender(email: string, subject = ""): Promise<boolean> {
  const e = email.trim().toLowerCase();
  if (!e.includes("@")) return false;
  const ev = await storage.getFeaturedEvent();
  const signups = await storage.listSignups(ev.id);
  if (signups.some((s) => s.email.trim().toLowerCase() === e)) return true;
  const subj = subject.toLowerCase();
  if (/^\s*re\s*:/.test(subj) && signups.some((s) => (s.podcastName ?? "").trim().length >= 6 && subj.includes((s.podcastName ?? "").trim().toLowerCase()))) return true;
  if (await storage.getProfileByEmail(e)) return true;
  if ((await storage.listSponsorInquiries()).some((s) => s.email.trim().toLowerCase() === e)) return true;
  if ((await storage.listContacts()).some((c) => c.email.trim().toLowerCase() === e)) return true;
  return false;
}

/** Mail that should never get an automatic answer: another machine's. */
export function looksAutomatic(m: { subject: string; fromEmail: string; bodyText: string }): boolean {
  const subj = m.subject.toLowerCase();
  const from = m.fromEmail.toLowerCase();
  if (/^(auto(matic)?[\s-]*reply|out of office|automatic reply|delivery status|undeliverable|mail delivery)/i.test(subj)) return true;
  if (/(no-?reply|mailer-daemon|postmaster|bounce|notification)@/.test(from)) return true;
  if (/@(militaryvoices?\.(ai|io)|resend\.dev)$/.test(from)) return true;
  return false;
}

/**
 * Mail that never needs a person's answer (Andrew, 24 Nov): no-reply senders, our own sends coming back in,
 * sign-in codes, Google / Zoom / Chrome Web Store notices, and newsletters (a List-Unsubscribe header, or
 * Precedence bulk or list). It lands as "No reply needed"; real people still land in Needs a reply.
 */
export function isAutomaticMail(m: { subject: string; fromEmail: string; bodyText: string }, headers: unknown): boolean {
  if (looksAutomatic(m)) return true;
  const subj = m.subject.toLowerCase();
  const from = m.fromEmail.toLowerCase();
  if (/\b(sign[- ]?in|log[- ]?in|verification|security|one[- ]time|confirmation)\s+code\b|\byour code\b|\bverify your (email|account)\b/.test(subj)) return true;
  const [local, domain = ""] = from.split("@");
  if (/(^|\.)(google\.com|zoom\.us|youtube\.com)$/.test(domain) && /(no-?reply|notif|alert|workspace|payments|calendar|cloud|chromewebstore|marketplace|billing|security|info|team|support)/.test(local)) return true;
  const h = new Map<string, string>();
  if (Array.isArray(headers)) for (const x of headers) { if (x && typeof x === "object") h.set(String((x as any).name ?? "").toLowerCase(), String((x as any).value ?? "")); }
  else if (headers && typeof headers === "object") for (const [k, v] of Object.entries(headers as Record<string, unknown>)) h.set(k.toLowerCase(), String(v ?? ""));
  if (h.get("list-unsubscribe") || h.get("list-id")) return true;
  if (/^(bulk|list|junk)$/i.test((h.get("precedence") ?? "").trim())) return true;
  const auto = (h.get("auto-submitted") ?? "").trim().toLowerCase();
  if (auto && auto !== "no") return true;
  return false;
}

/**
 * The acknowledgement itself. The frame is fixed — thanks, the answer when
 * we have one, and a person if that did not cover it — so a podcaster always
 * knows what happens next.
 */
export async function firstNameFor(m: { fromName: string; fromEmail: string }): Promise<string> {
  const given = sureFirstName(m);
  if (given) return given;
  // Mail forwarded through Google arrives without a display name, and an address alone can be last.first@ (firstName.ts).
  // So: what they typed when they booked a time with a host, then the host name we hold for the address, which counts only
  // when the address carries it, since a producer often books for the host.
  const e = m.fromEmail.trim().toLowerCase();
  const booked = await namesBookedBy(e).catch(() => [] as string[]);
  const ev = await storage.getFeaturedEvent();
  const sg = (await storage.listSignups(ev.id)).find((x) => x.email.trim().toLowerCase() === e);
  const held = [sg?.hostName, (await storage.getProfileByEmail(e))?.hostName].filter((n): n is string => !!n);
  return sureFirstName(m, [...booked.map((name) => ({ name, theirs: true })), ...held.map((name) => ({ name, theirs: false }))]);
}

// Alex never promises "a person", "a human", a call or "shortly" (Andrew, 20 Nov; PM 24 Nov after Daniel Flint's ack).
// The wording is "someone will get back to you as soon as possible". Test: script/alex-wording.test.ts.
export const ALEX_FOLLOW_UP = "If that doesn't cover it, just reply and someone will get back to you as soon as possible.";
export const ALEX_IF_NOT_ANSWERED = "If this doesn't answer your question, just reply to this email and someone will get back to you as soon as possible.";
export const ALEX_NO_ANSWER = "Someone will get back to you as soon as possible. If you have anything to add, just reply to this email.";

export function composeAck(m: InboundEmailRow, ack: string, first = sureFirstName(m), followUp = false): { subject: string; text: string; html: string } {
  const subject = m.subject.trim() ? (/^re:/i.test(m.subject) ? m.subject.trim() : `Re: ${m.subject.trim()}`) : "Re: your email to MilitaryVoices.io";
  const answer = ack.trim();
  const greeting = first ? `Hi ${first},` : "Hi there,";
  // A follow-up is a conversation already under way: the answer, and the way to a person.
  const paragraphs = followUp && answer ? [answer, ALEX_FOLLOW_UP] : [
    "Thank you for contacting us. Your message is very important to us.",
    ...(answer
      ? [answer, ALEX_IF_NOT_ANSWERED]
      : [ALEX_NO_ANSWER]),
    "For quick answers any time, I'm the Help button on militaryvoices.io.",
  ];
  const text = `${greeting}\n\n${paragraphs.join("\n\n")}\n\nAlex\nSI help desk · MilitaryVoices.io`;
  const esc = (v: string) => v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  // Full addresses in the answer become links; the bare "militaryvoices.io" in the last line opens the Help button.
  const link = (h: string) => h.replace(/https?:\/\/[^\s<]+/g, (u) => {
    const m = u.match(/^(.*?)([.,;:!?)\]]*)$/)!;
    return `<a href="${m[1]}" style="color:#053877;font-weight:600">${m[1]}</a>${m[2]}`;
  });
  const html =
    `<p>${esc(greeting)}</p>` +
    paragraphs.map((t) => `<p>${/https?:\/\//.test(t) ? link(esc(t)) : esc(t).replace("militaryvoices.io", '<a href="https://www.militaryvoices.io/#help" style="color:#053877;font-weight:600">militaryvoices.io</a>')}</p>`).join("") +
    alexSignatureHtml();
  return { subject, text, html };
}

/** Alex's sign-off: her picture, her name, and what she is. */
export function alexSignatureHtml(): string {
  return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin-top:22px;border-collapse:collapse"><tr>
  <td style="padding-right:14px;vertical-align:middle"><img src="https://www.militaryvoices.io/alex.jpg" width="56" height="56" alt="Alex" style="display:block;width:56px;height:56px;border-radius:50%;object-fit:cover"></td>
  <td style="vertical-align:middle;font-family:Helvetica,Arial,sans-serif">
    <div style="font-size:15px;font-weight:700;color:#0b1a3a">Alex</div>
    <div style="font-size:12px;color:#5b6478">SI help desk · MilitaryVoices.io</div>
  </td></tr></table>`;
}

/** The campaign a reply answers, read off its subject line. */
export async function matchBroadcast(subject: string): Promise<number | null> {
  const clean = subject.replace(/^\s*((re|fwd?|aw)\s*:\s*)+/i, "").trim().toLowerCase();
  if (!clean) return null;
  const sent = await storage.listSentBroadcasts();
  const hit = sent
    .filter((b) => b.subject.trim().toLowerCase() === clean)
    .sort((a, b) => Date.parse(b.sentAt ?? b.createdAt) - Date.parse(a.sentAt ?? a.createdAt))[0];
  return hit?.id ?? null;
}
