// The demo account the help screenshots are taken with: one made-up show, no real host's data.
// Every /api call the app makes in the screenshot run is answered from here; nothing reaches a server.
export const DEMO_EMAIL = "demo@militaryvoices.io";
const now = new Date("2026-12-22T15:00:00Z");
export const iso = (d) => new Date(now.getTime() + d * 864e5).toISOString();

export const profile = {
  id: 9001, email: DEMO_EMAIL, podcastName: "The Demo Show", hostName: "Demo Host", interests: "grow",
  openToBrands: false, directoryHidden: true, directoryOrder: null, directoryImage: null, phone: "", numPeople: 1,
  hasVideoIntro: false, hasVideoOutro: false, hasSlides: false, hasImages: false, needsInterviewer: false,
  socialLinks: [], rssUrl: "", youtubeUrl: "", uploadPostUsername: null, socialAccounts: [], showFormat: "video",
  recordingUrl: "", introStyle: null, branch: "army", serviceStatus: "veteran", shareAudienceStats: false,
  mediaAnswered: true, detailsAnswered: true, recordingMode: null, postEdits: null, streamPlatform: null,
  streamPlatformOther: null, guests: "", interviewQuestions: "", promoNotes: "", notes: "", photoUrl: null,
  photoOriginalUrl: null, artworkPrintUrl: null, aiTools: ["none"], aiToolsAt: iso(-30), aiAsk: false,
  createdAt: iso(-60), updatedAt: iso(-1),
};

export const event = {
  id: 1, slug: "demo", isFeatured: true, visible: false, closed: true, name: "Demo event", tagline: "", description: "", imageUrl: "",
  startAtUtc: iso(-200), durationHours: 24, slotMinutes: 60, onAirMinutes: 25, bufferMinutes: 5, bufferPosition: "after",
  createdAt: iso(-300), occasion: "", about: "", review: "", orgId: 0, venueName: "", venueAddress: "", airport: "", kind: "",
  mode: "", timezone: "America/New_York", endAtUtc: "", signupMode: "", questions: "", joinUrl: "",
};

export const studio = {
  id: 501, name: "The Demo Show", inviteLink: "https://www.militaryvoices.io/my-studio/join/demo", recording: null, live: null,
  livePage: { on: false, url: "" }, youtube: false, youtubeKey: "", youtubeLegacy: false, youtubeOn: false, streams: [],
  ready: true, canRecord: true, v3: true, you: "Demo Host", studioName: "The Demo Show", showTitle: "The Demo Show", showTyped: false,
  showFrom: "profile", shows: [], showId: null,
};

export const routes = {
  "GET /api/host/session": { email: DEMO_EMAIL, expiresAt: iso(30), remember: true, signedInAt: iso(-1) },
  "GET /api/host/profile": profile,
  "GET /api/host/dashboard": { email: DEMO_EMAIL, event, signups: [], mySignups: [], contacts: [] },
  "GET /api/admin/me": [401, { message: "no" }],
  "GET /api/radio": { off: true, day: null }, // Radio is off (14 Dec): the nav reads `off`
  "GET /api/signups": [],
  "GET /api/events": [],
  "GET /api/host/events": [],
  "GET /api/host/assets": [],
  "GET /api/help/replies": [],
  "GET /api/help/config": {},
  "GET /api/turnstile": {},
  "GET /api/guide/me": null,
  "GET /api/host/podcast-stats": null,
  "GET /api/host/features": { production: { on: false, via: "", canAdd: true }, post: true, beta: { unlimited: false, used: 0, limit: 1, left: 1, maxMinutes: 90, tokens: 0, payments: true }, plan: { key: "pro", name: "Pro", comp: false, extras: true, interval: "month", credits: 90, overageCents: 0, capCents: 0, extraCents: 0, periodEnd: iso(20), status: "active", nextCreditsAt: iso(20) } },
  "GET /api/host/recordings": [],
  "GET /api/host/clips": [],
  "GET /api/music": [],
  "GET /api/host/clip-layout-default": null,
  "GET /api/host/notice": null,
  "GET /api/host/social": { configured: true, accounts: [] },
  "GET /api/host/my-events": [],
  "GET /api/host/crew": null,
  "GET /api/host/cohost": null,
  "GET /api/discover/me": null,
  "GET /api/host/site/editor": null,
  "GET /api/dx/mine": null,
  "GET /api/host/youtube": null,
  "GET /api/host/bio": null,
  "GET /api/host/brands-fit": null,
  "GET /api/host/opportunities": [],
  "GET /api/host/podcast-episodes": [],
  "GET /api/host/my-studio": studio,
  "GET /api/host/my-studio/setups": { setups: [], current: { scenes: 4 } },
  "GET /api/host/posts": [],
  "GET /api/host/social/queue": [],
  "GET /api/host/hosting": { shows: [], archived: [], categories: { Society: ["Documentary"], History: [], "Government": [] }, youtubeReady: false },
};
