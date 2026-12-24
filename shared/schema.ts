import { pgTable, text, integer, bigint, boolean, serial, uniqueIndex, index, real } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";
import { fromSec, toSec } from "./clipSeconds.js";

// ---------------------------------------------------------------------------
// Events — every event lives as its own row now. One is flagged `isFeatured`
// (the event shown at "/" and used as the default for legacy links/admin).
// ---------------------------------------------------------------------------
export const events = pgTable("events", {
  id: serial("id").primaryKey(),
  slug: text("slug").notNull().default(""),
  isFeatured: boolean("is_featured").notNull().default(false),
  // Whether the public can see it at all. Off hides it from every public
  // listing *and* from a direct link — a hidden event is not a secret URL, it
  // is not reachable. Defaults on, so nothing that exists today changes.
  visible: boolean("visible").notNull().default(true),
  // Whether anybody may still claim a slot. Separate from "full", which is
  // arithmetic — every slot taken — and comes undone the moment one person
  // cancels. Closed is a decision: the lineup is set, the running order has
  // been printed and mailed, and a cancellation leaves a hole rather than
  // reopening the door. Only an admin turns it back on.
  closed: boolean("closed").notNull().default(false),
  name: text("name").notNull(),
  tagline: text("tagline").notNull().default(""),
  description: text("description").notNull().default(""),
  // Card artwork. A path under /public or an absolute URL; empty falls back to
  // a plain tile, so a new event without one still renders.
  imageUrl: text("image_url").notNull().default(""),
  startAtUtc: text("start_at_utc").notNull(), // ISO 8601 UTC string
  durationHours: integer("duration_hours").notNull().default(24),
  slotMinutes: integer("slot_minutes").notNull().default(60),
  // On-air time vs. sponsor/transition buffer within each booked slot.
  // e.g. a 30-minute slot with onAirMinutes=25 and bufferMinutes=5 (bufferPosition="after")
  // means the podcaster is live for the first 25 minutes, then 5 minutes for the
  // sponsor read / transition to the next show.
  onAirMinutes: integer("on_air_minutes").notNull().default(25),
  bufferMinutes: integer("buffer_minutes").notNull().default(5),
  bufferPosition: text("buffer_position").notNull().default("after"), // "before" | "after"
  adminPassword: text("admin_password").notNull().default("militaryvoice2026"),
  createdAt: text("created_at").notNull().default(""),
  // The day the event celebrates ("National Military Podcast Day"). Cards,
  // captions and the About page read it, so a second tenant changes one field.
  occasion: text("occasion").notNull().default("National Military Podcast Day"),
  // Public About page body. Blank paragraphs separate sections; a line
  // starting with "## " is a heading. Edited in Admin.
  about: text("about").notNull().default(""),
  // An event an event planner created for themselves (6 Oct): whose it is, and
  // where it stands — "draft" (theirs to edit, hidden), "pending" (sent to us
  // to approve), "approved" (public, studio unlocked). Empty for events we run.
  ownerEmail: text("owner_email").notNull().default(""),
  review: text("review").notNull().default(""),
  /** The organization that runs it (an event organizer's account); 0 for ours. */
  orgId: integer("org_id").notNull().default(0),
  // In person (7 Oct): where it is, for the event page's Getting there.
  // Empty for an online event, which shows none of it.
  venueName: text("venue_name").notNull().default(""),
  venueAddress: text("venue_address").notNull().default(""),
  /** The nearest airport's three-letter code (SAN), for fares to it. */
  airport: text("airport").notNull().default(""),
  // Members' own events (24 Nov 2026, Andrew: "Yes, build free first"). All empty for the events we run, which
  // keep their own page and behaviour. kind: "me" (one host, one time, no slots) | "lineup" (podcasters book slots).
  kind: text("kind").notNull().default(""),
  /** "online" | "person". */
  mode: text("mode").notNull().default(""),
  /** The event's own zone (IANA), so its times read the way its people will be there: "9:00 AM PT". */
  timezone: text("timezone").notNull().default(""),
  /** When it ends (ISO UTC); durationHours stays filled for everything older that reads it. */
  endAtUtc: text("end_at_utc").notNull().default(""),
  /** Do people sign up? "none" | "free" ("paid" is coming, not built). */
  signupMode: text("signup_mode").notNull().default(""),
  /** The planner's own sign-up questions, JSON: [{ q, type: "text" | "choice", options: string[] }], up to 5. */
  questions: text("questions").notNull().default(""),
  /** Where people join or watch an online event. Public only when nobody signs up; else it goes to who registered. */
  joinUrl: text("join_url").notNull().default(""),
  // Track R (26 Nov 2026): which events are ours. Filled on boot where blank (server/mvEvents.ts); "" until then.
  // (Not "kind": that one is members' own events, above.)
  /** "mv" (we run it: the Marathon, Radio days, LIVE productions) | "member" (a member's or organizer's) | "personal" (a member's own studio). */
  category: text("category").notNull().default(""),
  /** For "mv" events: "marathon" | "radio" | "live" | "" (anything else we run). */
  program: text("program").notNull().default(""),
});

/** Who signed up to attend a member's event (24 Nov 2026): one row per person per event. */
export const eventRegistrations = pgTable("event_registrations", {
  id: serial("id").primaryKey(),
  eventId: integer("event_id").notNull(),
  name: text("name").notNull().default(""),
  email: text("email").notNull().default(""),
  /** JSON: [{ q, a }], in the order the planner asked them. */
  answers: text("answers").notNull().default(""),
  /** Which shared link brought them (linkedin, facebook…), from /go/event/<id>?src=. */
  src: text("src").notNull().default(""),
  createdAt: text("created_at").notNull().default(""),
});
export type EventRegistration = typeof eventRegistrations.$inferSelect;

/** One click on an event's shared link, /go/event/<id>?src=<network>, counted like a sponsor's. */
export const eventClicks = pgTable("event_clicks", {
  id: serial("id").primaryKey(),
  eventId: integer("event_id").notNull(),
  src: text("src").notNull().default(""),
  createdAt: text("created_at").notNull().default(""),
});

export const insertEventSchema = createInsertSchema(events)
  .omit({ id: true, createdAt: true })
  .extend({
    name: z.string().min(1, "Event name is required"),
    slug: z
      .string()
      .min(1, "Slug is required")
      .regex(/^[a-z0-9-]+$/, "Use lowercase letters, numbers, and hyphens only"),
    onAirMinutes: z.number().int().min(1),
    bufferMinutes: z.number().int().min(0),
    bufferPosition: z.enum(["before", "after", "both"]),
  });
export const updateEventSchema = insertEventSchema.partial();
export type InsertEvent = z.infer<typeof insertEventSchema>;
export type UpdateEvent = z.infer<typeof updateEventSchema>;
export type EventRow = typeof events.$inferSelect;

// Public-safe event shape (never leak the admin password to the client)
// An event planner's email never leaves the server in a public payload.
/** Track R's category and program stay server-side (the admin MV events list carries them), so public answers don't change. */
export type PublicEvent = Omit<EventRow, "adminPassword" | "ownerEmail" | "category" | "program">;

// ---------------------------------------------------------------------------
// Signups — one podcaster/team claiming one slot
// ---------------------------------------------------------------------------
export const signups = pgTable("signups", {
  id: serial("id").primaryKey(),
  eventId: integer("event_id").notNull(),
  slotIndex: integer("slot_index").notNull(),
  /** How many slots in a row it holds: 2 is an hour on a 30-minute schedule (MilitaryVoices Radio). */
  slotSpan: integer("slot_span").notNull().default(1),
  podcastName: text("podcast_name").notNull(),
  hostName: text("host_name").notNull(),
  email: text("email").notNull(),
  phone: text("phone").notNull().default(""),
  numPeople: integer("num_people").notNull().default(1),
  /**
   * A second person on the show, by the address of their profile.
   *
   * The opening is Riccoh with Jane beside him, and the card said "with
   * Riccoh Player" over one photograph. Set by the organisers; the public
   * card shows both faces and both names.
   */
  coHostEmail: text("co_host_email").notNull().default(""),
  hasVideoIntro: boolean("has_video_intro").notNull().default(false),
  hasVideoOutro: boolean("has_video_outro").notNull().default(false),
  hasSlides: boolean("has_slides").notNull().default(false),
  hasImages: boolean("has_images").notNull().default(false),
  needsInterviewer: boolean("needs_interviewer").notNull().default(false),
  socialLinks: text("social_links").notNull().default(""),
  rssUrl: text("rss_url").notNull().default(""),
  youtubeUrl: text("youtube_url").notNull().default(""),
  // JSON array of connected social accounts (see server/uploadPost.ts),
  // snapshotted from the profile when the slot is claimed and refreshed
  // whenever the podcaster reconnects accounts.
  socialAccounts: text("social_accounts").notNull().default(""),
  // How the slot runs: "live" (they broadcast in real time) or "prerecorded"
  // (they hand us a finished episode to roll). Pre-recorded shows also choose
  // whether they open with a short live virtual intro.
  showFormat: text("show_format").notNull().default("live"),
  recordingUrl: text("recording_url").notNull().default(""),
  introStyle: text("intro_style").notNull().default("virtual"),
  // Who they are in the military community. Both optional — a supporter or an
  // organization has no branch.
  branch: text("branch").notNull().default(""),
  serviceStatus: text("service_status").notNull().default(""),
  // How they normally produce their show, so the studio team knows what to expect.
  recordingMode: text("recording_mode").notNull().default(""),
  postEdits: text("post_edits").notNull().default(""),
  streamPlatform: text("stream_platform").notNull().default(""),
  streamPlatformOther: text("stream_platform_other").notNull().default(""),
  // Show-day details the studio team needs.
  guests: text("guests").notNull().default(""),
  interviewQuestions: text("interview_questions").notNull().default(""),
  promoNotes: text("promo_notes").notNull().default(""),
  notes: text("notes").notNull().default(""),
  timezone: text("timezone").notNull().default(""),
  photoUrl: text("photo_url").notNull().default(""),
  status: text("status").notNull().default("confirmed"), // confirmed | cancelled
  createdAt: text("created_at").notNull(),
});

export const insertSignupSchema = createInsertSchema(signups)
  .omit({ id: true, createdAt: true, status: true })
  .extend({
    eventId: z.number().int().min(1),
    // Required for podcasters only — see the refinement below. Somebody here
    // for Discovery or to run an event may not have a show.
    podcastName: z.string().trim().max(160),
    interests: z.string().trim().max(200).default(""),
    hostName: z.string().min(1, "Your name is required"),
    email: z.string().email("Enter a valid email"),
    numPeople: z.number().int().min(1).max(2),
    slotIndex: z.number().int().min(0),
    slotSpan: z.number().int().min(1).max(2).default(1),
    photoUrl: z.string().min(1, "A photo is required"),
  });

export type InsertSignup = z.infer<typeof insertSignupSchema>;
export type SignupRow = typeof signups.$inferSelect;

// Public-safe signup shape shown on the open schedule (no contact info)
export type PublicSignup = Pick<
  SignupRow,
  | "id"
  | "eventId"
  | "slotIndex"
  | "slotSpan"
  | "podcastName"
  | "hostName"
  | "photoUrl"
  | "numPeople"
  | "hasVideoIntro"
  | "hasVideoOutro"
  | "hasSlides"
  | "hasImages"
  | "needsInterviewer"
  | "socialLinks"
  | "rssUrl"
  | "youtubeUrl"
  | "socialAccounts"
  | "showFormat"
  | "branch"
  | "serviceStatus"
  | "status"
> & {
  /** The second person on the show, when there is one. Enough of their
   *  profile for the card and for a profile dialog of their own. */
  coHost?: {
    hostName: string;
    photoUrl: string;
    podcastName: string;
    socialLinks: string;
    rssUrl: string;
    youtubeUrl: string;
    socialAccounts: string;
  } | null;
  /** The company backing this show, when one has. Named on the card. */
  sponsor?: { id: number; name: string; logoUrl: string; url: string } | null;
  /** Guests the host has added: name, title, face and intro (never their email). */
  guests?: { name: string; title: string; photoUrl: string; intro: string }[];
};

// ---------------------------------------------------------------------------
// Reminders — a fan asking to be notified before a specific signup goes live
// ---------------------------------------------------------------------------
export const reminders = pgTable("reminders", {
  id: serial("id").primaryKey(),
  signupId: integer("signup_id").notNull(),
  email: text("email").notNull(),
  name: text("name").notNull().default(""),
  phone: text("phone").notNull().default(""), // optional; for a future text reminder
  timezone: text("timezone").notNull().default(""), // fan's zone, for the email
  createdAt: text("created_at").notNull(),
  // When the "starting soon" email went out. Empty until it has; the claim
  // that sets it is what stops a double send.
  remindedAt: text("reminded_at").notNull().default(""),
});

export const insertReminderSchema = createInsertSchema(reminders)
  .omit({ id: true, createdAt: true })
  .extend({
    signupId: z.number().int().min(1),
    email: z.string().trim().email("Enter a valid email"),
    name: z.string().trim().min(1, "Tell us your name"),
    phone: z
      .string()
      .trim()
      .refine((v) => v === "" || v.replace(/\D/g, "").length >= 10, { message: "Enter a full phone number (or leave it blank)" })
      .default(""),
    timezone: z.string().trim().default(""),
  });

export type InsertReminder = z.infer<typeof insertReminderSchema>;
export type ReminderRow = typeof reminders.$inferSelect;

// ---------------------------------------------------------------------------
// Login tokens — one-time typed sign-in codes for podcaster (host) login.
// `token` holds a short human-typeable code (e.g. "482913"), not a link.
// A host only exists implicitly as "whoever has a signups row with this
// email" — there's no separate accounts table.
// ---------------------------------------------------------------------------
export const loginTokens = pgTable("login_tokens", {
  id: serial("id").primaryKey(),
  email: text("email").notNull(),
  token: text("token").notNull(),
  expiresAt: text("expires_at").notNull(),
  usedAt: text("used_at"),
  createdAt: text("created_at").notNull(),
});

export type LoginTokenRow = typeof loginTokens.$inferSelect;

