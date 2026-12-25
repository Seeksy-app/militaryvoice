// How each help article's screenshots are taken: the clicks through the real screens, what to mark, and what to crop.
// File names match the `shot` of each step in client/src/lib/helpGuides.ts. Extra /api answers for one article go in
// its `routes` (on top of fixtures.mjs).
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { AccessToken, RoomServiceClient } from "livekit-server-sdk";
import { DEMO_EMAIL, iso, event, studio, routes as base, hostedWithShow, demoEpisodes, bioWith } from "./fixtures.mjs";

const NAV = { x: 0, y: 0, width: 760, height: 480 };

/**
 * What the studio's own stage view needs, so it draws the people and the scene, not "Starting soon" (23 Dec): its
 * hidden connection, the look, and the scene on stage, kept on this machine's throwaway room as the server keeps it.
 */
export const ROOM = "help-shots-501";
const rooms = () => new RoomServiceClient("http://127.0.0.1:7880", "devkey", "secret");
const putOnStage = async (sceneId) => {
  const metadata = JSON.stringify({ v3: true, activeScene: sceneId, lookRev: 1 });
  await rooms().createRoom({ name: ROOM, metadata, emptyTimeout: 5 }).catch(() => {});
  await rooms().updateRoomMetadata(ROOM, metadata);
};
export const stageRoutes = (look, first = "s1") => ({
  "GET /api/host/room/look": look,
  "PUT /api/host/room/look": look,
  "GET /api/room/501/look": look,
  "POST /api/host/my-studio/scene": async (req) => { await putOnStage(JSON.parse(req.postData() || "{}").sceneId); return { ok: true }; },
  "POST /api/host/my-studio/preview-token": async () => {
    await putOnStage(first);
    const at = new AccessToken("devkey", "secret", { identity: `view-501-${Date.now()}`, name: "Stage view" });
    at.addGrant({ room: ROOM, roomJoin: true, canPublish: false, canPublishData: false, canSubscribe: true, hidden: true });
    return { url: "ws://127.0.0.1:7880", token: await at.toJwt(), studioId: 501, name: studio.name, lookKey: "demo" };
  },
});
/** A real studio always has a look (the server's starter one: two scenes). */
const starterLook = () => ({ look: {
  rev: 1, background: { kind: "color", value: "blue" }, logo: null, logos: [], backgrounds: [], banners: [], intro: null, outro: null,
  scenes: [
    { id: "s1", n: 1, name: "Just us", layout: "side", stage: [], type: "two", people: 2, look: { background: { kind: "color", value: "blue" } } },
    { id: "s2", n: 2, name: "Sharing a screen", layout: "screen", stage: [], type: "media", people: 1, look: { background: { kind: "color", value: "blue" } } },
  ],
  videos: [], sounds: [], music: [], soundVolume: 0.8, musicVolume: 0.25, musicLoop: true,
} });

