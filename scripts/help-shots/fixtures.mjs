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

// ---- A hosted show, for the Podcast, Directory and Stats articles ------------------------------------------------
// The fields of hosted_shows / hosted_episodes (shared/schema.ts). Made up: "The Demo Show".
export const demoShowRow = {
  id: 77, email: DEMO_EMAIL, slug: "the-demo-show", title: "The Demo Show", description: "A weekly conversation with veterans about the moments that shaped their service and what came next.",
  author: "Demo Host", ownerName: "Demo Host", ownerEmail: DEMO_EMAIL, artworkUrl: "/__demo/cover1.png", category: "Government", subcategory: "", language: "en-us", explicit: false,
  showType: "episodic", aiVoice: false, website: "", copyright: "", guid: "demo-guid", importedFrom: "", redirectOk: false, redirectCheckedAt: "", ownerEmailVerified: iso(-30), ownerCode: "",
  ownerCodeAt: "", appleUrl: "", spotifyUrl: "", directories: "{}", youtubeMode: "ask", youtubePrivacy: "public", youtubePlaylistId: "", episodeFooter: "", autoPublish: false,
  introKey: "", introName: "", introSec: 0, outroKey: "", outroName: "", outroSec: 0, bookendsSince: "", newFeedUrl: "", archivedAt: "", createdAt: iso(-60), updatedAt: iso(-1),
};
const ep = (id, n, title, daysAgo, downloads) => ({
  id, showId: 77, title, description: `Episode ${n} of The Demo Show.`, notesFormat: "text", stage: "", spotsOff: false, servedSpots: "", folderId: 0, bookends: "", servedKey: "", servedSec: 0,
  servedSig: "", introKey: "", autoWrite: "", bookendJob: "", bookendJobAt: "", guest: "", footerOff: false, audioKey: `demo/${id}.mp3`, audioUrl: "/__demo/episode.mp4", mime: "audio/mpeg",
  durationSec: 1800 + n * 60, episodeNumber: n, season: null, episodeType: "full", explicit: false, artworkUrl: "", guid: `demo-ep-${id}`, status: "published", publishedAt: iso(-daysAgo),
  createdAt: iso(-daysAgo), updatedAt: iso(-daysAgo), downloads, live: true,
});
export const demoEpisodes = [ep(503, 12, "Episode 12: Coming home", 2, 184), ep(502, 11, "Episode 11: First day back", 9, 263), ep(501, 10, "Episode 10: The long road", 16, 341)];
const series = Array.from({ length: 30 }, (_, i) => ({ date: iso(i - 29).slice(0, 10), count: [4, 6, 5, 9, 12, 8, 7][i % 7] + Math.floor(i / 3) }));
export const hostedWithShow = (show = {}) => ({
  shows: [{ show: { ...demoShowRow, ...show }, feedUrl: "https://www.militaryvoices.io/feed/the-demo-show.xml", missing: [], ownerConfirmed: true, scheduled: [], episodes: demoEpisodes,
    stats: { total: 788, last30: series.reduce((a, b) => a + b.count, 0), series, apps: { "Apple Podcasts": 312, Spotify: 268, Overcast: 74, "Pocket Casts": 41, Other: 93 } }, reading: [] }],
  archived: [], categories: { Government: [], History: [], "Society & Culture": ["Personal Journals"] }, youtubeReady: false,
});

// ---- A SmartLink page, for the SmartLink article ------------------------------------------------------------------
// The shape of GET /api/host/bio (BioBuilder.tsx's Resp). The photo is the drawn host from the fake camera, no real face.
const THEME = { template: "bold", color: "#F0A71F", shade: "dark", font: "sans", linkShape: "pill", linkStyle: "fill", layout: "blend", podcastStyle: "spotlight", podcastFrame: "full",
  podcast: { on: true, heading: "", count: 5, apple: false, spotify: false, all: false, rss: false, cardSize: "s" }, linkColor: "", background: { mode: "solid", color: "", image: "" },
  imageY: 50, avatarSize: "m", branding: true, hideName: false, bgTint: 0, bgBrightness: 0, bgWash: 65, cutoutY: 0, cutoutSize: 100 };
const BRANDS = { on: true, pitch: "", audience: "", showRates: false, partners: [], photo: "", name: "", sponsorOn: true, video: "", sample: "", layout: "", order: [], hidden: [] };
const FAMILY = { on: true, key: "", note: "", story: "", milestones: [], photos: [], favorites: [], photo: "", name: "", video: "", audio: "", layout: "", order: [], hidden: [] };
const SECTIONS = [{ id: "s1", type: "links", visible: true, title: "", links: [{ id: "l1", label: "Listen to the latest episode", url: "https://www.militaryvoices.io/the-demo-show/show" }] }];
export const bioWith = (theme = {}) => {
  const t = { ...THEME, ...theme };
  const page = { id: 31, handle: "thedemoshow", displayName: "The Demo Show", bio: "Veterans tell the stories behind their service, and what came next.", avatarUrl: "/__demo/host.png", heroUrl: "/__demo/host.png",
    theme: t, sections: SECTIONS, socials: [], rssUrl: "", askEnabled: true, welcome: "", aiEnabled: false, published: true, brands: BRANDS, family: FAMILY, cutoutUrl: "", cutoutFrom: "" };
  const preview = { handle: page.handle, displayName: page.displayName, bio: page.bio, avatarUrl: page.avatarUrl, heroUrl: page.heroUrl, branch: "Army", theme: t, socials: [], sections: SECTIONS,
    podcast: null, welcome: "", brandsOn: false, siteUrl: "", cutoutUrl: "", livingUrl: "", introUrl: "", askEnabled: true, ai: { enabled: false, episodes: 0 } };
  return { pro: false, page, url: "https://www.militaryvoices.io/thedemoshow", preview, brandsPreview: null, familyPreview: null, stats: {}, questions: [], knowledge: { done: 0, total: 0 } };
};