// ---------------------------------------------------------------------------
// Podcaster profiles — one-time account setup per email. Claiming a slot
// reuses this instead of asking for the same details (name, photo, etc.)
// every time.
// ---------------------------------------------------------------------------
export const podcasterProfiles = pgTable("podcaster_profiles", {
  id: serial("id").primaryKey(),
  email: text("email").notNull().unique(),
  podcastName: text("podcast_name").notNull().default(""),
  hostName: text("host_name").notNull().default(""),
  /** What they came for, picked on the way in: events, grow, discover, host
   *  (comma-separated). Empty for everyone who signed up before it was asked —
   *  they came for the Marathon, so they count as podcasters. */
  interests: text("interests").notNull().default(""),
  /** They said yes to being found by brands in Discovery (7 Oct): off until they turn it on. */
  openToBrands: boolean("open_to_brands").notNull().default(false),
  /** The directory's own say over this card: left out, pinned higher (lower
   *  number first), or shown with the show's logo instead of the photo. */
  directoryHidden: boolean("directory_hidden").notNull().default(false),
  directoryOrder: integer("directory_order").notNull().default(1000),
  directoryImage: text("directory_image").notNull().default(""),
  phone: text("phone").notNull().default(""),
  numPeople: integer("num_people").notNull().default(1),
  hasVideoIntro: boolean("has_video_intro").notNull().default(false),
  hasVideoOutro: boolean("has_video_outro").notNull().default(false),
  hasSlides: boolean("has_slides").notNull().default(false),
  hasImages: boolean("has_images").notNull().default(false),
  needsInterviewer: boolean("needs_interviewer").notNull().default(false),
  socialLinks: text("social_links").notNull().default(""),
  // Optional show links. Both are stored normalized with an https:// scheme
  // (see optionalUrl below) so they can be rendered as plain anchors.
  rssUrl: text("rss_url").notNull().default(""),
  youtubeUrl: text("youtube_url").notNull().default(""),
  // Upload-Post user profile name + cached JSON array of connected accounts.
  uploadPostUsername: text("upload_post_username").notNull().default(""),
  socialAccounts: text("social_accounts").notNull().default(""),
  // How the slot runs: "live" (they broadcast in real time) or "prerecorded"
  // (they hand us a finished episode to roll). Pre-recorded shows also choose
  // whether they open with a short live virtual intro.
  showFormat: text("show_format").notNull().default("live"),
  recordingUrl: text("recording_url").notNull().default(""),
  introStyle: text("intro_style").notNull().default("virtual"),
  // Who they are in the military community. Both optional — a supporter or an
  // organization has no branch.
  branch: text("branch").notNull().default(""),
  serviceStatus: text("service_status").notNull().default(""),
  // Whether their audience figures may be counted in what we show sponsors.
  //
  // On by default. What this gates is a total with no names in it — sponsors
  // fund the production every host here uses, and a bigger honest combined
  // number is what gets the event paid for. Anything that would name a
  // podcaster's own figures is a separate question and is not covered by this.
  // The toggle is in their dashboard and turning it off takes one click.
  shareAudienceStats: boolean("share_audience_stats").notNull().default(true),
  // They've answered the "anything for us to play?" question — either way.
  // Without this, "no, nothing to send" left the checklist item open forever,
  // which is the one honest answer the list couldn't hear.
  mediaAnswered: boolean("media_answered").notNull().default(false),
  /** Same for "anything you want the host to mention?" — asked once, not every visit. */
  detailsAnswered: boolean("details_answered").notNull().default(false),
  // How they normally produce their show, so the studio team knows what to expect.
  recordingMode: text("recording_mode").notNull().default(""),
  postEdits: text("post_edits").notNull().default(""),
  streamPlatform: text("stream_platform").notNull().default(""),
  streamPlatformOther: text("stream_platform_other").notNull().default(""),
  // Show-day details the studio team needs.
  guests: text("guests").notNull().default(""),
  interviewQuestions: text("interview_questions").notNull().default(""),
  promoNotes: text("promo_notes").notNull().default(""),
  notes: text("notes").notNull().default(""),
  photoUrl: text("photo_url").notNull().default(""),
  /** The upload as sent: uncropped, up to 2400px. photoUrl beside it is a
   *  720px square crop — 2.4in at 300dpi, too small for a printed page.
   *  Lives only here, because syncSignupsFromProfile deliberately does not
   *  carry artwork to the bookings; anything needing print joins on email. */
  photoOriginalUrl: text("photo_original_url").notNull().default(""),
  // Their show artwork at print resolution, pulled from their own RSS feed.
  //
  // A podcast feed carries its cover art at 1400–3000px square because Apple
  // insists on it, which makes it the one high-resolution image of a show that
  // already exists and needs nobody to be emailed. The copy the site uses is
  // 720px and cannot be printed; this one can.
  artworkPrintUrl: text("artwork_print_url").notNull().default(""),
  /** Which AI accounts they have, asked once in the new-account flow (Andrew, 29 Nov): a comma list
   *  from AI_TOOLS ("none" alone). Read it with aiToolsOf(). Set only by PATCH /api/host/profile. */
  aiTools: text("ai_tools").notNull().default(""),
  /** When they answered (ISO, like the table's other times); "" = never asked. Older accounts stay ""
   *  and are not asked: only sign-up asks. */
  aiToolsAt: text("ai_tools_at").notNull().default(""),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

/** The AI accounts the new-account step offers (choose all that apply). */
export const AI_TOOLS = ["claude", "chatgpt", "perplexity", "gemini", "copilot", "other", "none"] as const;
export type AiTool = (typeof AI_TOOLS)[number];
/** The stored answer as a list, unknown values dropped. */
export function aiToolsOf(v: string | null | undefined): AiTool[] {
  return (v ?? "").split(",").map((p) => p.trim()).filter((p): p is AiTool => (AI_TOOLS as readonly string[]).includes(p));
}
/** Accounts made from this moment on are "new" and get asked (Andrew, 29 Nov: "ask new accounts"); older ones never are. */
export const AI_ASK_SINCE = "2026-11-29T05:00:00.000Z"; // 29 Nov 2026, midnight ET
/** Ask this account? Made since AI_ASK_SINCE and not answered yet. */
export function shouldAskAiTools(p: { createdAt?: string | null; aiToolsAt?: string | null }): boolean {
  const made = Date.parse(p.createdAt ?? "");
  return !p.aiToolsAt && Number.isFinite(made) && made >= Date.parse(AI_ASK_SINCE);
}
/** A chosen list, cleaned, or an error message: at least one, all from AI_TOOLS, "none" on its own. */
export function checkAiTools(v: unknown): { tools: AiTool[] } | { message: string } {
  if (!Array.isArray(v) || !v.every((x) => typeof x === "string")) return { message: "Pick the AI accounts you have, or None." };
  const tools = Array.from(new Set(v.map((x) => x.trim().toLowerCase())));
  if (!tools.length) return { message: "Pick at least one, or None." };
  if (!tools.every((x) => (AI_TOOLS as readonly string[]).includes(x))) return { message: "Pick from the list." };
  if (tools.includes("none") && tools.length > 1) return { message: "None can't go with other choices." };
  return { tools: AI_TOOLS.filter((t) => tools.includes(t)) };
}

// Optional URL field: blank is fine; anything else must look like a web
// address. A missing scheme is added so "youtube.com/@show" becomes a working link.
const optionalUrl = (label: string) =>
  z
    .string()
    .trim()
    .transform((v) => (v && !/^https?:\/\//i.test(v) ? `https://${v}` : v))
    .refine(
      (v) => {
        if (!v) return true;
        // "frankzaccari@gmail.com" becomes https://frankzaccari@gmail.com,
        // which is a technically valid URL with a username. Reject anything
        // carrying credentials, and require a real-looking hostname.
        if (/@/.test(v.replace(/^https?:\/\//i, "").split("/")[0])) return false;
        try {
          const u = new URL(v);
          if (!/^https?:$/.test(u.protocol)) return false;
          if (u.username || u.password) return false;
          return /^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/i.test(u.hostname);
        } catch {
          return false;
        }
      },
      { message: `Enter a valid ${label} link (or leave it blank)` },
    );

export const SERVICE_BRANCHES = [
  "Army",
  "Marine Corps",
  "Navy",
  "Air Force",
  "Space Force",
  "Coast Guard",
  "National Guard",
  "Not applicable",
] as const;

export const SERVICE_STATUSES = [
  "Active duty",
  "Veteran",
  "Retired",
  "Military spouse",
  "Military organization",
  "Supporter of the military",
] as const;

export const INTERVIEW_NEEDS = [
  { value: "none", label: "We've got this ourselves", hint: "You run the whole segment." },
  { value: "interview_me", label: "Please interview me", hint: "We'll line up a host to ask the questions." },
  { value: "find_guest", label: "Find me someone to interview", hint: "We'll bring you a guest from the community." },
] as const;
export type InterviewNeed = (typeof INTERVIEW_NEEDS)[number]["value"];

export const RECORDING_MODES = ["Record and edit", "Live stream", "Both"] as const;
export const POST_EDIT_ANSWERS = ["Yes", "No"] as const;
export const STREAM_PLATFORMS = [
  "Zoom",
  "Restream",
  "StreamYard",
  "Riverside",
  "OBS",
  "Twitch",
  "YouTube",
  "Other",
] as const;

export type ServiceBranch = (typeof SERVICE_BRANCHES)[number];
export type ServiceStatus = (typeof SERVICE_STATUSES)[number];

/** Empty (not answered) or one of the listed options. */
const optionalChoice = (options: readonly string[], label: string) =>
  z.string().trim().refine((v) => v === "" || options.includes(v), { message: `Pick a ${label} from the list` });

/**
 * Empty, or several of the listed options as a comma-separated string.
 * People use more than one tool — Riverside to record and StreamYard to go
 * live is an ordinary answer — so the question takes checkboxes. Stored in
 * the same text column rather than a new table; the set is small and fixed.
 */
const optionalChoices = (options: readonly string[], label: string) =>
  z.string().trim().refine(
    (v) => v === "" || v.split(",").map((p) => p.trim()).filter(Boolean).every((p) => options.includes(p)),
    { message: `Pick your ${label} from the list` },
  );

/** The stored comma-separated string as a list, and back. */
export function parseChoices(v: string | null | undefined): string[] {
  return (v ?? "").split(",").map((p) => p.trim()).filter(Boolean);
}
export function joinChoices(v: string[]): string {
  return v.join(", ");
}

export const profileFieldsSchema = createInsertSchema(podcasterProfiles)
  .omit({
    id: true,
    email: true,
    createdAt: true,
    updatedAt: true,
    photoUrl: true,
    uploadPostUsername: true,
    socialAccounts: true,
    aiTools: true,
    aiToolsAt: true,
  })
  .extend({
    // Required of podcasters only, in the refinement below: everyone else never
    // sees the field, and requiring it here left them unable to save at all.
    podcastName: z.string().trim().max(160),
    hostName: z.string().min(1, "Your name is required"),
    numPeople: z.number().int().min(1).max(2),
    rssUrl: optionalUrl("RSS feed"),
    youtubeUrl: optionalUrl("YouTube"),
    needsInterviewer: z.boolean(),
    shareAudienceStats: z.boolean(),
    mediaAnswered: z.boolean(),
    detailsAnswered: z.boolean(),
    showFormat: z.enum(["live", "prerecorded"]),
    introStyle: z.enum(["virtual", "straight"]),
    recordingUrl: optionalUrl("episode"),
    branch: optionalChoice(SERVICE_BRANCHES, "branch"),
    serviceStatus: optionalChoice(SERVICE_STATUSES, "status"),
    recordingMode: optionalChoice(RECORDING_MODES, "recording style"),
    postEdits: optionalChoice(POST_EDIT_ANSWERS, "yes or no"),
    streamPlatform: optionalChoices(STREAM_PLATFORMS, "platforms"),
    streamPlatformOther: z.string().trim().max(80, "Keep it under 80 characters"),
    guests: z.string().trim().max(2000, "Keep it under 2000 characters"),
    interviewQuestions: z.string().trim().max(4000, "Keep it under 4000 characters"),
    promoNotes: z.string().trim().max(2000, "Keep it under 2000 characters"),
  });

// Refined version used for validation. Kept separate because a schema with a
// refinement can no longer be `.extend()`ed.
/** The four reasons someone opens an account, asked on the way in. */
// The three paths in (6 Oct): podcaster = "grow,events", content creator =
// "create", event planner = "host". "discover" stays for older accounts.
export const INTERESTS = ["events", "grow", "discover", "host", "create", "brand"] as const;
export type Interest = (typeof INTERESTS)[number];
/** Which path an account is on, from what it said on the way in. */
export type MemberPath = "podcaster" | "creator" | "planner" | "brand";
export function pathOf(interests: string | null | undefined): MemberPath {
  const v = (interests ?? "").trim();
  // A brand or agency (7 Oct): here to find creators and sponsor shows, not to make content.
  if (/\bbrand\b/.test(v) && !/\b(events|grow)\b/.test(v)) return "brand";
  if (/\bhost\b/.test(v) && !/\b(events|grow)\b/.test(v)) return "planner";
  if (/\bcreate\b/.test(v) && !/\b(events|grow)\b/.test(v)) return "creator";
  return "podcaster";
}
/** A podcaster: here to get booked or to grow a show — or signed up before we asked. */
export function isPodcaster(interests: string | null | undefined): boolean {
  const v = (interests ?? "").trim();
  return !v || /\b(events|grow)\b/.test(v);
}

export const insertProfileSchema = profileFieldsSchema
  .superRefine((v, ctx) => {
    if (isPodcaster(v.interests) && !v.podcastName) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["podcastName"], message: "Podcast or show name is required" });
    }
    // A pre-recorded slot is only bookable once we can actually get the file.
    if (v.showFormat === "prerecorded" && !v.recordingUrl) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["recordingUrl"],
        message: "Add a link to your recorded episode so we can pull it before the event.",
      });
    }
  });

export type ShowFormat = "live" | "prerecorded";
export type IntroStyle = "virtual" | "straight";

export type InsertProfile = z.infer<typeof insertProfileSchema>;
export type ProfileRow = typeof podcasterProfiles.$inferSelect;
/** What GET /api/host/profile sends: the row, with the AI-accounts answer as a list (null = never asked). */
export type HostProfile = Omit<ProfileRow, "aiTools" | "aiToolsAt"> & { aiTools: AiTool[]; aiToolsAt: string | null; aiAsk: boolean };

// Public-safe podcaster shape (no contact info) for the homepage roster —
// podcasters who've finished a profile, whether or not they've claimed a slot.
export type PublicPodcaster = Pick<
  ProfileRow,
  "id" | "podcastName" | "hostName" | "photoUrl" | "numPeople" | "socialLinks" | "rssUrl" | "youtubeUrl" | "socialAccounts"
> & { email?: never };

// ---------------------------------------------------------------------------
// Connected social account (stored as JSON in `socialAccounts` columns).
// ---------------------------------------------------------------------------
export type SocialPlatform = "instagram" | "tiktok" | "youtube" | "x" | "linkedin" | "facebook" | "threads";
export interface SocialAccount {
  platform: SocialPlatform;
  username: string;
  displayName: string;
  url: string;
  image: string;
  /** Follower / subscriber count from the platform's analytics, when available. */
  followers?: number;
  /** LinkedIn: the company page posts go out as (Upload-Post's pin); unset = personal profile. */
  pageId?: string;
  /** LinkedIn: how many company pages this login manages (0 hides the picker). */
  pages?: number;
}

// ---------------------------------------------------------------------------
// Sponsors — three tiers on the public site. "presenting" gets a band of its
// own, "official" a static grid, "friend" the scrolling strip. A package is
// what they bought; the tier is only where the logo lands.
// ---------------------------------------------------------------------------
export const SPONSOR_TIERS = ["presenting", "official", "friend"] as const;
export type SponsorTier = (typeof SPONSOR_TIERS)[number];

export const sponsorPackages = pgTable("sponsor_packages", {
  id: serial("id").primaryKey(),
  eventId: integer("event_id").notNull().default(0),
  name: text("name").notNull(),
  /** Whole dollars — these are five-figure round numbers, not cart items. */
  price: integer("price").notNull().default(0),
  totalSlots: integer("total_slots").notNull().default(1),
  /** Which tier a sponsor lands in when this package is assigned to them. */
  tier: text("tier").notNull().default("official"),
  description: text("description").notNull().default(""),
  /** Where they pay. Handed over once an enquiry is in, not published in the
   *  packages list — the point of the form is to know who is buying. */
  checkoutUrl: text("checkout_url").notNull().default(""),
  sortOrder: integer("sort_order").notNull().default(0),
  active: boolean("active").notNull().default(true),
  createdAt: text("created_at").notNull(),
});

export const upsertSponsorPackageSchema = z.object({
  name: z.string().trim().min(1, "Name is required"),
  price: z.number().int().min(0).default(0),
  totalSlots: z.number().int().min(1).default(1),
  tier: z.enum(SPONSOR_TIERS).default("official"),
  description: z.string().trim().default(""),
  checkoutUrl: z.string().trim().max(600).default(""),
  sortOrder: z.number().int().default(0),
  active: z.boolean().default(true),
});
export type UpsertSponsorPackage = z.infer<typeof upsertSponsorPackageSchema>;
export type SponsorPackageRow = typeof sponsorPackages.$inferSelect;
/** A package plus how many of its slots are taken — derived, never stored. */
export type SponsorPackageWithSold = SponsorPackageRow & { sold: number };

export const sponsors = pgTable("sponsors", {
  id: serial("id").primaryKey(),
  // 0 = created before sponsors were per-event; treated as the featured event's.
  eventId: integer("event_id").notNull().default(0),
  name: text("name").notNull(),
  url: text("url").notNull().default(""),
  logoUrl: text("logo_url").notNull(),
  /** A sponsor's own video. When set, a media scene runs it in the handoff after each show they sponsor. */
  videoUrl: text("video_url").notNull().default(""),
  /** Where the logo shows. Existing rows predate tiers and stay "friend". */
  tier: text("tier").notNull().default("friend"),
  /** 0 = no package (a courtesy logo, or one tracked outside the site). */
  packageId: integer("package_id").notNull().default(0),
  sortOrder: integer("sort_order").notNull().default(0),
  active: boolean("active").notNull().default(true),
  createdAt: text("created_at").notNull(),
});

export const updateSponsorSchema = z.object({
  name: z.string().trim().min(1, "Name is required").optional(),
  url: z
    .string()
    .trim()
    .transform((v) => (v && !/^https?:\/\//i.test(v) ? `https://${v}` : v))
    .optional(),
  tier: z.enum(SPONSOR_TIERS).optional(),
  packageId: z.number().int().min(0).optional(),
  sortOrder: z.number().int().optional(),
  active: z.boolean().optional(),
  videoUrl: z.string().trim().refine((v) => v === "" || /^https?:\/\//i.test(v), "The video needs to be a link").optional(),
  /** A sharper logo, as a link (8 Oct: the brand's own full-size file). */
  logoUrl: z.string().trim().refine((v) => /^https:\/\//i.test(v), "The logo needs to be a link").optional(),
});
export type UpdateSponsor = z.infer<typeof updateSponsorSchema>;
export type SponsorRow = typeof sponsors.$inferSelect;
export type PublicSponsor = Pick<SponsorRow, "id" | "name" | "url" | "logoUrl" | "sortOrder" | "tier">;

// ---------------------------------------------------------------------------
// Broadcast cadence — the fixed sequence of emails every podcaster receives.
// A broadcast belongs to a step by carrying source = "cadence:<key>"; the step
// list is shared so the admin UI and the server never disagree about the keys.
// ---------------------------------------------------------------------------
/**
 * The emails a podcaster receives, in the order they arrive.
 *
 * Named for when they fire rather than numbered. "Email 4" tells whoever is
 * editing it nothing about who is reading it or what they already know;
 * "One hour before" tells them everything, and stops the day-before email
 * being written as though its reader has not heard from us yet.
 *
 * The keys are stored on every broadcast, so they never change — only the
 * labels do.
 */
export const CADENCE_STEPS = [
  { key: "welcome", label: "Welcome", blurb: "When they take a slot — what to do first", auto: false },
  { key: "materials", label: "Two weeks out", blurb: "Artwork, clips and guest names", auto: false },
  { key: "email-1", label: "Ten days out", blurb: "Pre-show checklist", auto: false },
  { key: "email-2", label: "Five days out", blurb: "Test your camera, mic and lighting", auto: false },
  { key: "email-3", label: "The day before", blurb: "You're on tomorrow — everything in one place", auto: false },
  { key: "email-4", label: "One hour before", blurb: "Final call, and how to join", auto: false },
  { key: "email-5", label: "After the show", blurb: "Thank you, and the replay", auto: false },
  { key: "email-6", label: "Clips ready", blurb: "Their segment, cut and ready to post", auto: false },
] as const;

/**
 * Transactional emails that report into the Cadence tab but are not edited
 * there.
 *
 * Their wording lives in server/email.ts because they carry per-person detail
 * a template cannot — the slot time, the calendar links, the sign-in code. The
 * rows under these keys exist only to count sends, which is why their bodies
 * are empty, and showing them beside the templates with an Edit button is how
 * somebody ends up sending a blank duplicate of a confirmation.
 */
export const CADENCE_AUTOMATIC = [
  { key: "confirmation", label: "Booking confirmation", blurb: "Sent the instant a slot is claimed, with their time and calendar links" },
  { key: "prep", label: "Prep nudge", blurb: "Two weeks before their slot" },
  { key: "final", label: "Final nudge", blurb: "Two days before their slot" },
  { key: "onair", label: "On-air nudge", blurb: "One hour before their slot" },
] as const;
/**
 * Everything a podcaster receives, in the order it reaches them.
 *
 * One list, not two. The split between "sent for you automatically" and
 * "yours to write" described how each email is *built*, which is our problem
 * and nobody else's — and it hid the fact that two of them were aimed at the
 * same moment: a hand-written "Two weeks out" and an automatic prep nudge,
 * neither aware of the other.
 *
 * `days` is the offset from the event, so a row can show the date it will
 * actually go. Null means it is triggered by something a person does rather
 * than by the calendar, and there is no date to show.
 */
export const CADENCE = [
  { key: "welcome", label: "Welcome", days: null, auto: false, blurb: "When they take a slot — what to do first" },
  { key: "confirmation", label: "Booking confirmation", days: null, auto: true, blurb: "The instant a slot is claimed, with their time and calendar links" },
  { key: "materials", label: "Two weeks out", days: -14, auto: false, blurb: "Artwork, clips and guest names" },
  { key: "prep", label: "Prep nudge", days: -14, auto: true, blurb: "Their slot time, and what is still outstanding" },
  { key: "email-1", label: "Ten days out", days: -10, auto: false, blurb: "Pre-show checklist" },
  { key: "email-2", label: "Five days out", days: -5, auto: false, blurb: "Test your camera, mic and lighting" },
  { key: "final", label: "Final nudge", days: -2, auto: true, blurb: "The practical details, and the green room" },
  { key: "email-3", label: "The day before", days: -1, auto: false, blurb: "You're on tomorrow — everything in one place" },
  { key: "onair", label: "On-air nudge", days: 0, auto: true, blurb: "One hour before their slot" },
  { key: "email-4", label: "One hour before", days: 0, auto: false, blurb: "Final call, and how to join" },
  { key: "email-5", label: "After the show", days: 1, auto: false, blurb: "Thank you, and the replay" },
  { key: "email-6", label: "Clips ready", days: 2, auto: false, blurb: "Their segment, cut and ready to post" },
] as const;

export type CadenceKey = (typeof CADENCE_STEPS)[number]["key"];

// ---------------------------------------------------------------------------
// Co-hosts — who is on the main stage with Alex, and when.
// ---------------------------------------------------------------------------
/**
 * The day is thirty-two shows with five minutes between each, and Alex runs
 * those five minutes alone unless a person joins her. A co-host takes an
 * hour of them — two handovers — from the main stage: introducing what is
 * coming up, talking about the day, keeping it moving.
 *
 * One person per hour. Banter between three is a panel, not a handover, and
 * a podcaster cannot take the hour their own show is on. The hour is the
 * unit because it is the smallest stretch worth turning a camera on for.
 */
export const COHOST_BLOCK_MINUTES = 60;

/**
 * Recording a show that happens somewhere else (Riverside, StreamYard, OBS):
 * an RTMP address and key into a room of its own; when the stream arrives it
 * records, and the file goes to the owner's Library.
 */
export const captures = pgTable("captures", {
  id: serial("id").primaryKey(),
  title: text("title").notNull().default(""),
  /** Whose Library it goes to. */
  ownerEmail: text("owner_email").notNull().default(""),
  room: text("room").notNull().default(""),
  ingressId: text("ingress_id").notNull().default(""),
  url: text("url").notNull().default(""),
  streamKey: text("stream_key").notNull().default(""),
  egressId: text("egress_id").notNull().default(""),
  /** waiting (no stream yet) · recording · done · failed */
  status: text("status").notNull().default("waiting"),
  recordingId: integer("recording_id"),
  createdBy: text("created_by").notNull().default(""),
  createdAt: text("created_at").notNull(),
});
export type CaptureRow = typeof captures.$inferSelect;

/**
 * Stream in: a podcaster's own stream key (StreamYard, Restream, OBS, any
 * "custom RTMP" destination). One key per podcaster, reused for every show;
 * each time they go live it becomes a recording in their Library. The key is
 * sealed at rest (secretBox); the ingress behind it is LiveKit's.
 */
export const streamKeys = pgTable(
  "stream_keys",
  {
    id: serial("id").primaryKey(),
    ownerEmail: text("owner_email").notNull().default(""),
    room: text("room").notNull().default(""),
    ingressId: text("ingress_id").notNull().default(""),
    url: text("url").notNull().default(""),
    /** Sealed with secretBox; open it with unseal(). */
    streamKey: text("stream_key").notNull().default(""),
    /** idle (waiting for a stream) · live · paused (monthly hours used) */
    status: text("status").notNull().default("idle"),
    pausedWhy: text("paused_why").notNull().default(""),
    /** The recording in progress, if any. */
    egressId: text("egress_id").notNull().default(""),
    recordingId: integer("recording_id"),
    liveSince: text("live_since").notNull().default(""),
    /** When the encoder dropped, while a recording is still open: a reconnect inside the grace period keeps one recording. */
    lostAt: text("lost_at").notNull().default(""),
    /** Something went wrong on the last go-live, in words for the podcaster. */
    problem: text("problem").notNull().default(""),
    createdAt: text("created_at").notNull(),
    rotatedAt: text("rotated_at").notNull().default(""),
    /** Which engine takes the stream: livekit (an ingress) or own (our MediaMTX box). */
    engine: text("engine").notNull().default("livekit"),
    /** sha256 of the key, so the ingest box's key checks find a row without opening every sealed key. Own engine only. */
    keyHash: text("key_hash").notNull().default(""),
  },
  (t) => ({ onePerPerson: uniqueIndex("stream_keys_owner_unique").on(t.ownerEmail), byHash: index("stream_keys_hash_idx").on(t.keyHash) }),
);
export type StreamKeyRow = typeof streamKeys.$inferSelect;

/** One go-live on a stream key: what the monthly hours are counted from. */
export const streamSessions = pgTable(
  "stream_sessions",
  {
    id: serial("id").primaryKey(),
    keyId: integer("key_id").notNull(),
    ownerEmail: text("owner_email").notNull().default(""),
    recordingId: integer("recording_id"),
    egressId: text("egress_id").notNull().default(""),
    startedAt: text("started_at").notNull(),
    /** Empty while it is still running. */
    endedAt: text("ended_at").notNull().default(""),
    seconds: integer("seconds").notNull().default(0),
  },
  (t) => ({ byOwner: index("stream_sessions_owner_idx").on(t.ownerEmail, t.startedAt) }),
);
export type StreamSessionRow = typeof streamSessions.$inferSelect;

/**
 * Studio hours (Andrew, 25 Nov 2026: Growth 2, Scale 4, Pro 10 a month): one row per stretch of time a creator's own
 * Studio is recording or live (both at once count once). Radio, the producer console and Stream in aren't counted here.
 */
export const studioSessions = pgTable(
  "studio_sessions",
  {
    id: serial("id").primaryKey(),
    studioId: integer("studio_id").notNull(),
    ownerEmail: text("owner_email").notNull().default(""),
    startedAt: text("started_at").notNull(),
    /** Empty while it is still running. */
    endedAt: text("ended_at").notNull().default(""),
    seconds: integer("seconds").notNull().default(0),
  },
  (t) => ({ byOwner: index("studio_sessions_owner_idx").on(t.ownerEmail, t.startedAt), byStudio: index("studio_sessions_studio_idx").on(t.studioId, t.endedAt) }),
);
export type StudioSessionRow = typeof studioSessions.$inferSelect;

/**
 * A Radio booking's own stream key ("I'll stream in" in the booth): an RTMP
 * ingress into that day's Radio room, whose participant carries the booking's
 * signupId, so the program page puts it on air on the clock like a booth
 * camera. The Radio broadcast is what records it; nothing is recorded here.
 */
export const radioFeeds = pgTable(
  "radio_feeds",
  {
    id: serial("id").primaryKey(),
    signupId: integer("signup_id").notNull(),
    room: text("room").notNull().default(""),
    ingressId: text("ingress_id").notNull().default(""),
    url: text("url").notNull().default(""),
    /** Sealed with secretBox. */
    streamKey: text("stream_key").notNull().default(""),
    /** Why the last stream was cut, in words for the host. */
    problem: text("problem").notNull().default(""),
    createdAt: text("created_at").notNull(),
  },
  (t) => ({ onePerBooking: uniqueIndex("radio_feeds_signup_unique").on(t.signupId) }),
);
export type RadioFeedRow = typeof radioFeeds.$inferSelect;

/** Listeners who signed up on a podcaster's SmartLink (Stay in touch): theirs, in their Contacts. */
export const bioSubscribers = pgTable(
  "bio_subscribers",
  {
    id: serial("id").primaryKey(),
    pageId: integer("page_id").notNull(),
    email: text("email").notNull(),
    name: text("name").notNull().default(""),
    createdAt: text("created_at").notNull(),
    /** When they unsubscribed from this creator's emails (their list only). Empty: still on it. */
    unsubscribedAt: text("unsubscribed_at").notNull().default(""),
    /** Where they signed up: "" = the SmartLink's Stay in touch, "website" = the podcast website's signup box. */
    source: text("source").notNull().default(""),
  },
  (t) => ({ onePerPage: uniqueIndex("bio_subscribers_page_email_unique").on(t.pageId, t.email) }),
);

/**
 * A creator's email to their fans (their SmartLink subscribers). Sending works through the
 * list a batch a minute (status "sending"), so a big list never floods the mail service.
 */
export const creatorCampaigns = pgTable("creator_campaigns", {
  id: serial("id").primaryKey(),
  ownerEmail: text("owner_email").notNull(),
  subject: text("subject").notNull().default(""),
  preheader: text("preheader").notNull().default(""),
  bodyText: text("body_text").notNull().default(""),
  status: text("status").notNull().default("draft"), // draft | scheduled | sending | sent
  scheduledFor: text("scheduled_for").notNull().default(""),
  recipientCount: integer("recipient_count").notNull().default(0),
  sentCount: integer("sent_count").notNull().default(0),
  sentAt: text("sent_at").notNull().default(""),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull().default(""),
}, (t) => [index("creator_campaigns_owner_idx").on(t.ownerEmail)]);
export type CreatorCampaignRow = typeof creatorCampaigns.$inferSelect;

/**
 * The newsletter writer (21 Dec 2026, server/newsletter.ts): what the AI took from one episode or post, kept so each is
 * read (and paid for) once. Server-only, like every table: RLS goes on by itself (schemaSync).
 */
export const newsletterItems = pgTable("newsletter_items", {
  id: serial("id").primaryKey(),
  ownerEmail: text("owner_email").notNull(),
  /** hosted:<episode id>, rss:<guid>, or <platform>:<post id>. */
  itemKey: text("item_key").notNull(),
  /** What it was read from (notes, transcript and the prompt's version): when that changes, it's read again. */
  sig: text("sig").notNull(),
  /** Analysis (server/newsletterPlan.ts) as JSON, already checked against the source. */
  analysis: text("analysis").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (t) => [uniqueIndex("newsletter_items_key").on(t.ownerEmail, t.itemKey)]);

/** One draft the newsletter writer made: it becomes an ordinary creator campaign (campaignId), theirs to edit and send. */
export const newsletterIssues = pgTable("newsletter_issues", {
  id: serial("id").primaryKey(),
  ownerEmail: text("owner_email").notNull(),
  template: text("template").notNull(),
  /** Item keys it was written from, as JSON. */
  items: text("items").notNull().default("[]"),
  /** Blocks left out for want of a source, and things to check, as JSON. */
  leftOut: text("left_out").notNull().default("[]"),
  checks: text("checks").notNull().default("[]"),
  campaignId: integer("campaign_id").notNull().default(0),
  /** writing | done | failed */
  status: text("status").notNull().default("writing"),
  model: text("model").notNull().default(""),
  inputTokens: integer("input_tokens").notNull().default(0),
  outputTokens: integer("output_tokens").notNull().default(0),
  createdAt: text("created_at").notNull(),
}, (t) => [index("newsletter_issues_owner_idx").on(t.ownerEmail)]);

/**
 * Invite a guest, saved for later (21 Dec 2026, Andrew; server/inviteSaved.ts). A template is the part of an invite
 * that's the same every time. It has no column for a guest, a date or a meeting link, so none can end up on the next
 * guest's invite.
 */
export const guestInviteTemplates = pgTable("guest_invite_templates", {
  id: serial("id").primaryKey(),
  ownerEmail: text("owner_email").notNull(),
  name: text("name").notNull(),
  /** The name in small letters: one of each per account. */
  nameKey: text("name_key").notNull(),
  showId: integer("show_id").notNull().default(0),
  whereKind: text("where_kind").notNull().default(""),
  note: text("note").notNull().default(""),
  questions: text("questions").notNull().default("[]"),
  includeBooking: integer("include_booking").notNull().default(0),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (t) => [uniqueIndex("guest_invite_templates_name").on(t.ownerEmail, t.nameKey)]);

/**
 * An invite that isn't sent yet, exactly as the form was left. Its own table, not a kind of guest_invites, so nothing
 * that reads invitations (the daily count, Next guest, reminders, the guest's page, the extension) can meet one.
 */
export const guestInviteDrafts = pgTable("guest_invite_drafts", {
  id: serial("id").primaryKey(),
  ownerEmail: text("owner_email").notNull(),
  /** The guest's private link once it's sent. The same one on every try, so an email we thought had failed still works. */
  token: text("token").notNull(),
  /** The form (DraftForm, server/inviteSaved.ts) as JSON. */
  form: text("form").notNull().default("{}"),
  briefId: integer("brief_id").notNull().default(0),
  /** When a send took hold of it ('' = nobody is sending it), and the invitation that send made. */
  sendingAt: text("sending_at").notNull().default(""),
  inviteId: integer("invite_id").notNull().default(0),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (t) => [index("guest_invite_drafts_owner_idx").on(t.ownerEmail)]);

export const creatorCampaignSends = pgTable("creator_campaign_sends", {
  id: serial("id").primaryKey(),
  campaignId: integer("campaign_id").notNull(),
  subscriberId: integer("subscriber_id").notNull(),
  email: text("email").notNull(),
  resendId: text("resend_id").notNull().default(""),
  sentAt: text("sent_at").notNull(),
}, (t) => [index("creator_campaign_sends_campaign_idx").on(t.campaignId)]);

/**
 * A podcaster's guest on their slot: who they are (as read and shown on air),
 * and their own link into the green room. The link's token is the only way a
 * guest gets in; it ties them to the booking, so they come on stage with it.
 */
export const showGuests = pgTable(
  "show_guests",
  {
    id: serial("id").primaryKey(),
    signupId: integer("signup_id").notNull(),
    eventId: integer("event_id").notNull(),
    /** The podcaster whose guest they are (or the admin who added them for them). */
    ownerEmail: text("owner_email").notNull().default(""),
    name: text("name").notNull().default(""),
    /** Under their name on air: "Founder, Veterans First". */
    title: text("title").notNull().default(""),
    /** A few lines the host or the crew can read to introduce them. */
    intro: text("intro").notNull().default(""),
    photoUrl: text("photo_url").notNull().default(""),
    email: text("email").notNull().default(""),
    token: text("token").notNull(),
    invitedAt: text("invited_at").notNull().default(""),
    joinedAt: text("joined_at").notNull().default(""),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull().default(""),
  },
  (t) => ({
    tokenUnique: uniqueIndex("show_guests_token_unique").on(t.token),
    bySignup: index("show_guests_signup_idx").on(t.signupId),
  }),
);
export type ShowGuestRow = typeof showGuests.$inferSelect;

export const cohostSlots = pgTable(
  "cohost_slots",
  {
    id: serial("id").primaryKey(),
    eventId: integer("event_id").notNull(),
    /** Hour of the broadcast day, 0 = the first. */
    blockIndex: integer("block_index").notNull(),
    email: text("email").notNull(),
    claimedAt: text("claimed_at").notNull(),
  },
  (t) => ({
    // The constraint is what makes "one per hour" true under two people
    // pressing the button in the same second.
    onePerHour: uniqueIndex("cohost_slots_event_block_unique").on(t.eventId, t.blockIndex),
  }),
);
export type CohostSlotRow = typeof cohostSlots.$inferSelect;
export const cadenceSource = (key: string) => `cadence:${key}`;

// ---------------------------------------------------------------------------
// Admin users — who can open /admin. Sign-in is the same one-time email code
// podcasters use; there is no shared password to pass around.
// ---------------------------------------------------------------------------
/**
 * Which sponsor bought which show.
 *
 * The Show Sponsor tier is $250 a slot and there are thirty-two of them, so it
 * is inventory rather than a label on a company — and a sponsor can take one
 * show, several, or say "any slot" and let us place them. That last case is
 * why signupId is nullable: the row exists, the money is real, and the slot
 * has not been chosen yet.
 *
 * Kept apart from `sponsors` because one company buying four shows is one
 * company with four slots, not four copies of the same logo and name drifting
 * out of step the first time somebody fixes a typo in one of them.
 */
export const showSponsors = pgTable(
  "show_sponsors",
  {
    id: serial("id").primaryKey(),
    eventId: integer("event_id").notNull(),
    sponsorId: integer("sponsor_id").notNull(),
    /** The show they bought. Null while they are "any slot, you choose". */
    signupId: integer("signup_id"),
    /** What Alex says out loud, when the sponsor wants particular words. */
    readLine: text("read_line").notNull().default(""),
    /**
     * The podcaster who made the introduction, and is owed a share of it.
     *
     * Recorded when the introduction happens rather than claimed afterwards,
     * because two people remembering who brought a sponsor in November is a
     * conversation nobody wants to have.
     */
    referredBySignupId: integer("referred_by_signup_id"),
    /** Their share, in whole dollars. Set at the time, so a later change to
     *  the rate does not quietly rewrite what somebody was promised. */
    referralFee: integer("referral_fee").notNull().default(0),
    referralPaidAt: text("referral_paid_at").notNull().default(""),
    createdAt: text("created_at").notNull(),
  },
  (t) => ({
    // One sponsor per show. Two names read over the same handover is a
    // conversation with whoever paid first, not a feature.
    oneSponsorPerShow: uniqueIndex("show_sponsors_signup").on(t.eventId, t.signupId),
  }),
);
export type ShowSponsorRow = typeof showSponsors.$inferSelect;

export const adminUsers = pgTable("admin_users", {
  id: serial("id").primaryKey(),
  email: text("email").notNull().unique(),
  name: text("name").notNull().default(""),
  isOwner: boolean("is_owner").notNull().default(false),
  /** Full admin except Finances and accounting (the team desk hire, 17 Nov 2026). */
  noFinance: boolean("no_finance").notNull().default(false),
  /** Their picture in the admin and the studio, when they're not on the event team. */
  photoUrl: text("photo_url").notNull().default(""),
  createdAt: text("created_at").notNull(),
});

export type AdminUserRow = typeof adminUsers.$inferSelect;

// ---------------------------------------------------------------------------
// Sponsor inquiries — the "Sponsors" nav popup on the public site.
// ---------------------------------------------------------------------------
export const sponsorInquiries = pgTable("sponsor_inquiries", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  company: text("company").notNull().default(""),
  /** Their job title — who we are actually talking to at the organisation. */
  title: text("title").notNull().default(""),
  email: text("email").notNull(),
  phone: text("phone").notNull().default(""),
  message: text("message").notNull().default(""),
  /** Which package they asked about. 0 = they didn't say, which is a real
   *  answer and the one Phil Randazzo gave, because the form never asked. */
  packageId: integer("package_id").notNull().default(0),
  /** The package's name as it stood at the time. Kept flat on purpose: a
   *  package can be renamed or retired, and an enquiry has to keep saying
   *  what was actually on the page when they read it. */
  packageName: text("package_name").notNull().default(""),
  handled: boolean("handled").notNull().default(false),
  createdAt: text("created_at").notNull(),
});

export const insertSponsorInquirySchema = createInsertSchema(sponsorInquiries)
  .omit({ id: true, createdAt: true, handled: true })
  .extend({
    name: z.string().trim().min(1, "Tell us your name"),
    company: z.string().trim().default(""),
    title: z.string().trim().max(120).default(""),
    email: z.string().trim().email("Enter a valid email"),
    phone: z.string().trim().default(""),
    message: z.string().trim().max(2000).default(""),
    packageId: z.number().int().min(0).default(0),
  });
export type InsertSponsorInquiry = z.infer<typeof insertSponsorInquirySchema>;
export type SponsorInquiryRow = typeof sponsorInquiries.$inferSelect;

// ---------------------------------------------------------------------------
// Site settings — small key/value switches the admin flips (e.g. whether the
// sponsor strip shows on the homepage at all).
// ---------------------------------------------------------------------------
export const siteSettings = pgTable("site_settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
});

export type SiteSettingRow = typeof siteSettings.$inferSelect;
export interface PublicSettings {
  sponsorsVisible: boolean;
}

// ---------------------------------------------------------------------------
// Files a podcaster sends ahead of their slot — intro/outro clips, images, or
// a link to something too big to upload.
// ---------------------------------------------------------------------------
export const ASSET_KINDS = ["Intro", "Outro", "Mid-roll", "Image", "Other"] as const;
export type AssetKind = (typeof ASSET_KINDS)[number];

export const showAssets = pgTable("show_assets", {
  id: serial("id").primaryKey(),
  email: text("email").notNull(),
  kind: text("kind").notNull().default("Other"),
  label: text("label").notNull().default(""),
  /** Where the browser sends people. For anything in R2 this is our own
   *  /api/assets/:id/file, which redirects to a freshly signed link — the
   *  signature expires, a stored URL must not. */
  fileUrl: text("file_url").notNull().default(""),
  /** The R2 object key, when the file lives there rather than in Supabase.
   *  Supabase caps objects at 48MB project-wide, which is smaller than the
   *  episodes podcasters are being asked to send. */
  storageKey: text("storage_key").notNull().default(""),
  /** How long a video runs, measured when it was put in the library. 0 when unknown. */
  durationSeconds: integer("duration_seconds").notNull().default(0),
  linkUrl: text("link_url").notNull().default(""),
  fileName: text("file_name").notNull().default(""),
  sizeBytes: bigint("size_bytes", { mode: "number" }).notNull().default(0),
  /** Where it sits in the studio's media list; the producer drags to change it. 0 = unsorted. */
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: text("created_at").notNull(),
});
export type ShowAssetRow = typeof showAssets.$inferSelect;

// ---------------------------------------------------------------------------
// Run of show — the minute-by-minute plan the studio follows. Generated from
// the schedule, then edited by hand.
// ---------------------------------------------------------------------------
export const RUN_ITEM_KINDS = ["Pre-show", "Sponsor", "Intro", "Segment", "Handoff", "Break", "Custom"] as const;
export type RunItemKind = (typeof RUN_ITEM_KINDS)[number];

export const runOfShow = pgTable("run_of_show", {
  id: serial("id").primaryKey(),
  eventId: integer("event_id").notNull(),
  sortIndex: integer("sort_index").notNull().default(0),
  kind: text("kind").notNull().default("Custom"),
  title: text("title").notNull().default(""),
  notes: text("notes").notNull().default(""),
  startAtUtc: text("start_at_utc").notNull().default(""),
  durationMinutes: integer("duration_minutes").notNull().default(0),
  signupId: integer("signup_id"),
  // Stable identity for a generated row ("segment-14"), so a rebuild can find
  // and refresh it. Empty for rows an admin added by hand.
  sourceKey: text("source_key").notNull().default(""),
  // A row can carry something for the stage — a sponsor reel, an intro, a
  // slide. That makes the run of show the scene list: the producer follows it
  // down and each row is one press.
  mediaUrl: text("media_url").notNull().default(""),
  mediaKind: text("media_kind").notNull().default("video"),
  mediaLabel: text("media_label").notNull().default(""),
  // Set once an admin changes the wording; rebuild then leaves those fields be.
  edited: boolean("edited").notNull().default(false),
  // What really happened, filled in after the day from the recording. Empty
  // until then; the plan above stays as it was so the two can be compared.
  actualStartAtUtc: text("actual_start_at_utc").notNull().default(""),
  actualMinutes: integer("actual_minutes").notNull().default(0),
  actualNote: text("actual_note").notNull().default(""),
  createdAt: text("created_at").notNull(),
  // Run of show v2 (LIVE, 29 Nov 2026): a part row from a frozen LIVE run of show. All null on every v1 row (the
  // Marathon, Radio, hand-added rows), which play exactly as before. segmentKey "live-session-<id>" groups a
  // segment's parts; part is a PartKind (shared/live.ts); partOn is always true on rows that exist (off parts aren't written).
  segmentKey: text("segment_key"),
  part: text("part"),
  partOn: boolean("part_on"),
});
export type RunItemRow = typeof runOfShow.$inferSelect;

export const runItemInputSchema = z.object({
  mediaUrl: z.string().trim().max(600).optional(),
  mediaKind: z.enum(["video", "image"]).optional(),
  mediaLabel: z.string().trim().max(120).optional(),
  kind: z.enum(RUN_ITEM_KINDS),
  title: z.string().trim().max(200),
  notes: z.string().trim().max(2000),
  startAtUtc: z.string().trim(),
  durationMinutes: z.number().int().min(0).max(1440),
  signupId: z.number().int().positive().nullable().optional(),
  actualStartAtUtc: z.string().trim().max(40).optional(),
  actualMinutes: z.number().int().min(0).max(1440).optional(),
  actualNote: z.string().trim().max(300).optional(),
});
export type RunItemInput = z.infer<typeof runItemInputSchema>;
export type GeneratedRunItem = RunItemInput & { sourceKey: string };

// ---------------------------------------------------------------------------
// Interest in the platform itself — "register my event" and beta sign-ups.
// ---------------------------------------------------------------------------
/**
 * What Alex says between segments, written before the day.
 *
 * Three lengths of the same handover, because the show clock decides which
 * one she reads at the moment she reads it: twelve seconds when the last
 * podcaster overran, seventy-five when they finished early and she is hosting
 * rather than filling. Generating them live would put a model round-trip
 * between one show ending and the next beginning, which is exactly the moment
 * that cannot afford one.
 *
 * Written ahead also means a person can read them before the day, which is the
 * only real check on a line that is about to be said out loud to an audience.
 */
export const cohostLines = pgTable(
  "cohost_lines",
  {
    id: serial("id").primaryKey(),
    eventId: integer("event_id").notNull(),
    /** The agenda row this introduces. */
    runItemId: integer("run_item_id").notNull().default(0),
    /** "intro" — handing to the next show. More kinds to come: sponsor, handover. */
    kind: text("kind").notNull().default("intro"),
    /** Roughly 12 seconds: the name and the time, nothing else. */
    short: text("short").notNull().default(""),
    /** Roughly 30 seconds: the written introduction. */
    standard: text("standard").notNull().default(""),
    /** Roughly 75 seconds: introduction, sponsor read, room for banter. */
    stretch: text("stretch").notNull().default(""),
    /** The same handover written for a person at the desk, not for Alex. */
    host: text("host").notNull().default(""),
    /** Whether she carries this one alone, or hands to a live host. */
    soloIntro: boolean("solo_intro").notNull().default(false),
    /** Set once a human changes the wording; regeneration then leaves it be. */
    edited: boolean("edited").notNull().default(false),
    approved: boolean("approved").notNull().default(false),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull().default(""),
  },
  (t) => ({
    // One set per row per kind. Regeneration updates rather than stacking a
    // second copy nobody notices until she reads the wrong one.
    rowKind: uniqueIndex("cohost_lines_row_kind").on(t.eventId, t.runItemId, t.kind),
  }),
);
export type CohostLineRow = typeof cohostLines.$inferSelect;

export const platformInterest = pgTable("platform_interest", {
  id: serial("id").primaryKey(),
  intent: text("intent").notNull().default("beta"), // register | beta | enterprise (Pricing → Organizations → Contact us)
  name: text("name").notNull(),
  email: text("email").notNull(),
  phone: text("phone").notNull().default(""),
  organization: text("organization").notNull().default(""),
  eventTiming: text("event_timing").notNull().default(""),
  notes: text("notes").notNull().default(""),
  handled: boolean("handled").notNull().default(false),
  createdAt: text("created_at").notNull(),
});
export type PlatformInterestRow = typeof platformInterest.$inferSelect;

export const platformInterestSchema = z.object({
  intent: z.enum(["register", "beta", "enterprise"]),
  name: z.string().trim().min(1, "Your name is required").max(120),
  email: z.string().trim().email("Enter a valid email"),
  phone: z.string().trim().max(40).default(""),
  organization: z.string().trim().max(160),
  eventTiming: z.string().trim().max(60).default(""),
  notes: z.string().trim().max(2000).default(""),
});

// ---------------------------------------------------------------------------
// Studio — the live control room for an event. The media layer (WebRTC) plugs
// in behind this; everything here is show control: who's waiting, who's on
// stage, and the emergency video.
// ---------------------------------------------------------------------------
export const STUDIO_STATUSES = ["Offline", "Rehearsal", "Live"] as const;
export type StudioStatus = (typeof STUDIO_STATUSES)[number];

export const PARTICIPANT_ROLES = ["Host", "Speaker", "Producer"] as const;
export const PARTICIPANT_STATES = ["Green room", "On stage", "Off stage"] as const;
export type ParticipantRole = (typeof PARTICIPANT_ROLES)[number];
export type ParticipantState = (typeof PARTICIPANT_STATES)[number];

export const TILE_FITS = ["full", "wide", "square"] as const;
// Restream's six, in Restream's order (Shift+1 to Shift+6 in the console).
export const STAGE_LAYOUTS = ["showtime", "contain", "cover", "sidebar", "pip", "thumbnails", "row3", "grid4", "ou1", "ou2", "ou3", "sq"] as const;
export type TileFit = (typeof TILE_FITS)[number];

export const studios = pgTable("studios", {
  id: serial("id").primaryKey(),
  eventId: integer("event_id").notNull(),
  name: text("name").notNull().default("Main studio"),
  status: text("status").notNull().default("Offline"),
  maxOnStage: integer("max_on_stage").notNull().default(5),
  // Queued clip that covers a malfunction — one button and it rolls.
  fallbackVideoUrl: text("fallback_video_url").notNull().default(""),
  fallbackLabel: text("fallback_label").notNull().default(""),
  // A second standby for before the event opens — "tune in on the 5th" rather
  // than "we'll be right back", which implies a show already running. The
  // viewer's own clock decides which one plays, so nobody has to remember to
  // swap them on the morning.
  preVideoUrl: text("pre_video_url").notNull().default(""),
  preLabel: text("pre_label").notNull().default(""),
  fallbackPlaying: boolean("fallback_playing").notNull().default(false),
  /** "We'll be right back": the studio host's OH SH#T! card, over everything but standby. */
  brbOn: boolean("brb_on").notNull().default(false),
  // Anything the producer puts on the stage itself: a podcaster's intro reel,
  // a sponsor card, a slide. Same mechanism as the standby clip, but chosen
  // deliberately rather than in an emergency — so standby always wins.
  stageMediaUrl: text("stage_media_url").notNull().default(""),
  stageMediaKind: text("stage_media_kind").notNull().default("video"),
  stageMediaLabel: text("stage_media_label").notNull().default(""),
  stageMediaPlaying: boolean("stage_media_playing").notNull().default(false),
  /** Who the taken scene is for, so an empty stage says "coming up next"
   *  with their face rather than a generic card. Blank when the scene has
   *  no show — the pre-show, a sponsor read, a clock. */
  stageCardName: text("stage_card_name").notNull().default(""),
  stageCardShow: text("stage_card_show").notNull().default(""),
  /** The card's face, or two separated by a space: the host, then their co-host (Jane beside Riccoh). */
  stageCardPhoto: text("stage_card_photo").notNull().default(""),
  /** The show's sponsor, for the same card: "Presented by …" with a logo. */
  stageCardSponsor: text("stage_card_sponsor").notNull().default(""),
  stageCardSponsorLogo: text("stage_card_sponsor_logo").notNull().default(""),
  /**
   * The desk hand-off slide, as JSON: thanks to the speaker who just finished
   * (name, show, photo, a QR code to their page), who holds the desk, and
   * what's next. Blank on every other scene.
   */
  stageThanks: text("stage_thanks").notNull().default(""),
  // Graphics: a logo burned into the corner of the stage for the whole show,
  // independent of whatever scene is up.
  logoUrl: text("logo_url").notNull().default(""),
  logoCorner: text("logo_corner").notNull().default("top-right"),
  logoSize: integer("logo_size").notNull().default(96),
  logoVisible: boolean("logo_visible").notNull().default(false),
  // A background that sits behind the camera tiles — the room the show
  // appears to be in. It only shows where the cameras don't: full-frame media
  // and the break clock cover it entirely, which is correct.
  backgroundUrl: text("background_url").notNull().default(""),
  backgroundVisible: boolean("background_visible").notNull().default(false),
  /** How each camera sits in its space: filling it, a 16:9 box, or a square, with the background around. */
  tileFit: text("tile_fit").notNull().default("wide"),
  /** How the people on stage share the frame — one of STAGE_LAYOUTS. */
  stageLayout: text("stage_layout").notNull().default("contain"),
  /** The producer's arrangement: participant identities, first is the big picture. Empty = guests first. */
  stageOrder: text("stage_order").notNull().default(""),
  /** The clip on stage shares the frame with the people (set by the scene). */
  stageMediaPeople: boolean("stage_media_people").notNull().default(false),
  // The lower third that is on air *right now*. Usually put there by taking a
  // scene, which carries its own; the ad-lib box in the rail writes here too,
  // for the thing nobody planned for.
  bannerTitle: text("banner_title").notNull().default(""),
  bannerSubtitle: text("banner_subtitle").notNull().default(""),
  bannerVisible: boolean("banner_visible").notNull().default(false),
  // The ticker belongs to the show, not to a scene: it runs across the
  // handoffs, which is the whole reason to have one.
  tickerText: text("ticker_text").notNull().default(""),
  tickerVisible: boolean("ticker_visible").notNull().default(false),
  // Two separate egresses run off the same room: one long broadcast that goes
  // out to every destination for the whole event, and one short recording per
  // slot so each podcaster gets their own file.
  broadcastEgressId: text("broadcast_egress_id").notNull().default(""),
  recordingEgressId: text("recording_egress_id").notNull().default(""),
  // Whose slot the current recording belongs to.
  recordingSignupId: integer("recording_signup_id"),
  // The agenda row the producer last took. 0 = nothing taken yet (fall back to the clock).
  currentRunItemId: integer("current_run_item_id").notNull().default(0),
  // The scene that is up. Recorded rather than inferred from what's on the
  // stage: two scenes can put the same thing there, and the rail has to mark
  // the one that was actually pressed.
  currentSceneId: integer("current_scene_id").notNull().default(0),
  // When that scene actually went on air, which is not when the agenda wanted
  // it to. The difference between the two is the show clock: it is what tells
  // Alex whether she has ninety seconds to fill or none at all.
  currentSceneTakenAtUtc: text("current_scene_taken_at_utc").notNull().default(""),
  // How this studio moves between scenes (6 Oct AAR). "auto": SI moves on —
  // when a clip ends, or when the people on stage say "We're done" — and never
  // on the clock while anyone live is on stage. "manual": only a press moves it.
  transitionMode: text("transition_mode").notNull().default("auto"),
  // What taking a scene does to the people on stage. "smart": a show's
  // segment brings its people on and the rest off, a slide or clip leaves the
  // stage alone (how the Marathon ran); "keep": nobody is moved; "clear":
  // everyone goes back to the green room except the scene's own people.
  stageOnTake: text("stage_on_take").notNull().default("smart"),
  // The scene the stage said "We're done" on. A take moves past it.
  doneSceneId: integer("done_scene_id").notNull().default(0),
  // A running countdown, as the instant it reaches zero. The clock is drawn by
  // every viewer against their own time, so it stays in step without a tick
  // being pushed to anyone.
  countdownEndsAtUtc: text("countdown_ends_at_utc").notNull().default(""),
  countdownLabel: text("countdown_label").notNull().default(""),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});
export type StudioRow = typeof studios.$inferSelect;

// A saved state of the stage. Set it up how you want it, name it, and it
// becomes one button during the show — a countdown, a welcome card, an outro.
// Cameras is just the scene with no media on top.
export const scenes = pgTable("scenes", {
  id: serial("id").primaryKey(),
  studioId: integer("studio_id").notNull(),
  name: text("name").notNull().default("Scene"),
  sortIndex: integer("sort_index").notNull().default(0),
  mediaUrl: text("media_url").notNull().default(""),
  mediaKind: text("media_kind").notNull().default("video"),
  mediaLabel: text("media_label").notNull().default(""),
  /** What the scene puts on the stage: the cameras, a file, or a clock. */
  kind: text("kind").notNull().default("camera"),
  /** Countdown scenes only — how long the clock runs for. */
  countdownSeconds: integer("countdown_seconds").notNull().default(300),
  /** Shown on the card. Carried over when a scene is made from the agenda so
   *  the rail can replace the rundown without losing the times. */
  startAtUtc: text("start_at_utc").notNull().default(""),
  /** The run-of-show row this came from, so taking a scene can still take the row. */
  runItemId: integer("run_item_id").notNull().default(0),
  /** The lower third this scene puts up. Taking the scene puts it on air;
   *  taking a scene with none takes the banner off. A name bar that belongs to
   *  the moment it names is the thing every switcher gets wrong by keeping the
   *  two in separate panels. */
  bannerTitle: text("banner_title").notNull().default(""),
  bannerSubtitle: text("banner_subtitle").notNull().default(""),
  /** A picture for the card, for scenes with no face to wear — the pre-show,
   *  the sponsor reel. Empty means the rail decides (a still, a headshot, or
   *  the camera glyph). */
  thumbUrl: text("thumb_url").notNull().default(""),
  /** When this scene's clip ends, take the next scene on its own. */
  autoNext: boolean("auto_next").notNull().default(false),
  /** A media scene that keeps the people on screen, in a column beside the clip. */
  withPeople: boolean("with_people").notNull().default(false),
  /** The look this scene brings with it: a layout, and a background ("none"
   *  clears it). Empty means "leave whatever is up". */
  stageLayout: text("stage_layout").notNull().default(""),
  backgroundUrl: text("background_url").notNull().default(""),
  /** This scene's own way of moving on ("auto" | "manual"); empty follows the studio. */
  transition: text("transition").notNull().default(""),
  /** This scene's own stage rule ("keep" | "clear"); empty follows the studio. */
  stageOnTake: text("stage_on_take").notNull().default(""),
  /** People this scene brings on stage with it, by email, comma-separated:
   *  "Awards slide + the host" is a scene, not two presses. */
  stagePeople: text("stage_people").notNull().default(""),
  createdAt: text("created_at").notNull(),
  /** Run of show v2 (29 Nov 2026): a LIVE segment's part scenes share its key ("live-session-<id>") and title, so
   *  the rail shows them grouped under the segment. Empty on every other scene. */
  groupKey: text("group_key").notNull().default(""),
  groupLabel: text("group_label").notNull().default(""),
});
export type SceneRow = typeof scenes.$inferSelect;

/**
 * Every scene that went on air, when, and what moved it on. The record the
 * Marathon didn't have (6 Oct AAR): the on-demand chapters, the magazine's
 * segment cuts and the run of show's actual times all come from here now
 * instead of being rebuilt by matching audio overnight.
 */
export const sceneTakes = pgTable("scene_takes", {
  id: serial("id").primaryKey(),
  studioId: integer("studio_id").notNull(),
  eventId: integer("event_id").notNull().default(0),
  sceneId: integer("scene_id").notNull(),
  sceneName: text("scene_name").notNull().default(""),
  runItemId: integer("run_item_id").notNull().default(0),
  /** The run-of-show row's kind (Segment, Intro, Handoff…), or "" for a scene of its own. */
  kind: text("kind").notNull().default(""),
  /** What moved it: press, auto (SI-Auto), done ("We're done"), clip (a clip ended), crew. */
  how: text("how").notNull().default("press"),
  takenAt: text("taken_at").notNull(),
}, (t) => [index("scene_takes_studio_idx").on(t.studioId, t.takenAt)]);
export type SceneTakeRow = typeof sceneTakes.$inferSelect;
/**
 * Saved lower thirds, kept per studio.
 *
 * Scenes carry their own name bar, which covers everything on the run of
 * show. This is the other half: the handful of cards a producer re-uses all
 * day and does not want to retype — the sponsor read, the "back in five", the
 * donate line. Typing one into the ad-lib box and losing it the moment the
 * next scene is taken is fine for a genuine ad-lib and useless for a card you
 * put up nine times.
 */
export const lowerThirds = pgTable("lower_thirds", {
  id: serial("id").primaryKey(),
  studioId: integer("studio_id").notNull(),
  title: text("title").notNull().default(""),
  subtitle: text("subtitle").notNull().default(""),
  sortIndex: integer("sort_index").notNull().default(0),
  createdAt: text("created_at").notNull(),
});
export type LowerThirdRow = typeof lowerThirds.$inferSelect;
export const lowerThirdInputSchema = z.object({
  title: z.string().trim().min(1, "Give it a name").max(80),
  subtitle: z.string().trim().max(120).default(""),
});

export const SCENE_KINDS = ["camera", "media", "countdown"] as const;
export type SceneKind = (typeof SCENE_KINDS)[number];

// One finished file per podcaster slot. Written when LiveKit tells us the
// egress ended, so the row always points at something that actually exists.
export const recordings = pgTable("recordings", {
  id: serial("id").primaryKey(),
  eventId: integer("event_id").notNull(),
  studioId: integer("studio_id").notNull(),
  signupId: integer("signup_id"),
  // Who it belongs to, kept flat so a podcaster's dashboard can find it even
  // if the signup is later moved or cancelled.
  email: text("email").notNull().default(""),
  title: text("title").notNull().default(""),
  egressId: text("egress_id").notNull(),
  status: text("status").notNull().default("Recording"),
  url: text("url").notNull().default(""),
  durationSec: integer("duration_sec").notNull().default(0),
  sizeBytes: text("size_bytes").notNull().default("0"),
  // Why it failed, straight from LiveKit, so a producer can see it without
  // anyone digging through logs.
  error: text("error").notNull().default(""),
  startedAt: text("started_at").notNull(),
  endedAt: text("ended_at"),
  // Clipping runs after the recorder finishes, on a worker that isn't this
  // one. The status is the whole queue: no second table, and a job that dies
  // mid-flight is visible rather than silently lost.
  clipStatus: text("clip_status").notNull().default("none"),
  clipError: text("clip_error").notNull().default(""),
  clipClaimedAt: text("clip_claimed_at").notNull().default(""),
  /** Where a running clip job has got to, as the worker reports it (JSON, see ClipProgress). */
  clipProgress: text("clip_progress").notNull().default(""),
  /** The cleaned episode (fillers, false starts and dead air out), JSON — see CleanResult. */
  clean: text("clean").notNull().default(""),
  /** Started by the podcaster through Postify, so it counts against their beta allowance. */
  postifyBeta: boolean("postify_beta").notNull().default(false),
  /** What the podcaster asked Pōstify for (ClipOptions as JSON); empty = everything. */
  clipOptions: text("clip_options").notNull().default(""),
  /**
   * Brought in from somewhere else (Zoom): {provider, url, fileId, meetingId},
   * JSON. While status is "Importing" the worker is fetching it; empty for
   * everything recorded or uploaded here.
   */
  importSource: text("import_source").notNull().default(""),
  importClaimedAt: text("import_claimed_at").notNull().default(""),
  /** "Edit episode" (EpisodeEdit as JSON): trim, intro and outro, made into a new Library copy. */
  episodeEdit: text("episode_edit").notNull().default(""),
  /** The editor's work in progress (trim, cuts, intro, outro), saved as they go so they can come back to it. */
  editDraft: text("edit_draft").notNull().default(""),
  /**
   * "Add music" after the clips are made (MusicMix as JSON): the track, its
   * state, and each clip's files from before any music, so a track can be
   * changed or taken off without stacking.
   */
  musicMix: text("music_mix").notNull().default(""),
  /** Recommended edits from the AI (EditSuggest as JSON): where the show really starts and ends, and what to cut. */
  editSuggest: text("edit_suggest").notNull().default(""),
  /** The worker's suggestion for two people on screen (JSON, see server/layoutSuggest.ts); "" until it has looked. Never changes a render by itself. */
  layoutSuggestion: text("layout_suggestion").notNull().default(""),
  /** The episode's transcript from its first run ([startSec, endSec, speaker, text][] as JSON), so later runs skip transcribing. */
  transcriptJson: text("transcript_json").notNull().default(""),
  /** The Library folder it's filed in (library_folders.id); 0 for none. */
  folderId: integer("folder_id").notNull().default(0),
  /** Taken out of the owner's Library (a studio or event session, which the event keeps): hidden for them, never deleted. */
  libraryHidden: boolean("library_hidden").notNull().default(false),
  /**
   * How much of it is silence, 0–1: the share of the file below −45 dB in the voice band, measured by the worker
   * (agent/levels.ts). Null until measured. The Library banner skips a mostly silent one (Frank's 10 Dec Radio show).
   */
  silentShare: real("silent_share"),
});
export type RecordingRow = typeof recordings.$inferSelect;

export interface MusicMix {
  key: string;
  status: "queued" | "running" | "done" | "failed" | "skipped";
  at: string;
  error?: string;
  /** Each clip's files before any music: clip id → its three URLs. */
  orig?: Record<string, { url: string; verticalUrl: string; squareUrl: string }>;
}
export function parseMusicMix(raw: string): MusicMix | null {
  if (!raw) return null;
  try { return JSON.parse(raw) as MusicMix; } catch { return null; }
}

/** Pōstify's music library (shared/music.ts seeds it; the admin generates each track once). */
export const musicTracks = pgTable("music_tracks", {
  id: serial("id").primaryKey(),
  key: text("key").notNull(),
  name: text("name").notNull(),
  mood: text("mood").notNull().default(""),
  prompt: text("prompt").notNull().default(""),
  /** In the recordings bucket, e.g. music/honor-march.mp3. */
  url: text("url").notNull().default(""),
  durationSec: integer("duration_sec").notNull().default(0),
  active: boolean("active").notNull().default(true),
  createdAt: text("created_at").notNull(),
}, (t) => [uniqueIndex("music_tracks_key_idx").on(t.key)]);
export type MusicTrackRow = typeof musicTracks.$inferSelect;

/** Folders a podcaster makes in their Library to sort episodes. */
export const libraryFolders = pgTable("library_folders", {
  id: serial("id").primaryKey(),
  email: text("email").notNull(),
  name: text("name").notNull(),
  createdAt: text("created_at").notNull(),
}, (t) => [index("library_folders_email_idx").on(t.email)]);
export type LibraryFolderRow = typeof libraryFolders.$inferSelect;

export const CLIP_STATUSES = ["none", "queued", "running", "done", "failed"] as const;

/** The cleaned-up episode the clipper makes after the clips. */
export interface CleanResult {
  status: "running" | "done" | "failed";
  audioKey?: string;
  videoKey?: string;
  fillers?: number;
  falseStarts?: number;
  pauses?: number;
  removedSec?: number;
  durationSec?: number;
  /** The stretches of the original kept, [start, end] seconds — to place original times in the clean episode. */
  keeps?: [number, number][];
  error?: string;
  /** While it's being made: when this run first started, how many tries it's had, how much of the video is done (server/cleanRuns.ts). */
  since?: string;
  tries?: number;
  pct?: number;
  at: string;
}

/** Where a moment of the original lands in the clean episode (exact with keeps, else scaled). */
export function toCleanTime(t: number, c: Pick<CleanResult, "keeps" | "durationSec" | "removedSec">): number {
  if (c.keeps?.length) {
    let out = 0;
    for (const [a, b] of c.keeps) {
      if (t <= a) break;
      out += Math.min(t, b) - a;
      if (t < b) break;
    }
    return out;
  }
  const d = c.durationSec ?? 0;
  return d ? t * (Math.max(0, d - (c.removedSec ?? 0)) / d) : t;
}

/** The clipper's own stages, reported as it reaches each one. */
export const CLIP_STAGES = ["download", "transcript", "moments", "render", "upload", "done"] as const;
export type ClipStage = (typeof CLIP_STAGES)[number];
export interface ClipProgress {
  stage: ClipStage;
  /** 0-100 within the stage, when the stage can say. */
  pct?: number;
  /** One line for people: "using the live transcript", "clip 2 of 4 · vertical". */
  detail?: string;
  words?: number;
  transcriptSource?: string;
  moments?: { title: string; startSec: number; endSec: number }[];
  /** Clips fully rendered and uploaded so far. */
  finished?: number;
  at: string;
  /** When this run began, and when its clips began rendering: for "about N minutes left". */
  startedAt?: string;
  renderAt?: string;
}
export type ClipStatus = (typeof CLIP_STATUSES)[number];

/**
 * What the room heard, line by line, written as it happens.
 *
 * The captioning agent is already running speech-to-text on everyone on stage
 * so the audience gets captions. Keeping those lines means the transcript of
 * every segment exists the moment the segment ends — no second pass, no second
 * bill, and clips can be cut while the next show is still going out.
 */
export const transcriptLines = pgTable(
  "transcript_lines",
  {
    id: serial("id").primaryKey(),
    studioId: integer("studio_id").notNull(),
    eventId: integer("event_id").notNull().default(0),
    speaker: text("speaker").notNull().default(""),
    text: text("text").notNull().default(""),
    // Epoch milliseconds, as text: a segment is cut against wall-clock time,
    // and an integer column would overflow.
    startMs: text("start_ms").notNull().default("0"),
    endMs: text("end_ms").notNull().default("0"),
    createdAt: text("created_at").notNull(),
  },
  (t) => ({
    studioIdx: index("transcript_lines_studio_idx").on(t.studioId),
  }),
);
export type TranscriptLineRow = typeof transcriptLines.$inferSelect;

/**
 * One cut from one recording: a moment worth posting, chosen by the agent and
 * rendered in the shapes the networks actually want.
 */
export const clips = pgTable(
  "clips",
  {
    id: serial("id").primaryKey(),
    recordingId: integer("recording_id").notNull(),
    eventId: integer("event_id").notNull().default(0),
    signupId: integer("signup_id"),
    // Flat, like recordings: a podcaster keeps their clips even if the booking
    // is later moved or cancelled.
    email: text("email").notNull().default(""),
    title: text("title").notNull().default(""),
    /** The line to post with it. */
    caption: text("caption").notNull().default(""),
    /** Why the agent thought this was the moment — shown, not hidden, so a
     *  podcaster can tell a good pick from a bad one at a glance. */
    reason: text("reason").notNull().default(""),
    startSec: integer("start_sec").notNull().default(0),
    endSec: integer("end_sec").notNull().default(0),
    /** What is said in it, for the description and for search. */
    transcript: text("transcript").notNull().default(""),
    /** 16:9, 9:16 and 1:1 renders, plus the subtitles as a sidecar file. */
    url: text("url").notNull().default(""),
    verticalUrl: text("vertical_url").notNull().default(""),
    squareUrl: text("square_url").notNull().default(""),
    subtitlesUrl: text("subtitles_url").notNull().default(""),
    /** "Mark a clip" (25 Nov 2026): the second of the recording the host pressed it, when this clip is that moment; -1 otherwise. */
    markSec: integer("mark_sec").notNull().default(-1),
    /** For clips cut from a sent-in episode: the library file it came from, and its broadcast cut. */
    sourceAssetId: integer("source_asset_id").notNull().default(0),
    cutAssetId: integer("cut_asset_id").notNull().default(0),
    /** The smaller gold line under the title in the band (the show, the guest). */
    subtitle: text("subtitle").notNull().default(""),
    /**
     * "Edit text": the new title and subtitle wait here while the clipper
     * remakes the three shapes, and replace the live ones only once they're
     * done — a failed remake leaves the clip as it was.
     */
    editTitle: text("edit_title").notNull().default(""),
    editSubtitle: text("edit_subtitle").notNull().default(""),
    /** "" | queued | running | failed */
    editStatus: text("edit_status").notNull().default(""),
    /** Which file the moment is cut from: "" the original, "clean" the clean episode (a clip someone marked in the Viewer). */
    source: text("source").notNull().default(""),
    /** Shapes to make when there are none yet (a clip marked in the Viewer), comma-separated. */
    editShapes: text("edit_shapes").notNull().default(""),
    editError: text("edit_error").notNull().default(""),
    editAt: text("edit_at").notNull().default(""),
    /** The clip's caption look, set in Pōstify's editor (JSON {scale, pos}); empty = the usual size and place. */
    captionStyle: text("caption_style").notNull().default(""),
    /** The layout chosen for this clip on the timeline's Make clip ("stacked" | "side" | "single" | "radio"), or its view: "both" (both people when there are two) | "single"; "" = the recording's own. Edit-text remakes keep it. */
    editLayout: text("edit_layout").notNull().default(""),
    /** The Library folder it's filed in (library_folders.id); 0 for none. */
    folderId: integer("folder_id").notNull().default(0),
    createdAt: text("created_at").notNull(),
  },
  (t) => ({
    recordingIdx: index("clips_recording_idx").on(t.recordingId),
    emailIdx: index("clips_email_idx").on(t.email),
  }),
);
export type ClipRow = typeof clips.$inferSelect;

/**
 * What one connected account reaches, as a third party measures it.
 *
 * Kept per account with the moment it was read, because a follower count on a
 * sponsorship page is a claim with a date on it. `raw` holds the untouched
 * response: the provider's schema isn't published, so the normalised columns
 * are a best reading of it and the original has to survive the first correction.
 */
export const socialMetrics = pgTable(
  "social_metrics",
  {
    id: serial("id").primaryKey(),
    email: text("email").notNull(),
    platform: text("platform").notNull(),
    handle: text("handle").notNull().default(""),
    followers: integer("followers").notNull().default(0),
    /** Percent, as the provider reports it — 2.4 means 2.4%. */
    engagementRate: text("engagement_rate").notNull().default(""),
    avgViews: integer("avg_views").notNull().default(0),
    avgLikes: integer("avg_likes").notNull().default(0),
    /** Share of followers judged real, 0–100. Blank when not supplied. */
    credibility: text("credibility").notNull().default(""),
    /** JSON: country, gender and age breakdowns when the provider gives them. */
    audience: text("audience").notNull().default(""),
    raw: text("raw").notNull().default(""),
    error: text("error").notNull().default(""),
    fetchedAt: text("fetched_at").notNull(),
  },
  (t) => ({
    accountIdx: uniqueIndex("social_metrics_account_idx").on(t.email, t.platform, t.handle),
  }),
);
export type SocialMetricRow = typeof socialMetrics.$inferSelect;

/** One clip as the worker hands it back, before it has urls. */
/**
 * The podcaster's choice when they start Pōstify: which shapes to make, and
 * the caption style. Only what's picked is rendered — the shapes are most of
 * what a clip costs (Creatomate bills by the second, per shape).
 */
/**
 * Basic editing of a whole episode in Pōstify's Viewer: trim the start and
 * end, and put an intro and an outro on. The result is a new recording in the
 * Library — the original and the clean episode are never changed.
 */
/** One recommended edit: trim the start to `to`, trim the end from `from`, or cut [from, to]. */
export interface EditSuggestion {
  kind: "start" | "end" | "cut";
  from: number;
  to: number;
  reason: string;
}
export interface EditSuggest {
  status: "queued" | "running" | "done" | "failed";
  source: "clean" | "original";
  items?: EditSuggestion[];
  error?: string;
  at: string;
}
export function parseEditSuggest(raw: string): EditSuggest | null {
  try { return raw ? (JSON.parse(raw) as EditSuggest) : null; } catch { return null; }
}

/** A join between two parts of an edited episode: a crossfade, a dip through black, or a straight cut. */
export type EditTransition = "fade" | "black" | "cut";
export const EDIT_TRANSITIONS: EditTransition[] = ["fade", "black", "cut"];

/** A track under part of an episode: "under" sits beneath the voices; "full" is for a stretch with no talking. */
export interface EpisodeMusic { key: string; name: string; from: number; to: number; level: "under" | "full" }

export interface EpisodeEdit {
  source: "clean" | "original";
  trimStart: number;
  /** 0 = to the end. */
  trimEnd: number;
  /** Sections taken out of the middle, [from, to] in seconds, in order. */
  cuts?: [number, number][];
  introKey?: string;
  introName?: string;
  /** A guest card (a .png in show-assets) as intro or outro: the clipper turns it into a few seconds of video, with this track under it. */
  cardMusicKey?: string;
  cardSec?: number;
  outroKey?: string;
  outroName?: string;
  /** How the intro hands over to the episode, and the episode to the outro. Fade when not said. */
  introTransition?: EditTransition;
  outroTransition?: EditTransition;
  /** Music under parts of the episode: [from, to] in the episode's own seconds (before cuts), a track from the library. */
  music?: EpisodeMusic[];
  /** "Focus on whoever's talking" (24 Nov 2026): two people, cut in to the speaker's tile on long turns; one person, a gentle reframe. */
  focus?: boolean;
  /** Volume of the whole finished edit, 1 = as is (0.7 = 30% quieter). */
  gain?: number;
  /** Made by the team for review (admin routes): no "ready" push to the owner. */
  quiet?: boolean;
  /** A show's voiced intro and outro (27 Nov 2026): introKey/outroKey are the card pictures, this says how they sound. */
  /** guestName "" is a solo episode (7 Dec 2026): the host's card alone, and the solo line. soloCheck: no guest was known,
   *  so the worker first checks the episode has none (and stops, asking for the guest, if it has one). */
  /** intro/outro (18 Dec 2026): which ends are voiced, undefined = yes (the editor can keep one and change the other).
   *  cardKey: this episode's voiced card. introClipKey/outroClipKey: the finished intro and outro on their own, as the
   *  worker made them (clean/ keys), with their lengths, so the editor can play them. */
  voiced?: { preset: VoicedPreset; guestName: string; introText?: string; soloCheck?: boolean; findGuest?: boolean; guestPhoto?: boolean; intro?: boolean; outro?: boolean; cardKey?: string; introClipKey?: string; introSec?: number; outroClipKey?: string; outroSec?: number };
  status: "queued" | "running" | "done" | "failed";
  error?: string;
  resultId?: number;
  at: string;
}

/**
 * A show's voiced intro and outro (setting voiced:<email>; 27 Nov 2026, Andrew approved Riccoh's: "Perfect. Save
 * those settings"). The show's music at full, a fade, the show's voice reading a line about this episode's guest and
 * topic with the music under it, then the music up and out; the outro is the show's fixed outro audio. Made by the
 * worker for every episode that gets its guest card (agent/voicedIntro.ts). Levels were measured from the approved mix.
 */
export interface VoicedPreset {
  on: boolean;
  voiceId: string;
  model?: string;
  settings?: { stability?: number; similarity_boost?: number; style?: number; speed?: number; use_speaker_boost?: boolean };
  show: string;
  host: string;
  hostFull: string;
  /** Spelled for the voice: { "Riccoh": "Reeko" }. */
  say?: Record<string, string>;
  /** The podcaster's own words for the intro, with {show} {first name} {full name} {title} {guest} {topic} (agent DEFAULT_INTRO when unset). */
  introTemplate?: string;
  /** show-assets keys: the long music bed, the fixed outro audio, the card background and the logo. */
  bedKey: string;
  outroAudioKey?: string;
  cardBgKey: string;
  logoKey?: string;
  /** What the podcaster called the music and the outro when they uploaded them (Settings → Intro & outro). */
  bedName?: string;
  outroName?: string;
  footerLeft?: string;
  voiceLufs: number;
  leadDb: number;
  underDb: number;
  swellDb: number;
  leadSec: number;
  fadeSec: number;
  tailSec: number;
  /** The music cut on the beat to fit the words (Bounce Back, 18 Dec 2026); see agent/voicedIntro.ts VoicedBookends.fit. */
  fit?: { vs: number; ve: number; mend: number; tail: number; beatSec: number; bedDb: number; targetLufs: number };
  /** When no guest is found: email the host to add one (needs Andrew's go), or tell the team on Slack (default). */
  askGuestByEmail?: boolean;
  /** No guest photo: the card shows the host alone and the episode never waits for one (Bounce Back, 18 Dec 2026). With
   *  {story} in the words and no guest known, the worker names the guest from the conversation. */
  photoOptional?: boolean;
}

export const CLIP_FORMATS = ["vertical", "square", "wide"] as const;
export type ClipFormat = (typeof CLIP_FORMATS)[number];
export interface ClipOptions {
  formats: ClipFormat[];
  /** animated: word-by-word highlight, framing that follows each speaker (Creatomate). classic: bold burned-in captions (our own renderer). */
  captions: "animated" | "classic";
  /** A music_tracks key to play under the clips, or "" for none. */
  music?: string;
  /** "Generate more": this many more clips, none overlapping the ones already made. */
  more?: { count: number; avoid: [number, number][] };
  /** Two people side by side: "auto" (stack them when the picture is two panels), "stacked" (always, one over the other), "single" (follow one speaker), or "radio" (a MilitaryVoices Radio show: the two tiles of the station's own picture are stacked, without its on-screen cards), or "both" (a clip's "Both people": stacked when two are really there, as "auto" when not). */
  layout?: "auto" | "stacked" | "single" | "radio" | "side" | "both";
  /** Room "Mark a clip": seconds from the recording's start the host marked live. Added at claim time, never stored here. */
  marks?: number[];
}
export const DEFAULT_CLIP_OPTIONS: ClipOptions = { formats: ["vertical", "square", "wide"], captions: "animated", music: "" };
export function parseClipOptions(raw: unknown): ClipOptions {
  let v: any = raw;
  if (typeof raw === "string") { try { v = raw ? JSON.parse(raw) : {}; } catch { v = {}; } }
  const formats = Array.isArray(v?.formats) ? CLIP_FORMATS.filter((f) => v.formats.includes(f)) : [];
  const music = typeof v?.music === "string" && /^[a-z0-9-]{1,40}$/.test(v.music) ? v.music : "";
  const more = v?.more && Number(v.more.count) > 0
    ? { count: Math.min(8, Math.round(Number(v.more.count))), avoid: (Array.isArray(v.more.avoid) ? v.more.avoid : []).filter((a: unknown) => Array.isArray(a) && a.length === 2).map((a: number[]) => [Number(a[0]) || 0, Number(a[1]) || 0] as [number, number]) }
    : undefined;
  return { formats: formats.length ? formats : [...DEFAULT_CLIP_OPTIONS.formats], captions: v?.captions === "classic" ? "classic" : "animated", music, ...(more ? { more } : {}), ...(["stacked", "single", "radio", "side", "both"].includes(v?.layout) ? { layout: v.layout as "stacked" | "single" | "radio" | "side" } : {}) };
}

export const clipResultSchema = z.object({
  title: z.string().trim().min(1).max(120),
  caption: z.string().trim().max(400).default(""),
  reason: z.string().trim().max(400).default(""),
  // Whole seconds, rounded outward (13 Oct 2026): a short video made into one clip ends where
  // the video does (72.03), and refusing that failed the whole job after it had rendered.
  startSec: z.number().min(0).transform(fromSec),
  endSec: z.number().min(1).transform(toSec),
  transcript: z.string().trim().max(8000).default(""),
  url: z.string().trim().max(600).default(""),
  verticalUrl: z.string().trim().max(600).default(""),
  squareUrl: z.string().trim().max(600).default(""),
  subtitlesUrl: z.string().trim().max(600).default(""),
  markSec: z.number().min(0).transform((n) => Math.round(n)).optional(),
});
export type ClipResult = z.infer<typeof clipResultSchema>;

export const transcriptBatchSchema = z.object({
  studioId: z.number().int().positive(),
  lines: z
    .array(
      z.object({
        speaker: z.string().trim().max(120).default(""),
        text: z.string().trim().min(1).max(2000),
        startMs: z.number().min(0),
        endMs: z.number().min(0),
      }),
    )
    .min(1)
    .max(200),
});

// Where a broadcast goes. A destination with no signupId is the house's own —
// it carries the whole event. One with a signupId belongs to that podcaster and
// is added to the running broadcast for their slot only, then dropped, which is
// how the event borrows each speaker's own audience.
export const destinations = pgTable("destinations", {
  id: serial("id").primaryKey(),
  eventId: integer("event_id").notNull(),
  signupId: integer("signup_id"),
  // Set when a podcaster added it themselves, so we can show it back to them.
  ownerEmail: text("owner_email").notNull().default(""),
  platform: text("platform").notNull().default("custom"),
  label: text("label").notNull().default(""),
  // Ingest URL and key are kept apart so we can show the URL and mask the key.
  rtmpUrl: text("rtmp_url").notNull().default(""),
  streamKey: text("stream_key").notNull().default(""),
  enabled: boolean("enabled").notNull().default(true),
  // Set while this destination is attached to a running egress.
  live: boolean("live").notNull().default(false),
  createdAt: text("created_at").notNull(),
});
export type DestinationRow = typeof destinations.$inferSelect;

// A podcaster who'd rather push from their own encoder than use our studio
// page. We issue them an RTMP URL and key; whatever they send arrives in the
// room as a normal participant.
export const ingresses = pgTable("ingresses", {
  id: serial("id").primaryKey(),
  eventId: integer("event_id").notNull(),
  studioId: integer("studio_id").notNull(),
  signupId: integer("signup_id"),
  ownerEmail: text("owner_email").notNull().default(""),
  ingressId: text("ingress_id").notNull(),
  participantIdentity: text("participant_identity").notNull().default(""),
  displayName: text("display_name").notNull().default(""),
  url: text("url").notNull().default(""),
  streamKey: text("stream_key").notNull().default(""),
  createdAt: text("created_at").notNull(),
});
export type IngressRow = typeof ingresses.$inferSelect;

// A podcaster's own YouTube channel, connected once so we can open a broadcast
// on it at their slot time instead of asking them to dig out a stream key.
/**
 * One podcaster's show, for one event.
 *
 * The profile is about the person and never changes between events; this is
 * what they are bringing to a particular one. Somebody can join the marathon
 * with one show and a later event with another, and neither overwrites the
 * other — which the single set of columns on the profile could not do.
 *
 * The profile still carries a show name and format: those are the defaults
 * a new event's setup starts from, not the record of what was booked.
 */
export const eventShows = pgTable("event_shows", {
  id: serial("id").primaryKey(),
  email: text("email").notNull(),
  eventId: integer("event_id").notNull(),
  showName: text("show_name").notNull().default(""),
  showFormat: text("show_format").notNull().default("live"),
  recordingUrl: text("recording_url").notNull().default(""),
  introStyle: text("intro_style").notNull().default("virtual"),
  // Artwork for this show. Separate from the person's own photo, and what
  // the public lineup prefers when it is set.
  imageUrl: text("image_url").notNull().default(""),
  // Whether they want an interviewer, or a guest found for them. Only asked of
  // a live slot — a pre-recorded episode is already made.
  interviewNeed: text("interview_need").notNull().default("none"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull().default(""),
});
export type EventShowRow = typeof eventShows.$inferSelect;

export const eventShowFieldsSchema = z.object({
  showName: z.string().trim().min(1, "Give your show a name").max(120, "Keep it under 120 characters"),
  showFormat: z.enum(["live", "prerecorded"]),
  recordingUrl: optionalUrl("episode"),
  introStyle: z.enum(["virtual", "straight"]),
  interviewNeed: z.enum(["none", "interview_me", "find_guest"]).default("none"),
});
export const insertEventShowSchema = eventShowFieldsSchema.superRefine((v, ctx) => {
  // Same rule the profile had: we cannot air a pre-recorded slot without the file.
  if (v.showFormat === "prerecorded" && !v.recordingUrl) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["recordingUrl"],
      message: "Add a link to the episode you want us to play",
    });
  }
});

/**
 * One row per nudge actually sent. The whole safety of a scheduled sender
 * rests on this: the sender is idempotent because it checks here first, so a
 * cron that fires twice, or a redeploy mid-run, cannot email anyone twice.
 */
/**
 * "Remind me later" on a broadcast.
 *
 * Distinct from `reminders`, which is a *fan* asking to be told before a show
 * starts. This is a podcaster saying "not now" to something we asked them for
 * — so it re-sends the same email three days on rather than nagging them the
 * next morning or, worse, never following up at all.
 *
 * Keyed one per (email, broadcast): clicking twice queues one follow-up, and
 * the unique index is what enforces it rather than a check that two concurrent
 * clicks could both pass.
 */
export const followUps = pgTable("follow_ups", {
  id: serial("id").primaryKey(),
  email: text("email").notNull(),
  broadcastId: integer("broadcast_id").notNull(),
  dueAtUtc: text("due_at_utc").notNull(),
  createdAt: text("created_at").notNull(),
  /** Empty until it goes out; the claim that sets it is what stops a double send. */
  sentAt: text("sent_at").notNull().default(""),
}, (t) => ({
  once: uniqueIndex("follow_ups_email_broadcast_idx").on(t.email, t.broadcastId),
}));
export type FollowUpRow = typeof followUps.$inferSelect;

export const nudges = pgTable("nudges", {
  id: serial("id").primaryKey(),
  signupId: integer("signup_id").notNull(),
  kind: text("kind").notNull(),
  // False when the stage was passed over rather than emailed — a late booking
  // shouldn't get "two weeks to go" after it has already had "you're on soon".
  emailed: boolean("emailed").notNull().default(true),
  sentAt: text("sent_at").notNull(),
}, (t) => ({
  // Declared here, not only in the migration, so drizzle-kit push produces it
  // too. This constraint is the thing that actually prevents a double send —
  // it must exist however the schema was created.
  signupKind: uniqueIndex("nudges_signup_kind_idx").on(t.signupId, t.kind),
}));
export type NudgeRow = typeof nudges.$inferSelect;

// ---------------------------------------------------------------------------
// Campaign posts — the pre-designed social posts a podcaster ticks, which we
// then publish from their own accounts on schedule.
// ---------------------------------------------------------------------------
export const CAMPAIGN_KINDS = ["join", "share", "about", "twoweeks", "thisweek", "today"] as const;
export type CampaignKind = (typeof CAMPAIGN_KINDS)[number];
export const CAMPAIGN_STATUSES = ["planned", "posting", "posted", "failed"] as const;
export type CampaignStatus = (typeof CAMPAIGN_STATUSES)[number];

export const campaignPosts = pgTable("campaign_posts", {
  id: serial("id").primaryKey(),
  signupId: integer("signup_id").notNull(),
  kind: text("kind").notNull(),
  platforms: text("platforms").notNull().default(""), // comma-joined
  scheduledFor: text("scheduled_for").notNull(), // ISO
  status: text("status").notNull().default("planned"),
  postedAt: text("posted_at").notNull().default(""),
  error: text("error").notNull().default(""),
  createdAt: text("created_at").notNull().default(""),
  updatedAt: text("updated_at").notNull().default(""),
}, (t) => ({
  signupKind: uniqueIndex("campaign_posts_signup_kind_idx").on(t.signupId, t.kind),
}));
export type CampaignPostRow = typeof campaignPosts.$inferSelect;

/** Alex's "hold on, let me check" (20 Nov 2026): a question she couldn't answer, waiting on the team (server/helpDesk.ts). */
export const helpQuestions = pgTable("help_questions", {
  id: serial("id").primaryKey(),
  /** The chat polls by this, never by id. */
  token: text("token").notNull().unique(),
  question: text("question").notNull(),
  /** The last few chat turns, JSON [{ role, content }]. */
  turns: text("turns").notNull().default("[]"),
  page: text("page").notNull().default(""),
  email: text("email").notNull().default(""),
  /** open | answered | timed_out */
  status: text("status").notNull().default("open"),
  answer: text("answer").notNull().default(""),
  answeredBy: text("answered_by").notNull().default(""),
  answeredAt: text("answered_at").notNull().default(""),
  createdAt: text("created_at").notNull(),
}, (t) => [index("help_questions_status_idx").on(t.status)]);
export type HelpQuestionRow = typeof helpQuestions.$inferSelect;

/**
 * What Alex and every agent know beyond the help articles (Andrew, 21 Dec 2026: "Alex and every agent must know the whole
 * platform"). Replaces the help-learned setting (no cap). Agents read only entries that are general: an answer written
 * to one person (an email reply, a help desk answer) comes in flagged needsGeneral, and stays out of what Alex reads
 * until the team writes the general version (PUT /api/admin/help/kb/:id). `original` keeps the words as first sent.
 */
export const helpKb = pgTable("help_kb", {
  id: serial("id").primaryKey(),
  /** The question in the asker's words. */
  question: text("question").notNull(),
  /** The answer agents use, once general. */
  answer: text("answer").notNull(),
  /** The reply as it went to the one person, when this came from one. */
  original: text("original").notNull().default(""),
  needsGeneral: boolean("needs_general").notNull().default(false),
  /** The page or feature it's about. */
  page: text("page").notNull().default(""),
  /** team (help desk answer) | email (a reply on Mail) | help (a help page) | admin (written straight in) */
  source: text("source").notNull().default("admin"),
  by: text("by").notNull().default(""),
  /** The Mail row whose reply it came from: one entry per reply. */
  inboundId: integer("inbound_id").unique(),
  questionId: integer("question_id"),
  /** The help-learned item it was moved from: moved once. */
  legacyId: text("legacy_id").unique(),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull().default(""),
}, (t) => [index("help_kb_question_idx").on(t.questionId)]);
export type HelpKbRow = typeof helpKb.$inferSelect;

/**
 * Every question asked of Ask Alex or a guide: lean, one row each (no transcripts, no address). knew = answered from
 * what she has; handed_off = "let me check" / the email form; private = money, legal, press, complaints; refused =
 * another account's private details; failed = no answer came.
 * kbId is set once a KB entry covers it, so the gap list is the handed-off rows with no kbId.
 */
export const helpLog = pgTable("help_log", {
  id: serial("id").primaryKey(),
  question: text("question").notNull(),
  answer: text("answer").notNull().default(""),
  page: text("page").notNull().default(""),
  /** alex | guide */
  surface: text("surface").notNull().default("alex"),
  /** knew | handed_off | private | refused (someone else's private details) | failed */
  outcome: text("outcome").notNull(),
  signedIn: boolean("signed_in").notNull().default(false),
  questionId: integer("question_id"),
  kbId: integer("kb_id"),
  createdAt: text("created_at").notNull(),
}, (t) => [index("help_log_created_idx").on(t.createdAt), index("help_log_question_idx").on(t.questionId)]);
export type HelpLogRow = typeof helpLog.$inferSelect;

/**
 * The team's emailed answer to an Ask Alex question, also put in that person's chat (Andrew, 21 Dec 2026: "we send an
 * email, and follow up with the answer in the chat. And pop-up the chat."). One per Mail row; only a session signed in
 * as `email` can read it (server/helpReplies.ts). seenAt is set when they close the chat it popped open.
 */
export const helpChatReplies = pgTable("help_chat_replies", {
  id: serial("id").primaryKey(),
  email: text("email").notNull(),
  inboundId: integer("inbound_id").notNull().unique(),
  question: text("question").notNull().default(""),
  text: text("text").notNull(),
  createdAt: text("created_at").notNull(),
  seenAt: text("seen_at").notNull().default(""),
}, (t) => [index("help_chat_replies_email_idx").on(t.email)]);

// A visitor who asked the help chat to talk to a person.
export const helpRequests = pgTable("help_requests", {
  id: serial("id").primaryKey(),
  name: text("name").notNull().default(""),
  email: text("email").notNull(),
  question: text("question").notNull().default(""),
  transcript: text("transcript").notNull().default(""),
  page: text("page").notNull().default(""),
  status: text("status").notNull().default("open"), // open | answered
  createdAt: text("created_at").notNull().default(""),
});
export type HelpRequestRow = typeof helpRequests.$inferSelect;

/** In order. A later stage suppresses every earlier one. */
export const NUDGE_KINDS = ["prep", "final", "onair"] as const;
export type NudgeKind = (typeof NUDGE_KINDS)[number];

export const youtubeAccounts = pgTable("youtube_accounts", {
  id: serial("id").primaryKey(),
  email: text("email").notNull(),
  channelId: text("channel_id").notNull().default(""),
  channelTitle: text("channel_title").notNull().default(""),
  /**
   * What goes to their channel: "segment" — their own slot, opened by the
   * producer when it comes up — or "show", the whole day, as a destination
   * on the house broadcast. Asked at the point of connecting, because that
   * is the one moment they are thinking about it.
   */
  scope: text("scope").notNull().default("segment"),
  /** Off: the producer's segment button won't open a broadcast on this channel. */
  enabled: boolean("enabled").notNull().default(true),
  // The refresh token is the durable credential; the access token is a cache.
  refreshToken: text("refresh_token").notNull(),
  accessToken: text("access_token").notNull().default(""),
  expiresAt: text("expires_at").notNull().default(""),
  createdAt: text("created_at").notNull(),
});
export type YoutubeAccountRow = typeof youtubeAccounts.$inferSelect;

export const DESTINATION_PLATFORMS = ["youtube", "x", "twitch", "linkedin", "instagram", "custom"] as const;

export const destinationInputSchema = z.object({
  platform: z.enum(DESTINATION_PLATFORMS).default("custom"),
  label: z.string().trim().max(80).default(""),
  rtmpUrl: z
    .string()
    .trim()
    .min(1, "Paste the RTMP server URL")
    .refine((v) => /^rtmps?:\/\/[^\s]+$/i.test(v), "That should start with rtmp:// or rtmps://"),
  streamKey: z.string().trim().min(1, "Paste the stream key").max(500),
  enabled: z.boolean().default(true),
  signupId: z.number().int().positive().optional(),
});
export type DestinationInput = z.infer<typeof destinationInputSchema>;

/** What a browser is allowed to see: never the key itself. */
export interface PublicDestination {
  id: number;
  signupId: number | null;
  /** "house": a destination row. "channel": a podcaster's connected YouTube, streamed for their segment. */
  kind?: "house" | "channel";
  /** For a channel row: whose it is, and when their segment is. */
  hostName?: string;
  podcastName?: string;
  slotLabel?: string;
  platform: string;
  label: string;
  rtmpUrl: string;
  keyHint: string;
  enabled: boolean;
  live: boolean;
  ownerEmail: string;
}
export const RECORDING_STATUSES = ["Recording", "Ready", "Failed"] as const;

export const studioParticipants = pgTable("studio_participants", {
  id: serial("id").primaryKey(),
  studioId: integer("studio_id").notNull(),
  // Browser-generated, stored client side, so a refresh rejoins as the same person.
  clientKey: text("client_key").notNull(),
  displayName: text("display_name").notNull().default(""),
  displayTitle: text("display_title").notNull().default(""),
  email: text("email").notNull().default(""),
  role: text("role").notNull().default("Speaker"),
  // Set when they arrive through their own link (/studio?s=<signup>), so a
  // scene can find its podcaster without guessing from the name.
  signupId: integer("signup_id"),
  state: text("state").notNull().default("Green room"),
  camReady: boolean("cam_ready").notNull().default(false),
  micReady: boolean("mic_ready").notNull().default(false),
  lastSeenAt: text("last_seen_at").notNull(),
  createdAt: text("created_at").notNull(),
});
export type StudioParticipantRow = typeof studioParticipants.$inferSelect;

export const studioJoinSchema = z.object({
  clientKey: z.string().trim().min(8).max(64),
  displayName: z.string().trim().min(1, "Tell us your name").max(80),
  /** Under their name on air: "Host", "Army Ranger". Optional. */
  displayTitle: z.string().trim().max(120).optional(),
  email: z.string().trim().max(200),
  signupId: z.number().int().positive().optional(),
});

export const studioHeartbeatSchema = z.object({
  clientKey: z.string().trim().min(8).max(64),
  camReady: z.boolean(),
  micReady: z.boolean(),
});

export const LOGO_CORNERS = ["top-left", "top-right", "bottom-left", "bottom-right"] as const;
export type LogoCorner = (typeof LOGO_CORNERS)[number];

export const studioUpdateSchema = z.object({
  name: z.string().trim().max(80).optional(),
  status: z.enum(STUDIO_STATUSES).optional(),
  maxOnStage: z.number().int().min(1).max(12).optional(),
  fallbackVideoUrl: z.string().trim().max(500).optional(),
  fallbackLabel: z.string().trim().max(120).optional(),
  fallbackPlaying: z.boolean().optional(),
  // The before-the-event card, settable to any clip already uploaded.
  preVideoUrl: z.string().trim().max(500).optional(),
  preLabel: z.string().trim().max(120).optional(),
  brbOn: z.boolean().optional(),
  stageMediaUrl: z.string().trim().max(600).optional(),
  stageMediaKind: z.enum(["video", "image"]).optional(),
  stageMediaLabel: z.string().trim().max(120).optional(),
  stageMediaPlaying: z.boolean().optional(),
  stageMediaPeople: z.boolean().optional(),
  // "" takes the desk's thank-you slide down (a producer clearing it by hand).
  stageThanks: z.literal("").optional(),
  logoUrl: z.string().trim().max(600).optional(),
  logoCorner: z.enum(LOGO_CORNERS).optional(),
  logoSize: z.number().int().min(40).max(320).optional(),
  logoVisible: z.boolean().optional(),
  backgroundUrl: z.string().trim().max(600).optional(),
  backgroundVisible: z.boolean().optional(),
  tileFit: z.enum(TILE_FITS).optional(),
  stageLayout: z.enum(STAGE_LAYOUTS).optional(),
  stageOrder: z.string().max(2000).optional(),
  bannerTitle: z.string().trim().max(80).optional(),
  bannerSubtitle: z.string().trim().max(120).optional(),
  bannerVisible: z.boolean().optional(),
  tickerText: z.string().trim().max(600).optional(),
  tickerVisible: z.boolean().optional(),
  transitionMode: z.enum(["auto", "manual"]).optional(),
  stageOnTake: z.enum(["smart", "keep", "clear"]).optional(),
});


/** Everything a scene card carries. Kind decides which of the rest matter. */
export const sceneInputSchema = z.object({
  name: z.string().trim().min(1).max(60),
  kind: z.enum(SCENE_KINDS).default("camera"),
  mediaUrl: z.string().trim().max(600).default(""),
  mediaKind: z.enum(["video", "image"]).default("video"),
  mediaLabel: z.string().trim().max(120).default(""),
  countdownSeconds: z.number().int().min(5).max(7200).default(300),
  startAtUtc: z.string().trim().max(40).default(""),
  runItemId: z.number().int().min(0).default(0),
  bannerTitle: z.string().trim().max(80).default(""),
  bannerSubtitle: z.string().trim().max(120).default(""),
  /** A picture for the rail when the scene's own file doesn't give a good one. */
  thumbUrl: z.string().trim().max(600).optional(),
  autoNext: z.boolean().optional(),
  withPeople: z.boolean().optional(),
  stageLayout: z.union([z.enum(STAGE_LAYOUTS), z.literal("")]).optional(),
  backgroundUrl: z.string().trim().max(600).optional(),
  transition: z.enum(["", "auto", "manual"]).optional(),
  stageOnTake: z.enum(["", "keep", "clear"]).optional(),
  stagePeople: z.string().trim().max(1000).optional(),
});
export const scenePatchSchema = sceneInputSchema.partial();

/** A participant counts as present if we heard from them recently. */
export const PRESENCE_WINDOW_MS = 25_000;

// ---------------------------------------------------------------------------
// CRM — contacts and broadcast emails
// ---------------------------------------------------------------------------

export const contacts = pgTable("contacts", {
  id: serial("id").primaryKey(),
  email: text("email").notNull().unique(),
  firstName: text("first_name").notNull().default(""),
  lastName: text("last_name").notNull().default(""),
  source: text("source").notNull().default("csv"),
  status: text("status").notNull().default("active"),
  // Funnel stage: lead → engaged → signed_up → no_show → alumni
  lifecycleStage: text("lifecycle_stage").notNull().default("lead"),
  importedAt: text("imported_at").notNull(),
  lastEngagedAt: text("last_engaged_at").notNull().default(""),
  /** Our own labels for them (JSON list): "sponsor", "vip", "guest", … */
  tags: text("tags").notNull().default("[]"),
});
export type ContactRow = typeof contacts.$inferSelect;

/** A note the team keeps on a person (by email, so anyone can have them, in Contacts or not). */
export const contactNotes = pgTable("contact_notes", {
  id: serial("id").primaryKey(),
  email: text("email").notNull(),
  text: text("text").notNull(),
  author: text("author").notNull().default(""),
  createdAt: text("created_at").notNull(),
}, (t) => [index("contact_notes_email_idx").on(t.email)]);

/**
 * Automations: a series of emails each person gets on their own clock, starting
 * when they do something (make an account, a SmartLink, join Discovery, get a
 * tag) or when the team adds them. Only people who start after it's switched
 * on join, so turning one on never mails a backlog.
 */
export const automations = pgTable("automations", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  /** account | smartlink | podcast | discovery | slot | contact | tag:<name> | manual */
  trigger: text("trigger").notNull().default("manual"),
  status: text("status").notNull().default("off"), // off | on
  /** When it was last switched on: triggers from before this don't join. */
  startedAt: text("started_at").notNull().default(""),
  /** Stop someone's series once they write back to us. */
  stopOnReply: boolean("stop_on_reply").notNull().default(true),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull().default(""),
});
export type AutomationRow = typeof automations.$inferSelect;

export const automationSteps = pgTable("automation_steps", {
  id: serial("id").primaryKey(),
  automationId: integer("automation_id").notNull(),
  position: integer("position").notNull().default(0),
  /** Wait this long after the previous email (the first: after they start). */
  delayHours: integer("delay_hours").notNull().default(0),
  subject: text("subject").notNull().default(""),
  preheader: text("preheader").notNull().default(""),
  bodyText: text("body_text").notNull().default(""),
  sender: text("sender").notNull().default("team"),
  banner: text("banner").notNull().default("welcome"),
}, (t) => [index("automation_steps_auto_idx").on(t.automationId)]);
export type AutomationStepRow = typeof automationSteps.$inferSelect;

/** One person going through one automation. */
export const automationRuns = pgTable("automation_runs", {
  id: serial("id").primaryKey(),
  automationId: integer("automation_id").notNull(),
  email: text("email").notNull(),
  firstName: text("first_name").notNull().default(""),
  status: text("status").notNull().default("active"), // active | done | stopped
  /** The next email to send, by position in the series. */
  stepIndex: integer("step_index").notNull().default(0),
  nextAt: text("next_at").notNull().default(""),
  enrolledAt: text("enrolled_at").notNull(),
  endedAt: text("ended_at").notNull().default(""),
  /** finished | replied | unsubscribed | removed | bounced */
  endReason: text("end_reason").notNull().default(""),
}, (t) => [index("automation_runs_auto_idx").on(t.automationId), index("automation_runs_due_idx").on(t.status, t.nextAt)]);
export type AutomationRunRow = typeof automationRuns.$inferSelect;

export const automationSends = pgTable("automation_sends", {
  id: serial("id").primaryKey(),
  runId: integer("run_id").notNull(),
  automationId: integer("automation_id").notNull(),
  stepId: integer("step_id").notNull(),
  email: text("email").notNull(),
  resendId: text("resend_id").notNull().default(""),
  sentAt: text("sent_at").notNull(),
}, (t) => [index("automation_sends_auto_idx").on(t.automationId)]);

/**
 * Recently deleted: what a member deleted, kept for 15 days so it can be put back.
 * `rows` holds the deleted rows by table, exactly as they were; `files` the stored files
 * to remove once the 15 days are up.
 */
export const trash = pgTable("trash", {
  id: serial("id").primaryKey(),
  email: text("email").notNull(),
  kind: text("kind").notNull(), // recording | clip | episode | show | asset
  label: text("label").notNull().default(""),
  rows: text("rows").notNull().default("{}"),
  files: text("files").notNull().default("{}"),
  deletedAt: text("deleted_at").notNull(),
  expiresAt: text("expires_at").notNull(),
}, (t) => [index("trash_email_idx").on(t.email), index("trash_expires_idx").on(t.expiresAt)]);

/**
 * A creator's own studio ("Go live"): one per creator, its own LiveKit room (my-<id>),
 * apart from any event. Guests come in on the invite token; recordings go to the
 * owner's Library; going live pushes to their YouTube and any streaming keys they add.
 */
export const personalStudios = pgTable("personal_studios", {
  id: serial("id").primaryKey(),
  ownerEmail: text("owner_email").notNull().unique(),
  name: text("name").notNull().default("My studio"),
  inviteToken: text("invite_token").notNull(),
  /** Streaming keys, JSON [{ id, name, url, key, on }]. */
  streams: text("streams").notNull().default("[]"),
  youtubeOn: boolean("youtube_on").notNull().default(true),
  recordingEgressId: text("recording_egress_id").notNull().default(""),
  recordingSince: text("recording_since").notNull().default(""),
  liveEgressId: text("live_egress_id").notNull().default(""),
  liveSince: text("live_since").notNull().default(""),
  liveWatchUrl: text("live_watch_url").notNull().default(""),
  createdAt: text("created_at").notNull(),
});
export type PersonalStudioRow = typeof personalStudios.$inferSelect;

/** Room phase 2 (server/roomKit.ts): a room's look and scenes, one JSON document saved whole with a rev. */
export const roomLooks = pgTable("room_looks", {
  studioId: integer("studio_id").primaryKey(),
  look: text("look").notNull().default("{}"),
  rev: integer("rev").notNull().default(0),
  updatedAt: text("updated_at").notNull(),
});
/** A room's files (logo, background, intro, outro) in R2; the random id is the link's permission. */
export const roomAssets = pgTable("room_assets", {
  id: text("id").primaryKey(),
  studioId: integer("studio_id").notNull(),
  kind: text("kind").notNull(),
  name: text("name").notNull().default(""),
  storageKey: text("storage_key").notNull(),
  mime: text("mime").notNull().default(""),
  sizeBytes: integer("size_bytes").notNull().default(0),
  sec: integer("sec").notNull().default(0),
  createdAt: text("created_at").notNull(),
}, (t) => [index("room_assets_studio_idx").on(t.studioId)]);
export type RoomAssetRow = typeof roomAssets.$inferSelect;
/** "Mark a clip" while recording: seconds from the recording's start. Pōstify's moment picker builds clips around them. */
export const roomMarks = pgTable("room_marks", {
  id: serial("id").primaryKey(),
  studioId: integer("studio_id").notNull(),
  recordingId: integer("recording_id").notNull(),
  email: text("email").notNull(),
  atSec: integer("at_sec").notNull(),
  createdAt: text("created_at").notNull(),
}, (t) => [index("room_marks_recording_idx").on(t.recordingId)]);
/**
 * Live captions (Andrew, 30 Nov 2026: "Yes, build it"): each finished line heard while a My Studio recording ran,
 * timed from the recording's start. The .srt and .vtt beside the recording are made from these.
 */
export const captionLines = pgTable("caption_lines", {
  id: serial("id").primaryKey(),
  studioId: integer("studio_id").notNull(),
  recordingId: integer("recording_id").notNull(),
  startMs: integer("start_ms").notNull(),
  endMs: integer("end_ms").notNull(),
  speaker: text("speaker").notNull().default(""),
  role: text("role").notNull().default(""),
  text: text("text").notNull(),
  createdAt: text("created_at").notNull(),
}, (t) => [index("caption_lines_recording_idx").on(t.recordingId, t.startMs)]);
export type CaptionLineRow = typeof captionLines.$inferSelect;

// Saved segment — a named filter that can be used as a broadcast target
export const segments = pgTable("segments", {
  id: serial("id").primaryKey(),
  eventId: integer("event_id"),
  name: text("name").notNull(),
  // JSON-encoded filter definition
  filterJson: text("filter_json").notNull().default("{}"),
  createdAt: text("created_at").notNull(),
});
export type SegmentRow = typeof segments.$inferSelect;

export const broadcasts = pgTable("broadcasts", {
  id: serial("id").primaryKey(),
  // null = global (sent from the standalone CRM tab); number = event-scoped
  eventId: integer("event_id"),
  subject: text("subject").notNull(),
  bodyText: text("body_text").notNull(),
  status: text("status").notNull().default("draft"),
  // Which contacts to send to: "signups"|"contacts"|"all"|"segment:<id>"
  segment: text("segment").notNull().default("contacts"),
  // "team" = MilitaryVoices.io Team, "rico" = Riccoh Player with signature
  sender: text("sender").notNull().default("team"),
  // header banner image key: "welcome" | "podcasters" | "marathon" | "schedule"
  banner: text("banner").notNull().default("welcome"),
  recipientCount: integer("recipient_count"),
  sentAt: text("sent_at"),
  scheduledFor: text("scheduled_for"),
  source: text("source").notNull().default("manual"),
  /** The grey line an inbox shows after the subject. Empty: the inbox takes the first words of the email. */
  preheader: text("preheader").notNull().default(""),
  /**
   * Reusable copy rather than something that goes out.
   *
   * A draft was doing two jobs — an unsent campaign and a piece of copy kept
   * to start the next one from — and nothing told them apart, so the list
   * showed sixteen rows where some had a date and a status that meant
   * something and some never would. A template has no send date, no
   * recipients and no status; it is picked when building a campaign or a step
   * of an automation, exactly as Brevo and Mailchimp do it.
   */
  isTemplate: boolean("is_template").notNull().default(false),
  createdAt: text("created_at").notNull(),
  /**
   * While status is "sending": when a sender took it (storage.claimBroadcast). One sender at a time; a claim older
   * than the lease is a sender that stopped partway, and the next one carries on, skipping anyone already sent to.
   */
  sendingSince: text("sending_since").notNull().default(""),
});
export type BroadcastRow = typeof broadcasts.$inferSelect;

/**
 * The green room chat, one thread per person per event: what they asked,
 * what Alex said, and what Michael (the producer, a person) said. Kept so the
 * producer can watch every conversation and take one over mid-sentence.
 */
export const greenRoomChats = pgTable(
  "green_room_chats",
  {
    id: serial("id").primaryKey(),
    eventId: integer("event_id").notNull(),
    email: text("email").notNull(),
    name: text("name").notNull().default(""),
    show: text("show").notNull().default(""),
    /** "alex" answers, or "producer": Michael has it and Alex stays quiet. */
    mode: text("mode").notNull().default("alex"),
    /** Waiting on Michael: Alex passed it over, or they wrote while he had it. */
    needsProducer: boolean("needs_producer").notNull().default(false),
    lastAt: text("last_at").notNull().default(""),
    createdAt: text("created_at").notNull(),
  },
  (t) => ({ byPerson: uniqueIndex("green_room_chats_person").on(t.eventId, t.email) }),
);
export type GreenRoomChatRow = typeof greenRoomChats.$inferSelect;

export const greenRoomMessages = pgTable(
  "green_room_messages",
  {
    id: serial("id").primaryKey(),
    chatId: integer("chat_id").notNull(),
    /** "user", "alex" or "producer". */
    role: text("role").notNull(),
    author: text("author").notNull().default(""),
    content: text("content").notNull(),
    createdAt: text("created_at").notNull(),
  },
  (t) => ({ byChat: index("green_room_messages_chat").on(t.chatId) }),
);
export type GreenRoomMessageRow = typeof greenRoomMessages.$inferSelect;

export const eventTeam = pgTable("event_team", {
  id: serial("id").primaryKey(),
  eventId: integer("event_id").notNull(),
  name: text("name").notNull(),
  title: text("title").notNull(),
  email: text("email").notNull().default(""),
  photoUrl: text("photo_url").notNull().default(""),
  createdAt: text("created_at").notNull(),
});
export type EventTeamMember = typeof eventTeam.$inferSelect;

// One row per recipient per broadcast — links resend message ID to contact
export const broadcastSends = pgTable("broadcast_sends", {
  id: serial("id").primaryKey(),
  broadcastId: integer("broadcast_id").notNull(),
  email: text("email").notNull(),
  resendId: text("resend_id").notNull().default(""),
  sentAt: text("sent_at").notNull(),
});
export type BroadcastSend = typeof broadcastSends.$inferSelect;

// Resend webhook events per message
export const broadcastEvents = pgTable("broadcast_events", {
  id: serial("id").primaryKey(),
  resendId: text("resend_id").notNull(),
  eventType: text("event_type").notNull(), // delivered | opened | clicked | bounced | complained
  occurredAt: text("occurred_at").notNull(),
  url: text("url").notNull().default(""), // for click events
});
export type BroadcastEvent = typeof broadcastEvents.$inferSelect;

// Log of CSV import batches — one row per import action
export const contactImports = pgTable("contact_imports", {
  id: serial("id").primaryKey(),
  importedByEmail: text("imported_by_email").notNull().default(""),
  inserted: integer("inserted").notNull().default(0),
  updated: integer("updated").notNull().default(0),
  total: integer("total").notNull().default(0),
  importedAt: text("imported_at").notNull(),
});
export type ContactImport = typeof contactImports.$inferSelect;

// Slide decks uploaded by a producer or podcaster for a show
export const presentations = pgTable("presentations", {
  id: serial("id").primaryKey(),
  studioId: integer("studio_id").notNull(),
  name: text("name").notNull().default("Presentation"),
  createdAt: text("created_at").notNull(),
});
export type PresentationRow = typeof presentations.$inferSelect;

export const presentationSlides = pgTable("presentation_slides", {
  id: serial("id").primaryKey(),
  presentationId: integer("presentation_id").notNull(),
  slideIndex: integer("slide_index").notNull().default(0),
  url: text("url").notNull(),
  createdAt: text("created_at").notNull(),
});
export type PresentationSlideRow = typeof presentationSlides.$inferSelect;

/**
 * Mail that came in to hello@ — a podcaster's reply, mostly.
 *
 * The inbound webhook used to forward each one to a person and keep nothing,
 * so a reply lived only in someone's Gmail. Kept here it sits in the activity
 * log next to the email it answers, with a draft reply written for it and a
 * record of what went back and when.
 */
/**
 * Every email we send, whatever sent it (a reply, a campaign, a guest invite, a sign-in code),
 * in one place: the Mail screen's Sent. Codes are logged without their code.
 */
export const mailLog = pgTable("mail_log", {
  id: serial("id").primaryKey(),
  toEmail: text("to_email").notNull(),
  fromAddr: text("from_addr").notNull().default(""),
  subject: text("subject").notNull().default(""),
  /** What sent it: reply, ack, sendGuestInviteEmail, sendBroadcastEmail, … */
  kind: text("kind").notNull().default("other"),
  bodyText: text("body_text").notNull().default(""),
  resendId: text("resend_id").notNull().default(""),
  ok: boolean("ok").notNull().default(true),
  error: text("error").notNull().default(""),
  replyTo: text("reply_to").notNull().default(""),
  sentAt: text("sent_at").notNull(),
}, (t) => [index("mail_log_to_idx").on(t.toEmail), index("mail_log_sent_idx").on(t.sentAt), index("mail_log_resend_idx").on(t.resendId)]);
export type MailLogRow = typeof mailLog.$inferSelect;

export const inboundEmails = pgTable("inbound_emails", {
  id: serial("id").primaryKey(),
  resendId: text("resend_id").notNull().default(""),
  /** The sender's Message-ID, so a reply threads under theirs. */
  messageId: text("message_id").notNull().default(""),
  fromEmail: text("from_email").notNull(),
  fromName: text("from_name").notNull().default(""),
  toAddr: text("to_addr").notNull().default(""),
  subject: text("subject").notNull().default(""),
  bodyText: text("body_text").notNull().default(""),
  receivedAt: text("received_at").notNull(),
  /** The campaign this answers, when the subject says so. */
  broadcastId: integer("broadcast_id"),
  /** What the reply is about: scheduling, materials, question, cancel, thanks, other. */
  category: text("category").notNull().default(""),
  summary: text("summary").notNull().default(""),
  draftFrom: text("draft_from").notNull().default("team"),
  draftSubject: text("draft_subject").notNull().default(""),
  draftText: text("draft_text").notNull().default(""),
  /** new → drafted → sent | ignored */
  status: text("status").notNull().default("new"),
  repliedAt: text("replied_at"),
  replyResendId: text("reply_resend_id").notNull().default(""),
  replyFrom: text("reply_from").notNull().default(""),
  replyText: text("reply_text").notNull().default(""),
  /** The automatic acknowledgement that went straight back, if one did. */
  ackAt: text("ack_at"),
  ackResendId: text("ack_resend_id").notNull().default(""),
  ackText: text("ack_text").notNull().default(""),
  createdAt: text("created_at").notNull(),
  /** Opened in Mail ("" = unread), and put away in Archive. */
  readAt: text("read_at").notNull().default(""),
  archived: boolean("archived").notNull().default(false),
}, (t) => [index("inbound_from_idx").on(t.fromEmail)]);
export type InboundEmailRow = typeof inboundEmails.$inferSelect;

/**
 * Sponsor leads: people Riccoh is going to write to. Pasted in from
 * LinkedIn or a signature, moved along a short status, nothing more — the
 * sponsor inquiry form is for people who came to us; this is for the ones
 * we go to.
 */
export const sponsorLeads = pgTable("sponsor_leads", {
  id: serial("id").primaryKey(),
  eventId: integer("event_id").notNull(),
  name: text("name").notNull().default(""),
  company: text("company").notNull().default(""),
  title: text("title").notNull().default(""),
  linkedin: text("linkedin").notNull().default(""),
  email: text("email").notNull().default(""),
  phone: text("phone").notNull().default(""),
  notes: text("notes").notNull().default(""),
  /** new → contacted → in_talks → sponsor | passed */
  status: text("status").notNull().default("new"),
  owner: text("owner").notNull().default("Riccoh"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (t) => [index("sponsor_leads_event_idx").on(t.eventId)]);
export type SponsorLeadRow = typeof sponsorLeads.$inferSelect;

/**
 * The sponsor finder: a research run on Parallel that comes back with
 * companies that fit the event (kind "find"), or the right person to write to
 * at one of them (kind "contact", with `company` naming it). A run takes
 * minutes, so the row is the job: running until Parallel says otherwise.
 */
export const sponsorSearches = pgTable("sponsor_searches", {
  id: serial("id").primaryKey(),
  eventId: integer("event_id").notNull(),
  kind: text("kind").notNull().default("find"),
  brief: text("brief").notNull().default(""),
  company: text("company").notNull().default(""),
  runId: text("run_id").notNull().default(""),
  /** running → done | failed */
  status: text("status").notNull().default("running"),
  /** The run's JSON answer, as text. */
  result: text("result").notNull().default(""),
  error: text("error").notNull().default(""),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (t) => [index("sponsor_searches_event_idx").on(t.eventId)]);
export type SponsorSearchRow = typeof sponsorSearches.$inferSelect;

/**
 * A click on a sponsor's link, wherever it was: the agenda card, the strip,
 * an email. The sponsor asked how many people clicked; this is the answer,
 * with where they clicked from so the answer has shape.
 */
/**
 * Pōstify tokens, as a ledger: a purchase is a positive row, an episode spent
 * is a negative one, and the balance is the sum. `ref` makes each one happen
 * once — a Stripe session id can arrive by the webhook and by the return page
 * and still only credit once; an episode is only ever charged once.
 */
export const postifyTokens = pgTable("postify_tokens", {
  id: serial("id").primaryKey(),
  email: text("email").notNull(),
  delta: integer("delta").notNull(),
  /** Credits this spend went past their balance, billed to their plan as extras. */
  overage: integer("overage").notNull().default(0),
  overageCents: integer("overage_cents").notNull().default(0),
  reason: text("reason").notNull().default(""),
  ref: text("ref").notNull(),
  createdAt: text("created_at").notNull(),
}, (t) => [uniqueIndex("postify_tokens_ref_idx").on(t.ref), index("postify_tokens_email_idx").on(t.email)]);
export type PostifyTokenRow = typeof postifyTokens.$inferSelect;

/**
 * A podcaster's listening numbers, from where their show is hosted or listened
 * to: Buzzsprout or Podbean (their own API key, read on a schedule) and
 * Spotify (the CSV they export from Spotify for Creators, uploaded monthly).
 * One row per podcaster per source. `creds` is sealed (server/secretBox).
 */
export const podcastStats = pgTable("podcast_stats", {
  id: serial("id").primaryKey(),
  email: text("email").notNull(),
  /** buzzsprout | podbean | transistor | spotify */
  source: text("source").notNull(),
  creds: text("creds").notNull().default(""),
  /** The show's name as the source knows it. */
  showName: text("show_name").notNull().default(""),
  /** PodcastStatsData as JSON. */
  data: text("data").notNull().default(""),
  status: text("status").notNull().default("ok"),
  error: text("error").notNull().default(""),
  fetchedAt: text("fetched_at").notNull().default(""),
  createdAt: text("created_at").notNull(),
}, (t) => [uniqueIndex("podcast_stats_email_source").on(t.email, t.source)]);
export type PodcastStatsRow = typeof podcastStats.$inferSelect;

/** What every source is boiled down to, so the Analytics screen shows one shape. */
export interface PodcastStatsData {
  /** Lifetime downloads (Buzzsprout, Podbean) or streams (Spotify). */
  total: number;
  /** "downloads" or "streams": the word the source uses. */
  unit: "downloads" | "streams";
  /** `days`: the episode's count on each day it had any (hosted, Transistor), so a date range can rank episodes. */
  episodes: { title: string; published: string; count: number; days?: Record<string, number> }[];
  /** Per day or per month, oldest first. */
  series?: { date: string; count: number }[];
  /** Buzzsprout: whether every day back to the first episode (or a year) is saved; once complete, refreshes stop reaching back. */
  history?: { complete: boolean; from: string; missing: number; at: string };
  /** Hosted shows: each app's count on each day it had any, for Apple Podcasts and "Where they listen" in a date range. */
  appDays?: Record<string, Record<string, number>>;
  followers?: number;
  audience?: { age?: Record<string, number>; gender?: Record<string, number>; countries?: Record<string, number>; apps?: Record<string, number> };
  /** The span the numbers cover, for "as of". */
  from?: string;
  to?: string;
  /** The show's cover art, from the host. */
  artwork?: string;
}

/**
 * A podcaster's Zoom, connected with OAuth: new cloud recordings come into
 * their Library on their own (autoImport), and past ones can be picked.
 * Tokens stay server-side; the refresh token is what keeps it working.
 */
export const zoomConnections = pgTable("zoom_connections", {
  id: serial("id").primaryKey(),
  email: text("email").notNull(),
  zoomUserId: text("zoom_user_id").notNull(),
  zoomAccountId: text("zoom_account_id").notNull().default(""),
  zoomEmail: text("zoom_email").notNull().default(""),
  accessToken: text("access_token").notNull(),
  refreshToken: text("refresh_token").notNull(),
  expiresAt: text("expires_at").notNull(),
  autoImport: boolean("auto_import").notNull().default(true),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (t) => [uniqueIndex("zoom_connections_email_idx").on(t.email), index("zoom_connections_user_idx").on(t.zoomUserId)]);
export type ZoomConnectionRow = typeof zoomConnections.$inferSelect;

/**
 * A podcaster's personal import link (/api/import/<token>): anything that can
 * POST a video's address — a Zapier "New Recording" zap from Zoom — drops it
 * into their Library. The token is the only key, so it can be replaced.
 */
export const importLinks = pgTable("import_links", {
  id: serial("id").primaryKey(),
  email: text("email").notNull(),
  token: text("token").notNull(),
  createdAt: text("created_at").notNull(),
}, (t) => [uniqueIndex("import_links_email_idx").on(t.email), uniqueIndex("import_links_token_idx").on(t.token)]);

/** An add-on (Discovery Pro), its own Stripe subscription. One row per person per add-on. */
export const addonSubscriptions = pgTable("addon_subscriptions", {
  id: serial("id").primaryKey(),
  email: text("email").notNull(),
  addon: text("addon").notNull(),
  status: text("status").notNull().default("active"),
  customerId: text("customer_id").notNull().default(""),
  subscriptionId: text("subscription_id").notNull().default(""),
  periodEnd: text("period_end").notNull().default(""),
  updatedAt: text("updated_at").notNull(),
}, (t) => [uniqueIndex("addon_subscriptions_email_addon_idx").on(t.email, t.addon)]);
export type AddonSubscriptionRow = typeof addonSubscriptions.$inferSelect;

/** A podcaster's Pōstify plan, mirrored from Stripe (the webhook and the return page keep it current). */
export const postifySubscriptions = pgTable("postify_subscriptions", {
  id: serial("id").primaryKey(),
  email: text("email").notNull(),
  plan: text("plan").notNull(),
  /** Stripe's status: active, trialing, past_due, canceled, … */
  status: text("status").notNull().default("active"),
  customerId: text("customer_id").notNull().default(""),
  subscriptionId: text("subscription_id").notNull().default(""),
  periodStart: text("period_start").notNull().default(""),
  periodEnd: text("period_end").notNull().default(""),
  /** Their limit on extra credits a month, in cents. */
  overageCapCents: integer("overage_cap_cents").notNull().default(2000),
  /** month | year */
  interval: text("interval").notNull().default("month"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (t) => [uniqueIndex("postify_subscriptions_email_idx").on(t.email)]);
export type PostifySubscriptionRow = typeof postifySubscriptions.$inferSelect;

export const sponsorClicks = pgTable("sponsor_clicks", {
  id: serial("id").primaryKey(),
  sponsorId: integer("sponsor_id").notNull(),
  source: text("source").notNull().default(""),
  referer: text("referer").notNull().default(""),
  userAgent: text("user_agent").notNull().default(""),
  createdAt: text("created_at").notNull(),
}, (t) => [index("sponsor_clicks_sponsor_idx").on(t.sponsorId)]);
export type SponsorClickRow = typeof sponsorClicks.$inferSelect;

/**
 * The social calendar: one post per podcaster from the house account, two a
 * day, proposed by us and approved by Riccoh before it is handed to the
 * scheduler. status: proposed → scheduled (a job waits at Upload-Post) →
 * posted; or skipped; or failed with the reason.
 */
/**
 * What a podcaster has posted (or scheduled) from their Library or Pōstify:
 * the Social page's history, and "Posts sent" on the Library.
 */
export const hostPosts = pgTable("host_posts", {
  id: serial("id").primaryKey(),
  email: text("email").notNull(),
  /** recording | clip */
  kind: text("kind").notNull(),
  refId: integer("ref_id").notNull(),
  /** For a clip: vertical | square | wide. */
  shape: text("shape").notNull().default(""),
  title: text("title").notNull().default(""),
  description: text("description").notNull().default(""),
  platforms: text("platforms").notNull().default(""),
  /** Empty when it went out straight away. */
  scheduledAt: text("scheduled_at").notNull().default(""),
  /** sending | sent | scheduled | failed */
  status: text("status").notNull().default("sent"),
  error: text("error").notNull().default(""),
  createdAt: text("created_at").notNull(),
  /** Upload-Post's job (a scheduled or queued post): what reschedule and cancel act on. */
  jobId: text("job_id").notNull().default(""),
  requestId: text("request_id").notNull().default(""),
  /** Per platform once it's out, from Upload-Post's history: JSON PostResult[]. */
  results: text("results").notNull().default(""),
  /** A picture uploaded just for this post (kind "photo"): its storage key. */
  mediaKey: text("media_key").notNull().default(""),
  /** How it's doing, per platform (JSON PostMetrics), and when that was read. */
  metrics: text("metrics").notNull().default(""),
  metricsAt: text("metrics_at").notNull().default(""),
}, (t) => [index("host_posts_email_idx").on(t.email)]);
/** How one post did on one platform: live, with its link, or why not. */
/** One platform's outcome for a post. removed: it went up and was taken down later (e.g. deleted from YouTube, 7 Dec 2026). */
/**
 * waiting: YouTube's daily upload limit stopped this platform, and we send it again at retryAt (an ISO time; one
 * already past reads "sending now"). Never `ok` until it is really up (shared/youtubeHold.ts).
 */
export interface PostResult { platform: string; ok: boolean; url: string; error: string; at: string; inbox?: boolean; removed?: boolean; waiting?: boolean; retryAt?: string }
/** One post's numbers on each platform it went to. */
export type PostMetrics = Record<string, { views?: number; likes?: number; comments?: number; shares?: number; saves?: number; reach?: number; error?: string }>;
export type HostPostRow = typeof hostPosts.$inferSelect;

/**
 * A post kept for later with Save in the post window (Andrew, 23 Dec 2026; server/savedPosts.ts). Its own table, not a
 * host_posts status: everything that sends or counts posts reads host_posts, and some of it doesn't look at the status.
 * form: what was in the window (shared/savedPost.ts), JSON. sending_at: a post made from it is going out right now, so
 * a second device can't send it too; the row goes when that post is made. unsure: it was sent and we never heard back
 * clearly, so they're asked to check first. Create-only.
 */
export const savedPosts = pgTable("saved_posts", {
  id: serial("id").primaryKey(),
  email: text("email").notNull(),
  /** clip | recording | photo */
  kind: text("kind").notNull(),
  refId: integer("ref_id").notNull().default(0),
  /** For a photo: its storage key. */
  mediaKey: text("media_key").notNull().default(""),
  form: text("form").notNull().default("{}"),
  sendingAt: text("sending_at").notNull().default(""),
  unsure: boolean("unsure").notNull().default(false),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull().default(""),
}, (t) => [index("saved_posts_email_idx").on(t.email)]);
export type SavedPostRow = typeof savedPosts.$inferSelect;

/**
 * A clip's picture, one per shape (Andrew, 23 Dec 2026): what shows before it plays. Theirs ("host") and ours ("auto") are
 * separate rows, so "Go back to our pick" only takes theirs away. The clip's video is never touched. at: seconds from the
 * clip's start; look: what was drawn on the clip when it was saved (shared/clipPicture.ts), so an edited clip drops it.
 */
export const clipPictures = pgTable("clip_pictures", {
  id: serial("id").primaryKey(),
  clipId: integer("clip_id").notNull(),
  shape: text("shape").notNull(),
  by: text("by").notNull(),
  key: text("key").notNull(),
  at: text("at").notNull().default("[]"),
  startSec: integer("start_sec").notNull().default(0),
  look: text("look").notNull(),
  /** Ours only: where the title band ends, and where two people meet. */
  top: real("top").notNull().default(0),
  split: text("split").notNull().default("null"),
  updatedAt: text("updated_at").notNull(),
}, (t) => [uniqueIndex("clip_pictures_one_idx").on(t.clipId, t.shape, t.by)]);

/**
 * The copy of a post's YouTube upload kept to send it again if YouTube's daily limit stops it (22 Dec 2026). One per
 * post. state: armed (saved with the post) | waiting (stopped by the limit, goes out at retry_at) | retried (sent
 * again, outcome not read yet) | done | gave_up. The payload holds a 7-day link to the video: never sent to a browser.
 */
export const youtubeHolds = pgTable("youtube_holds", {
  id: serial("id").primaryKey(),
  hostPostId: integer("host_post_id").notNull(),
  payload: text("payload").notNull().default(""),
  state: text("state").notNull().default("armed"),
  retryAt: text("retry_at").notNull().default(""),
  attempts: integer("attempts").notNull().default(0),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull().default(""),
}, (t) => [uniqueIndex("youtube_holds_post_idx").on(t.hostPostId)]);
export type YoutubeHoldRow = typeof youtubeHolds.$inferSelect;

/**
 * A YouTube upload we send ourselves through our own Google app (shared/youtubeDirect.ts, server/youtubeUpload.ts), in 16 MiB chunks
 * from the 5-minute job. One per post. state: queued | uploading | done | fallback (sent through Upload-Post instead) | failed.
 * The payload holds a signed video link: never sent to a browser.
 */
export const youtubeUploads = pgTable("youtube_uploads", {
  id: serial("id").primaryKey(),
  hostPostId: integer("host_post_id").notNull(),
  email: text("email").notNull().default(""),
  payload: text("payload").notNull().default(""),
  state: text("state").notNull().default("queued"),
  sessionUrl: text("session_url").notNull().default(""),
  totalBytes: bigint("total_bytes", { mode: "number" }).notNull().default(0),
  sentBytes: bigint("sent_bytes", { mode: "number" }).notNull().default(0),
  videoId: text("video_id").notNull().default(""),
  attempts: integer("attempts").notNull().default(0),
  units: integer("units").notNull().default(0),
  error: text("error").notNull().default(""),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull().default(""),
}, (t) => [uniqueIndex("youtube_uploads_post_idx").on(t.hostPostId)]);
export type YoutubeUploadRow = typeof youtubeUploads.$inferSelect;

/**
 * "Post associated clips?" (Andrew, 22 Dec 2026): when a creator ticks it on an episode's publish box, each of that episode's clips gets a
 * row here and goes out one a run on their own posting queue (server/episodeClips.ts). state: waiting (its render isn't ready, or it
 * is next in line) | sending (one run has it) | posted | skipped | failed | review (a run died mid-post: check before sending again). Create-only.
 */
export const episodeClipPosts = pgTable("episode_clip_posts", {
  id: serial("id").primaryKey(),
  episodeId: integer("episode_id").notNull(),
  clipId: integer("clip_id").notNull(),
  email: text("email").notNull().default(""),
  /** The accounts it goes to, comma-separated (what they saw under the checkbox). */
  platforms: text("platforms").notNull().default(""),
  state: text("state").notNull().default("waiting"),
  /** Failed tries so far; three and it is marked failed. */
  attempts: integer("attempts").notNull().default(0),
  hostPostId: integer("host_post_id").notNull().default(0),
  error: text("error").notNull().default(""),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull().default(""),
}, (t) => [uniqueIndex("episode_clip_posts_once").on(t.episodeId, t.clipId)]);
export type EpisodeClipPostRow = typeof episodeClipPosts.$inferSelect;

/** A device (browser or installed app) that's asked for notifications: its Web Push subscription. */
export const pushSubscriptions = pgTable("push_subscriptions", {
  id: serial("id").primaryKey(),
  email: text("email").notNull(),
  endpoint: text("endpoint").notNull(),
  p256dh: text("p256dh").notNull(),
  auth: text("auth").notNull(),
  userAgent: text("user_agent").notNull().default(""),
  createdAt: text("created_at").notNull(),
}, (t) => [uniqueIndex("push_subscriptions_endpoint_idx").on(t.endpoint), index("push_subscriptions_email_idx").on(t.email)]);
export type PushSubscriptionRow = typeof pushSubscriptions.$inferSelect;

export const socialPosts = pgTable("social_posts", {
  id: serial("id").primaryKey(),
  eventId: integer("event_id").notNull(),
  signupId: integer("signup_id").notNull(),
  scheduledAt: text("scheduled_at").notNull(), // ISO, UTC
  platforms: text("platforms").notNull().default("facebook,instagram,linkedin"),
  caption: text("caption").notNull().default(""),
  /** A picture of our own instead of the slot card. Empty means the card. */
  imageUrl: text("image_url").notNull().default(""),
  status: text("status").notNull().default("proposed"),
  jobId: text("job_id").notNull().default(""),
  error: text("error").notNull().default(""),
  approvedBy: text("approved_by").notNull().default(""),
  approvedAt: text("approved_at").notNull().default(""),
  postedAt: text("posted_at").notNull().default(""),
  createdAt: text("created_at").notNull(),
}, (t) => [index("social_posts_event_idx").on(t.eventId), index("social_posts_signup_idx").on(t.signupId)]);
export type SocialPostRow = typeof socialPosts.$inferSelect;

// ---------------------------------------------------------------------------
// Discovery: the Mil/Vet creator search for brands, podcasters and events
// ---------------------------------------------------------------------------

/** Who has Discovery on their account, and what they came for. */
export const discoveryMembers = pgTable("discovery_members", {
  id: serial("id").primaryKey(),
  email: text("email").notNull().unique(),
  role: text("role").notNull().default("other"), // brand | podcaster | event | agency | other
  orgName: text("org_name").notNull().default(""),
  /** Where they came from: sponsor-page, home, studio-slide, on-air… */
  source: text("source").notNull().default(""),
  createdAt: text("created_at").notNull(),
});
export type DiscoveryMemberRow = typeof discoveryMembers.$inferSelect;

/** A paid answer kept so nobody pays for it twice: search pages, analytics, contacts, similar. */
export const discoveryCache = pgTable("discovery_cache", {
  key: text("key").primaryKey(),
  payload: text("payload").notNull(),
  createdAt: text("created_at").notNull(),
});

/** A saved list of creators, per member. */
export const discoveryLists = pgTable("discovery_lists", {
  id: serial("id").primaryKey(),
  email: text("email").notNull(),
  /** Shared with everyone in this organization (0: just the person who made it). */
  orgId: integer("org_id").notNull().default(0),
  name: text("name").notNull(),
  createdAt: text("created_at").notNull(),
}, (t) => [index("discovery_lists_email_idx").on(t.email)]);
export type DiscoveryListRow = typeof discoveryLists.$inferSelect;

export const discoveryListItems = pgTable("discovery_list_items", {
  id: serial("id").primaryKey(),
  listId: integer("list_id").notNull(),
  platform: text("platform").notNull(),
  handle: text("handle").notNull(),
  /** The card as it was when saved: name, picture, followers, engagement. */
  snapshot: text("snapshot").notNull().default("{}"),
  note: text("note").notNull().default(""),
  createdAt: text("created_at").notNull(),
}, (t) => [index("discovery_list_items_list_idx").on(t.listId)]);
export type DiscoveryListItemRow = typeof discoveryListItems.$inferSelect;

/** A contact revealed by a member: the allowance is counted from these. */
export const discoveryReveals = pgTable("discovery_reveals", {
  id: serial("id").primaryKey(),
  email: text("email").notNull(),
  platform: text("platform").notNull(),
  handle: text("handle").notNull(),
  createdAt: text("created_at").notNull(),
}, (t) => [index("discovery_reveals_email_idx").on(t.email)]);

/** A paid Enrich look-up, counted against a member's month. Cached answers aren't recorded. */
export const discoveryLookups = pgTable("discovery_lookups", {
  id: serial("id").primaryKey(),
  email: text("email").notNull(),
  kind: text("kind").notNull(), // handle | email
  subject: text("subject").notNull(), // platform:handle, or the address looked up
  createdAt: text("created_at").notNull(),
}, (t) => [index("discovery_lookups_email_idx").on(t.email)]);

/** A visit to Discovery, by where it came from. */
/** Every Discovery search (9 Oct 2026): who (email, "admin:<email>" or "visitor"), what, and how many came back. */
export const discoverySearches = pgTable("discovery_searches", {
  id: serial("id").primaryKey(),
  who: text("who").notNull().default(""),
  kind: text("kind").notNull().default(""),
  mode: text("mode").notNull().default(""),
  q: text("q").notNull().default(""),
  platform: text("platform").notNull().default(""),
  results: integer("results").notNull().default(0),
  createdAt: text("created_at").notNull(),
});

export const discoveryVisits = pgTable("discovery_visits", {
  id: serial("id").primaryKey(),
  source: text("source").notNull().default(""),
  createdAt: text("created_at").notNull(),
});

/** A request, through us, to reach a verified MilitaryVoices creator. */
export const discoveryIntros = pgTable("discovery_intros", {
  id: serial("id").primaryKey(),
  requester: text("requester").notNull(),
  signupId: integer("signup_id").notNull(),
  /** A member who opted in to brands (not on a lineup): their profile id; 0 for a lineup creator. */
  profileId: integer("profile_id").notNull().default(0),
  kind: text("kind").notNull().default("intro"), // email | phone | intro
  note: text("note").notNull().default(""),
  createdAt: text("created_at").notNull(),
});

// ---------------------------------------------------------------------------
// Podcast hosting: a podcaster's show, its episodes and its downloads, served
// as an RSS feed at /feed/<slug> with every play counted through /e/<id>.
// ---------------------------------------------------------------------------
export const hostedShows = pgTable("hosted_shows", {
  id: serial("id").primaryKey(),
  email: text("email").notNull(),
  /** The feed's address: /feed/<slug>. */
  slug: text("slug").notNull(),
  title: text("title").notNull().default(""),
  description: text("description").notNull().default(""),
  author: text("author").notNull().default(""),
  ownerName: text("owner_name").notNull().default(""),
  ownerEmail: text("owner_email").notNull().default(""),
  /** Square, 1400–3000px (Apple's rule), public. */
  artworkUrl: text("artwork_url").notNull().default(""),
  category: text("category").notNull().default("Government"),
  subcategory: text("subcategory").notNull().default(""),
  language: text("language").notNull().default("en-us"),
  explicit: boolean("explicit").notNull().default(false),
  /** episodic | serial */
  showType: text("show_type").notNull().default("episodic"),
  /** The voices are AI (a synthetic host or narrator). Listen Notes refuses those shows, so we never submit one there. */
  aiVoice: boolean("ai_voice").notNull().default(false),
  website: text("website").notNull().default(""),
  copyright: text("copyright").notNull().default(""),
  /** podcast:guid: the show's permanent ID, whatever its address. */
  guid: text("guid").notNull().default(""),
  /** The feed it came from, when it moved here from another host. */
  importedFrom: text("imported_from").notNull().default(""),
  /** The old feed now forwards (301) to ours: checked, and when. */
  redirectOk: boolean("redirect_ok").notNull().default(false),
  redirectCheckedAt: text("redirect_checked_at").notNull().default(""),
  /** The owner email as confirmed with a code (or the sign-in email): only a confirmed one goes in the feed. */
  ownerEmailVerified: text("owner_email_verified").notNull().default(""),
  ownerCode: text("owner_code").notNull().default(""),
  ownerCodeAt: text("owner_code_at").notNull().default(""),
  /** Where to follow it, once it's listed (shown on its public page). */
  appleUrl: text("apple_url").notNull().default(""),
  spotifyUrl: text("spotify_url").notNull().default(""),
  /** Where they've listed it: each app's state ("submitted", "live") and its link, as JSON by app. */
  directories: text("directories").notNull().default("{}"),
  /** Publishing an episode: "ask" (a tick box each time) or "always" (ticked for them). */
  youtubeMode: text("youtube_mode").notNull().default("ask"),
  youtubePrivacy: text("youtube_privacy").notNull().default("public"),
  /** The show's YouTube podcast (a playlist id, PL…) on their channel: each episode posted to YouTube is added to it. Blank: none. */
  youtubePlaylistId: text("youtube_playlist_id").notNull().default(""),
  /** Written once, added to the end of every episode's notes (feed and page): {title}, {number}, {season}, {guest} fill in per episode. */
  episodeFooter: text("episode_footer").notNull().default(""),
  /** On: when post-production is done (the episode becomes a final draft) it goes out by itself, to the feed (so every directory) and to YouTube. Off: they press Publish. */
  autoPublish: boolean("auto_publish").notNull().default(false),
  /** The show's own intro and outro (audio), added to episodes made after they were set. Keys are in our storage (show-assets/…). */
  introKey: text("intro_key").notNull().default(""),
  introName: text("intro_name").notNull().default(""),
  introSec: integer("intro_sec").notNull().default(0),
  outroKey: text("outro_key").notNull().default(""),
  outroName: text("outro_name").notNull().default(""),
  outroSec: integer("outro_sec").notNull().default(0),
  /** When the first one was set: episodes made from then on get them (older ones already have theirs). */
  bookendsSince: text("bookends_since").notNull().default(""),
  /** Leaving us: the new host's feed. The feed then says so (itunes:new-feed-url) and forwards there (301). */
  newFeedUrl: text("new_feed_url").notNull().default(""),
  /** Put away (Andrew, 24 Nov 2026: "We don't delete it"): off their dashboard, switcher and pickers; the feed and its
   *  public pages keep serving, and everything stays. "" = in use; else when it was archived. Unarchive in Podcast Settings. */
  archivedAt: text("archived_at").notNull().default(""),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull().default(""),
}, (t) => [uniqueIndex("hosted_shows_slug").on(t.slug), index("hosted_shows_email").on(t.email)]);
export type HostedShowRow = typeof hostedShows.$inferSelect;

export const hostedEpisodes = pgTable("hosted_episodes", {
  id: serial("id").primaryKey(),
  showId: integer("show_id").notNull(),
  title: text("title").notNull().default(""),
  /** Show notes: plain text with line breaks, or HTML for an episode that came with an imported show. */
  description: text("description").notNull().default(""),
  /** text | html */
  notesFormat: text("notes_format").notNull().default("text"),
  /** For a draft: "post" (in post-production: we are still working on it), "final" (ready for them to publish), or "" (their own upload: ready as soon as it has audio). */
  stage: text("stage").notNull().default(""),
  /** True when this one episode plays none of the show's sponsor spots. */
  spotsOff: boolean("spots_off").notNull().default(false),
  /** The ids of the sponsor spots baked into the finished file (so a download can be counted for them). */
  servedSpots: text("served_spots").notNull().default(""),
  /** "" (the show's rule), "on" or "off": this one episode gets the show's intro and outro, or doesn't. */
  /** The Library folder it's filed in (library_folders.id); 0 for none. */
  folderId: integer("folder_id").notNull().default(0),
  bookends: text("bookends").notNull().default(""),
  /** The episode with the intro and outro on (made by the worker); the original audio stays as it is. */
  servedKey: text("served_key").notNull().default(""),
  servedSize: bigint("served_size", { mode: "number" }).notNull().default(0),
  servedSec: integer("served_sec").notNull().default(0),
  /** What it was made from (intro, outro and audio): when any change, it is made again. */
  servedSig: text("served_sig").notNull().default(""),
  /** This episode's own intro in place of the show's (a teaser about this episode, 23 Nov 2026); "" = the show's. */
  introKey: text("intro_key").notNull().default(""),
  /** The title and notes written for them without a click (23 Nov 2026): "" not yet, queued, done, skip (they wrote their own), failed. */
  autoWrite: text("auto_write").notNull().default(""),
  bookendJob: text("bookend_job").notNull().default(""),
  bookendJobAt: text("bookend_job_at").notNull().default(""),
  /** Who was on it (fills {guest} in the show's footer). */
  guest: text("guest").notNull().default(""),
  /** True when this one episode leaves the show's footer off. */
  footerOff: boolean("footer_off").notNull().default(false),
  /** Our copy of the audio (R2), or… */
  audioKey: text("audio_key").notNull().default(""),
  /** …the file at the old host, for an episode that came with an imported show. */
  audioUrl: text("audio_url").notNull().default(""),
  mime: text("mime").notNull().default("audio/mpeg"),
  sizeBytes: bigint("size_bytes", { mode: "number" }).notNull().default(0),
  durationSec: integer("duration_sec").notNull().default(0),
  episodeNumber: integer("episode_number"),
  season: integer("season"),
  /** full | trailer | bonus */
  episodeType: text("episode_type").notNull().default("full"),
  explicit: boolean("explicit").notNull().default(false),
  artworkUrl: text("artwork_url").notNull().default(""),
  guid: text("guid").notNull().default(""),
  /** draft | published */
  status: text("status").notNull().default("draft"),
  publishedAt: text("published_at").notNull().default(""),
  /** The Library recording it was made from, if any. */
  recordingId: integer("recording_id"),
  /** Posted to their YouTube channel (as a video, through Upload-Post): when, and how it's going (JSON). */
  youtube: text("youtube").notNull().default(""),
  /** Post it to YouTube when it goes out (now, or at its scheduled time). */
  youtubeWanted: boolean("youtube_wanted").notNull().default(false),
  /** Turning a Library video into the episode's audio (the worker): "" | queued | running | failed. */
  audioJob: text("audio_job").notNull().default(""),
  audioJobAt: text("audio_job_at").notNull().default(""),
  audioError: text("audio_error").notNull().default(""),
  /** Making a video from audio-only episodes (cover art and a moving sound wave) so Pōstify and Social can use it (the worker): "" | queued | running | failed. */
  videoJob: text("video_job").notNull().default(""),
  videoJobAt: text("video_job_at").notNull().default(""),
  videoError: text("video_error").notNull().default(""),
  /** A still from the episode's video as its picture (the worker), when it has none: "" | running | done | failed. */
  stillJob: text("still_job").notNull().default(""),
  stillJobAt: text("still_job_at").notNull().default(""),
  createdAt: text("created_at").notNull(),
}, (t) => [index("hosted_episodes_show").on(t.showId)]);
export type HostedEpisodeRow = typeof hostedEpisodes.$inferSelect;

/** One row per listener per episode per day: a download the way sponsors count one (IAB-style). */
export const hostedDownloads = pgTable("hosted_downloads", {
  id: serial("id").primaryKey(),
  showId: integer("show_id").notNull(),
  episodeId: integer("episode_id").notNull(),
  /** UTC yyyy-mm-dd. */
  day: text("day").notNull(),
  /** sha256 of IP, user agent and the day: counts a listener once without keeping who they are. */
  listenerHash: text("listener_hash").notNull(),
  /** Apple Podcasts, Spotify, Overcast… from the user agent. */
  app: text("app").notNull().default(""),
  /** The sponsor spot ids that were in the file this listener got (comma separated), for each sponsor's delivered count. */
  spots: text("spots").notNull().default(""),
  createdAt: text("created_at").notNull(),
}, (t) => [uniqueIndex("hosted_downloads_once").on(t.episodeId, t.listenerHash, t.day), index("hosted_downloads_show_day").on(t.showId, t.day)]);
export type HostedDownloadRow = typeof hostedDownloads.$inferSelect;

/**
 * Which apps are reading a show's feed, and how far they have read: one row per show and app (Apple Podcasts, Spotify…).
 * "seenUntil" is the newest episode date in the feed that app last fetched, so an episode is "picked up" by an app
 * once seenUntil reaches its publish time.
 */
export const hostedFeedHits = pgTable("hosted_feed_hits", {
  id: serial("id").primaryKey(),
  showId: integer("show_id").notNull(),
  app: text("app").notNull(),
  firstAt: text("first_at").notNull(),
  lastAt: text("last_at").notNull(),
  seenUntil: text("seen_until").notNull().default(""),
  hits: integer("hits").notNull().default(1),
}, (t) => [uniqueIndex("hosted_feed_hits_show_app").on(t.showId, t.app)]);
export type HostedFeedHitRow = typeof hostedFeedHits.$inferSelect;

/** A sponsor's message that plays before ("pre") or after ("post") a show's episodes. The episode's own audio is never changed. */
export const hostedSpots = pgTable("hosted_spots", {
  id: serial("id").primaryKey(),
  showId: integer("show_id").notNull(),
  sponsor: text("sponsor").notNull().default(""),
  /** pre | mid | post */
  kind: text("kind").notNull().default("pre"),
  audioKey: text("audio_key").notNull(),
  audioName: text("audio_name").notNull().default(""),
  audioSec: integer("audio_sec").notNull().default(0),
  /** When we recorded it from words they wrote: the words and the voice (so it can be heard and changed). */
  script: text("script").notNull().default(""),
  voice: text("voice").notNull().default(""),
  /** yyyy-mm-dd, inclusive; "" for no limit. */
  startsOn: text("starts_on").notNull().default(""),
  endsOn: text("ends_on").notNull().default(""),
  /** One episode (its id) the spot is for; 0 for the whole show (then "scope" says which episodes). */
  episodeId: integer("episode_id").notNull().default(0),
  /** For a mid-roll ("mid"): where in the episode's own audio it plays, in seconds. */
  atSec: integer("at_sec").notNull().default(0),
  /** future (episodes made from now on) | all | full (every full episode, not trailers or bonuses) */
  scope: text("scope").notNull().default("future"),
  active: boolean("active").notNull().default(true),
  createdAt: text("created_at").notNull(),
}, (t) => [index("hosted_spots_show").on(t.showId)]);
export type HostedSpotRow = typeof hostedSpots.$inferSelect;

// ---------------------------------------------------------------------------
// Bio page: a podcaster's own page at militaryvoices.io/<handle> (shared/bio.ts
// has the shape of theme, sections and socials).
// ---------------------------------------------------------------------------
export const bioPages = pgTable("bio_pages", {
  id: serial("id").primaryKey(),
  email: text("email").notNull(),
  handle: text("handle").notNull(),
  displayName: text("display_name").notNull().default(""),
  bio: text("bio").notNull().default(""),
  avatarUrl: text("avatar_url").notNull().default(""),
  heroUrl: text("hero_url").notNull().default(""),
  /** BioTheme as JSON. */
  theme: text("theme").notNull().default(""),
  /** BioSection[] as JSON. */
  sections: text("sections").notNull().default("[]"),
  /** BioSocial[] as JSON: order and on/off, synced from their connected accounts. */
  socials: text("socials").notNull().default("[]"),
  /** The show when it isn't hosted here: its RSS feed. */
  rssUrl: text("rss_url").notNull().default(""),
  askEnabled: boolean("ask_enabled").notNull().default(true),
  /** The chat's opening line, from them ("" = the default). */
  welcome: text("welcome").notNull().default(""),
  /** The Brands view (media kit): BioBrands as JSON. */
  brands: text("brands").notNull().default(""),
  /** The Family view (private link): BioFamily as JSON. */
  family: text("family").notNull().default(""),
  /** Their profile photo with the background taken out (the Cutout top), and the photo it was made from. */
  cutoutUrl: text("cutout_url").notNull().default(""),
  cutoutFrom: text("cutout_from").notNull().default(""),
  /** The living photo: a few seconds of their photo moving (video), the photo it was made from, and the job making one (JSON). */
  livingUrl: text("living_url").notNull().default(""),
  livingFrom: text("living_from").notNull().default(""),
  livingJob: text("living_job").notNull().default(""),
  /** The talking intro: their photo saying hello in their voice (or an AI voice), and the job making it (JSON). */
  introUrl: text("intro_url").notNull().default(""),
  introJob: text("intro_job").notNull().default(""),
  /** Ask my show: the AI that answers listeners from every episode. */
  aiEnabled: boolean("ai_enabled").notNull().default(true),
  published: boolean("published").notNull().default(true),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull().default(""),
}, (t) => [uniqueIndex("bio_pages_handle").on(t.handle), uniqueIndex("bio_pages_email").on(t.email)]);
export type BioPageRow = typeof bioPages.$inferSelect;

/**
 * A watch address for someone with no SmartLink (Andrew, 25 Nov 2026: "We should automatically have a web page,
 * regardless of whether they have a podcast or not"). militaryvoices.io/<handle>/live plays their show; nothing at
 * /<handle> until they make a SmartLink, which then starts with this handle. Kept apart from bio_pages so no SmartLink
 * is made, published or counted. Handles share one namespace with bio_pages.
 */
export const watchPages = pgTable("watch_pages", {
  id: serial("id").primaryKey(),
  email: text("email").notNull(),
  handle: text("handle").notNull(),
  createdAt: text("created_at").notNull(),
}, (t) => [uniqueIndex("watch_pages_handle").on(t.handle), uniqueIndex("watch_pages_email").on(t.email)]);

/** Views, link taps, plays and shares on a bio page, a row each. */
export const bioEvents = pgTable("bio_events", {
  id: serial("id").primaryKey(),
  pageId: integer("page_id").notNull(),
  /** view | click | play | share | ask */
  kind: text("kind").notNull(),
  label: text("label").notNull().default(""),
  day: text("day").notNull(),
  createdAt: text("created_at").notNull(),
}, (t) => [index("bio_events_page_day").on(t.pageId, t.day)]);

/** A question a listener sent from the bio page. */
export const listenerQuestions = pgTable("listener_questions", {
  id: serial("id").primaryKey(),
  pageId: integer("page_id").notNull(),
  /** The podcaster's email (the page owner). */
  email: text("email").notNull(),
  name: text("name").notNull().default(""),
  fromEmail: text("from_email").notNull().default(""),
  question: text("question").notNull(),
  episode: text("episode").notNull().default(""),
  /** new | answered | archived */
  status: text("status").notNull().default("new"),
  /** The listener's key to the conversation: their browser keeps it, and the reply email carries it. */
  token: text("token").notNull().default(""),
  /** The podcaster's answer, shown back on their page (and emailed, when the listener left an address). */
  reply: text("reply").notNull().default(""),
  repliedAt: text("replied_at").notNull().default(""),
  createdAt: text("created_at").notNull(),
}, (t) => [index("listener_questions_email").on(t.email), index("listener_questions_token").on(t.token)]);
export type ListenerQuestionRow = typeof listenerQuestions.$inferSelect;

// ---------------------------------------------------------------------------
// Ask my show: every episode's transcript, in passages the AI searches to
// answer listeners on the podcaster's page, pointing to the episode and minute.
// ---------------------------------------------------------------------------
export const showTranscripts = pgTable("show_transcripts", {
  id: serial("id").primaryKey(),
  /** The podcaster. */
  email: text("email").notNull(),
  /** hosted:<episode id> or rss:<guid>. */
  episodeKey: text("episode_key").notNull(),
  title: text("title").notNull().default(""),
  publishedAt: text("published_at").notNull().default(""),
  /** Where a listener plays it (a hosted episode's /e/ link, or the feed's file). */
  audioUrl: text("audio_url").notNull().default(""),
  /** queued | running | done | failed */
  status: text("status").notNull().default("queued"),
  claimedAt: text("claimed_at").notNull().default(""),
  error: text("error").notNull().default(""),
  /** [startSec, endSec, speaker, text][] as JSON. */
  lines: text("lines").notNull().default(""),
  createdAt: text("created_at").notNull(),
}, (t) => [uniqueIndex("show_transcripts_key").on(t.email, t.episodeKey), index("show_transcripts_status").on(t.status)]);
export type ShowTranscriptRow = typeof showTranscripts.$inferSelect;

export const transcriptChunks = pgTable("transcript_chunks", {
  id: serial("id").primaryKey(),
  transcriptId: integer("transcript_id").notNull(),
  email: text("email").notNull(),
  startSec: integer("start_sec").notNull().default(0),
  text: text("text").notNull(),
}, (t) => [index("transcript_chunks_email").on(t.email), index("transcript_chunks_transcript").on(t.transcriptId)]);

/**
 * The keepsake magazine: one row per show page (signupId) plus the welcome
 * letter (signupId 0). SI drafts the words; a person edits them. A pull quote
 * is only ever the podcaster's own words, taken from their episode transcript.
 */
export const magazinePages = pgTable("magazine_pages", {
  id: serial("id").primaryKey(),
  eventId: integer("event_id").notNull(),
  signupId: integer("signup_id").notNull().default(0),
  blurb: text("blurb").notNull().default(""),
  quote: text("quote").notNull().default(""),
  /** The show's cover, from its feed when the profile has none. */
  art: text("art").notNull().default(""),
  edited: boolean("edited").notNull().default(false),
  /** Watch-and-listen links chosen for the page (JSON [{title, url}]); when set they replace the feed's episodes. */
  links: text("links").notNull().default(""),
  /** "About them" written for the magazine; empty uses the bio on their SmartLink. */
  about: text("about").notNull().default(""),
  /** Their segment from the day (an audio or video link), played in the digital magazine instead of their latest episode. */
  audio: text("audio").notNull().default(""),
  /** What they talked about live on the day, written from their segment's transcript. */
  onTheDay: text("on_the_day").notNull().default(""),
  /** Left out of the magazine by an admin: no page, not in the lineup or on the cover. */
  hidden: boolean("hidden").notNull().default(false),
  updatedAt: text("updated_at").notNull().default(""),
}, (t) => [uniqueIndex("magazine_pages_event_signup_idx").on(t.eventId, t.signupId)]);
export type MagazinePageRow = typeof magazinePages.$inferSelect;

/**
 * A full-page ad in the keepsake magazine. Either the advertiser's own artwork (US Letter,
 * full bleed) or a page we compose from their logo, a headline, a line or two and a QR.
 */
export const magazineAds = pgTable("magazine_ads", {
  id: serial("id").primaryKey(),
  eventId: integer("event_id").notNull(),
  /** A sponsor on the event (its logo, and the counted /go/sponsor link), or 0 for anyone else. */
  sponsorId: integer("sponsor_id").notNull().default(0),
  name: text("name").notNull().default(""),
  headline: text("headline").notNull().default(""),
  body: text("body").notNull().default(""),
  url: text("url").notNull().default(""),
  logoUrl: text("logo_url").notNull().default(""),
  /** Their finished page, when they send one: printed edge to edge instead of ours. */
  artworkUrl: text("artwork_url").notNull().default(""),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: text("created_at").notNull().default(""),
});
export type MagazineAdRow = typeof magazineAds.$inferSelect;

/**
 * One show's segment, cut from the day's broadcast recording by the worker: where in which
 * recording it sits (from the slot times), and the MP3 once made. The magazine plays it.
 */
export const segmentCuts = pgTable("segment_cuts", {
  id: serial("id").primaryKey(),
  eventId: integer("event_id").notNull(),
  signupId: integer("signup_id").notNull(),
  recordingId: integer("recording_id").notNull(),
  /** Seconds into the recording where the segment starts, and how long it runs. */
  startSec: integer("start_sec").notNull().default(0),
  durationSec: integer("duration_sec").notNull().default(0),
  /** queued → claimed → done | failed */
  status: text("status").notNull().default("queued"),
  audioKey: text("audio_key").notNull().default(""),
  error: text("error").notNull().default(""),
  claimedAt: text("claimed_at").notNull().default(""),
  updatedAt: text("updated_at").notNull().default(""),
}, (t) => [uniqueIndex("segment_cuts_event_signup_idx").on(t.eventId, t.signupId)]);

// ---------------------------------------------------------------------------
// After-show survey, and the mail and credits that go out on a timer
// ---------------------------------------------------------------------------

/**
 * One person's survey: a private link (the token) so it needs no sign-in, and
 * their answers once they finish. Admin → Survey reads who answered and who
 * hasn't, and the totals.
 */
export const surveyInvites = pgTable("survey_invites", {
  id: serial("id").primaryKey(),
  survey: text("survey").notNull().default("marathon-2026"),
  token: text("token").notNull(),
  email: text("email").notNull(),
  name: text("name").notNull().default(""),
  /** host | cohost | interviewee: what they did on the day. */
  role: text("role").notNull().default("host"),
  /** JSON: question key → answer (a string, or a list for pick-several). */
  answers: text("answers").notNull().default(""),
  openedAt: text("opened_at").notNull().default(""),
  completedAt: text("completed_at").notNull().default(""),
  createdAt: text("created_at").notNull(),
}, (t) => [uniqueIndex("survey_invites_token_idx").on(t.token), uniqueIndex("survey_invites_survey_email_idx").on(t.survey, t.email)]);
export type SurveyInviteRow = typeof surveyInvites.$inferSelect;

/**
 * Email that goes out at a set time (the 7:30 AM thank-you), sent by the
 * five-minute outbox cron. Cancel a row before then and it never goes.
 */
export const outboxMail = pgTable("outbox_mail", {
  id: serial("id").primaryKey(),
  to: text("to").notNull(),
  subject: text("subject").notNull(),
  html: text("html").notNull(),
  text: text("text").notNull(),
  /** "riccoh": blind-copied to Riccoh, as everything sent in his name is. */
  sender: text("sender").notNull().default("team"),
  kind: text("kind").notNull().default("outbox"),
  sendAt: text("send_at").notNull(),
  /** queued | sent | failed | cancelled */
  status: text("status").notNull().default("queued"),
  sentAt: text("sent_at").notNull().default(""),
  error: text("error").notNull().default(""),
  createdAt: text("created_at").notNull(),
}, (t) => [index("outbox_mail_status_idx").on(t.status, t.sendAt)]);
export type OutboxMailRow = typeof outboxMail.$inferSelect;

/**
 * A creator's booking page at /<handle>/book (shared/booking.ts, server/booking.ts; 29 Nov 2026). One per creator.
 * calBox is their calendar's read-only address, sealed (server/secretBox.ts): never logged, never sent to a browser.
 * busy keeps only when they're busy ([startMs, endMs] pairs, the next days-ahead window), never what the events are.
 */
export const bookingPages = pgTable("booking_pages", {
  id: serial("id").primaryKey(),
  email: text("email").notNull(),
  on: boolean("on").notNull().default(false),
  tz: text("tz").notNull().default("America/New_York"),
  /** WeekHours as JSON. */
  hours: text("hours").notNull().default(""),
  length: integer("length").notNull().default(30),
  gap: integer("gap").notNull().default(15),
  noticeHours: integer("notice_hours").notNull().default(4),
  daysAhead: integer("days_ahead").notNull().default(30),
  /** google | outlook | apple | ics, or "" with no calendar. */
  calKind: text("cal_kind").notNull().default(""),
  calBox: text("cal_box").notNull().default(""),
  calCheckedAt: text("cal_checked_at").notNull().default(""),
  calError: text("cal_error").notNull().default(""),
  busy: text("busy").notNull().default("[]"),
  /** The page's own title and picture (24 Dec). "" is the default: "Book a time with me", and their profile picture. */
  title: text("title").notNull().default(""),
  imageUrl: text("image_url").notNull().default(""),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull().default(""),
}, (t) => [uniqueIndex("booking_pages_email").on(t.email)]);
export type BookingPageRow = typeof bookingPages.$inferSelect;

/** A time a guest booked on someone's page. token is the guest's own link to see, move or cancel it. */
export const bookings = pgTable("bookings", {
  id: serial("id").primaryKey(),
  pageId: integer("page_id").notNull(),
  hostEmail: text("host_email").notNull(),
  token: text("token").notNull(),
  start: text("start").notNull(),
  end: text("end").notNull(),
  guestName: text("guest_name").notNull(),
  guestEmail: text("guest_email").notNull(),
  note: text("note").notNull().default(""),
  guestTz: text("guest_tz").notNull().default(""),
  /** booked | cancelled */
  status: text("status").notNull().default("booked"),
  /** guest | host, once cancelled. */
  cancelledBy: text("cancelled_by").notNull().default(""),
  /** Bumped on every move, so a calendar app updates the one event (the .ics SEQUENCE). */
  sequence: integer("sequence").notNull().default(0),
  /** The guest invite it was booked from (guest_invites.id; the host's "Include my booking page", 29 Nov), else 0. */
  inviteId: integer("invite_id").notNull().default(0),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull().default(""),
}, (t) => [uniqueIndex("bookings_token").on(t.token), index("bookings_page_start").on(t.pageId, t.start)]);
export type BookingRow = typeof bookings.$inferSelect;

/**
 * A creator's saved booking-page settings to reuse (Andrew via PM, 30 Nov: "Yes, build it"). Up to 10 each. Only the
 * hours and the four picks: never the calendar, the time zone or the link, which stay on the page itself. nameKey is
 * the name lower-cased, so the same name twice is refused.
 */
export const bookingTemplates = pgTable("booking_templates", {
  id: serial("id").primaryKey(),
  email: text("email").notNull(),
  name: text("name").notNull(),
  nameKey: text("name_key").notNull(),
  /** WeekHours as JSON, the shape booking_pages.hours keeps. */
  hours: text("hours").notNull(),
  length: integer("length").notNull(),
  gap: integer("gap").notNull(),
  noticeHours: integer("notice_hours").notNull(),
  daysAhead: integer("days_ahead").notNull(),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull().default(""),
}, (t) => [uniqueIndex("booking_templates_email_name").on(t.email, t.nameKey)]);
export type BookingTemplateRow = typeof bookingTemplates.$inferSelect;

/** A file checked by the clip worker before it can go in a run of show (shared/mediaCheck.ts). result is the worker's MediaCheckReport as JSON. */
export const mediaChecks = pgTable("media_checks", {
  id: serial("id").primaryKey(),
  /** Free text for logs and the caller's own lookup, e.g. "live-part:123". */
  tag: text("tag").notNull().default(""),
  /** A link the worker can fetch (signed, 6 h or more). */
  url: text("url").notNull(),
  /** queued | running | ok | refused | failed */
  status: text("status").notNull().default("queued"),
  attempts: integer("attempts").notNull().default(0),
  claimedAt: text("claimed_at").notNull().default(""),
  result: text("result").notNull().default(""),
  reason: text("reason").notNull().default(""),
  checkedAt: text("checked_at").notNull().default(""),
  createdAt: text("created_at").notNull(),
  /** The original's key in the recordings bucket, when the caller has one (so the play link can sign it). */
  key: text("key").notNull().default(""),
  /** Unguessable, for the permanent play link /api/media-checks/play/<token>. */
  token: text("token").notNull().default(""),
}, (t) => [index("media_checks_status").on(t.status, t.id), index("media_checks_token").on(t.token)]);
export type MediaCheckRow = typeof mediaChecks.$inferSelect;

/**
 * Separate tracks per person (Andrew, 22 Dec 2026: "Pro only"; server/recordingTracks.ts). One row per LiveKit egress
 * that belongs to a studio recording: role "main" is the recording's own composite (one per recording, the timeline the
 * others are lined up on), role "person" is one stretch of one person on stage (one mic track, or their camera and mic). Someone who goes
 * backstage and comes back, or leaves and rejoins, gets another "person" row (part 2, 3…); the worker pads and lines
 * the parts up into one file per person. The main row also carries the alignment job and the zip.
 */
export const recordingTracks = pgTable("recording_tracks", {
  id: serial("id").primaryKey(),
  recordingId: integer("recording_id").notNull(),
  studioId: integer("studio_id").notNull(),
  /** main | person */
  role: text("role").notNull(),
  egressId: text("egress_id").notNull(),
  /** LiveKit identity (person rows); "" for main. */
  identity: text("identity").notNull().default(""),
  /** Who this is, for the file name and the Library: the name they joined with. */
  name: text("name").notNull().default(""),
  /** One file per person: the owner is "owner", a guest is their name, an extra camera "cam:<name>" (shared/tracks.ts). */
  person: text("person").notNull().default(""),
  /**
   * Person rows: av (camera and mic, one MP4) | video (an extra camera: no sound, so no WAV) | audio (one mic track, OGG).
   * Main row: audio when this recording takes mics only, av when the host ticked "Also record each person's camera".
   */
  kind: text("kind").notNull().default("av"),
  /** The raw file LiveKit writes, in the recordings bucket. */
  path: text("path").notNull().default(""),
  /** recording | done | failed */
  status: text("status").notNull().default("recording"),
  /** LiveKit's own start and end of the file, nanoseconds since 1970, as text (they pass 2^53). */
  startedNs: text("started_ns").notNull().default(""),
  endedNs: text("ended_ns").notNull().default(""),
  durationSec: integer("duration_sec").notNull().default(0),
  sizeBytes: bigint("size_bytes", { mode: "number" }).notNull().default(0),
  /** Main row only: none | waiting | queued | running | done | failed. */
  alignStatus: text("align_status").notNull().default("none"),
  alignAttempts: integer("align_attempts").notNull().default(0),
  alignClaimedAt: text("align_claimed_at").notNull().default(""),
  /** Main row: the worker's report (JSON: each person's files, offsets and how they were measured), and the zip's key. */
  result: text("result").notNull().default(""),
  error: text("error").notNull().default(""),
  createdAt: text("created_at").notNull(),
  endedAt: text("ended_at").notNull().default(""),
}, (t) => [
  index("recording_tracks_recording").on(t.recordingId),
  index("recording_tracks_egress").on(t.egressId),
  index("recording_tracks_align").on(t.alignStatus, t.id),
]);
export type RecordingTrackRow = typeof recordingTracks.$inferSelect;

/**
 * Text messages, both ways: show-day texts we send (a cue, the green room
 * link) and replies that come back. One row per message; `providerId` is
 * Telnyx's, so a delivery report can find its row.
 */
export const smsMessages = pgTable("sms_messages", {
  id: serial("id").primaryKey(),
  eventId: integer("event_id"),
  /** out | in */
  direction: text("direction").notNull().default("out"),
  phone: text("phone").notNull(),
  name: text("name").notNull().default(""),
  email: text("email").notNull().default(""),
  body: text("body").notNull(),
  /** queued | sent | delivered | failed | received | blocked */
  status: text("status").notNull().default("queued"),
  providerId: text("provider_id").notNull().default(""),
  error: text("error").notNull().default(""),
  sentBy: text("sent_by").notNull().default(""),
  createdAt: text("created_at").notNull(),
}, (t) => [index("sms_messages_phone_idx").on(t.phone), index("sms_messages_provider_idx").on(t.providerId)]);
export type SmsMessageRow = typeof smsMessages.$inferSelect;

/**
 * Opt-ins from the public text-alerts page: who, the number, and the exact
 * words they agreed to, kept as the record carriers ask for.
 */
export const smsOptIns = pgTable("sms_opt_ins", {
  id: serial("id").primaryKey(),
  email: text("email").notNull(),
  name: text("name").notNull().default(""),
  phone: text("phone").notNull(),
  consentText: text("consent_text").notNull(),
  source: text("source").notNull().default("text-alerts page"),
  ip: text("ip").notNull().default(""),
  createdAt: text("created_at").notNull(),
}, (t) => [index("sms_opt_ins_email_idx").on(t.email)]);

/** Numbers that replied STOP. Nothing is ever texted to them again until they reply START. */
export const smsOptOuts = pgTable("sms_opt_outs", {
  phone: text("phone").primaryKey(),
  createdAt: text("created_at").notNull(),
});

/**
 * Credits promised for later (a host's 50 on November 1 and December 1, a
 * gifted Pro plan's monthly credits): the outbox cron gives each one on its
 * day, once (the ledger ref is the row).
 */
export const scheduledGrants = pgTable("scheduled_grants", {
  id: serial("id").primaryKey(),
  email: text("email").notNull(),
  credits: integer("credits").notNull(),
  note: text("note").notNull().default(""),
  grantAt: text("grant_at").notNull(),
  doneAt: text("done_at").notNull().default(""),
  createdAt: text("created_at").notNull(),
}, (t) => [index("scheduled_grants_due_idx").on(t.doneAt, t.grantAt)]);
export type ScheduledGrantRow = typeof scheduledGrants.$inferSelect;

/**
 * Project management in platform admin (6 Oct 2026): the owner and Claude plan
 * the platform's bigger builds together. A project has phases; each task has a
 * status, who's doing it, and a thread of notes.
 */
export const pmProjects = pgTable("pm_projects", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  goal: text("goal").notNull().default(""),
  archived: boolean("archived").notNull().default(false),
  createdAt: text("created_at").notNull(),
});
export const pmItems = pgTable("pm_items", {
  id: serial("id").primaryKey(),
  projectId: integer("project_id").notNull(),
  phase: text("phase").notNull().default(""),
  title: text("title").notNull(),
  detail: text("detail").notNull().default(""),
  /** todo | doing | decide | done */
  status: text("status").notNull().default("todo"),
  /** claude | owner | team */
  owner: text("owner").notNull().default("claude"),
  position: integer("position").notNull().default(0),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
  doneAt: text("done_at").notNull().default(""),
}, (t) => [index("pm_items_project_idx").on(t.projectId)]);
export const pmNotes = pgTable("pm_notes", {
  id: serial("id").primaryKey(),
  itemId: integer("item_id").notNull(),
  author: text("author").notNull().default(""),
  text: text("text").notNull(),
  createdAt: text("created_at").notNull(),
}, (t) => [index("pm_notes_item_idx").on(t.itemId)]);

/**
 * Organizations (6 Oct 2026): a brand, an agency or an event organizer as an
 * account of its own, with a team. Its events, saved Discovery lists and (later)
 * requests, deals and billing belong to it rather than to one person. The
 * multi-tenant base: everything a brand or organizer does is scoped to one.
 */
export const organizations = pgTable("organizations", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  /** brand | agency | organizer; Military Voices LIVE (26 Nov): client | vendor (made by LIVE only, never at sign-up) */
  kind: text("kind").notNull().default("brand"),
  website: text("website").notNull().default(""),
  logoUrl: text("logo_url").notNull().default(""),
  about: text("about").notNull().default(""),
  /** pending | approved | declined. Brands are approved before they can send requests. */
  status: text("status").notNull().default("pending"),
  createdBy: text("created_by").notNull().default(""),
  createdAt: text("created_at").notNull(),
  approvedAt: text("approved_at").notNull().default(""),
});
export type OrganizationRow = typeof organizations.$inferSelect;
export const orgMembers = pgTable("org_members", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").notNull(),
  email: text("email").notNull(),
  /** owner | member */
  role: text("role").notNull().default("member"),
  /** invited | active */
  status: text("status").notNull().default("invited"),
  invitedBy: text("invited_by").notNull().default(""),
  createdAt: text("created_at").notNull(),
  joinedAt: text("joined_at").notNull().default(""),
}, (t) => [uniqueIndex("org_members_org_email_idx").on(t.orgId, t.email), index("org_members_email_idx").on(t.email)]);
export type OrgMemberRow = typeof orgMembers.$inferSelect;
export const ORG_KINDS = { brand: "Brand", agency: "Agency", organizer: "Event organizer" } as const;

/**
 * Brand prospects (7 Oct 2026): companies already advertising to the military
 * community, found in the public ad libraries (Meta, LinkedIn) through
 * SearchApi, or added by hand. The sales list for brand accounts.
 */
export const brandProspects = pgTable("brand_prospects", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  /** meta | linkedin | manual */
  source: text("source").notNull().default("manual"),
  /** The search that found them ("veteran discount"). */
  query: text("query").notNull().default(""),
  website: text("website").notNull().default(""),
  /** The advertiser's page on the ad library. */
  link: text("link").notNull().default(""),
  adCount: integer("ad_count").notNull().default(0),
  /** One of their ads, so we know what they say to this audience. */
  sample: text("sample").notNull().default(""),
  /** new | contacted | signed_up | passed */
  status: text("status").notNull().default("new"),
  notes: text("notes").notNull().default(""),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (t) => [uniqueIndex("brand_prospects_name_idx").on(t.name)]);

/** Texts to send at a set time (7 Oct 2026): the outbox cron sends them when due, like timed mail. */
export const scheduledTexts = pgTable("scheduled_texts", {
  id: serial("id").primaryKey(),
  phone: text("phone").notNull(),
  name: text("name").notNull().default(""),
  email: text("email").notNull().default(""),
  eventId: integer("event_id"),
  body: text("body").notNull(),
  kind: text("kind").notNull().default("text"),
  sendAt: text("send_at").notNull(),
  /** queued | sending | sent | failed | blocked | cancelled */
  status: text("status").notNull().default("queued"),
  sentAt: text("sent_at").notNull().default(""),
  error: text("error").notNull().default(""),
  createdAt: text("created_at").notNull(),
}, (t) => [index("scheduled_texts_due_idx").on(t.status, t.sendAt)]);

/**
 * Requests (7 Oct 2026): a brand asks creators on MilitaryVoices for something
 * (a sponsored read, a post, a guest spot, an appearance). Each creator it goes
 * to gets their own row and their own thread, answers Interested (with a rate)
 * or Not for me, and once the brand connects, both sides see each other's
 * email. Intro only for now: no money moves through us yet.
 */
export const brandRequests = pgTable("brand_requests", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").notNull(),
  createdBy: text("created_by").notNull(),
  /** sponsor | post | guest | appearance | ambassador | other */
  kind: text("kind").notNull().default("sponsor"),
  title: text("title").notNull(),
  details: text("details").notNull().default(""),
  /** Whole dollars; 0 = not said. */
  budgetLow: integer("budget_low").notNull().default(0),
  budgetHigh: integer("budget_high").notNull().default(0),
  /** When it's for, in their words ("November", "Veterans Day week"). */
  timing: text("timing").notNull().default(""),
  /** open | closed */
  status: text("status").notNull().default("open"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (t) => [index("brand_requests_org_idx").on(t.orgId)]);
export type BrandRequestRow = typeof brandRequests.$inferSelect;
export const requestRecipients = pgTable("request_recipients", {
  id: serial("id").primaryKey(),
  requestId: integer("request_id").notNull(),
  email: text("email").notNull(),
  name: text("name").notNull().default(""),
  show: text("show").notNull().default(""),
  picture: text("picture").notNull().default(""),
  /** new | interested | declined | connected */
  status: text("status").notNull().default("new"),
  /** What they'd charge, in their words. */
  rate: text("rate").notNull().default(""),
  seenAt: text("seen_at").notNull().default(""),
  respondedAt: text("responded_at").notNull().default(""),
  connectedAt: text("connected_at").notNull().default(""),
  createdAt: text("created_at").notNull(),
}, (t) => [index("request_recipients_req_idx").on(t.requestId), index("request_recipients_email_idx").on(t.email)]);
export type RequestRecipientRow = typeof requestRecipients.$inferSelect;
export const requestMessages = pgTable("request_messages", {
  id: serial("id").primaryKey(),
  recipientId: integer("recipient_id").notNull(),
  /** brand | creator | team */
  side: text("side").notNull(),
  author: text("author").notNull().default(""),
  body: text("body").notNull(),
  createdAt: text("created_at").notNull(),
}, (t) => [index("request_messages_rcpt_idx").on(t.recipientId)]);
export const REQUEST_KINDS = { sponsor: "Sponsored read", post: "Social post or video", guest: "Guest spot", appearance: "Event appearance", ambassador: "Ambassador", other: "Something else" } as const;

/**
 * Travel (Andrew, 26 Nov 2026: "Yes, build it"). One row per flight search a creator runs: `key` is the search itself
 * (route, dates), so an identical search within 30 minutes reuses the stored `results` instead of paying Parallel again.
 * `cached` rows are look-ups that were answered from another row; every row counts toward the daily cap.
 */
export const travelSearches = pgTable("travel_searches", {
  id: serial("id").primaryKey(),
  ownerEmail: text("owner_email").notNull(),
  /** "flight" or "hotel" (hotels added 26 Nov); each has its own daily cap. */
  kind: text("kind").notNull().default("flight"),
  key: text("key").notNull(),
  query: text("query").notNull().default(""),
  /** Parallel's results, as JSON text (empty on a cached row). */
  results: text("results").notNull().default(""),
  cached: boolean("cached").notNull().default(false),
  error: text("error").notNull().default(""),
  createdAt: text("created_at").notNull(),
}, (t) => [index("travel_searches_owner_idx").on(t.ownerEmail, t.createdAt), index("travel_searches_key_idx").on(t.key, t.createdAt)]);

/**
 * "Have us call": an assistant rings an airline's military desk and asks for the military fare on one exact flight.
 * waiting (saved; calls are off or not placed yet) → calling → done | failed. Nothing personal is ever given on a call.
 */
export const travelCalls = pgTable("travel_calls", {
  id: serial("id").primaryKey(),
  ownerEmail: text("owner_email").notNull(),
  searchId: integer("search_id").notNull().default(0),
  /** "flight": an airline, `iata` is its code and `flight` the itinerary. "hotel": `iata` is the brand key (shared/militaryHotels.ts) and `flight` holds the stay. */
  kind: text("kind").notNull().default("flight"),
  iata: text("iata").notNull(),
  traveler: text("traveler").notNull().default("active"),
  /** The flight asked about, as JSON text: flight numbers, airports, local times, date(s), cabin. */
  flight: text("flight").notNull(),
  /** The price the search showed for this itinerary, in whole cents (0 = none listed). */
  webPriceCents: integer("web_price_cents").notNull().default(0),
  /**
   * Flights: every flight the traveler picked on this airline, in their order, as JSON text [{rank, flight, webPriceCents}]
   * (Andrew 29 Nov: "pick your top two flights or top three flights… we'll only call up to three"). `flight` and
   * `webPriceCents` stay the first of them. "" on calls made before then (one flight).
   */
  picks: text("picks").notNull().default(""),
  status: text("status").notNull().default("waiting"),
  /** The number actually rung (the airline's desk, or a test number while testing). */
  calledNumber: text("called_number").notNull().default(""),
  /** Hotels: who we ring, as JSON text {phone, who: "property" | "brand", name}; found when the request is made. */
  target: text("target").notNull().default(""),
  callId: text("call_id").notNull().default(""),
  /** The report: JSON text {available, militaryFare, currency, conditions, summary}. */
  report: text("report").notNull().default(""),
  transcript: text("transcript").notNull().default(""),
  durationSec: integer("duration_sec").notNull().default(0),
  error: text("error").notNull().default(""),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (t) => [index("travel_calls_owner_idx").on(t.ownerEmail, t.createdAt)]);
export type TravelCallRow = typeof travelCalls.$inferSelect;

/* ── Military Voices LIVE, phase 1 (Packet A, 26 Nov 2026) ──────────────────────────────────────────────────────
 * Production Command's own tables: everything carries a production_id, so nothing leans on the featured event.
 * Existing tables are linked, not copied (a stage runs in one studios row). The API contract is shared/live.ts.
 * Plan: section 3 (data) and 4 (roles). Behind the live:on setting. */

/** One engagement (a client event). status: scoping → planning → rehearsal → live → post → delivered → closed. */
export const productions = pgTable("productions", {
  id: serial("id").primaryKey(),
  /** The client organisation (organizations, kind client); 0 = none yet. */
  orgId: integer("org_id").notNull().default(0),
  name: text("name").notNull(),
  status: text("status").notNull().default("scoping"),
  startsOn: text("starts_on").notNull().default(""),
  endsOn: text("ends_on").notNull().default(""),
  timezone: text("timezone").notNull().default("America/New_York"),
  scope: text("scope").notNull().default(""),
  /** Optional public event page (events.id); 0 = none. */
  eventId: integer("event_id").notNull().default(0),
  createdBy: text("created_by").notNull().default(""),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (t) => [index("productions_org_idx").on(t.orgId)]);
export type ProductionRow = typeof productions.$inferSelect;

/** The permission source: one row per person per production. role: see shared/live.ts MEMBER_ROLES. */
export const productionMembers = pgTable("production_members", {
  id: serial("id").primaryKey(),
  productionId: integer("production_id").notNull(),
  email: text("email").notNull(),
  name: text("name").notNull().default(""),
  /** The client or vendor org they're with; 0 = MV staff. */
  orgId: integer("org_id").notNull().default(0),
  role: text("role").notNull(),
  /** invited | active | removed. Invites are stored only in phase 1 (no email). */
  status: text("status").notNull().default("invited"),
  invitedBy: text("invited_by").notNull().default(""),
  createdAt: text("created_at").notNull(),
  joinedAt: text("joined_at").notNull().default(""),
  /** Alex's row (role "alex"): her jobs, JSON string[] (ALEX_JOBS). "" for people. */
  jobs: text("jobs").notNull().default(""),
  /** v2: a sponsor_contact's own sponsor (live_sponsors id); 0 for every other role. */
  sponsorId: integer("sponsor_id").notNull().default(0),
}, (t) => [uniqueIndex("production_members_prod_email_idx").on(t.productionId, t.email), index("production_members_email_idx").on(t.email)]);
export type ProductionMemberRow = typeof productionMembers.$inferSelect;

/** Shared across productions. */
export const venues = pgTable("venues", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  address: text("address").notNull().default(""),
  timezone: text("timezone").notNull().default(""),
  power: text("power").notNull().default(""),
  /** Network contacts and notes. */
  network: text("network").notNull().default(""),
  createdBy: text("created_by").notNull().default(""),
  createdAt: text("created_at").notNull(),
});
export type VenueRow = typeof venues.$inferSelect;

/** A stage of a production at a venue; runs in one existing studios row (0 = not linked yet). */
export const stages = pgTable("stages", {
  id: serial("id").primaryKey(),
  productionId: integer("production_id").notNull(),
  venueId: integer("venue_id").notNull().default(0),
  name: text("name").notNull(),
  studioId: integer("studio_id").notNull().default(0),
  ingestProfile: text("ingest_profile").notNull().default(""),
  /** Phase 2 (27 Nov): the stage's run-of-show working version, raised by any change to its sessions or their people. */
  rosVersion: integer("ros_version").notNull().default(1),
  createdAt: text("created_at").notNull(),
}, (t) => [index("stages_production_idx").on(t.productionId), index("stages_studio_idx").on(t.studioId)]);
export type StageRow = typeof stages.$inferSelect;

/** One approvals table for every module. state: pending | approved | changes_requested | withdrawn. */
export const approvals = pgTable("approvals", {
  id: serial("id").primaryKey(),
  productionId: integer("production_id").notNull(),
  subjectType: text("subject_type").notNull(),
  subjectId: integer("subject_id").notNull().default(0),
  version: integer("version").notNull().default(1),
  summary: text("summary").notNull().default(""),
  requestedBy: text("requested_by").notNull(),
  approverRole: text("approver_role").notNull(),
  state: text("state").notNull().default("pending"),
  decidedBy: text("decided_by").notNull().default(""),
  decidedAt: text("decided_at").notNull().default(""),
  note: text("note").notNull().default(""),
  createdAt: text("created_at").notNull(),
}, (t) => [index("approvals_production_idx").on(t.productionId, t.state), index("approvals_subject_idx").on(t.subjectType, t.subjectId)]);
export type ApprovalRow = typeof approvals.$inferSelect;

/** A frozen copy of something at a version (a run of show, a script, an asset's metadata). data = JSON. */
export const versions = pgTable("versions", {
  id: serial("id").primaryKey(),
  productionId: integer("production_id").notNull(),
  subjectType: text("subject_type").notNull(),
  subjectId: integer("subject_id").notNull().default(0),
  version: integer("version").notNull(),
  data: text("data").notNull().default("{}"),
  createdBy: text("created_by").notNull().default(""),
  createdAt: text("created_at").notNull(),
}, (t) => [uniqueIndex("versions_subject_idx").on(t.subjectType, t.subjectId, t.version)]);
export type VersionRow = typeof versions.$inferSelect;

/** Every AI step, kept for the life of the production. state: proposed | approved | rejected | applied. The AI never approves. */
export const aiActions = pgTable("ai_actions", {
  id: serial("id").primaryKey(),
  productionId: integer("production_id").notNull(),
  agent: text("agent").notNull(),
  trigger: text("trigger").notNull().default(""),
  inputSummary: text("input_summary").notNull().default(""),
  output: text("output").notNull().default(""),
  /** JSON of the change it proposes. */
  proposedChange: text("proposed_change").notNull().default(""),
  state: text("state").notNull().default("proposed"),
  approvalId: integer("approval_id").notNull().default(0),
  approvedBy: text("approved_by").notNull().default(""),
  model: text("model").notNull().default(""),
  costUsd: text("cost_usd").notNull().default("0"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (t) => [index("ai_actions_production_idx").on(t.productionId, t.createdAt)]);
export type AiActionRow = typeof aiActions.$inferSelect;

/** Every human change in Production Command. before / after = JSON. */
export const auditLog = pgTable("audit_log", {
  id: serial("id").primaryKey(),
  productionId: integer("production_id").notNull().default(0),
  who: text("who").notNull(),
  what: text("what").notNull(),
  subjectType: text("subject_type").notNull().default(""),
  subjectId: integer("subject_id").notNull().default(0),
  before: text("before").notNull().default(""),
  after: text("after").notNull().default(""),
  at: text("at").notNull(),
  /** person | alex | script (26 Nov). */
  actor: text("actor").notNull().default("person"),
  /** For actor alex: the ai_actions row behind it; 0 otherwise. */
  aiActionId: integer("ai_action_id").notNull().default(0),
}, (t) => [index("audit_log_production_idx").on(t.productionId, t.id)]);
export type AuditLogRow = typeof auditLog.$inferSelect;

/** Military Voices LIVE (26 Nov): a client or vendor org's portal look (/live/<slug>). Its own table so organizations
 *  keeps its columns; one row per org, made the first time a colour is set. */
export const liveOrgBrands = pgTable("live_org_brands", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").notNull(),
  brandColor: text("brand_color").notNull().default(""), // "#rrggbb", or "" for the MV look
  updatedBy: text("updated_by").notNull().default(""),
  updatedAt: text("updated_at").notNull(),
}, (t) => [uniqueIndex("live_org_brands_org_idx").on(t.orgId)]);
export type LiveOrgBrandRow = typeof liveOrgBrands.$inferSelect;

/* ── Military Voices LIVE, phase 2: Programme (Packet A, 27 Nov 2026) ── API contract: shared/live.ts (phase 2 block).
 * Every table carries production_id. live_ prefix: "sponsors" is already the show-sponsor table. */

/** One row of a stage's day. starts_at / ends_at: ISO UTC. status: draft | confirmed | cancelled | removed. */
export const liveSessions = pgTable("live_sessions", {
  id: serial("id").primaryKey(),
  productionId: integer("production_id").notNull(),
  stageId: integer("stage_id").notNull(),
  startsAt: text("starts_at").notNull(),
  endsAt: text("ends_at").notNull(),
  title: text("title").notNull(),
  kind: text("kind").notNull().default("other"),
  status: text("status").notNull().default("draft"),
  sort: integer("sort").notNull().default(0),
  mvOnly: boolean("mv_only").notNull().default(false),
  notes: text("notes").notNull().default(""),
  version: integer("version").notNull().default(1),
  createdBy: text("created_by").notNull().default(""),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
  /** v2: "solo" | "fireside", "" for v1 sessions, transitions and breaks. seats 0 when format is "". */
  format: text("format").notNull().default(""),
  seats: integer("seats").notNull().default(0),
  /** v2: set by "Lay out the day" on the empty segments it makes; cleared the moment anyone fills it in. */
  laidOut: boolean("laid_out").notNull().default(false),
}, (t) => [index("live_sessions_stage_idx").on(t.productionId, t.stageId, t.startsAt)]);
export type LiveSessionRow = typeof liveSessions.$inferSelect;

/** A person on stage; belongs to the production's client org. links = JSON [{label,url}]. */
export const liveSpeakers = pgTable("live_speakers", {
  id: serial("id").primaryKey(),
  productionId: integer("production_id").notNull(),
  orgId: integer("org_id").notNull().default(0),
  name: text("name").notNull(),
  title: text("title").notNull().default(""),
  company: text("company").notNull().default(""),
  bio: text("bio").notNull().default(""),
  photoUrl: text("photo_url").notNull().default(""),
  cutoutUrl: text("cutout_url").notNull().default(""),
  links: text("links").notNull().default("[]"),
  pronunciationText: text("pronunciation_text").notNull().default(""),
  pronunciationAudioUrl: text("pronunciation_audio_url").notNull().default(""),
  email: text("email").notNull().default(""),
  phone: text("phone").notNull().default(""),
  version: integer("version").notNull().default(1),
  removed: boolean("removed").notNull().default(false),
  createdBy: text("created_by").notNull().default(""),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (t) => [index("live_speakers_production_idx").on(t.productionId)]);
export type LiveSpeakerRow = typeof liveSpeakers.$inferSelect;

/** Who's on a session, in order. role: speaker | moderator | host | performer. */
export const liveSessionPeople = pgTable("live_session_people", {
  id: serial("id").primaryKey(),
  productionId: integer("production_id").notNull(),
  sessionId: integer("session_id").notNull(),
  speakerId: integer("speaker_id").notNull(),
  role: text("role").notNull().default("speaker"),
  sort: integer("sort").notNull().default(0),
  /** v2, L1 "no script, no air": who marked that this person has read their script, and when ("" = not yet). */
  scriptReadBy: text("script_read_by").notNull().default(""),
  scriptReadAt: text("script_read_at").notNull().default(""),
}, (t) => [index("live_session_people_session_idx").on(t.sessionId), index("live_session_people_speaker_idx").on(t.speakerId)]);
export type LiveSessionPersonRow = typeof liveSessionPeople.$inferSelect;

/** Words read on air for a session. kind: intro | transition | sponsor_read | outro. state: draft | in_review | approved |
 *  changes_requested | removed. drafted_by "alex" or an email; ai_action_id when Alex drafted it. */
export const liveScripts = pgTable("live_scripts", {
  id: serial("id").primaryKey(),
  productionId: integer("production_id").notNull(),
  sessionId: integer("session_id").notNull(),
  kind: text("kind").notNull().default("intro"),
  sponsorId: integer("sponsor_id").notNull().default(0),
  text: text("text").notNull().default(""),
  audioUrl: text("audio_url").notNull().default(""),
  version: integer("version").notNull().default(1),
  state: text("state").notNull().default("draft"),
  draftedBy: text("drafted_by").notNull().default(""),
  aiActionId: integer("ai_action_id").notNull().default(0),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (t) => [index("live_scripts_session_idx").on(t.productionId, t.sessionId)]);
export type LiveScriptRow = typeof liveScripts.$inferSelect;

/** A production's sponsor and what we owe them. obligations = JSON [{what, count?, stageId?}]. */
export const liveSponsors = pgTable("live_sponsors", {
  id: serial("id").primaryKey(),
  productionId: integer("production_id").notNull(),
  name: text("name").notNull(),
  logoUrl: text("logo_url").notNull().default(""),
  obligations: text("obligations").notNull().default("[]"),
  removed: boolean("removed").notNull().default(false),
  createdBy: text("created_by").notNull().default(""),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (t) => [index("live_sponsors_production_idx").on(t.productionId)]);
export type LiveSponsorRow = typeof liveSponsors.$inferSelect;

/** A message Alex may send once approved. org_id 0 = MV's blank starter; production_id 0 = every production of the org.
 *  state: draft | pending | approved | changes_requested | retired. */
export const liveTemplates = pgTable("live_templates", {
  id: serial("id").primaryKey(),
  productionId: integer("production_id").notNull().default(0),
  orgId: integer("org_id").notNull().default(0),
  kind: text("kind").notNull(),
  channel: text("channel").notNull().default("email"),
  subject: text("subject").notNull().default(""),
  text: text("text").notNull().default(""),
  version: integer("version").notNull().default(1),
  state: text("state").notNull().default("draft"),
  approvedBy: text("approved_by").notNull().default(""),
  approvedAt: text("approved_at").notNull().default(""),
  createdBy: text("created_by").notNull().default(""),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (t) => [index("live_templates_org_idx").on(t.orgId, t.productionId)]);
export type LiveTemplateRow = typeof liveTemplates.$inferSelect;

/* ── Run of show v2 (Packet A, 29 Nov 2026). Contract: shared/live.ts, "Run of show v2" block. ── */

/** One part of a segment (or a transition's / break's one part). kind: PartKind. media_key: the R2 key of the file (or
 *  the playable copy); media_url is signed from it when sent, never stored as a link that expires. media_state: none |
 *  checking | ready | refused; check_id: Engineering's media check; file_check: our FileCheck JSON. source: mv |
 *  host_team | sponsor | alex. */
export const liveSessionParts = pgTable("live_session_parts", {
  id: serial("id").primaryKey(),
  productionId: integer("production_id").notNull(),
  sessionId: integer("session_id").notNull(),
  kind: text("kind").notNull(),
  sort: integer("sort").notNull().default(0),
  on: boolean("is_on").notNull().default(true), // "on" is a reserved word in SQL
  seconds: integer("seconds").notNull().default(0),
  mediaKey: text("media_key").notNull().default(""),
  mediaUrl: text("media_url").notNull().default(""),
  mediaKind: text("media_kind").notNull().default(""),
  mediaLabel: text("media_label").notNull().default(""),
  layout: text("layout").notNull().default("full"),
  mediaState: text("media_state").notNull().default("none"),
  checkId: integer("check_id").notNull().default(0),
  fileCheck: text("file_check").notNull().default(""),
  source: text("source").notNull().default("mv"),
  addedBy: text("added_by").notNull().default(""),
  scriptId: integer("script_id").notNull().default(0),
  sponsorId: integer("sponsor_id").notNull().default(0),
  version: integer("version").notNull().default(1),
  /** True once someone changed it by hand (on/off, length, file); "Lay out the day" then counts its session as filled in. */
  edited: boolean("edited").notNull().default(false),
  /** When the producer first took this part on air in the stage studio's console (ISO UTC); null until then. Set only
   *  by the console's Take (ros2.partTaken); retakes, approvals and re-freezes never change it. */
  actualStartsAt: text("actual_starts_at"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (t) => [index("live_session_parts_session_idx").on(t.productionId, t.sessionId)]);
export type LiveSessionPartRow = typeof liveSessionParts.$inferSelect;

/** A stage's day settings. day: YYYY-MM-DD in the production's time zone; starts_at / ends_at ISO UTC. */
export const liveStageDays = pgTable("live_stage_days", {
  id: serial("id").primaryKey(),
  productionId: integer("production_id").notNull(),
  stageId: integer("stage_id").notNull(),
  day: text("day").notNull(),
  startsAt: text("starts_at").notNull(),
  endsAt: text("ends_at").notNull(),
  segmentMinutes: integer("segment_minutes").notNull().default(30),
  transitionMinutes: integer("transition_minutes").notNull().default(0),
  updatedBy: text("updated_by").notNull().default(""),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (t) => [uniqueIndex("live_stage_days_stage_day_idx").on(t.stageId, t.day)]);
export type LiveStageDayRow = typeof liveStageDays.$inferSelect;

/** Something the host team added, waiting for MV. kind: speaker | sponsor | media; state: waiting_mv | approved |
 *  declined. payload: JSON (shared/live.ts Submission.payload). result_id: the speaker, sponsor or part it became. */
export const liveSubmissions = pgTable("live_submissions", {
  id: serial("id").primaryKey(),
  productionId: integer("production_id").notNull(),
  stageId: integer("stage_id").notNull().default(0),
  kind: text("kind").notNull(),
  state: text("state").notNull().default("waiting_mv"),
  fromEmail: text("from_email").notNull(),
  fromRole: text("from_role").notNull(),
  fromName: text("from_name").notNull().default(""),
  payload: text("payload").notNull().default("{}"),
  checkId: integer("check_id").notNull().default(0),
  fileCheck: text("file_check").notNull().default(""),
  approvalId: integer("approval_id").notNull().default(0),
  decidedBy: text("decided_by").notNull().default(""),
  decidedAt: text("decided_at").notNull().default(""),
  note: text("note").notNull().default(""),
  resultId: integer("result_id").notNull().default(0),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (t) => [index("live_submissions_production_idx").on(t.productionId, t.state)]);
export type LiveSubmissionRow = typeof liveSubmissions.$inferSelect;

/** Track R (26 Nov 2026): how often each area still fell back to the featured event, per UTC day (server/mvEvents.ts). */
export const eventFallbacks = pgTable("event_fallbacks", {
  id: serial("id").primaryKey(),
  area: text("area").notNull(),
  day: text("day").notNull(), // YYYY-MM-DD (UTC)
  count: integer("count").notNull().default(0),
  lastPath: text("last_path").notNull().default(""), // "GET /api/admin/run-of-show": the route that last leaned on it
  lastAt: text("last_at").notNull().default(""),
}, (t) => [uniqueIndex("event_fallbacks_area_day_idx").on(t.area, t.day)]);
export type EventFallbackRow = typeof eventFallbacks.$inferSelect;

/**
 * The podcast website's settings (21 Dec 2026, Andrew via PM: "Podcast Website"): one row per SmartLink page, only once a host
 * saves a change. No row = the Classic site as it was, published. `draft` and `published` are SiteConfig JSON
 * (shared/siteConfig.ts); `published` is "" until their first Publish. The private preview key is made from the server secret
 * and the page; `draftToken` is only a rotation value ("" = the first key) for replacing a key that got shared.
 * Server-only (RLS on); written by server/siteEditor.ts.
 */
export const siteConfigs = pgTable("site_configs", {
  id: serial("id").primaryKey(),
  pageId: integer("page_id").notNull(),
  ownerEmail: text("owner_email").notNull(),
  draft: text("draft").notNull().default(""),
  published: text("published").notNull().default(""),
  draftToken: text("draft_token").notNull().default(""),
  publishedAt: text("published_at").notNull().default(""),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (t) => [uniqueIndex("site_configs_page_idx").on(t.pageId)]);
export type SiteConfigRow = typeof siteConfigs.$inferSelect;

/**
 * Website Version History (22 Dec 2026, Andrew via PM: "Version History, matching and beating PodcastAI"): one row each time a
 * host's site is published, restored, or is about to be changed by a new look or "Write it for me", so every change can be
 * undone. `config` is the full SiteConfig JSON (shared/siteConfig.ts). The newest 30 per page are kept; older ones are pruned
 * by server/siteEditor.ts. Additive: nothing reads this table but the version routes. Server-only (RLS on).
 */
export const siteVersions = pgTable("site_versions", {
  id: serial("id").primaryKey(),
  pageId: integer("page_id").notNull(),
  createdAt: text("created_at").notNull(),
  /** "host" (a publish) | "template" (saved before a new look) | "ai" (saved before Write it for me) | "restore" | "admin". */
  madeBy: text("made_by").notNull().default("host"),
  /** One short line in plain words, made without AI (shared/siteVersions.ts). */
  summary: text("summary").notNull().default(""),
  config: text("config").notNull().default(""),
}, (t) => [index("site_versions_page_idx").on(t.pageId, t.id)]);
export type SiteVersionRow = typeof siteVersions.$inferSelect;