// ---- Host your podcast -------------------------------------------------------------------------------------------
const hostYourPodcast = {
  slug: "host-your-podcast",
  routes: {
    "POST /api/host/hosting/setup/write": { titles: ["The Demo Show", "Demo Hour", "Stories from the Demo"], description: "The Demo Show is a weekly conversation with veterans about the moments that shaped their service and what came next. For veterans, military families and anyone thinking about serving. Hosted by the Demo Host." },
    "POST /api/host/hosting/setup/artwork": { options: ["/__demo/cover1.png", "/__demo/cover2.png", "/__demo/cover3.png"] },
    "POST /api/host/hosting/shows": { id: 77 },
  },
  async shots({ page, go, mark, shoot, settle }) {
    await go("/host/dashboard/podcast");
    await shoot("host-your-podcast-1.webp", { area: NAV, marks: await mark(page.getByTestId("nav-host-podcast")) });

    const start = page.getByRole("button", { name: /I'm starting a podcast/ });
    await shoot("host-your-podcast-2.webp", { area: { x: 300, y: 60, width: 960, height: 440 }, marks: await mark(start) });
    await start.click();
    await settle();

    const answers = ["Veterans tell the stories behind their service, and what came next.", "Veterans, military families, and anyone thinking about serving.", "I host it, with a guest each week."];
    for (const [i, a] of answers.entries()) {
      await page.getByTestId("setup-answer").fill(a);
      if (i === 0) await shoot("host-your-podcast-3.webp", { area: page.getByTestId("podcast-setup-wizard"), marks: await mark(page.getByTestId("setup-next")) });
      await page.getByTestId("setup-next").click();
    }
    await page.getByRole("button", { name: "Every week" }).click();
    await page.getByTestId("setup-next").click();
    await page.getByRole("button", { name: "Warm" }).click();
    await page.getByRole("button", { name: "Inspiring" }).click();
    await page.getByTestId("setup-next").click();

    await page.getByTestId("setup-title-option").first().waitFor();
    await page.getByTestId("setup-title-option").first().click();
    await settle();
    await shoot("host-your-podcast-4.webp", { area: page.getByTestId("podcast-setup-wizard"), marks: await mark(page.getByTestId("setup-title-option").first(), page.getByTestId("setup-next")) });
    await page.getByTestId("setup-next").click();

    await page.getByTestId("setup-desc").waitFor();
    await settle();
    await shoot("host-your-podcast-5.webp", { area: page.getByTestId("podcast-setup-wizard"), marks: await mark(page.getByTestId("setup-next")) });
    await page.getByTestId("setup-next").click();

    await page.getByTestId("setup-covers").waitFor();
    await page.getByTestId("setup-covers").getByRole("radio").first().click();
    await settle();
    await shoot("host-your-podcast-6.webp", { area: page.getByTestId("podcast-setup-wizard"), marks: await mark(page.getByTestId("setup-create")) });
    await page.getByTestId("setup-create").click();

    await page.getByTestId("podcast-setup-ready").waitFor();
    await settle();
    await shoot("host-your-podcast-7.webp", { area: page.getByTestId("podcast-setup-ready") });
  },
};

// ---- Invite a guest ----------------------------------------------------------------------------------------------
const answered = {
  id: 41, briefId: null, guestName: "Demo Guest", guestEmail: "guest@example.com", whenText: "", whenIso: iso(7), zoomLink: "", note: "",
  status: "answered", answers: { custom: [{ q: "What first drew you to serve?", a: "A recruiter came to my school." }] }, hasPhoto: false,
  invitedAt: iso(-3), answeredAt: iso(-1), usedRec: 0, link: "https://www.militaryvoices.io/guest/demo", answersSeenAt: "",
};
/** One guest on Guest calendar, as shared/guestCalendar.ts sends them. */
const guestRow = (v) => ({ key: `invite-${v.id}`, name: v.guestName, email: v.guestEmail, at: v.whenIso, tab: v.status === "answered" ? "answered" : "waiting", past: false, whenText: "", invite: v, bookingIds: [], note: "", briefId: null, sched: null });
const waiting = { ...answered, id: 42, guestName: "Second Guest", guestEmail: "second@example.com", status: "invited", answers: {}, answeredAt: "", whenIso: iso(12) };

// The list fills only for the last step, so the earlier shots don't carry its "answered your questions" banner.
let invitesSent = false;
const inviteAGuest = {
  slug: "invite-a-guest",
  routes: {
    "GET /api/host/guest-calendar": () => ({ tz: "America/New_York", calendar: null, rows: invitesSent ? [answered, waiting].map(guestRow) : [] }),
    "GET /api/host/guest-invite-templates": [],
    "GET /api/host/captures": [],
    "GET /api/host/guest-invite-drafts": [],
    "GET /api/host/guest-invites/bookings": [],
    "GET /api/host/booking": [404, { message: "No booking page yet." }],
    "GET /api/host/guest-brief-allowance": null,
    "GET /api/host/guest-invites/sender": { slug: "thedemoshow", address: "thedemoshow@militaryvoices.io", replyTo: DEMO_EMAIL, fromShow: true, who: "Demo Host", show: "The Demo Show", studioLink: "https://www.militaryvoices.io/studio/demo", booking: { on: false, url: "" } },
    "POST /api/host/guest-invite-drafts": { id: 5, updatedAt: iso(0) },
    "PUT /api/host/guest-invite-drafts/*": { id: 5, updatedAt: iso(0) },
  },
  async shots({ page, go, mark, shoot }) {
    invitesSent = false;
    await go("/host/dashboard/guests");
    await shoot("invite-a-guest-1.webp", { area: { ...NAV, height: 500 }, marks: await mark(page.getByTestId("nav-host-booking")) });

    const form = page.getByTestId("guest-invite-form");
    await page.locator("#gi-f-name").fill("Demo Guest").catch(async () => { await form.getByLabel("Guest's name").fill("Demo Guest"); });
    await form.getByLabel("Guest's email").fill("guest@example.com");
    const top = { x: 300, y: 124, width: 780, height: 316 };
    await shoot("invite-a-guest-2.webp", { area: top, marks: await mark(form.getByLabel("Guest's name"), form.getByLabel("Guest's email")) });

    await page.locator("#gi-f-where").selectOption("studio");
    await shoot("invite-a-guest-3.webp", { area: top, marks: await mark(page.locator("#gi-f-where")) });

    await page.locator("#gi-f-when").fill("2027-01-12T14:00");
    await shoot("invite-a-guest-4.webp", { area: top, marks: await mark(page.locator("#gi-f-when")) });

    await page.getByTestId("invite-add-questions").click();
    const qs = page.getByTestId("guest-invite-questions");
    await qs.locator("textarea, input").first().fill("What first drew you to serve?");
    await page.getByTestId("guest-invite-add-question").click();
    await qs.locator("textarea, input").nth(1).fill("What do you wish people knew about coming home?");
    await qs.scrollIntoViewIfNeeded();
    await shoot("invite-a-guest-5.webp", { marks: await mark(qs) });

    await page.getByTestId("guest-invite-submit").scrollIntoViewIfNeeded();
    const sb = await page.getByTestId("guest-invite-submit").boundingBox();
    await shoot("invite-a-guest-6.webp", { area: { x: 300, y: sb.y - 150, width: 780, height: 240 }, marks: await mark(page.getByTestId("guest-invite-submit")) });

    invitesSent = true;
    await go("/host/dashboard/guest-calendar");
    await page.getByTestId(`guest-row-invite-${answered.id}`).waitFor();
    await page.waitForTimeout(300);
    await shoot("invite-a-guest-7.webp", { area: { x: 270, y: 0, width: 1010, height: 360 }, marks: await mark(page.getByTestId(`guest-answers-invite-${answered.id}`)) });
  },
};

// ---- Make clips with captions ------------------------------------------------------------------------------------
const rec = (id, extra) => ({
  id, eventId: 0, studioId: 0, signupId: null, email: DEMO_EMAIL, title: "Episode 12: Coming home", egressId: `UPLOAD_${id}`, status: "Ready", url: "/__demo/episode.mp4",
  durationSec: 1860, sizeBytes: "412000000", error: "", startedAt: iso(-2), endedAt: iso(-2), clipStatus: "none", clipError: "", clipClaimedAt: "", clipProgress: "", clean: "",
  postifyBeta: false, clipOptions: "", importSource: "", importClaimedAt: "", episodeEdit: "", editDraft: "", musicMix: "", editSuggest: "", layoutSuggestion: "", transcriptJson: "",
  folderId: 0, libraryHidden: false, silentShare: null, ...extra,
});
const clip = (id, title, startSec) => ({
  id, recordingId: 603, eventId: 0, signupId: null, email: DEMO_EMAIL, title, caption: title, reason: "", startSec, endSec: startSec + 42, transcript: "", url: "/__demo/clip.mp4",
  verticalUrl: "/__demo/clip.mp4", squareUrl: "/__demo/clip.mp4", subtitlesUrl: "", markSec: -1, sourceAssetId: 0, cutAssetId: 0, subtitle: "", editTitle: "", editSubtitle: "", editStatus: "",
  source: "", editShapes: "", editError: "", editAt: "", captionStyle: "", editLayout: "", folderId: 0, createdAt: iso(-1), poster: "", posterUrls: {},
});
// Pōstify opens on any episode that's working, so the empty "Pick a recording" screen needs no recordings at all.
let postifyRecs = false;
const allRecs = [
  rec(601, { title: "Episode 12: Coming home" }),
  rec(602, { title: "Episode 11: First day back", clipStatus: "running", clipProgress: JSON.stringify({ stage: "moments", pct: 40, words: 5210, transcriptSource: "after", moments: [] }) }),
  rec(603, { title: "Episode 10: The long road", clipStatus: "done", clipProgress: JSON.stringify({ stage: "done", pct: 100, words: 4890, transcriptSource: "after", finished: 3 }), clean: JSON.stringify({ status: "done", durationSec: 1860, removedSec: 74, fillers: 41, falseStarts: 6 }), musicMix: JSON.stringify({ status: "skipped" }) }),
];
const clipsWithCaptions = {
  slug: "clips-with-captions",
  routes: {
    "GET /api/host/recordings": () => (postifyRecs ? allRecs : []),
    "GET /api/host/clips": [clip(901, "Why I almost didn't come home", 210), clip(902, "The letter that changed everything", 640), clip(903, "What I'd tell my younger self", 1320)],
    "GET /api/host/recordings/*/video": { file: "episode.mp4" },
    "GET /api/host/recordings/*/clean/video": { file: "episode.mp4" },
  },
  async shots({ page, go, mark, shoot, settle }) {
    await go("/host/dashboard/postify");
    await shoot("clips-with-captions-1.webp", { area: { ...NAV, y: 120, height: 460 }, marks: await mark(page.locator('[data-testid^="nav-host-postify"]').first()) });

    const add = page.locator("label, button, [role=button]").filter({ hasText: "Add a recording" }).last();
    await shoot("clips-with-captions-2.webp", { area: { x: 270, y: 0, width: 1010, height: 420 }, marks: await mark(add) });

    postifyRecs = true;
    await go("/host/dashboard/postify?rec=601");
    await page.getByTestId("post-start-hero").waitFor();
    await page.getByTestId("post-options").click();
    await page.getByTestId("post-options-panel").waitFor();
    await page.waitForTimeout(250);
    const viewer = page.getByTestId("post-viewer");
    const vb = await viewer.boundingBox();
    const pb = await page.getByTestId("post-options-panel").boundingBox();
    await shoot("clips-with-captions-3.webp", { area: { x: vb.x, y: vb.y, width: vb.width, height: Math.max(vb.height, pb.y + pb.height - vb.y + 12) }, marks: await mark(page.getByTestId("post-captions")) });
    await page.keyboard.press("Escape");
    await page.waitForTimeout(300);
    await page.evaluate(() => document.activeElement?.blur?.());
    await page.waitForTimeout(100);

    await shoot("clips-with-captions-4.webp", { area: viewer, marks: await mark(page.getByTestId("post-start-hero")) });

    await go("/host/dashboard/postify?rec=602");
    await page.waitForTimeout(600);
    await shoot("clips-with-captions-5.webp", { area: { x: 270, y: 0, width: 1010, height: 800 } });

    await go("/host/dashboard/clips");
    await page.getByTestId("clip-more-901").waitFor();
    await shoot("clips-with-captions-6.webp", { area: { x: 0, y: 40, width: 1090, height: 560 }, marks: await mark(page.locator('[data-testid^="nav-host-clips"]').first()) });

    await page.getByTestId("clip-more-901").click();
    const item = page.getByTestId("clip-edit-901");
    await item.waitFor();
    await page.waitForTimeout(250);
    const menuBox = await page.getByRole("menu").boundingBox();
    const more = await page.getByTestId("clip-more-901").boundingBox();
    const top = Math.max(0, menuBox.y - 30), right = Math.min(1280, more.x + more.width + 40);
    await shoot("clips-with-captions-7.webp", { area: { x: right - 760, y: top, width: 760, height: more.y + more.height + 40 - top }, marks: await mark(page.getByTestId("clip-more-901"), item) });
  },
};

// ---- Connect your YouTube channel --------------------------------------------------------------------------------
let ytConnected = false;
const connectYoutube = {
  slug: "connect-youtube",
  routes: {
    "GET /api/host/my-studio": () => (ytConnected ? { ...studio, youtube: true, youtubeOn: true } : studio),
    "GET /api/host/youtube-key": { saved: false, hint: "", legacy: null, canConnect: true },
  },
  async shots({ page, go, mark, shoot }) {
    await go("/host/dashboard/studio");
    await shoot("connect-youtube-1.webp", { area: { ...NAV, y: 40, height: 400 }, marks: await mark(page.getByTestId("nav-host-studio")) });

    const places = page.getByTestId("studio-places");
    const conn = places.getByRole("button", { name: /Connections/ }).last();
    await shoot("connect-youtube-2.webp", { area: { x: 520, y: 0, width: 760, height: 220 }, marks: await mark(conn) });
    await conn.click();
    await page.getByTestId("studio-where-live").waitFor();
    await page.waitForTimeout(400);
    const drawer = page.getByRole("dialog", { name: "Connections" });
    const top = async (l, extra = 70) => { const d = await drawer.boundingBox(), b = await l.boundingBox(); return { x: d.x, y: 0, width: d.width, height: b.y + b.height + extra }; };
    await shoot("connect-youtube-3.webp", { area: await top(page.getByText("Somewhere else")), marks: await mark(page.getByTestId("studio-add-youtube")) });
    await page.getByTestId("studio-add-youtube").click();
    await page.getByTestId("studio-youtube-connect").waitFor();
    await page.waitForTimeout(250);
    await shoot("connect-youtube-4.webp", { area: await top(page.getByTestId("studio-youtube-paste"), 40), marks: await mark(page.getByTestId("studio-youtube-connect")) });

    ytConnected = true;
    await go("/host/dashboard/studio");
    await shoot("connect-youtube-6.webp", { area: { x: 520, y: 0, width: 760, height: 220 }, marks: await mark(page.getByTestId("studio-place-youtube")) });
  },
};

// 10 AM Eastern tomorrow, from today's real date: the window hides a time that has passed.
const tomorrowAtTen = () => { const d = new Date(Date.now() + 864e5); d.setUTCHours(15, 0, 0, 0); return d.toISOString(); };
// The Post window reads the thumbnail out of the clip itself, then uploads that frame.
const postFrames = {
  "GET /api/host/clips/*/video": { url: "/api/__demo-clip" },
  "GET /api/__demo-clip": { file: "clip-frames.mp4" },
  "POST /api/host/assets/upload-url": () => ({ uploadUrl: "/api/__demo-put", storageKey: `demo/frame-${Date.now()}.jpg` }),
  "PUT /api/__demo-put": {},
};

// ---- Post a clip to social media ---------------------------------------------------------------------------------
const postAClip = {
  slug: "post-a-clip",
  routes: {
    "GET /api/host/recordings": allRecs.slice(2),
    "GET /api/host/clips": [clip(901, "Why I almost didn't come home", 210), clip(902, "The letter that changed everything", 640), clip(903, "What I'd tell my younger self", 1320)],
    "GET /api/host/social": { configured: true, accounts: [{ platform: "instagram", username: "thedemoshow", displayName: "The Demo Show" }, { platform: "tiktok", username: "thedemoshow", displayName: "The Demo Show" }, { platform: "youtube", username: "TheDemoShow", displayName: "The Demo Show" }, { platform: "facebook", username: "thedemoshow", displayName: "The Demo Show" }] },
    "GET /api/host/social/queue": () => ({ slots: [{ datetime_utc: tomorrowAtTen(), available: true, is_full: false }], next: tomorrowAtTen() }),
    "GET /api/host/recordings/*/post-info": { seconds: 42, linkedin: { ok: true, why: "" } },
    ...postFrames,
  },
  async shots({ page, go, mark, shoot }) {
    await go("/host/dashboard/clips");
    await page.getByTestId("clip-post-901").waitFor();
    await shoot("post-a-clip-1.webp", { area: { ...NAV, y: 120, height: 560 }, marks: await mark(page.locator('[data-testid^="nav-host-clips"]').first()) });
    const firstPost = page.locator('[data-testid^="clip-post-"]').first();
    const pb = await firstPost.boundingBox();
    await shoot("post-a-clip-2.webp", { area: { x: 270, y: Math.max(0, pb.y - 330), width: 760, height: 330 + pb.height + 50 }, marks: await mark(firstPost) });
    await firstPost.click();
    const dlg = page.getByRole("dialog");
    await page.getByTestId("post-destinations").waitFor();
    await page.waitForTimeout(600);
    const box = await dlg.boundingBox();
    const area = (y0, y1) => ({ x: box.x, y: Math.max(box.y, y0), width: box.width, height: Math.min(box.y + box.height, y1) - Math.max(box.y, y0) });
    const at = async (l) => { const b = await l.boundingBox(); return b; };
    let b = await at(page.getByTestId("post-destinations"));
    await shoot("post-a-clip-3.webp", { area: area(b.y - 70, b.y + b.height + 16), marks: await mark(page.getByTestId("post-destinations")) });
    const when = page.getByRole("radiogroup", { name: "When" });
    b = await at(when);
    await shoot("post-a-clip-4.webp", { area: area(b.y - 40, b.y + b.height + 16), marks: await mark(when) });
    const title = page.getByTestId("input-publish-title"), cap = page.getByTestId("input-publish-description");
    await cap.scrollIntoViewIfNeeded();
    await page.waitForTimeout(200);
    const t = await at(title), c = await at(cap);
    await shoot("post-a-clip-5.webp", { area: area(t.y - 40, c.y + c.height + 30), marks: await mark(title, cap) });
    const go2 = page.getByTestId("button-publish-confirm");
    await go2.scrollIntoViewIfNeeded();
    await page.waitForTimeout(200);
    b = await at(go2);
    const nb = await dlg.boundingBox();
    await shoot("post-a-clip-6.webp", { area: { x: nb.x, y: Math.max(0, b.y - 60), width: nb.width, height: Math.min(800, b.y + b.height + 30) - Math.max(0, b.y - 60) }, marks: await mark(go2) });
    await page.keyboard.press("Escape");
    await go("/host/dashboard/clips");
    await shoot("post-a-clip-7.webp", { area: { ...NAV, y: 120, height: 560 }, marks: await mark(page.getByTestId("nav-host-calendar")) });
  },
};

// ---- Record in your studio ---------------------------------------------------------------------------------------
let recording = false;
const recordInYourStudio = {
  slug: "record-in-your-studio",
  livekit: true,
  routes: {
    "GET /api/host/my-studio": () => (recording ? { ...studio, recording: { since: new Date(Date.now() - 754000).toISOString() } } : studio),
    "POST /api/host/my-studio/token": async () => {
      const identity = "owner-501-demo";
      const at = new AccessToken("devkey", "secret", { identity, name: "Demo Host", attributes: { role: "host", stage: "on", who: identity } });
      at.addGrant({ room: ROOM, roomJoin: true, canPublish: true, canSubscribe: true, canPublishData: true, roomAdmin: true });
      return { url: "ws://127.0.0.1:7880", token: await at.toJwt(), name: "Demo Host" };
    },
    ...stageRoutes(starterLook),
    "POST /api/host/my-studio/record": () => { recording = true; return { ...studio, recording: { since: new Date(Date.now() - 754000).toISOString() } }; },
    "GET /api/host/recordings": [rec(604, { title: "The Demo Show · Dec 22", durationSec: 2710, importSource: "", egressId: "EG_demo", startedAt: iso(0), endedAt: iso(0) }), ...allRecs.slice(2)],
  },
  async shots({ page, go, mark, shoot, settle }) {
    await go("/host/dashboard/studio");
    const open = page.getByTestId("saved-studio-open");
    await shoot("record-in-your-studio-1.webp", { area: { x: 280, y: 0, width: 1000, height: 360 }, marks: await mark(open) });

    await go("/my-studio");
    const enter = page.getByRole("button", { name: /Enter studio/ });
    await enter.waitFor();
    await page.waitForTimeout(1500); // the check starts a moment after the page
    await page.getByText("Checking your picture").waitFor({ state: "detached", timeout: 15000 }).catch(() => {});
    await page.waitForTimeout(800);
    await shoot("record-in-your-studio-2.webp", { area: { x: 70, y: 90, width: 1140, height: 470 }, marks: await mark(enter) });
    await enter.click();
    const recBtn = page.getByRole("button", { name: /^Record/ });
    await recBtn.waitFor({ timeout: 20000 });
    await page.waitForTimeout(3500);
    await page.getByRole("button", { name: "Got it" }).click().catch(() => {});
    await page.waitForTimeout(300);
    const top = { x: 520, y: 0, width: 760, height: 300 };
    await shoot("record-in-your-studio-3.webp", { area: top, marks: await mark(page.getByRole("button", { name: /Invite guests/ })) });
    await shoot("record-in-your-studio-4.webp", { area: top, marks: await mark(recBtn) });
    await recBtn.click();
    await page.getByRole("button", { name: /^Stop/ }).waitFor();
    await page.waitForTimeout(2500);
    await shoot("record-in-your-studio-5.webp", { area: { x: 150, y: 60, width: 760, height: 420 }, marks: await mark(page.getByRole("button", { name: /Mark a clip/ })) });
    await shoot("record-in-your-studio-6.webp", { area: top, marks: await mark(page.getByRole("button", { name: /^Stop/ })) });

    await go("/host/dashboard/recordings");
    await page.waitForTimeout(500);
    const row = page.getByText("The Demo Show · Dec 22").first();
    await shoot("record-in-your-studio-7.webp", { area: { x: 0, y: 40, width: 760, height: 520 }, marks: await mark(page.getByTestId("nav-host-recordings"), row) });
  },
};

// ---- Change or cancel your plan ----------------------------------------------------------------------------------
let onPlan = false;
const freeFeatures = () => { const f = base["GET /api/host/features"]; return onPlan ? f : { ...f, plan: null }; };
const changeYourPlan = {
  slug: "change-your-plan",
  routes: { "GET /api/host/features": freeFeatures },
  async shots({ page, go, mark, shoot }) {
    await go("/host/dashboard");
    await page.getByTestId("topbar-account").click();
    const item = page.getByTestId("account-billing");
    await item.waitFor();
    await page.waitForTimeout(250);
    await shoot("change-your-plan-1.webp", { area: { x: 520, y: 0, width: 760, height: 420 }, marks: await mark(page.getByTestId("topbar-account"), item) });
    await item.click();
    await page.getByTestId("plan-billing").waitFor();
    await page.waitForTimeout(400);
    const plans = page.locator('[data-testid^="billing-upgrade-"]');
    const marks = [];
    for (let i = 0; i < (await plans.count()); i++) marks.push(plans.nth(i));
    const sec = page.getByTestId("plan-billing").locator("section").first();
    await shoot("change-your-plan-2.webp", { area: sec, marks: await mark(...marks) });
    onPlan = true;
    await go("/host/dashboard/billing");
    await page.getByTestId("billing-manage").waitFor();
    await shoot("change-your-plan-3.webp", { area: page.getByTestId("plan-billing").locator("section").first(), marks: await mark(page.getByTestId("billing-manage")) });
  },
};

// ---- Find a guest ------------------------------------------------------------------------------------------------
// Made-up people with drawn pictures: never a real guest.
const face = (bg) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200"><rect width="200" height="200" fill="${bg}"/><circle cx="100" cy="80" r="38" fill="#fff" opacity=".85"/><path d="M30 200c6-52 36-78 70-78s64 26 70 78z" fill="#fff" opacity=".85"/></svg>`)}`;
const person = (pcid, name, subtitle, bg, appearances) => ({ kind: "person", pcid, name, subtitle, bio: `${name} is a ${subtitle.toLowerCase()} who talks about leadership after the military.`, image: face(bg), web: "", location: "United States", followers: null, appearances, socials: [] });
const people = [
  person("demo-1", "Jordan Demo", "Retired Army officer and author", "#053877", 48),
  person("demo-2", "Casey Sample", "Navy veteran and business coach", "#7c2d12", 31),
  person("demo-3", "Riley Example", "Marine Corps veteran and speaker", "#0f766e", 22),
  person("demo-4", "Morgan Test", "Air Force veteran and founder", "#6d28d9", 17),
];
const findAGuest = {
  slug: "find-a-guest",
  routes: {
    "GET /api/discover/podcasts/status": { people: true, shows: true },
    "GET /api/discover/me": { signedIn: true, member: { id: 1 }, credits: 20, discoveryPro: false, reveals: { used: 0, allowance: 5 } },
    "GET /api/discover/lists": [],
    "POST /api/discover/podcasts/search": { kind: "people", page: 0, pageSize: 10, total: people.length, results: people, preview: false, locked: [] },
    "GET /api/discover/podcasts/person": { ...people[0], shows: [{ id: "s1", title: "The Example Hour", image: face("#334155"), web: "", role: "Guest", episodes: 3 }, { id: "s2", title: "Service Stories", image: face("#b45309"), web: "", role: "Guest", episodes: 2 }], recent: [{ title: "Leading after the uniform", date: iso(-9), web: "", show: "The Example Hour", showId: "s1", image: face("#334155"), role: "Guest" }] },
  },
  async shots({ page, go, mark, shoot }) {
    await go("/host/dashboard/find-guests");
    await page.getByTestId("guest-q").waitFor();
    await shoot("find-a-guest-1.webp", { area: { ...NAV, y: 40, height: 460 }, marks: await mark(page.getByTestId("nav-host-guests").or(page.locator('[data-testid^="nav-host-findguests"]')).last()) });
    await page.getByTestId("guest-q").fill("Leadership");
    await shoot("find-a-guest-2.webp", { area: page.getByTestId("guest-q").locator("xpath=ancestor::form/.."), marks: await mark(page.getByTestId("guest-q"), page.getByTestId("guest-go")) });
    await page.getByTestId("guest-go").click();
    await page.getByTestId("pod-results").waitFor();
    await page.waitForTimeout(500);
    const first = page.getByTestId("pod-results").locator("li").first();
    const r = await page.getByTestId("pod-results").boundingBox();
    await shoot("find-a-guest-3.webp", { area: { x: r.x, y: Math.max(0, r.y - 70), width: r.width, height: Math.min(440, 800 - r.y + 70) }, marks: await mark(first) });
    await first.locator("button").first().click();
    await page.getByTestId("pod-invite").waitFor();
    await page.waitForTimeout(600);
    const acts = page.getByTestId("pod-guest-actions");
    await acts.scrollIntoViewIfNeeded();
    const drawer = await page.getByTestId("pod-drawer").boundingBox();
    const a = await acts.boundingBox();
    const area = { x: drawer.x, y: Math.max(0, a.y - 260), width: drawer.width, height: Math.min(800, a.y + a.height + 30) - Math.max(0, a.y - 260) };
    await shoot("find-a-guest-4.webp", { area, marks: await mark(page.getByTestId("pod-invite")) });
    await shoot("find-a-guest-5.webp", { area, marks: await mark(page.getByTestId("pod-save-guest")) });
  },
};

// ---- Batch 2 ------------------------------------------------------------------------------------------------------
// Get your show on Apple Podcasts and Spotify: the RSS & Distribution tab. "Open Apple Podcasts" is marked, never pressed (it
// opens Apple's site and marks the show submitted); the submitted state comes from the show's own directories field.
let dirs = "{}";
const listOnApple = {
  slug: "list-on-apple-and-spotify",
  routes: { "GET /api/host/hosting": () => hostedWithShow({ directories: dirs }) },
  async shots({ page, go, mark, shoot, shootPhone }) {
    dirs = "{}";
    await go("/host/dashboard/podcast");
    await shoot("list-on-apple-and-spotify-1.webp", { area: NAV, marks: await mark(page.getByTestId("nav-host-podcast")) });
    const tab = page.getByRole("tab", { name: /^RSS & Distribution/ });
    await shoot("list-on-apple-and-spotify-2.webp", { area: { x: 270, y: 0, width: 760, height: 230 }, marks: await mark(tab) });
    await tab.click();
    const apple = page.getByTestId("hosting-dir-apple");
    await apple.waitFor();
    await apple.scrollIntoViewIfNeeded();
    await page.waitForTimeout(300);
    const row = async (l, below = 0) => { const b = await l.boundingBox(); return { x: b.x, y: b.y - 60, width: b.width, height: b.height + 60 + below }; };
    // An app's steps open in the row under its card, across both columns: crop to the two together.
    const open = async (l, panel) => { const a = await l.boundingBox(), b = await panel.boundingBox(); const x = Math.min(a.x, b.x); return { x, y: a.y - 16, width: Math.max(a.x + a.width, b.x + b.width) - x, height: b.y + b.height - a.y + 32 }; };
    const panel = page.getByTestId("hosting-dir-panel-apple"), spotify = page.getByTestId("hosting-dir-spotify");
    // Two cards to a line on a computer: crop to the pair, so nothing beside them shows half.
    const pair = async (l, r) => { const a = await l.boundingBox(), b = await r.boundingBox(); return { x: a.x - 12, y: a.y - 60, width: b.x + b.width - a.x + 24, height: a.height + 72 }; };
    const top = async (l) => { await l.evaluate((el) => el.scrollIntoView({ block: "start" })); await page.waitForTimeout(300); };
    await shoot("list-on-apple-and-spotify-3.webp", { area: await pair(apple, spotify), marks: await mark(page.getByTestId("hosting-dir-list-apple")) });
    // On a phone the close crop would show List it without "Apple Podcasts": take it from the phone layout instead.
    await shootPhone("list-on-apple-and-spotify-3.webp", { around: apple, marks: [page.getByTestId("hosting-dir-list-apple")] });
    await page.getByTestId("hosting-dir-list-apple").click();
    await page.getByTestId("hosting-dir-site-apple").waitFor();
    await top(apple);
    await shoot("list-on-apple-and-spotify-4.webp", { area: await open(apple, panel), marks: await mark(page.getByTestId("hosting-dir-site-apple")) });

    // Back once Apple has it: Steps opens the box for the show's Apple link.
    dirs = JSON.stringify({ apple: { state: "submitted", url: "", at: iso(-2) } });
    await go("/host/dashboard/podcast?tab=directories");
    await page.getByTestId("hosting-dir-list-apple").click();
    await page.getByTestId("hosting-dir-link-apple").waitFor();
    await page.getByTestId("hosting-dir-link-apple").fill("https://podcasts.apple.com/us/podcast/the-demo-show/id1000000000");
    await top(apple);
    await shoot("list-on-apple-and-spotify-6.webp", { area: await open(apple, panel), marks: await mark(page.getByTestId("hosting-dir-link-apple"), page.getByTestId("hosting-dir-live-apple")), phoneFocus: [1] });
    // Fresh, so no other app's steps are open beside Spotify.
    dirs = "{}";
    await go("/host/dashboard/podcast?tab=directories");
    await spotify.waitFor();
    await spotify.scrollIntoViewIfNeeded();
    await page.waitForTimeout(300);
    await shoot("list-on-apple-and-spotify-7.webp", { area: await pair(apple, spotify), marks: await mark(page.getByTestId("hosting-dir-list-spotify")) });
    await shootPhone("list-on-apple-and-spotify-7.webp", { around: spotify, marks: [page.getByTestId("hosting-dir-list-spotify")] });
  },
};

// Upload a video to your Library. The computer's own file picker has no picture; after it, the video is in the Library.
let uploaded = false;
const uploadAVideo = {
  slug: "upload-a-video",
  routes: { "GET /api/host/recordings": () => (uploaded ? [rec(611, { title: "Interview with a guest.mp4", startedAt: iso(0), endedAt: iso(0) })] : []) },
  async shots({ page, go, mark, shoot }) {
    uploaded = false;
    await go("/host/dashboard/recordings");
    await shoot("upload-a-video-1.webp", { area: NAV, marks: await mark(page.getByTestId("nav-host-recordings")) });
    const up = page.getByRole("button", { name: /Upload a video/ });
    await shoot("upload-a-video-2.webp", { area: { x: 520, y: 0, width: 760, height: 220 }, marks: await mark(up) });
    uploaded = true;
    await go("/host/dashboard/recordings");
    const row = page.getByText("Interview with a guest.mp4").first();
    await row.waitFor();
    await shoot("upload-a-video-4.webp", { area: { x: 270, y: 0, width: 760, height: 470 }, marks: await mark(row) });
    // The video's own card, the one step 4 found: its Clips button.
    await shoot("upload-a-video-5.webp", { area: { x: 270, y: 0, width: 760, height: 470 }, marks: await mark(page.getByTestId("button-postify-card-611")) });
  },
};

// Put your photo across the top of your SmartLink: Design, Hero, the sliders. The changes are answered by the mocks.
let heroOn = false;
const editSmartlink = {
  slug: "smartlink-hero",
  routes: {
    "GET /api/host/bio": () => bioWith(heroOn ? { layout: "hero" } : {}), "GET /api/host/bio/intro": { status: "none" }, "GET /api/host/bio/living": { status: "none" },
    // Picking Hero saves at once: answer it with the page in Hero, so the preview redraws instead of spinning.
    "PATCH /api/host/bio": () => { heroOn = true; return bioWith({ layout: "hero" }); },
  },
  async shots({ page, go, mark, shoot }) {
    heroOn = false;
    await go("/host/dashboard/page");
    await shoot("smartlink-hero-1.webp", { area: NAV, marks: await mark(page.getByTestId("nav-host-page")) });
    const design = page.getByTestId("bio-tab-design");
    await shoot("smartlink-hero-2.webp", { area: { x: 270, y: 0, width: 920, height: 220 }, marks: await mark(design) });
    await design.click();
    const hero = page.getByTestId("bio-layout-hero");
    await hero.waitFor();
    await hero.scrollIntoViewIfNeeded();
    await page.waitForTimeout(400);
    const tiles = async () => { const h = await hero.boundingBox(); return { x: 270, y: h.y - 140, width: 520, height: h.height + 200 }; };
    await shoot("smartlink-hero-3.webp", { area: await tiles(), marks: await mark(hero) });
    await hero.click();
    const adj = page.getByTestId("bio-cutout-adjust");
    await page.getByTestId("bio-hero-zoom").waitFor();
    await adj.scrollIntoViewIfNeeded();
    await page.waitForTimeout(600);
    await shoot("smartlink-hero-4.webp", { area: adj, marks: await mark(adj) });
    await page.evaluate(() => scrollTo(0, 0));
    await page.waitForTimeout(800);
    await shoot("smartlink-hero-5.webp", { area: { x: 790, y: 0, width: 490, height: 800 }, marks: [] });
  },
};

// Connect Zoom: Integrations from the account menu, the Zoom card, and once connected, Import past.
let zoomOn = false;
const zoomRecs = [
  { meetingId: "81000000001", uuid: "demo-1", topic: "The Demo Show: guest interview", startTime: iso(-3), durationMin: 48, sizeBytes: 380000000, importable: true, imported: false },
  { meetingId: "81000000002", uuid: "demo-2", topic: "The Demo Show: planning call", startTime: iso(-10), durationMin: 31, sizeBytes: 210000000, importable: true, imported: false },
];
const connectZoom = {
  slug: "connect-zoom",
  routes: {
    "GET /api/host/zoom": () => ({ configured: true, connected: zoomOn, zoomEmail: zoomOn ? DEMO_EMAIL : "", autoImport: true }),
    "GET /api/host/zoom/recordings": zoomRecs,
  },
  async shots({ page, go, mark, shoot, shootPhone }) {
    zoomOn = false;
    await go("/host/dashboard");
    const acct = page.getByTestId("topbar-account");
    await acct.click();
    const item = page.getByTestId("account-integrations");
    await item.waitFor();
    await page.waitForTimeout(300);
    const m = await item.boundingBox();
    // From the content's left edge, so the greeting and chips aren't cut mid-word.
    await shoot("connect-zoom-1.webp", { area: { x: 270, y: 0, width: 1010, height: m.y + m.height + 60 }, marks: await mark(item) });
    await item.click();
    const card = page.getByTestId("zoom-connect");
    await card.waitFor();
    await card.evaluate((e) => e.scrollIntoView({ block: "center" }));
    await page.waitForTimeout(500);
    // The dashboard scrolls itself back to the top once its data is in, so scroll to the card again right before measuring.
    const around = async () => {
      for (let i = 0; i < 5; i++) {
        await card.evaluate((e) => e.scrollIntoView({ block: "center" }));
        await page.waitForTimeout(400);
        const b = await card.boundingBox();
        if (b && b.y > 60 && b.y + b.height < 740) return { x: b.x, y: b.y - 50, width: b.width, height: b.height + 100 };
      }
      const b = await card.boundingBox(); const sy = await page.evaluate(() => [scrollY, document.scrollingElement.scrollHeight]);
      throw new Error(`Zoom card won't come into view: ${JSON.stringify(b)} scroll ${sy}`);
    };
    await shoot("connect-zoom-2.webp", { area: await around(), marks: await mark(page.getByTestId("zoom-connect-button")) });
    // The phone copy shows the whole Zoom card, its name beside the button, as a phone lays it out.
    await shootPhone("connect-zoom-2.webp", { around: card, marks: [page.getByTestId("zoom-connect-button")] });

    zoomOn = true;
    await go("/host/dashboard/integrations");
    await card.waitFor();
    await card.evaluate((e) => e.scrollIntoView({ block: "center" }));
    await page.waitForTimeout(500);
    await shoot("connect-zoom-4.webp", { area: await around(), marks: await mark(page.getByText("Connected as").first()) });
    await shoot("connect-zoom-5.webp", { area: await around(), marks: await mark(page.getByTestId("zoom-import-past")) });
    await page.getByTestId("zoom-import-past").click();
    const dlg = page.getByRole("dialog");
    await page.getByTestId("zoom-pick").first().waitFor();
    await page.getByTestId("zoom-pick").first().click();
    await page.waitForTimeout(300);
    await shoot("connect-zoom-6.webp", { area: dlg, marks: await mark(page.getByTestId("zoom-pick").first(), dlg.getByRole("button", { name: /^Import/ }).last()) });
  },
};

// Bring in your Spotify numbers: Podcast, Analytics, the Spotify upload. Spotify's own export has no picture of ours.
const podcastStats = {
  slug: "spotify-stats",
  routes: {
    "GET /api/host/hosting": hostedWithShow(),
    // The demo show's own downloads, so Analytics has its tabs (Overview, Apple Podcasts, Spotify…).
    "GET /api/host/podcast-stats": () => {
      const series = Array.from({ length: 30 }, (_, i) => ({ date: iso(i - 29).slice(0, 10), count: 18 + ((i * 7) % 11) }));
      const episodes = [["Episode 12", 1], ["Episode 11", 8], ["Episode 10", 15]].map(([title, d], i) => ({ title, published: iso(-d), count: [212, 301, 275][i] }));
      return { sources: [{ source: "militaryvoices", showName: "The Demo Show", status: "ok", error: "", fetchedAt: iso(0), data: { total: 788, unit: "downloads", episodes, series, audience: { apps: { "Apple Podcasts": 312, Spotify: 268, Overcast: 74, "Pocket Casts": 41, Other: 93 } } } }], benchmark: [] };
    },
  },
  async shots({ page, go, mark, shoot }) {
    await go("/host/dashboard/podcast");
    const tab = page.getByRole("tab", { name: /^Analytics/ });
    await shoot("spotify-stats-3.webp", { area: { x: 270, y: 0, width: 760, height: 230 }, marks: await mark(tab) });
    await tab.click();
    const sp = page.getByTestId("podcast-tab-app:spotify");
    await sp.waitFor();
    const sb = await sp.boundingBox();
    await shoot("spotify-stats-4.webp", { area: { x: 270, y: Math.max(0, sb.y - 52), width: 760, height: 124 }, marks: await mark(sp) });
    await sp.click();
    const up = page.getByTestId("button-spotify-upload");
    await up.waitFor();
    await up.scrollIntoViewIfNeeded();
    await page.waitForTimeout(400);
    const b = await up.boundingBox();
    await shoot("spotify-stats-5.webp", { area: { x: 270, y: Math.max(0, b.y - 200), width: 1010, height: 320 }, marks: await mark(up) });
  },
};

// ---- Edit your episode in Pōstify ----------------------------------------------------------------------------------
const editYourEpisode = {
  slug: "edit-your-episode",
  routes: {
    // No episode still working, so Pōstify opens on the episode grid.
    "GET /api/host/recordings": [allRecs[2]],
    "GET /api/host/clips": [],
    "GET /api/host/recordings/*/video": { file: "episode-long.mp4" },
    "GET /api/host/recordings/*/clean/video": { file: "episode-long.mp4" },
  },
  async shots({ page, go, mark, shoot, shootPhone }) {
    await go("/host/dashboard/postify");
    await shoot("edit-your-episode-1.webp", { area: { ...NAV, y: 120, height: 460 }, marks: await mark(page.locator('[data-testid^="nav-host-postify"]').first()) });

    const pencil = page.getByTestId("post-episode-edit-603");
    await pencil.waitFor();
    await pencil.evaluate((e) => e.scrollIntoView({ block: "center" }));
    await page.waitForTimeout(300);
    const pb = await pencil.boundingBox();
    const gb = await page.getByTestId("post-episode-grid").boundingBox();
    await shoot("edit-your-episode-2.webp", { area: { x: gb.x - 24, y: Math.max(0, pb.y - 300), width: 1280 - (gb.x - 24) - 24, height: 360 }, marks: await mark(pencil) });
    await shootPhone("edit-your-episode-2.webp", { around: page.getByText("Episode 10: The long road").first(), marks: [pencil] });

    await pencil.click();
    await page.getByTestId("tool-trim").waitFor();
    await page.waitForTimeout(1200);
    const strip = page.getByTestId("trim-strip");
    const tools = async (h = 0) => { const sb = await strip.boundingBox(); return { x: sb.x - 24, y: sb.y - 14, width: sb.width + 48, height: sb.height + 18 + h }; };
    await shoot("edit-your-episode-3.webp", { area: await tools(), marks: await mark(page.getByTestId("tool-trim")) });

    // Trim: drag the start handle in a little and the end handle back, as a host would. The playhead moves off the start first,
    // so it doesn't sit on the start handle.
    const ruler = page.getByTestId("trim-ruler");
    const at = async (f) => { const rb = await ruler.boundingBox(); await page.mouse.click(rb.x + rb.width * f, rb.y + rb.height / 2); await page.waitForTimeout(400); };
    await at(0.3);
    await page.getByTestId("tool-trim").click();
    await page.waitForTimeout(400);
    const drag = async (tid, dx) => { const b = await page.getByTestId(tid).boundingBox(); await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2); await page.mouse.down(); await page.mouse.move(b.x + b.width / 2 + dx, b.y + b.height / 2, { steps: 8 }); await page.mouse.up(); await page.waitForTimeout(300); };
    await drag("trim-handle-start", 70);
    await drag("trim-handle-end", -60);
    await shoot("edit-your-episode-4.webp", { area: await tools(), marks: await mark(page.getByTestId("trim-handle-start"), page.getByTestId("trim-handle-end"), page.getByTestId("tool-done")), phoneFocus: [1, 2] });
    await page.getByTestId("tool-done").click({ force: true });
    await page.waitForTimeout(400);

    // Split twice around a part in the middle: move the playhead on the ruler, then Split.
    await at(0.42);
    await page.getByTestId("tool-split").click({ force: true });
    await page.waitForTimeout(300);
    await at(0.55);
    await shoot("edit-your-episode-5.webp", { area: await tools(), marks: await mark(page.getByTestId("tool-split"), page.getByTestId("trim-playhead")), phoneFocus: [1] });
    await page.getByTestId("tool-split").click({ force: true });
    await page.waitForTimeout(400);

    // Pick the piece between the splits, then Delete.
    const sb = await strip.boundingBox();
    const kept = await page.getByTestId("trim-kept").first().boundingBox().catch(() => null);
    const y = kept ? kept.y + kept.height / 2 : sb.y + sb.height - 40;
    const rb = await ruler.boundingBox();
    await page.mouse.click(rb.x + rb.width * 0.485, y);
    await page.waitForTimeout(500);
    await shoot("edit-your-episode-6.webp", { area: await tools(), marks: await mark(page.getByTestId("trim-delete")) });
    // The gold "Take out" button does the same as Delete; the script presses it because Delete sits on the strip's edge.
    await page.getByTestId("tool-done").click({ force: true });
    await page.waitForTimeout(500);

    const foot = await page.getByTestId("edit-footer").boundingBox();
    await shoot("edit-your-episode-7.webp", { area: { x: foot.x - 16, y: foot.y - 2, width: foot.width + 32, height: foot.height + 18 }, marks: await mark(page.getByTestId("edit-make")) });

    await page.getByTestId("edit-make").click();
    const dlg = page.getByTestId("save-ask");
    await dlg.waitFor();
    await page.waitForTimeout(400);
    await shoot("edit-your-episode-8.webp", { area: dlg, marks: await mark(page.getByTestId("focus-box"), page.getByTestId("save-confirm")) });
  },
};

// ---- Put back something you deleted -----------------------------------------------------------------------------
const inDays = (n) => new Date(Date.now() + n * 86400_000 + 3600_000).toISOString();
const putBackDeleted = {
  slug: "put-back-deleted",
  routes: {
    "GET /api/host/trash": [
      { id: 71, kind: "recording", label: "Episode 9: Lessons from the field", deletedAt: iso(-3), expiresAt: inDays(12) },
      { id: 72, kind: "clip", label: "Why I almost didn't come home", deletedAt: iso(-6), expiresAt: inDays(9) },
      { id: 73, kind: "asset", label: "Show artwork, old.png", deletedAt: iso(-13), expiresAt: inDays(2) },
    ],
  },
  async shots({ page, go, mark, shoot, shootPhone }) {
    await go("/host/dashboard");
    await page.getByTestId("topbar-account").click();
    const item = page.getByTestId("account-trash");
    await item.waitFor();
    await page.waitForTimeout(250);
    await shoot("put-back-deleted-1.webp", { area: { x: 520, y: 0, width: 760, height: 460 }, marks: await mark(page.getByTestId("topbar-account"), item), phoneFocus: [1] });
    await item.click();
    const ul = page.getByTestId("recently-deleted").locator("ul");
    await page.getByTestId("trash-restore-71").waitFor();
    await page.waitForTimeout(300);
    const lb = await ul.boundingBox();
    const rows = { x: lb.x - 16, y: lb.y - 16, width: lb.width + 32, height: lb.height + 32 };
    await shoot("put-back-deleted-2.webp", { area: rows, marks: await mark(page.getByText(/days left/).first()) });
    await shoot("put-back-deleted-3.webp", { area: rows, marks: await mark(page.getByTestId("trash-restore-71")) });
    // The phone picture from the real 390 layout (UI/UX's d81c0c34 gives the name the whole row there).
    await shootPhone("put-back-deleted-2.webp", { around: page.locator("li").filter({ hasText: "Episode 9: Lessons from the field" }).first(), marks: [page.getByText(/days left/).first()] });
    await shootPhone("put-back-deleted-3.webp", { around: page.getByText("Episode 9: Lessons from the field").first(), marks: [page.getByTestId("trash-restore-71")] });
    // Not from the phone layout yet: at 390 the page squeezes each name to a letter (sent to UI/UX, 22 Dec). The close crop reads fine.
  },
};

// ---- Bring your co-host into your studio -------------------------------------------------------------------------
const cohostStudio = {
  slug: "cohost-in-your-studio",
  livekit: true,
  routes: {
    "GET /api/host/my-studio": () => studio,
    "POST /api/host/my-studio/token": async () => {
      const identity = "owner-501-demo";
      const at = new AccessToken("devkey", "secret", { identity, name: "Demo Host", attributes: { role: "host", stage: "on", who: identity } });
      at.addGrant({ room: ROOM, roomJoin: true, canPublish: true, canSubscribe: true, canPublishData: true, roomAdmin: true });
      return { url: "ws://127.0.0.1:7880", token: await at.toJwt(), name: "Demo Host" };
    },
    ...stageRoutes(starterLook), // with a look, the host's tiles carry On stage
    // What your co-host's browser asks when they open your link.
    "GET /api/my-studio/invite/*": () => ({ name: studio.name }),
  },
  async shots({ page, go, mark, shoot }) {
    await go("/host/dashboard/studio");
    await shoot("cohost-in-your-studio-1.webp", { area: { x: 280, y: 0, width: 1000, height: 360 }, marks: await mark(page.getByTestId("saved-studio-open")) });

    // Your co-host's side first (it's step 4): the link opens this screen. They type their name and press Join.
    await go("/my-studio/join/demo-invite");
    const join = page.getByRole("button", { name: /^Join/ });
    await join.waitFor();
    await page.waitForTimeout(1500); // the check starts a moment after the page
    await page.getByText("Checking your picture").waitFor({ state: "detached", timeout: 15000 }).catch(() => {});
    await page.locator("#studio-name").fill("Co-host");
    await page.waitForTimeout(800);
    await shoot("cohost-in-your-studio-4.webp", { area: { x: 70, y: 90, width: 1140, height: 470 }, marks: await mark(page.locator("#studio-name"), join), phoneFocus: [1] });

    await go("/my-studio");
    const enter = page.getByRole("button", { name: /Enter studio/ });
    await enter.waitFor();
    await page.waitForTimeout(1500); // the check starts a moment after the page
    await page.getByText("Checking your picture").waitFor({ state: "detached", timeout: 15000 }).catch(() => {});
    await page.waitForTimeout(800);
    await shoot("cohost-in-your-studio-2.webp", { area: { x: 70, y: 90, width: 1140, height: 470 }, marks: await mark(enter) });
    await enter.click();
    await page.getByRole("button", { name: /^Record/ }).waitFor({ timeout: 20000 });
    await page.waitForTimeout(3500);
    await page.getByRole("button", { name: "Got it" }).click().catch(() => {});
    await page.waitForTimeout(300);
    await shoot("cohost-in-your-studio-3.webp", { area: { x: 520, y: 0, width: 760, height: 300 }, marks: await mark(page.getByRole("button", { name: /Invite guests/ })) });

    // A demo co-host comes in on the link, in a second tab, and arrives backstage, as every guest does.
    const g = await page.context().newPage();
    const origin = new URL(page.url()).origin;
    await g.route("**/api/**", async (r) => {
      const path = new URL(r.request().url()).pathname;
      let body = base[`${r.request().method()} ${path}`] ?? null;
      if (typeof body === "function") body = await body(r.request());
      if (path.endsWith("/token")) {
        const identity = "guest-demo1";
        const at = new AccessToken("devkey", "secret", { identity, name: "Co-host", attributes: { role: "guest", stage: "off", who: identity } });
        at.addGrant({ room: ROOM, roomJoin: true, canPublish: true, canSubscribe: true, canPublishData: true });
        body = { url: "ws://127.0.0.1:7880", token: await at.toJwt(), name: "Co-host" };
      } else if (path.startsWith("/api/my-studio/invite/")) body = { name: studio.name };
      await r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
    });
    await g.goto(origin + "/my-studio/join/demo-invite");
    await g.locator("#studio-name").waitFor({ timeout: 20000 });
    await g.locator("#studio-name").fill("Co-host");
    await g.getByRole("button", { name: /^Join/ }).click();
    // Let the co-host's camera start while their tab is in front (Chrome holds back video in a hidden tab).
    await g.getByTestId("you-backstage").waitFor({ timeout: 20000 });
    await g.waitForTimeout(5000);
    await page.bringToFront();
    const onStage = page.getByTestId("strip-stage-on").first();
    await onStage.waitFor({ state: "attached", timeout: 20000 });
    // The row scrolls; bring the co-host's picture into view.
    // At 1280 with the scenes panel open the tile row is narrower than one tile (sent to UI/UX); 1440 shows it whole.
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.waitForTimeout(1200);
    await page.getByTestId("my-studio-strip").evaluate((e) => { e.scrollLeft = e.scrollWidth; });
    await page.waitForTimeout(1500);
    const tb = await onStage.locator("xpath=ancestor::*[@data-testid='strip-person'][1]").boundingBox();
    await shoot("cohost-in-your-studio-5.webp", { area: { x: Math.max(0, tb.x + tb.width + 40 - 760), y: tb.y - 24, width: 760, height: tb.height + 48 }, marks: await mark(onStage) });
    await page.setViewportSize({ width: 1280, height: 800 });
    await g.close();
  },
};

// ---- Go live on YouTube with a stream key ------------------------------------------------------------------------
let ytKeySaved = false;
const youtubeStreamKey = {
  slug: "youtube-stream-key",
  routes: {
    "GET /api/host/my-studio": () => (ytKeySaved ? { ...studio, youtube: true, youtubeOn: true } : studio),
    "GET /api/host/youtube-key": () => (ytKeySaved ? { saved: true, hint: "…k3p9", legacy: null, canConnect: true } : { saved: false, hint: "", legacy: null, canConnect: true }),
    "PUT /api/host/youtube-key": () => { ytKeySaved = true; return { saved: true, hint: "…k3p9", legacy: null, canConnect: true }; },
    "PATCH /api/host/my-studio": () => ({ ...studio, youtube: true, youtubeOn: true }),
  },
  async shots({ page, go, mark, shoot, shootPhone }) {
    await go("/host/dashboard/studio");
    await shoot("youtube-stream-key-1.webp", { area: { ...NAV, y: 40, height: 400 }, marks: await mark(page.getByTestId("nav-host-studio")) });

    const places = page.getByTestId("studio-places");
    const conn = places.getByRole("button", { name: /Connections/ }).last();
    await shoot("youtube-stream-key-2.webp", { area: { x: 520, y: 0, width: 760, height: 220 }, marks: await mark(conn) });
    await conn.click();
    await page.getByTestId("studio-where-live").waitFor();
    await page.waitForTimeout(400);
    const drawer = page.getByRole("dialog", { name: "Connections" });
    const top = async (l, extra = 70) => { const d = await drawer.boundingBox(), b = await l.boundingBox(); return { x: d.x, y: 0, width: d.width, height: b.y + b.height + extra }; };
    await shoot("youtube-stream-key-3.webp", { area: await top(page.getByText("Somewhere else")), marks: await mark(page.getByTestId("studio-add-youtube")) });
    await page.getByTestId("studio-add-youtube").click();
    await page.getByTestId("studio-youtube-paste").waitFor();
    await page.waitForTimeout(250);
    await shoot("youtube-stream-key-4.webp", { area: await top(page.getByTestId("studio-youtube-paste"), 40), marks: await mark(page.getByTestId("studio-youtube-paste")) });

    await page.getByTestId("studio-youtube-paste").click();
    const input = page.getByTestId("youtube-key-input");
    await input.waitFor();
    await input.fill("abcd-efgh-ijkl-mnop-k3p9");
    await page.waitForTimeout(250);
    // The eye (UI/UX 03947f18) shows the key, so the picture shows what was pasted.
    const eye = page.getByTestId("youtube-key-show"), save = page.getByTestId("youtube-key-save");
    await eye.click();
    await page.waitForTimeout(200);
    await shoot("youtube-stream-key-6.webp", { area: await top(save, 50), marks: await mark(input, eye, save) });
    await shootPhone("youtube-stream-key-6.webp", { around: input.locator("xpath=ancestor::form[1]/.."), marks: [input, eye, save] });
    await page.getByTestId("youtube-key-save").click();
    await page.waitForTimeout(800);

    await go("/host/dashboard/studio");
    await shoot("youtube-stream-key-7.webp", { area: { x: 520, y: 0, width: 760, height: 220 }, marks: await mark(page.getByTestId("studio-place-youtube")) });
  },
};

// ---- Add music, an intro or an outro (Pōstify editor; tiles from BookendTile, live on main since f3f43486) -------------
const musicIntroOutro = {
  slug: "music-intro-outro",
  routes: {
    "GET /api/host/recordings": [allRecs[2]],
    "GET /api/host/clips": [],
    "GET /api/host/recordings/*/video": { file: "episode-long.mp4" },
    "GET /api/host/recordings/*/clean/video": { file: "episode-long.mp4" },
    // A show with no intro of its own yet: the tiles start empty.
    "GET /api/host/recordings/*/voiced": { on: false },
    "GET /api/music": [
      { key: "steady-march", name: "Steady March", mood: "Upbeat", durationSec: 142 },
      { key: "quiet-resolve", name: "Quiet Resolve", mood: "Calm", durationSec: 165 },
      { key: "homecoming", name: "Homecoming", mood: "Warm", durationSec: 128 },
      { key: "first-light", name: "First Light", mood: "Hopeful", durationSec: 151 },
    ],
  },
  async shots({ page, go, mark, shoot }) {
    await go("/host/dashboard/postify");
    const pencil = page.getByTestId("post-episode-edit-603");
    await pencil.waitFor();
    await pencil.evaluate((e) => e.scrollIntoView({ block: "center" }));
    await page.waitForTimeout(300);
    const pb = await pencil.boundingBox();
    const gb = await page.getByTestId("post-episode-grid").boundingBox();
    await shoot("music-intro-outro-1.webp", { area: { x: gb.x - 24, y: Math.max(0, pb.y - 300), width: 1280 - (gb.x - 24) - 24, height: 360 }, marks: await mark(pencil) });

    await pencil.click();
    await page.getByTestId("tool-trim").waitFor();
    await page.waitForTimeout(1200);
    const strip = page.getByTestId("trim-strip");
    const sb = await strip.boundingBox();
    const introTile = page.getByTestId("bookend-intro-add");
    await introTile.click();
    const menu = page.getByTestId("bookend-intro-menu");
    await menu.waitFor();
    await page.waitForTimeout(300);
    const mb = await menu.boundingBox();
    await shoot("music-intro-outro-2.webp", { area: { x: sb.x - 24, y: sb.y - 14, width: Math.max(760, mb.x + mb.width + 24 - (sb.x - 24)), height: Math.max(sb.height + 18, mb.y + mb.height + 20 - (sb.y - 14)) }, marks: await mark(introTile, page.getByTestId("bookend-intro-upload"), page.getByTestId("bookend-intro-ai")), phoneFocus: [0, 1, 2] });
    await page.keyboard.press("Escape");
    await page.waitForTimeout(300);

    const outroTile = page.getByTestId("bookend-outro-add");
    await shoot("music-intro-outro-3.webp", { area: { x: sb.x - 24, y: sb.y - 14, width: sb.width + 48, height: sb.height + 18 }, marks: await mark(outroTile) });

    const musicBtn = page.getByTestId("edit-music");
    const fb = await page.getByTestId("edit-footer").boundingBox();
    await shoot("music-intro-outro-4.webp", { area: { x: fb.x, y: fb.y - 2, width: fb.width, height: fb.height + 18 }, marks: await mark(musicBtn) });

    await musicBtn.click();
    const dlg = page.getByRole("dialog", { name: "Music for the episode" });
    await dlg.waitFor();
    await page.waitForTimeout(400);
    await dlg.getByRole("button", { name: /The opening/ }).click();
    await dlg.getByRole("button", { name: /Under the voices/ }).click();
    await page.waitForTimeout(200);
    const db = await dlg.boundingBox();
    const box = { x: db.x - 16, y: Math.max(0, db.y - 16), width: db.width + 32, height: Math.min(800 - Math.max(0, db.y - 16), db.height + 32) };
    await shoot("music-intro-outro-5.webp", { area: box, marks: await mark(dlg.getByRole("button", { name: /The opening/ }), dlg.getByRole("button", { name: /Under the voices/ })) });

    await dlg.getByRole("button", { name: /Steady March/ }).last().click();
    await page.waitForTimeout(250);
    await shoot("music-intro-outro-6.webp", { area: box, marks: await mark(dlg.getByRole("button", { name: "Play Steady March" }), page.getByTestId("episode-music-add")), phoneFocus: [1] });
    await page.getByTestId("episode-music-add").click();
    // The "Music added" note sits over Save episode for a few seconds; wait it out.
    await page.getByText("Music added", { exact: true }).waitFor({ state: "hidden", timeout: 15000 }).catch(() => {});
    await page.waitForTimeout(600);

    const fb2 = await page.getByTestId("edit-footer").boundingBox();
    await shoot("music-intro-outro-7.webp", { area: { x: fb2.x, y: fb2.y - 2, width: fb2.width, height: fb2.height + 18 }, marks: await mark(page.getByTestId("edit-make")) });
  },
};

// ---- Go live from your studio ------------------------------------------------------------------------------------
let liveNow = null;
const goLiveStudio = () => ({
  ...studio, youtube: true, youtubeOn: true, livePage: { on: true, url: "https://www.militaryvoices.io/thedemoshow/live" },
  live: liveNow, recording: liveNow ? { since: liveNow.since } : null,
});
const goLive = {
  slug: "go-live-from-your-studio",
  livekit: true,
  routes: {
    "GET /api/host/my-studio": () => goLiveStudio(),
    "POST /api/host/my-studio/token": cohostStudio.routes["POST /api/host/my-studio/token"],
    ...stageRoutes(starterLook),
    "POST /api/host/my-studio/live": (req) => {
      const on = !!JSON.parse(req.postData() || "{}").on;
      liveNow = on ? { since: new Date(Date.now() - 64000).toISOString(), watchUrl: "https://www.militaryvoices.io/thedemoshow/live" } : null;
      return goLiveStudio();
    },
    "POST /api/host/my-studio/record": () => goLiveStudio(),
  },
  async shots({ page, go, mark, shoot }) {
    liveNow = null;
    await go("/host/dashboard/studio");
    await shoot("go-live-from-your-studio-1.webp", { area: { x: 280, y: 0, width: 1000, height: 360 }, marks: await mark(page.getByTestId("saved-studio-open")) });

    await go("/my-studio");
    const enter = page.getByRole("button", { name: /Enter studio/ });
    await enter.waitFor();
    await page.waitForTimeout(1500); // the check starts a moment after the page
    await page.getByText("Checking your picture").waitFor({ state: "detached", timeout: 15000 }).catch(() => {});
    await page.waitForTimeout(500);
    await enter.click();
    await page.getByTestId("my-studio-live").waitFor({ timeout: 20000 });
    await page.waitForTimeout(3500);
    await page.getByRole("button", { name: "Got it" }).click().catch(() => {});
    await page.waitForTimeout(300);
    await shoot("go-live-from-your-studio-2.webp", { area: { x: 520, y: 0, width: 760, height: 300 }, marks: await mark(page.getByTestId("my-studio-live")) });

    await page.getByTestId("my-studio-live").click();
    const sheet = page.getByTestId("go-live-sheet");
    await sheet.waitFor();
    await page.waitForTimeout(500);
    const sb = await sheet.boundingBox();
    const sheetArea = { x: Math.max(0, sb.x - 16), y: Math.max(0, sb.y - 16), width: Math.max(760, sb.width + 32), height: Math.min(800 - Math.max(0, sb.y - 16), sb.height + 32) };
    await shoot("go-live-from-your-studio-3.webp", { area: sheetArea, marks: await mark(page.getByTestId("golive-page-row"), page.getByTestId("golive-youtube-row")) });
    await shoot("go-live-from-your-studio-4.webp", { area: sheetArea, marks: await mark(page.getByTestId("golive-record-row"), page.getByTestId("golive-start")), phoneFocus: [0, 1] });
    await page.getByTestId("golive-start").click();
    await page.getByTestId("badge-live").waitFor({ timeout: 15000 });
    await page.waitForTimeout(1500);
    await shoot("go-live-from-your-studio-5.webp", { area: { x: 280, y: 0, width: 1000, height: 300 }, marks: await mark(page.getByTestId("badge-live"), page.getByRole("link", { name: /Watch/ }).first()) });

    await page.getByTestId("my-studio-end-live").click();
    const end = page.getByTestId("endlive-end");
    await end.waitFor();
    await page.waitForTimeout(400);
    const eb = await end.locator("xpath=ancestor::*[@role='dialog' or contains(@class,'rounded-')][last()]").boundingBox().catch(() => null) ?? await end.boundingBox();
    await shoot("go-live-from-your-studio-6.webp", { area: { x: Math.max(0, eb.x - 24), y: Math.max(0, eb.y - 24), width: Math.max(760, eb.width + 48), height: Math.min(780, eb.height + 48) }, marks: await mark(end, page.getByTestId("endlive-keep-recording")) });
    await end.click();
    liveNow = null;
  },
};

// ---- Go live on Facebook too ---------------------------------------------------------------------------------------
let fbAdded = false;
const fbStudio = () => (fbAdded ? { ...studio, streams: [{ id: "fb1", name: "Facebook", key: "…a1b2", on: true }] } : studio);
const facebookLive = {
  slug: "go-live-on-facebook",
  routes: {
    "GET /api/host/my-studio": () => fbStudio(),
    "PATCH /api/host/my-studio": (req) => { if (JSON.parse(req.postData() || "{}").addStream) fbAdded = true; return fbStudio(); },
  },
  async shots({ page, go, mark, shoot }) {
    fbAdded = false;
    await go("/host/dashboard/studio");
    await shoot("go-live-on-facebook-1.webp", { area: { ...NAV, y: 40, height: 400 }, marks: await mark(page.getByTestId("nav-host-studio")) });

    const places = page.getByTestId("studio-places");
    const conn = places.getByRole("button", { name: /Connections/ }).last();
    await shoot("go-live-on-facebook-2.webp", { area: { x: 520, y: 0, width: 760, height: 220 }, marks: await mark(conn) });
    await conn.click();
    await page.getByTestId("studio-where-live").waitFor();
    await page.waitForTimeout(400);
    const drawer = page.getByRole("dialog", { name: "Connections" });
    const top = async (l, extra = 70) => { const d = await drawer.boundingBox(), b = await l.boundingBox(); return { x: d.x, y: 0, width: d.width, height: Math.min(800, b.y + b.height + extra) }; };
    await shoot("go-live-on-facebook-3.webp", { area: await top(page.getByText("Somewhere else")), marks: await mark(page.getByTestId("studio-add-facebook")) });
    await page.getByTestId("studio-add-facebook").click();
    const key = page.getByTestId("studio-add-key");
    await key.waitFor();
    await page.waitForTimeout(250);
    await shoot("go-live-on-facebook-4.webp", { area: await top(key, 60), marks: await mark(page.getByTestId("studio-add-form-facebook").getByRole("link", { name: "Open it" })) });
    await key.fill("FB-1234567890-demo-key");
    await page.waitForTimeout(200);
    // The eye (UI/UX 595c4653) shows the key, so the picture shows what was pasted.
    const eye = page.getByRole("button", { name: "Show the stream key" });
    if (await eye.count()) { await eye.click(); await page.waitForTimeout(200); }
    await shoot("go-live-on-facebook-6.webp", { area: await top(key, 60), marks: await mark(key, page.getByRole("button", { name: /stream key$/ }).first(), page.getByTestId("studio-add-save")), phoneFocus: [0, 2] });
    await page.getByTestId("studio-add-save").click();
    await page.waitForTimeout(800);

    await go("/host/dashboard/studio");
    await shoot("go-live-on-facebook-7.webp", { area: { x: 520, y: 0, width: 760, height: 220 }, marks: await mark(page.getByTestId("studio-place-facebook")) });
  },
};

// ---- Switch scenes in your studio ------------------------------------------------------------------------------------
const scenesLook = { look: {
  rev: 1, background: { kind: "color", value: "blue" }, logo: null, logos: [], backgrounds: [], banners: [], intro: null, outro: null,
  scenes: [
    { id: "s1", n: 1, name: "Just us", layout: "side", stage: [], type: "two", people: 2, look: { background: { kind: "color", value: "blue" } } },
    { id: "s2", n: 2, name: "Just me", layout: "solo", stage: [], type: "single", people: 1, look: { background: { kind: "color", value: "blue" } } },
    { id: "s3", n: 3, name: "Sharing a screen", layout: "screen", stage: [], type: "media", people: 1, look: { background: { kind: "color", value: "blue" } } },
  ],
  videos: [], sounds: [], music: [], soundVolume: 0.8, musicVolume: 0.25, musicLoop: true,
} };
const switchScenes = {
  slug: "switch-scenes",
  livekit: true,
  routes: {
    "GET /api/host/my-studio": () => studio,
    "POST /api/host/my-studio/token": cohostStudio.routes["POST /api/host/my-studio/token"],
    ...stageRoutes(() => scenesLook),
  },
  async shots({ page, go, mark, shoot }) {
    await go("/host/dashboard/studio");
    await shoot("switch-scenes-1.webp", { area: { x: 280, y: 0, width: 1000, height: 360 }, marks: await mark(page.getByTestId("saved-studio-open")) });

    await go("/my-studio");
    const enter = page.getByRole("button", { name: /Enter studio/ });
    await enter.waitFor();
    await page.waitForTimeout(1500); // the check starts a moment after the page
    await page.getByText("Checking your picture").waitFor({ state: "detached", timeout: 15000 }).catch(() => {});
    await page.waitForTimeout(500);
    await enter.click();
    await page.getByTestId("my-studio-live").waitFor({ timeout: 20000 });
    await page.waitForTimeout(3500);
    await page.getByRole("button", { name: "Got it" }).click().catch(() => {});
    await page.waitForTimeout(400);

    const cards = page.locator("[data-scene-card]");
    await cards.first().waitFor();
    const left = async () => { const a = await cards.first().boundingBox(); return { x: 0, y: Math.max(0, a.y - 70), width: 760, height: 560 }; };
    await shoot("switch-scenes-2.webp", { area: await left(), marks: await mark(page.getByText("ON STAGE").first()) });

    await cards.nth(1).locator("button").first().click();
    await page.waitForTimeout(1200);
    await shoot("switch-scenes-3.webp", { area: await left(), marks: await mark(cards.nth(1)) });

    const add = page.getByTestId("scene-add");
    await add.scrollIntoViewIfNeeded();
    await add.click();
    await page.getByTestId("scene-type-single").waitFor();
    await page.waitForTimeout(400);
    const tb = await page.getByTestId("scene-type-profile").boundingBox();
    const fb = await page.getByTestId("scene-type-single").boundingBox();
    await shoot("switch-scenes-4.webp", { area: { x: 0, y: Math.max(0, fb.y - 160), width: 760, height: Math.min(800, tb.y + tb.height + 40 - Math.max(0, fb.y - 160)) }, marks: await mark(page.getByTestId("scene-type-two")) });
    await page.keyboard.press("Escape");
    await page.waitForTimeout(300);

    const practice = page.getByRole("button", { name: /Add a practice guest/ }).first();
    const pb = await practice.boundingBox();
    const rb = await page.getByTestId("my-studio-strip").boundingBox();
    await shoot("switch-scenes-5.webp", { area: { x: rb.x - 16, y: pb.y - 40, width: Math.max(760, pb.x + pb.width + 40 - (rb.x - 16)), height: pb.height + 80 }, marks: await mark(practice) });
  },
};

// ---- Set up your booking page --------------------------------------------------------------------------------------
const bookingDay = (on) => ({ on, from: "09:00", to: "17:00" });
let booking;
const bookingFresh = () => ({
  handle: "thedemoshow", url: "https://www.militaryvoices.io/thedemoshow/book", on: false, calendar: null, tz: "America/New_York",
  hours: { mon: bookingDay(true), tue: bookingDay(true), wed: bookingDay(true), thu: bookingDay(true), fri: bookingDay(true), sat: bookingDay(false), sun: bookingDay(false) },
  length: 30, gap: 15, noticeHours: 24, daysAhead: 30, title: "", imageUrl: "", host: { name: "Demo Host", show: "The Demo Show", photo: "" }, upcoming: [],
});
const bookingPage = {
  slug: "booking-page",
  routes: {
    "GET /api/host/booking": () => booking,
    "PUT /api/host/booking": (req) => { booking = { ...booking, ...JSON.parse(req.postData() || "{}") }; return booking; },
    "POST /api/host/booking/calendar": () => { booking = { ...booking, calendar: { kind: "google", checkedAt: new Date().toISOString(), error: null } }; return booking; },
    "GET /api/host/booking-templates": [],
  },
  async shots({ page, go, mark, shoot, shootPhone }) {
    booking = bookingFresh();
    await go("/host/dashboard/booking-page");
    const setup = page.getByTestId("booking-setup");
    await page.getByTestId("cal-open").waitFor();
    await page.waitForTimeout(400);
    await shoot("booking-page-1.webp", { area: { ...NAV, y: 120, height: 460 }, marks: await mark(page.locator('[data-testid^="nav-host-bookingpage"]').first()) });

    const box = async (extra = 40) => { const b = await setup.boundingBox(); return { x: b.x - 24, y: Math.max(0, b.y - 24), width: Math.max(760, b.width + 48), height: Math.min(800 - Math.max(0, b.y - 24), b.height + extra) }; };
    await shoot("booking-page-2.webp", { area: await box(), marks: await mark(page.getByTestId("cal-open")) });
    await shootPhone("booking-page-2.webp", { around: page.getByTestId("cal-row"), marks: [page.getByTestId("cal-open")] });

    await page.getByTestId("cal-open").click();
    await page.getByRole("radio", { name: /Google/ }).click();
    await page.getByTestId("cal-paste-row").waitFor();
    await page.locator("#cal-url").fill("https://calendar.google.com/calendar/ical/demo/private-demo/basic.ics");
    await page.waitForTimeout(300);
    const pr = page.getByTestId("cal-paste-row");
    await pr.scrollIntoViewIfNeeded();
    await page.waitForTimeout(300);
    const rb = await pr.boundingBox();
    const gb = await page.getByRole("radio", { name: /Google/ }).boundingBox();
    const top3 = Math.max(0, Math.min(gb.y, rb.y - 420) - 30);
    await shoot("booking-page-3.webp", { area: { x: rb.x - 40, y: top3, width: Math.max(760, rb.width + 80), height: Math.min(800 - top3, rb.y + rb.height + 30 - top3) }, marks: await mark(page.getByRole("radio", { name: /Google/ }), page.getByTestId("cal-connect")), phoneFocus: [1] });
    await page.getByTestId("cal-connect").click();
    await page.getByTestId("cal-connected").waitFor();
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(500);

    await shoot("booking-page-4.webp", { area: await box(), marks: await mark(page.getByTestId("booking-on")) });
    await shootPhone("booking-page-4.webp", { around: page.getByTestId("booking-page-row"), marks: [page.getByTestId("booking-on")] });
    await page.getByTestId("booking-on").click();
    await page.waitForTimeout(800);

    await page.getByText("Your booking page is on").first().waitFor({ state: "hidden", timeout: 15000 }).catch(() => {});
    await shoot("booking-page-5.webp", { area: await box(), marks: await mark(page.getByTestId("booking-edit")) });
    await shootPhone("booking-page-5.webp", { around: page.getByTestId("booking-page-row"), marks: [page.getByTestId("booking-edit")] });
    await shoot("booking-page-6.webp", { area: await box(), marks: await mark(page.getByRole("button", { name: "Copy link" })) });

    await page.getByTestId("booking-edit").click();
    await page.getByTestId("booking-title").waitFor();
    await page.getByTestId("booking-title").fill("Come on The Demo Show");
    await page.waitForTimeout(400);
    await shoot("booking-page-7.webp", { area: await box(), marks: await mark(page.getByTestId("booking-title"), page.getByTestId("booking-image-upload")), phoneFocus: [0, 1] });
  },
};

// ---- Edit clip: the window's four tabs -----------------------------------------------------------------------------
// A clip of two people whose heads our framing cut off (run.mjs draws them): 0:12 to 0:42 of a one-minute recording.
const both = (y, h) => ({ both: [[{ x: 0.265, y, h }], [{ x: 0.735, y, h }]] });
const pairSource = {
  past: true, url: "/api/__demo-pair", start: 12, end: 42, width: 1920, height: 1080, cuts: false, view: "both", framing: {}, thumbs: {},
  people: [{ x: 0.04, y: 0.08, w: 0.45, h: 0.84 }, { x: 0.51, y: 0.08, w: 0.45, h: 0.84 }], auto: { vertical: both(0.62, 0.5), square: both(0.62, 0.5) },
};
// Our own pick, drawn: a card with a face on it.
const withPicture = (c) => ({ ...c, poster: JSON.stringify({ by: "auto", vertical: { key: "demo/ours.jpg", at: [1] } }), posterUrls: { vertical: "/__demo/clip-frame.png" } });
const pairClip = { ...clip(901, "Why I almost didn't come home", 12), endSec: 42, view: "both", subtitle: "The Demo Show", poster: JSON.stringify({ by: "auto", vertical: { key: "demo/ours.jpg", at: [1] } }), posterUrls: { vertical: "/__demo/pair-vertical.png" } };
const editClipRoutes = {
  "GET /api/host/recordings": allRecs.slice(2),
  "GET /api/host/clips": [pairClip, withPicture(clip(902, "The letter that changed everything", 640)), withPicture(clip(903, "What I'd tell my younger self", 1320))],
  "GET /api/host/clips/901/source": pairSource,
  "GET /api/host/clips/901/band": { file: "band.png" },
  "GET /api/host/clips/901/video?shape=vertical": { url: "/api/__demo-tall" },
  "GET /api/host/clips/901/video?shape=square": { url: "/api/__demo-square" },
  "GET /api/host/clips/901/video?shape=wide": { url: "/api/__demo-pair" },
  "GET /api/__demo-pair": { file: "pair.mp4" }, "GET /api/__demo-tall": { file: "pair-vertical.mp4" }, "GET /api/__demo-square": { file: "pair-square.mp4" },
};
/** The clip's menu open, and the picture of it with Edit clip marked. Gives back the menu's item. */
const editClipMenu = async ({ page, mark, shoot }, file) => {
  await page.getByTestId("clip-more-901").click();
  const item = page.getByTestId("clip-edit-901");
  await item.waitFor();
  await page.waitForTimeout(300);
  const m = await page.getByRole("menu").boundingBox(), y0 = Math.max(0, m.y - 200);
  if (file) await shoot(file, { area: { x: Math.max(0, m.x + m.width / 2 - 380), y: y0, width: 760, height: Math.min(800 - y0, m.height + 240) }, marks: await mark(item) });
  return item;
};

// ---- Trim a clip or change its title ---------------------------------------------------------------------------------
const trimAClip = {
  slug: "trim-a-clip",
  routes: editClipRoutes,
  async shots({ page, go, mark, shoot, shootPhone }) {
    const n = (i) => `trim-a-clip-${i}.webp`;
    await go("/host/dashboard/clips");
    await page.getByTestId("clip-post-901").waitFor();
    await page.getByTestId("clip-picture-img-901").waitFor();
    await shoot(n(1), { area: { ...NAV, y: 120, height: 560 }, marks: await mark(page.locator('[data-testid^="nav-host-clips"]').first()) });
    const pb = await page.getByTestId("clip-post-901").boundingBox();
    await shoot(n(2), { area: { x: 270, y: Math.max(0, pb.y - 330), width: 760, height: 330 + pb.height + 50 }, marks: await mark(page.getByTestId("clip-more-901")) });
    await (await editClipMenu({ page, mark, shoot }, n(3))).click();
    const win = page.getByTestId("edit-clip"), strip = page.getByTestId("clip-trim-strip"), save = page.getByTestId("edit-clip-save");
    await strip.waitFor();
    await page.waitForTimeout(2500);
    // Five seconds off the start: the arrow beside "Starts at" goes a second at a time.
    for (let i = 0; i < 5; i++) await page.getByTestId("clip-trim-start-on").click();
    await page.mouse.move(2, 2);
    await page.waitForTimeout(800);
    const both2 = async (i, marks, around = marks[0]) => { await shoot(n(i), { area: win, marks: await mark(...marks) }); await shootPhone(n(i), { around, marks }); };
    await both2(4, [strip]);
    const text = page.getByTestId("edit-clip-tab-text");
    await both2(5, [text]);
    await text.click();
    const title = page.getByTestId("input-clip-title");
    await title.fill("The night I almost didn't come home");
    await page.evaluate(() => document.activeElement?.blur());
    await page.waitForTimeout(800);
    await both2(6, [title]);
    await both2(7, [save]);
  },
};

// ---- See your credits and get more -------------------------------------------------------------------------------
const creditRow = (id, days, delta, kind, reason, balanceAfter, episode = null) => ({ id, at: iso(-days), delta, kind, reason, episode, extra: 0, balanceAfter });
const credits = {
  slug: "credits",
  routes: {
    "GET /api/host/features": () => { const f = freeFeatures(); return { ...f, beta: { ...f.beta, tokens: 67 } }; },
    "GET /api/postify/credits/history": { balance: 67, next: null, rows: [
      creditRow(6, 1, -12, "spend", "Pōstify: 6 clips with animated captions", 67, { id: 601, title: "Episode 12: Coming home" }),
      creditRow(5, 6, 50, "pack", "Bought 50 credits", 79),
      creditRow(4, 9, -1, "spend", "Cleaned an episode again", 29, { id: 603, title: "Episode 10: The long road" }),
      creditRow(3, 11, 12, "refund", "Credits back: no talking to clip", 30),
      creditRow(2, 12, -12, "spend", "Pōstify: 6 clips with animated captions", 18, { id: 602, title: "Episode 11: First day back" }),
      creditRow(1, 20, 30, "monthly", "Your monthly credits", 30),
    ] },
  },
  async shots({ page, go, mark, shoot, shootPhone }) {
    await go("/host/dashboard");
    await page.getByTestId("topbar-account").click();
    const item = page.getByTestId("account-billing");
    await item.waitFor();
    await page.waitForTimeout(250);
    await shoot("credits-1.webp", { area: { x: 520, y: 0, width: 760, height: 420 }, marks: await mark(page.getByTestId("topbar-account"), item) });
    await item.click();
    await page.getByTestId("billing-buy-credits").waitFor();
    await page.waitForTimeout(400);
    const sec = page.locator("section", { has: page.getByTestId("billing-buy-credits") });
    await sec.scrollIntoViewIfNeeded();
    await page.waitForTimeout(300);
    const b = await sec.boundingBox();
    const area = { x: b.x - 16, y: Math.max(0, b.y - 16), width: b.width + 32, height: b.height + 32 };
    await shoot("credits-2.webp", { area, marks: await mark(page.getByTestId("billing-credits-log")) });
    await page.getByTestId("billing-credits-log").click();
    const dlg = page.getByRole("dialog");
    await dlg.getByText("Where your credits went").waitFor();
    await page.waitForTimeout(600);
    await shoot("credits-3.webp", { area: dlg, marks: [] });
    await shootPhone("credits-3.webp", { around: page.locator('[data-testid^="credit-row-"]').first().locator(".."), marks: [] });
    await page.keyboard.press("Escape");
    await page.waitForTimeout(400);
    await shoot("credits-4.webp", { area, marks: await mark(page.getByTestId("billing-buy-credits")) });
  },
};

// ---- Send us a Zoom recording ------------------------------------------------------------------------------------
let sentIn = [];
const sentRow = (id, note, status, days) => ({ id, showId: 1, site: "zoom.us", note, publishDate: "", status, createdAt: iso(-days) });
const sendARecording = {
  slug: "send-a-recording",
  routes: {
    "GET /api/host/recordings": allRecs.slice(2),
    "GET /api/host/recordings-in": () => ({ sent: sentIn, nextDate: "", shows: [{ id: 1, title: "The Demo Show", nextDate: "" }], guest: true }),
    "POST /api/host/recordings-in": () => { sentIn = [sentRow("r3", "Episode 13: Back in uniform", "sent", 0), ...sentIn]; return { ok: true }; },
  },
  async shots({ page, go, mark, shoot, shootPhone }) {
    sentIn = [sentRow("r2", "Episode 12: Coming home", "picked", 1), sentRow("r1", "Episode 11: First day back", "library", 8)];
    await go("/host/dashboard/recordings");
    await shoot("send-a-recording-1.webp", { area: NAV, marks: await mark(page.getByTestId("nav-host-recordings")) });
    const open = page.getByRole("button", { name: /Send us a recording/ }).first();
    await open.waitFor();
    const ob = await open.boundingBox();
    await shoot("send-a-recording-2.webp", { area: { x: Math.min(520, Math.max(0, ob.x - 360)), y: Math.max(0, ob.y - 90), width: 760, height: 220 }, marks: await mark(open) });
    await open.click();
    const dlg = page.getByRole("dialog");
    await page.getByTestId("send-recording-link").waitFor();
    await page.waitForTimeout(500);
    await page.getByTestId("send-recording-link").fill("https://us06web.zoom.us/rec/share/demo-recording-link");
    await page.getByTestId("send-recording-passcode").fill("Demo2026!");
    await page.getByTestId("send-recording-note").fill("Episode 13: Back in uniform");
    await page.waitForTimeout(300);
    const box = async () => { const b = await dlg.boundingBox(); const y = Math.max(0, b.y - 16); return { x: b.x - 16, y, width: b.width + 32, height: Math.min(800 - y, b.height + 32) }; };
    await shoot("send-a-recording-4.webp", { area: await box(), marks: await mark(page.getByTestId("send-recording-link"), page.getByTestId("send-recording-passcode")), phoneFocus: [0, 1] });
    await shootPhone("send-a-recording-4.webp", { around: page.getByTestId("send-recording-passcode"), marks: [page.getByTestId("send-recording-link"), page.getByTestId("send-recording-passcode")] });
    await page.getByTestId("send-recording-send").scrollIntoViewIfNeeded();
    await shoot("send-a-recording-5.webp", { area: await box(), marks: await mark(page.getByTestId("send-recording-send")) });
    await page.getByTestId("send-recording-send").click();
    await page.getByTestId("send-recording-done").waitFor();
    await page.getByText("Back in uniform").first().waitFor();
    await page.waitForTimeout(500);
    await page.getByTestId("send-recording-list").scrollIntoViewIfNeeded();
    await page.waitForTimeout(300);
    await shoot("send-a-recording-6.webp", { area: await box(), marks: await mark(page.getByTestId("send-recording-list")) });
  },
};

// ---- Take your podcast down --------------------------------------------------------------------------------------
const takeDown = {
  slug: "take-your-podcast-down",
  routes: { "GET /api/host/hosting": () => hostedWithShow({ directories: "{}" }) },
  async shots({ page, go, mark, shoot }) {
    await go("/host/dashboard/podcast");
    await shoot("take-your-podcast-down-3.webp", { area: NAV, marks: await mark(page.getByTestId("nav-host-podcast")) });
    const settings = page.getByRole("tab", { name: /^Settings/ });
    await settings.waitFor();
    await shoot("take-your-podcast-down-4.webp", { area: { x: 270, y: 0, width: 760, height: 230 }, marks: await mark(settings) });
    await settings.click();
    const redirect = page.getByRole("tab", { name: /^Redirect/ });
    await redirect.waitFor();
    await page.waitForTimeout(300);
    const rb = await redirect.boundingBox();
    await shoot("take-your-podcast-down-5.webp", { area: { x: Math.min(520, Math.max(0, rb.x - 380)), y: Math.max(0, rb.y - 150), width: 760, height: 230 }, marks: await mark(redirect) });
    await redirect.click();
    const del = page.getByTestId("hosting-delete");
    await del.waitFor();
    await del.scrollIntoViewIfNeeded();
    await page.waitForTimeout(400);
    const db = await del.boundingBox();
    await shoot("take-your-podcast-down-6.webp", { area: { x: 280, y: Math.max(0, db.y - 200), width: 1000, height: 260 }, marks: await mark(del) });
    await del.click();
    const dlg = page.getByRole("dialog");
    await page.getByTestId("hosting-delete-confirm").waitFor();
    await page.waitForTimeout(400);
    await page.getByTestId("hosting-delete-confirm").fill("The Demo Show");
    await page.waitForTimeout(300);
    const b = await dlg.boundingBox();
    await shoot("take-your-podcast-down-7.webp", { area: { x: b.x - 16, y: Math.max(0, b.y - 16), width: b.width + 32, height: Math.min(800, b.height + 32) }, marks: await mark(page.getByTestId("hosting-delete-confirm"), page.getByTestId("hosting-delete-go")) });
  },
};

// ---- Put your show on YouTube -----------------------------------------------------------------------------------
let ytMode = "";
const showOnYoutube = {
  slug: "show-on-youtube",
  routes: {
    "GET /api/host/hosting": () => ({ ...hostedWithShow({ directories: "{}", youtubeMode: ytMode }), youtubeReady: true }),
    "PATCH /api/host/hosting/shows/*": (req) => { const b = JSON.parse(req.postData() || "{}"); if (b.youtubeMode) ytMode = b.youtubeMode; return { ok: true }; },
  },
  async shots({ page, go, mark, shoot, shootPhone }) {
    ytMode = "";
    await go("/host/dashboard/podcast");
    await shoot("show-on-youtube-1.webp", { area: NAV, marks: await mark(page.getByTestId("nav-host-podcast")) });
    const tab = page.getByRole("tab", { name: /^RSS & Distribution/ });
    await shoot("show-on-youtube-2.webp", { area: { x: 270, y: 0, width: 760, height: 230 }, marks: await mark(tab) });
    await tab.click();
    // The choice opens under the YouTube card's Set up button.
    const card = page.getByTestId("hosting-dir-youtube"), setUp = page.getByTestId("hosting-dir-list-youtube");
    await card.waitFor();
    await card.scrollIntoViewIfNeeded();
    await page.waitForTimeout(300);
    const cb = await card.boundingBox(), nb = await page.getByTestId("hosting-dir-amazon").boundingBox();
    await shoot("show-on-youtube-6.webp", { area: { x: cb.x - 12, y: cb.y - 24, width: nb.x + nb.width - cb.x + 24, height: cb.height + 48 }, marks: await mark(setUp) });
    await shootPhone("show-on-youtube-6.webp", { around: card, marks: [setUp] });
    await setUp.click();
    const sec = page.getByTestId("hosting-youtube-section");
    await sec.waitFor();
    await sec.scrollIntoViewIfNeeded();
    await page.waitForTimeout(400);
    const area = async () => { const b = await sec.boundingBox(); const y = Math.max(0, b.y - 16); return { x: b.x - 16, y, width: b.width + 32, height: Math.min(800 - y, b.height + 32) }; };
    await shoot("show-on-youtube-3.webp", { area: await area(), marks: await mark(page.getByTestId("hosting-yt-pick-video"), page.getByTestId("hosting-yt-pick-audio")) });
    await shootPhone("show-on-youtube-3.webp", { around: page.getByTestId("hosting-yt-pick-video").locator(".."), marks: [page.getByTestId("hosting-yt-pick-video"), page.getByTestId("hosting-yt-pick-audio")] });
    await page.getByTestId("hosting-yt-pick-video").click();
    await page.waitForTimeout(800);
    await shoot("show-on-youtube-4.webp", { area: await area(), marks: await mark(page.getByTestId("hosting-yt-video")) });
    await shootPhone("show-on-youtube-4.webp", { around: page.getByTestId("hosting-yt-video"), marks: [page.getByTestId("hosting-yt-video")] });
    await page.getByTestId("hosting-yt-pick-audio").click();
    await page.waitForTimeout(800);
    // Audio only opens its steps by itself: the feed's Copy button and the YouTube Studio link.
    const copy = sec.getByRole("button", { name: /^Copy/ }).first();
    await copy.waitFor();
    await shoot("show-on-youtube-5.webp", { area: await area(), marks: await mark(copy, sec.getByRole("link", { name: /Open YouTube Studio/ }).first()) });
    await shootPhone("show-on-youtube-5.webp", { around: copy.locator("..").locator(".."), marks: [copy, sec.getByRole("link", { name: /Open YouTube Studio/ }).first()] });
  },
};

// ---- Email your fans --------------------------------------------------------------------------------------------
// Made-up fans on example.com, and the preview drawn by the server's own email code (render-email.mts).
const previewCache = new Map();
const emailPreview = (req) => {
  const body = req.postData() || "{}";
  if (!previewCache.has(body)) previewCache.set(body, execFileSync("npx", ["tsx", "scripts/help-shots/render-email.mts"], { input: body }).toString());
  return { __html: previewCache.get(body) };
};
let fanDraft = null;
const fanCampaign = (o) => ({ id: 77, subject: "", preheader: "", bodyText: "", status: "draft", scheduledFor: "", recipientCount: 0, sentCount: 0, sentAt: "", updatedAt: iso(0), ...o });
const emailFans = {
  slug: "email-your-fans",
  routes: {
    "GET /api/host/campaigns": () => ({ showName: "The Demo Show", pageUrl: "https://www.militaryvoices.io/thedemoshow", hasPage: true, audience: 214,
      sample: [{ email: "sam@example.com", name: "Sam" }, { email: "alex@example.com", name: "Alex" }],
      campaigns: [fanCampaign({ id: 70, subject: "Episode 12 is out: Coming home", status: "sent", recipientCount: 198, sentCount: 198, sentAt: iso(-6), opened: 121, clicked: 37 })] }),
    "POST /api/host/campaigns/preview": emailPreview,
    "POST /api/host/campaigns": (req) => { fanDraft = fanCampaign(JSON.parse(req.postData() || "{}")); return fanDraft; },
    "PUT /api/host/campaigns/*": (req) => { fanDraft = { ...fanDraft, ...JSON.parse(req.postData() || "{}") }; return fanDraft; },
    "POST /api/host/campaigns/*/test": { ok: true, to: "you" },
  },
  async shots({ page, go, mark, shoot, shootPhone }) {
    await go("/host/dashboard/fans");
    await page.getByTestId("fans-new").waitFor();
    const nav = page.locator('[data-testid^="nav-host-fans"]').first();
    await nav.evaluate((e) => e.scrollIntoView({ block: "center" }));
    await page.waitForTimeout(300);
    const vb = await nav.boundingBox();
    await shoot("email-your-fans-1.webp", { area: { x: 0, y: Math.max(0, Math.min(800 - 480, vb.y - 240)), width: 760, height: 480 }, marks: await mark(nav) });
    const nb = await page.getByTestId("fans-new").boundingBox();
    await shoot("email-your-fans-2.webp", { area: { x: Math.min(520, Math.max(0, nb.x - 360)), y: Math.max(0, nb.y - 120), width: 760, height: 300 }, marks: await mark(page.getByTestId("fans-new")) });
    await page.getByTestId("fans-new").click();
    await page.getByTestId("builder-start").waitFor();
    const start = page.getByTestId("builder-start"), sb = await start.boundingBox();
    await shoot("email-your-fans-3.webp", { area: { x: sb.x - 20, y: sb.y - 40, width: sb.width + 40, height: sb.height + 60 }, marks: await mark(...["note", "announce", "newsletter"].map((k) => page.getByTestId(`builder-starter-${k}`))) });
    await shootPhone("email-your-fans-3.webp", { around: start, marks: ["note", "announce", "newsletter"].map((k) => page.getByTestId(`builder-starter-${k}`)) });

    await page.getByTestId("builder-starter-note").click();
    await page.getByTestId("preview-phone").click();
    const subject = page.getByTestId("builder-subject"), words = page.getByTestId("rich-body").first();
    await subject.fill("Episode 13 is out Friday");
    await page.getByTestId("builder-preheader").fill("A Navy medic on her first year home");
    await words.click();
    await page.keyboard.press("Meta+ArrowDown");
    await page.keyboard.press("Enter");
    await page.keyboard.type("Thank you for listening this year. Episode 13 comes out Friday. A Navy medic tells us about her first year home, and what helped.");
    await page.waitForTimeout(3000);
    await page.evaluate(() => { document.activeElement?.blur(); window.scrollTo(0, 0); });
    await page.waitForTimeout(400);
    const first = page.getByTestId("rich-firstname").first();
    await shoot("email-your-fans-4.webp", { area: { x: 270, y: 0, width: 1010, height: 800 }, marks: await mark(subject, first, words) });
    await shootPhone("email-your-fans-4.webp", { around: page.getByTestId("block-text").first(), marks: [first, words] });

    const test = page.getByTestId("builder-test"), review = page.getByTestId("builder-review");
    await test.evaluate((e) => e.scrollIntoView({ block: "center" }));
    await page.waitForTimeout(500);
    const bar = { x: 520, y: 0, width: 760, height: 260 };
    await shoot("email-your-fans-5.webp", { area: bar, marks: await mark(test) });
    await shoot("email-your-fans-6.webp", { area: bar, marks: await mark(review) });
    await review.click();
    await page.getByTestId("review-send").waitFor();
    await page.waitForTimeout(500);
    const dlg = async () => { const d = await page.getByRole("dialog").boundingBox(); return { x: d.x - 40, y: Math.max(0, d.y - 24), width: d.width + 80, height: d.height + 48 }; };
    await shoot("email-your-fans-7.webp", { area: await dlg(), marks: await mark(page.getByTestId("review-send")) });
    await page.getByRole("dialog").getByRole("button", { name: "Schedule", exact: true }).click();
    const day = new Date(Date.now() + 2 * 86400_000), pad = (n) => String(n).padStart(2, "0");
    await page.getByTestId("review-when").fill(`${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}T09:00`);
    await page.waitForTimeout(300);
    await shoot("email-your-fans-8.webp", { area: await dlg(), marks: await mark(page.getByRole("dialog").getByRole("button", { name: "Schedule", exact: true }), page.getByTestId("review-when"), page.getByTestId("review-schedule")) });
  },
};

// ---- Put all your shows in one account ----------------------------------------------------------------------------
let showAdded = false;
const twoShows = () => { const h = hostedWithShow({ artworkUrl: "/__demo/cover1.png" }); const [a] = h.shows;
  return showAdded ? { ...h, shows: [a, { ...a, show: { ...a.show, id: 78, title: "The Second Demo Show", slug: "the-second-demo-show", artworkUrl: "/__demo/cover4.png" }, feedUrl: "https://www.militaryvoices.io/feed/the-second-demo-show.xml", episodes: [], missing: ["An episode"], stats: { ...a.stats, total: 0, last30: 0 } }] } : h; };
const addAShow = {
  slug: "add-a-show",
  routes: {
    "GET /api/host/hosting": () => twoShows(),
    "POST /api/host/hosting/setup/write": { titles: ["The Second Demo Show", "Demo Stories", "More from the Demo"], description: "A second show from the makers of The Demo Show: short conversations with military families about life between moves." },
    "POST /api/host/hosting/setup/artwork": { options: ["/__demo/cover4.png", "/__demo/cover5.png", "/__demo/cover6.png"] },
    "POST /api/host/hosting/shows": () => { showAdded = true; return { id: 78 }; },
  },
  async shots({ page, go, mark, shoot, shootPhone, settle }) {
    showAdded = false;
    await go("/host/dashboard/podcast");
    await shoot("add-a-show-1.webp", { area: NAV, marks: await mark(page.getByTestId("nav-host-podcast")) });
    const add = page.getByTestId("hosting-add-show");
    await shoot("add-a-show-2.webp", { area: { x: 270, y: 0, width: 760, height: 260 }, marks: await mark(add) });
    await shootPhone("add-a-show-2.webp", { around: add.locator("..").locator(".."), marks: [add] });
    await add.click();
    await settle();
    const start = page.getByTestId("setup-new");
    await start.waitFor();
    const sb = await start.boundingBox();
    await shoot("add-a-show-3.webp", { area: { x: 290, y: Math.max(0, sb.y - 210), width: 980, height: sb.height + 240 }, marks: await mark(start) });
    await start.click();
    await settle();
    for (const a of ["Short talks with military families about life between moves.", "Military spouses and families.", "I host it, with a guest each time."]) {
      await page.getByTestId("setup-answer").fill(a);
      await page.getByTestId("setup-next").click();
    }
    await page.getByRole("button", { name: "Every two weeks" }).click();
    await page.getByTestId("setup-next").click();
    await page.getByRole("button", { name: "Warm" }).click();
    await page.getByTestId("setup-next").click();
    await page.getByTestId("setup-title-option").first().waitFor();
    await page.getByTestId("setup-title-option").first().click();
    await settle();
    await shoot("add-a-show-4.webp", { area: page.getByTestId("podcast-setup-wizard"), marks: await mark(page.getByTestId("setup-title-option").first(), page.getByTestId("setup-next")) });
    await page.getByTestId("setup-next").click();
    await page.getByTestId("setup-desc").waitFor();
    await page.getByTestId("setup-next").click();
    await page.getByTestId("setup-covers").waitFor();
    await page.getByTestId("setup-covers").getByRole("radio").first().click();
    await settle();
    await shoot("add-a-show-5.webp", { area: page.getByTestId("podcast-setup-wizard"), marks: await mark(page.getByTestId("setup-covers").getByRole("radio").first(), page.getByTestId("setup-create")) });
    await shootPhone("add-a-show-5.webp", { around: page.getByTestId("setup-covers"), marks: [page.getByTestId("setup-covers").getByRole("radio").first()] });
    await page.getByTestId("setup-create").click();
    const done = page.getByTestId("setup-go-show");
    await done.waitFor();
    await settle();
    await shoot("add-a-show-6.webp", { area: page.getByTestId("podcast-setup-ready"), marks: await mark(done) });
    await done.click();
    const all = page.getByTestId("hosting-all-shows");
    await all.waitFor();
    await settle();
    await shoot("add-a-show-7.webp", { area: { x: 270, y: 0, width: 760, height: 260 }, marks: await mark(all) });
    await all.click();
    const cards = page.getByTestId("hosting-shows");
    await cards.waitFor();
    await settle();
    await shoot("add-a-show-8.webp", { area: { x: 270, y: 0, width: 1010, height: 480 }, marks: await mark(page.getByTestId("hosting-show-77"), page.getByTestId("hosting-show-78")) });
    await shootPhone("add-a-show-8.webp", { around: cards, marks: [page.getByTestId("hosting-show-77"), page.getByTestId("hosting-show-78")] });
  },
};

// ---- Change your show's cover or host names -----------------------------------------------------------------------
let coverNow = "/__demo/cover1.png";
const changeCover = {
  slug: "change-cover-or-hosts",
  routes: {
    "GET /api/host/hosting": () => hostedWithShow({ artworkUrl: coverNow, author: "Demo Host", ownerEmail: DEMO_EMAIL }),
    "POST /api/host/hosting/shows/*/artwork": () => { coverNow = "/__demo/cover2.png"; return { ok: true }; },
    "PATCH /api/host/hosting/shows/*": { ok: true },
  },
  async shots({ page, go, mark, shoot, shootPhone, settle }) {
    coverNow = "/__demo/cover1.png";
    await go("/host/dashboard/podcast");
    await shoot("change-cover-or-hosts-1.webp", { area: NAV, marks: await mark(page.getByTestId("nav-host-podcast")) });
    const settings = page.getByRole("tab", { name: /^Settings/ });
    await shoot("change-cover-or-hosts-2.webp", { area: { x: 270, y: 0, width: 760, height: 260 }, marks: await mark(settings) });
    await settings.click();
    const tab = page.getByRole("tab", { name: "Show details" });
    await tab.waitFor();
    await settle();
    const tb = await tab.boundingBox();
    await shoot("change-cover-or-hosts-3.webp", { area: { x: 270, y: Math.max(0, tb.y - 82), width: 760, height: 230 }, marks: await mark(tab) });
    await tab.click();
    const change = page.getByTestId("hosting-change-cover");
    await change.waitFor();
    await change.evaluate((e) => e.scrollIntoView({ block: "center" }));
    await page.waitForTimeout(400);
    const cb = await page.getByTestId("hosting-details-cover").boundingBox();
    await shoot("change-cover-or-hosts-4.webp", { area: { x: cb.x - 30, y: Math.max(0, cb.y - 70), width: 760, height: cb.height + 100 }, marks: await mark(change) });
    // Big enough for Apple (1400 and up), drawn here from the demo cover.
    const big = await sharp(join(tmpdir(), "mv-help-shots", "cover2.png")).resize(1600, 1600).png().toBuffer();
    await page.locator("#hosting-art-input-77").setInputFiles({ name: "new-cover.png", mimeType: "image/png", buffer: big });
    const use = page.getByTestId("button-crop-use");
    await use.waitFor();
    await page.waitForTimeout(900);
    const d = await page.getByRole("dialog").boundingBox();
    await shoot("change-cover-or-hosts-5.webp", { area: { x: d.x - 40, y: Math.max(0, d.y - 24), width: d.width + 80, height: Math.min(800, d.height + 48) }, marks: await mark(use) });
    await use.click();
    await use.waitFor({ state: "detached" });
    await settle();
    const names = page.getByLabel("Host or author");
    await names.fill("Demo Host and Demo Co-host");
    const save = page.getByTestId("hosting-details-save");
    await names.evaluate((e) => e.scrollIntoView({ block: "center" }));
    await page.waitForTimeout(400);
    const nb = await names.boundingBox();
    await shoot("change-cover-or-hosts-6.webp", { area: { x: nb.x - 40, y: nb.y - 150, width: 720, height: 290 }, marks: await mark(names.locator("..")) });
    await shootPhone("change-cover-or-hosts-6.webp", { around: names.locator(".."), marks: [names.locator("..")] });
    await save.evaluate((e) => e.scrollIntoView({ block: "center" }));
    await page.waitForTimeout(400);
    const vb = await save.boundingBox();
    await shoot("change-cover-or-hosts-7.webp", { area: { x: Math.min(520, vb.x - 660), y: Math.max(0, vb.y - 170), width: 760, height: 250 }, marks: await mark(save) });
  },
};

// ---- Fix a misspelled name ----------------------------------------------------------------------------------------
// A made-up name, so no real guest is shown.
const fixAName = {
  slug: "fix-a-name",
  routes: {
    "GET /api/host/hosting": () => { const h = hostedWithShow({ artworkUrl: "/__demo/cover1.png" }); h.shows[0].episodes = h.shows[0].episodes.map((e, i) => (i ? e : { ...e, recordingId: 601, guest: "Demowitz" })); return h; },
    "GET /api/host/spellings/on": { on: false },
    "POST /api/host/recordings/*/fix-name": (req) => {
      const b = JSON.parse(req.postData() || "{}");
      if (!b.variants) return { candidates: [
        { spelling: "Demovitz", count: 6, at: "0:42", snippet: "I'm here with Demovitz, who served as a Navy medic", likely: true },
        { spelling: "Demowits", count: 3, at: "12:08", snippet: "and Demowits, what was that first week like", likely: true },
        { spelling: "Demo", count: 2, at: "0:03", snippet: "welcome back to The Demo Show", likely: false }] };
      return { published: true, counts: { transcript: 9, title: 0, notes: 2, guest: 0, captions: 3 }, changed: 14, titleBefore: "", titleAfter: "", remakeCredits: 0,
        clips: [{ id: 701, title: "The first week home", burned: true, posts: [] }, { id: 702, title: "What helped most", burned: true, posts: [] }] };
    },
  },
  async shots({ page, go, mark, shoot, shootPhone, settle }) {
    await go("/host/dashboard/podcast");
    await shoot("fix-a-name-1.webp", { area: NAV, marks: await mark(page.getByTestId("nav-host-podcast")) });
    const row = page.getByTestId("hosting-episode-503");
    const title = row.getByText("Episode 12: Coming home").first();
    const edit = row.getByText("Edit", { exact: true });
    await row.scrollIntoViewIfNeeded();
    const rb = await row.boundingBox();
    await shoot("fix-a-name-2.webp", { area: { x: 270, y: Math.max(0, rb.y - 130), width: 1010, height: 320 }, marks: await mark(edit) });
    await shootPhone("fix-a-name-2.webp", { around: row, marks: [edit] });
    await title.click();
    const fix = page.getByTestId("episode-fix-name");
    await fix.waitFor();
    await settle();
    await fix.evaluate((e) => e.scrollIntoView({ block: "center" }));
    await page.waitForTimeout(400);
    const fb = await fix.boundingBox();
    await shoot("fix-a-name-3.webp", { area: { x: Math.min(520, Math.max(0, fb.x - 440)), y: Math.max(0, fb.y - 160), width: 760, height: 320 }, marks: await mark(fix) });
    await fix.click();
    const dlg = page.getByTestId("fix-name-dialog");
    await dlg.waitFor();
    await page.waitForTimeout(500);
    const area = async () => { const b = await dlg.boundingBox(); const y = Math.max(0, b.y - 24); return { x: b.x - 60, y, width: b.width + 120, height: Math.min(800 - y, b.height + 48) }; };
    const find = page.getByTestId("fix-name-find");
    await shoot("fix-a-name-4.webp", { area: await area(), marks: await mark(page.getByTestId("fix-name-to"), find) });
    await find.click();
    const show = page.getByTestId("fix-name-show");
    await show.waitFor();
    await page.waitForTimeout(400);
    const boxes = [page.locator("#fix-name-v-Demovitz"), page.locator("#fix-name-v-Demowits")];
    await shoot("fix-a-name-5.webp", { area: await area(), marks: await mark(...boxes, show) });
    await shootPhone("fix-a-name-5.webp", { around: page.getByTestId("fix-name-found"), marks: boxes });
    await show.click();
    const apply = page.getByTestId("fix-name-apply");
    await apply.waitFor();
    await page.waitForTimeout(400);
    await shoot("fix-a-name-6.webp", { area: await area(), marks: await mark(page.getByTestId("fix-name-clips")) });
    await shootPhone("fix-a-name-6.webp", { around: page.getByTestId("fix-name-clips"), marks: [page.getByTestId("fix-name-clips")] });
    await shoot("fix-a-name-7.webp", { area: await area(), marks: await mark(apply) });
  },
};

// ---- Get your notes and media ready before a show -----------------------------------------------------------------
let stNotes = "", stScripts = [], stVideos = [];
const script = (id, name, text) => ({ id, name, text, at: iso(-1) });
const getReady = {
  slug: "get-your-studio-ready",
  livekit: true,
  routes: {
    "GET /api/host/my-studio": () => studio,
    "POST /api/host/my-studio/token": cohostStudio.routes["POST /api/host/my-studio/token"],
    ...stageRoutes(() => ({ look: { ...scenesLook.look, videos: stVideos } })),
    // Each saved studio keeps its own notes: the server says which one the room is in (server/studioNotes.ts).
    "GET /api/host/my-studio/notes": () => ({ text: stNotes, at: iso(0), setup: "s1", active: "s1" }),
    "PUT /api/host/my-studio/notes": (req) => { stNotes = JSON.parse(req.postData() || "{}").text ?? ""; return { text: stNotes, at: iso(0), setup: "s1", active: "s1" }; },
    // One guest with a brief, for the list under the saved scripts.
    "GET /api/host/guest-brief-allowance": { on: true, left: 3 },
    "GET /api/host/guest-briefs": () => ({ intro: true, guests: [{ inviteId: 1, bookingId: null, name: "Demo Guest", whenIso: iso(2), intro: "", brief: { id: 1, status: "done", guestName: "Demo Guest", notes: "Demo Guest was a Navy medic.\n\nAsk about the first year home.", error: "", left: null, result: null } }] }),
    "GET /api/host/my-studio/scripts": () => ({ scripts: stScripts }),
    // One script at a time, by its id (23 Dec).
    "PUT /api/host/my-studio/scripts/*": (req) => {
      const id = new URL(req.url()).pathname.split("/").pop(), b = JSON.parse(req.postData() || "{}");
      stScripts = [{ id, name: b.name, text: b.text, at: iso(0) }, ...stScripts.filter((x) => x.id !== id)];
      return { scripts: stScripts };
    },
  },
  async shots({ page, go, mark, shoot }) {
    stNotes = ""; stVideos = [];
    stScripts = [script("a1", "Second Demo Show: opening", "Welcome to The Second Demo Show."), script("a2", "Sponsor read", "This episode is brought to you by our demo sponsor.")];
    await go("/host/dashboard/studio");
    await shoot("get-your-studio-ready-1.webp", { area: { x: 280, y: 0, width: 1000, height: 360 }, marks: await mark(page.getByTestId("saved-studio-open")) });
    await go("/my-studio");
    const enter = page.getByRole("button", { name: /Enter studio/ });
    await enter.waitFor();
    await page.waitForTimeout(1500); // the check starts a moment after the page
    await page.getByText("Checking your picture").waitFor({ state: "detached", timeout: 15000 }).catch(() => {});
    await page.waitForTimeout(800);
    await shoot("get-your-studio-ready-2.webp", { area: { x: 70, y: 90, width: 1140, height: 470 }, marks: await mark(enter) });
    await enter.click();
    await page.getByTestId("my-studio-live").waitFor({ timeout: 20000 });
    await page.waitForTimeout(3500);
    await page.getByRole("button", { name: "Got it" }).click().catch(() => {});
    await page.waitForTimeout(300);

    const right = { x: 700, y: 40, width: 580, height: 520 };
    await page.getByTestId("rail-notes").click();
    const box = page.getByTestId("studio-notes");
    await box.waitFor();
    await box.fill("Welcome to The Demo Show.\n\nToday: a Navy medic on her first year home.\n\nFirst question: what do you remember about the day you came home?");
    await page.waitForTimeout(1500);
    await shoot("get-your-studio-ready-3.webp", { area: { ...right, height: 620 }, marks: await mark(page.getByTestId("rail-notes"), box) });

    await page.getByTestId("script-save-as").click();
    const name = page.getByTestId("script-name");
    await name.fill("Episode 13");
    await page.waitForTimeout(300);
    await shoot("get-your-studio-ready-4.webp", { area: right, marks: await mark(name, page.getByTestId("script-save-new")) });
    await page.getByTestId("script-save-new").click();
    await page.getByTestId("script-saved").waitFor();
    // With no script open the button reads "Scripts" and a count, as it does the next time they want one.
    await page.getByTestId("scripts-open").click();
    await page.getByTestId("script-new").click();
    await page.getByTestId("scripts-open").getByText("Scripts").waitFor();
    await page.waitForTimeout(400);
    await page.getByTestId("scripts-open").click();
    await page.getByTestId("scripts-menu").waitFor();
    await page.waitForTimeout(400);
    await shoot("get-your-studio-ready-5.webp", { area: { ...right, height: 660 }, marks: await mark(page.getByTestId("scripts-open"), page.getByTestId("scripts-menu").getByText("Episode 13")) });
    await page.getByTestId("scripts-menu").getByText("Episode 13").click(); // and it's back in the notes
    await page.getByTestId("script-saved").waitFor();
    await page.waitForTimeout(300);
    const sw = page.getByTestId("prompter-switch");
    await sw.click();
    await page.waitForTimeout(900);
    await shoot("get-your-studio-ready-6.webp", { area: { x: 200, y: 40, width: 1080, height: 600 }, marks: await mark(sw) });
    await sw.click();
    await page.getByRole("navigation", { name: "Panels" }).getByRole("button", { name: "Media" }).click();
    const up = page.getByTestId("upload-video");
    await up.waitFor();
    await up.evaluate((e) => e.scrollIntoView({ block: "center" }));
    await page.waitForTimeout(400);
    const near = async (l) => { const b = await l.boundingBox(); return { ...right, y: Math.max(0, Math.min(800 - 460, b.y - 230)), height: 460 }; };
    await shoot("get-your-studio-ready-7.webp", { area: await near(up), marks: await mark(page.getByRole("navigation", { name: "Panels" }).getByRole("button", { name: "Media" }), up) });
    await up.click();
    const tick = page.getByTestId("rights-tick");
    await tick.check();
    const pick = page.getByTestId("upload-video-rights").getByRole("button", { name: "Choose a file" });
    await page.waitForTimeout(300);
    await shoot("get-your-studio-ready-8.webp", { area: await near(pick), marks: await mark(tick, pick) });
  },
};

// ---- Save your guest questions as a template ----------------------------------------------------------------------
let tpls = [];
const questionTemplate = {
  slug: "save-guest-questions",
  routes: {
    ...inviteAGuest.routes,
    "GET /api/host/guest-invites": [],
    "GET /api/host/guest-invite-templates": () => tpls,
    "POST /api/host/guest-invite-templates": (req) => { const t = { ...JSON.parse(req.postData() || "{}"), id: 9, updatedAt: iso(0) }; tpls = [t]; return t; },
  },
  async shots({ page, go, mark, shoot, shootPhone }) {
    tpls = [];
    await go("/host/dashboard/guests");
    await shoot("save-guest-questions-1.webp", { area: { ...NAV, height: 500 }, marks: await mark(page.getByTestId("nav-host-booking")) });
    const add = page.getByTestId("invite-add-questions");
    await add.evaluate((e) => e.scrollIntoView({ block: "center" }));
    await page.waitForTimeout(400);
    const ab = await add.boundingBox();
    await shoot("save-guest-questions-2.webp", { area: { x: 300, y: Math.max(0, ab.y - 160), width: 780, height: 260 }, marks: await mark(add) });
    await add.click();
    const qs = page.getByTestId("guest-invite-questions");
    for (const [i, t] of ["What first drew you to serve?", "What do you wish people knew about coming home?", "Is there anything you'd rather not talk about?"].entries()) {
      if (i) await page.getByTestId("guest-invite-add-question").click();
      await qs.locator("textarea, input").nth(i).fill(t);
    }
    await page.evaluate(() => document.activeElement?.blur());
    await qs.evaluate((e) => e.scrollIntoView({ block: "center" }));
    await page.waitForTimeout(400);
    const boxes = [0, 1, 2].map((i) => qs.locator("textarea, input").nth(i));
    await shoot("save-guest-questions-3.webp", { marks: await mark(...boxes, page.getByTestId("guest-invite-add-question")), area: qs });
    await shootPhone("save-guest-questions-3.webp", { around: qs, marks: [...boxes, page.getByTestId("guest-invite-add-question")] });
    const save = page.getByTestId("invite-questions-template");
    await shoot("save-guest-questions-4.webp", { area: qs, marks: await mark(save) });
    await save.click();
    const nm = page.getByTestId("invite-template-name");
    await nm.fill("My usual questions");
    await page.waitForTimeout(400);
    const d = await page.getByTestId("invite-template-save").boundingBox();
    const yes = page.getByTestId("invite-template-save-yes");
    await shoot("save-guest-questions-5.webp", { area: { x: d.x - 60, y: d.y - 24, width: d.width + 120, height: d.height + 48 }, marks: await mark(nm, yes) });
    await yes.click();
    await page.getByTestId("invite-questions-in-template").waitFor();
    await go("/host/dashboard/guests");
    await page.getByText("Start a new invite").click();
    await page.waitForTimeout(500);
    const menu = page.getByTestId("invite-template-menu");
    await menu.click();
    const item = page.getByTestId("invite-template-use-9");
    await item.waitFor();
    await page.waitForTimeout(400);
    const mb = await menu.boundingBox();
    await shoot("save-guest-questions-6.webp", { area: { x: 300, y: Math.max(0, mb.y - 110), width: 780, height: 330 }, marks: await mark(menu, item) });
  },
};

// ---- Pick a clip's thumbnail ---------------------------------------------------------------------------------------
const pickThumbnail = {
  slug: "pick-a-clip-thumbnail",
  routes: {
    ...postAClip.routes,
    "GET /api/host/clips": postAClip.routes["GET /api/host/clips"].map((c, i) => withPicture(i ? c : { ...c, startSec: 0, endSec: 16 })),
    "GET /api/host/clips/901/band": { file: "band.png" },
    "GET /api/host/clips/*/source": { url: "/api/__demo-clip", start: 0, end: 16, people: null, cuts: null, view: null, auto: null, framing: {}, thumbs: {}, past: true },
  },
  async shots({ page, go, mark, shoot, shootPhone }) {
    const n = (i) => `pick-a-clip-thumbnail-${i}.webp`;
    await go("/host/dashboard/clips");
    const more = page.getByTestId("clip-more-901");
    await more.waitFor();
    await page.getByTestId("clip-picture-img-901").waitFor();
    await shoot(n(1), { area: { ...NAV, y: 120, height: 560 }, marks: await mark(page.locator('[data-testid^="nav-host-clips"]').first()) });
    const pb = await more.boundingBox();
    await shoot(n(2), { area: { x: 270, y: Math.max(0, pb.y - 330), width: 760, height: 330 + pb.height + 50 }, marks: await mark(more) });
    await (await editClipMenu({ page, mark, shoot })).click();
    const win = page.getByTestId("edit-clip"), tab = page.getByTestId("edit-clip-tab-thumb"), strip = page.getByTestId("clip-picture-strip"), pics = strip.locator("img");
    await tab.click();
    await pics.nth(8).waitFor();
    await page.waitForTimeout(700);
    const both2 = async (i, marks, around = marks[0]) => { await shoot(n(i), { area: win, marks: await mark(...marks) }); await shootPhone(n(i), { around, marks }); };
    await both2(3, [tab]);
    { const b = await strip.boundingBox(); await page.mouse.click(b.x + b.width * 0.35, b.y + b.height / 2); }
    await page.waitForTimeout(600);
    await both2(4, [strip]);
    const back = page.getByTestId("clip-picture-earlier"), on = page.getByTestId("clip-picture-later");
    await on.click();
    await page.waitForTimeout(600);
    await both2(5, [back, on], page.getByTestId("clip-picture-slider"));
    await both2(6, [page.getByTestId("edit-clip-save")]);
  },
};

// ---- Move or zoom the picture in a clip ------------------------------------------------------------------------------
const adjustThumbnail = {
  slug: "adjust-a-clip-thumbnail",
  routes: editClipRoutes,
  async shots({ page, go, mark, shoot, shootPhone }) {
    const n = (i) => `adjust-a-clip-thumbnail-${i}.webp`;
    await go("/host/dashboard/clips");
    await page.getByTestId("clip-more-901").waitFor();
    await page.getByTestId("clip-picture-img-901").waitFor();
    await shoot(n(1), { area: { ...NAV, y: 120, height: 560 }, marks: await mark(page.locator('[data-testid^="nav-host-clips"]').first()) });
    await (await editClipMenu({ page, mark, shoot }, n(2))).click();
    const win = page.getByTestId("edit-clip"), tab = page.getByTestId("edit-clip-tab-picture"), zoom = page.getByTestId("clip-adjust-zoom");
    await tab.click();
    await page.getByTestId("clip-adjust-person-0").waitFor();
    await page.waitForTimeout(1500);
    const both2 = async (i, marks, around = marks[0]) => { await shoot(n(i), { area: win, marks: await mark(...marks) }); await shootPhone(n(i), { around, marks }); };
    await both2(3, [tab]);
    await both2(4, [page.getByTestId("clip-picture-shape-vertical").locator("xpath=..")]);
    await both2(5, [page.getByTestId("clip-adjust-who-0").locator("xpath=..")]);
    // Drag each person down until their head is in the picture.
    const down = async (i) => {
      await page.getByTestId(`clip-adjust-who-${i}`).click();
      const b = await page.getByTestId(`clip-adjust-person-${i}`).boundingBox();
      await page.mouse.move(b.x + b.width / 2, b.y + 30);
      await page.mouse.down();
      await page.mouse.move(b.x + b.width / 2, b.y + 30 + b.height * 0.42, { steps: 12 });
      await page.mouse.up();
      await page.mouse.move(2, 2);
      await page.waitForTimeout(500);
    };
    await down(0);
    await both2(6, [page.getByTestId("clip-adjust-person-0"), page.getByTestId("clip-move-up").locator("xpath=..")], page.getByTestId("clip-move-up"));
    await down(1);
    await both2(7, [zoom.locator("xpath=..")]);
    await both2(8, [page.getByTestId("edit-clip-save")]);
  },
};

// ---- Find your event and your time slot ---------------------------------------------------------------------------
// An evening event nine days out, 6 PM to 10 PM Eastern in half hours; the demo host is on at 7:30.
const showDay = (() => { const d = new Date(Date.now() + 9 * 86400000); return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 23, 0)).toISOString(); })();
const demoEvent = { ...event, id: 7, slug: "demo-event", name: "Demo Veterans Podcast Night", startAtUtc: showDay, durationHours: 4, slotMinutes: 30, closed: false, isFeatured: false, kind: "lineup" };
const demoShow = { eventId: 7, showName: "The Demo Show", showFormat: "live", recordingUrl: "", interviewNeed: "", description: "", imageUrl: "", guests: "" };
let mySlot = 3;
const others = [[0, "Second Demo Show", "Demo Guest"], [1, "Demo Coffee Hour", "Co-host"], [4, "The Demo Debrief", "Demo Host Two"], [6, "Demo Family Hour", "Demo Host Three"]];
const seat = (slotIndex, podcastName, hostName, id) => ({ id, eventId: 7, slotIndex, podcastName, hostName, status: "confirmed", photoUrl: "", createdAt: iso(-48) });
const findYourSlot = {
  slug: "find-your-time-slot",
  routes: {
    "GET /api/host/events": () => [{ event: demoEvent, show: demoShow, slotIndex: mySlot, signupId: mySlot == null ? null : 900 }],
    "GET /api/host/shows/7": () => demoShow,
    "GET /api/signups": () => [...others.map(([i, p, h]) => seat(i, p, h, 800 + i)), ...(mySlot == null ? [] : [seat(mySlot, "The Demo Show", "Demo Host", 900)])],
    "GET /api/host/cohost": { isCohost: false, studioHost: false, handoffs: [] },
    "GET /api/host/cohost-slots/7": { blocks: [] },
    "GET /api/host/campaign": { posts: [] },
    "DELETE /api/host/signups/900": () => { mySlot = null; return { ok: true }; },
  },
  async shots({ page, go, mark, shoot, shootPhone }) {
    mySlot = 3;
    await go("/host/dashboard/my-events");
    const nav = page.getByTestId("nav-host-myevents");
    await nav.evaluate((e) => e.scrollIntoView({ block: "center" }));
    await page.waitForTimeout(300);
    const nb = await nav.boundingBox();
    await shoot("find-your-time-slot-1.webp", { area: { ...NAV, y: Math.max(0, nb.y - 240) }, marks: await mark(nav) });
    const inBox = page.getByTestId("my-events-in");
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(300);
    const ib = await inBox.boundingBox();
    const openIt = inBox.getByText("Open", { exact: true });
    await shoot("find-your-time-slot-2.webp", { area: { x: ib.x - 24, y: Math.max(0, ib.y - 90), width: ib.width + 48, height: 300 }, marks: await mark(openIt) });
    await shootPhone("find-your-time-slot-2.webp", { around: inBox, marks: [openIt] });
    await openIt.click();
    const dash = page.getByTestId("event-dashboard");
    await dash.waitFor();
    await page.waitForTimeout(600);
    const db = await dash.boundingBox();
    const when = dash.locator("span.rounded-full", { hasText: /\d:\d\d/ }).first();
    await shoot("find-your-time-slot-3.webp", { area: { x: db.x - 16, y: db.y - 34, width: db.width + 32, height: 330 }, marks: await mark(when) });
    await shootPhone("find-your-time-slot-3.webp", { around: when, marks: [when] });
    const green = page.getByTestId("event-door-greenroom");
    await shoot("find-your-time-slot-4.webp", { area: { x: db.x - 16, y: db.y + 120, width: db.width + 32, height: 330 }, marks: await mark(green) });
    const give = page.getByRole("button", { name: "Give up this time" });
    const strip = page.getByTestId("event-strip"), sb = await strip.boundingBox();
    await shoot("find-your-time-slot-5.webp", { area: { x: sb.x - 16, y: sb.y - 150, width: sb.width + 32, height: 260 }, marks: await mark(give) });
    await shootPhone("find-your-time-slot-5.webp", { around: strip, marks: [give] });
    await give.click();
    const yes = page.getByTestId("button-remove-slot");
    await yes.waitFor();
    await page.waitForTimeout(400);
    await shoot("find-your-time-slot-6.webp", { area: page.getByRole("alertdialog"), marks: await mark(yes) });
    await shootPhone("find-your-time-slot-6.webp", { around: page.getByRole("alertdialog"), marks: [yes] });
    await yes.click();
    await page.mouse.move(4, 4);
    const free = page.getByTestId("button-take-slot-5");
    await free.waitFor();
    await page.waitForTimeout(6000); // the "Time given up" note goes
    await page.getByRole("heading", { name: "Choose a time" }).evaluate((e) => e.scrollIntoView({ block: "start" }));
    await page.evaluate(() => window.scrollBy(0, -90));
    await page.waitForTimeout(400);
    const hb = await page.getByRole("heading", { name: "Choose a time" }).boundingBox();
    await shoot("find-your-time-slot-7.webp", { area: { x: hb.x - 24, y: hb.y - 20, width: 960, height: 480 }, marks: await mark(free) });
    await shootPhone("find-your-time-slot-7.webp", { around: free, marks: [free] });
  },
};

export const ARTICLES = [hostYourPodcast, adjustThumbnail, inviteAGuest, clipsWithCaptions, connectYoutube, postAClip, recordInYourStudio, changeYourPlan, findAGuest,
  listOnApple, uploadAVideo, editSmartlink, connectZoom, podcastStats, editYourEpisode, putBackDeleted, cohostStudio, youtubeStreamKey, musicIntroOutro, goLive, facebookLive, switchScenes, bookingPage, trimAClip, credits, sendARecording, takeDown, showOnYoutube, emailFans, addAShow, changeCover, fixAName, getReady, questionTemplate, findYourSlot, pickThumbnail];
