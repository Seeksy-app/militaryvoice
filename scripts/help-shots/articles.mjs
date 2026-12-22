// How each help article's screenshots are taken: the clicks through the real screens, what to mark, and what to crop.
// File names match the `shot` of each step in client/src/lib/helpGuides.ts. Extra /api answers for one article go in
// its `routes` (on top of fixtures.mjs).
import { AccessToken } from "livekit-server-sdk";
import { DEMO_EMAIL, iso, studio, routes as base } from "./fixtures.mjs";

const NAV = { x: 0, y: 0, width: 760, height: 480 };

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
const waiting = { ...answered, id: 42, guestName: "Second Guest", guestEmail: "second@example.com", status: "invited", answers: {}, answeredAt: "", whenIso: iso(12) };

// The list fills only for the last step, so the earlier shots don't carry its "answered your questions" banner.
let invitesSent = false;
const inviteAGuest = {
  slug: "invite-a-guest",
  routes: {
    "GET /api/host/guest-invites": () => (invitesSent ? [answered, waiting] : []),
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
    await go("/host/dashboard/guests");

    await page.getByTestId("invite-sub-list").click();
    await page.getByTestId("guest-invites-list").waitFor();
    await page.waitForTimeout(300);
    await shoot("invite-a-guest-7.webp", { area: { x: 270, y: 0, width: 1010, height: 360 }, marks: await mark(page.getByTestId(`invite-answers-${answered.id}`)) });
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
  source: "", editShapes: "", editError: "", editAt: "", captionStyle: "", editLayout: "", folderId: 0, createdAt: iso(-1),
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
    const item = page.getByRole("menuitem", { name: "Edit text and captions" });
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

// ---- Post a clip to social media ---------------------------------------------------------------------------------
const postAClip = {
  slug: "post-a-clip",
  routes: {
    "GET /api/host/recordings": allRecs.slice(2),
    "GET /api/host/clips": [clip(901, "Why I almost didn't come home", 210), clip(902, "The letter that changed everything", 640), clip(903, "What I'd tell my younger self", 1320)],
    "GET /api/host/social": { configured: true, accounts: [{ platform: "instagram", username: "thedemoshow", displayName: "The Demo Show" }, { platform: "tiktok", username: "thedemoshow", displayName: "The Demo Show" }, { platform: "youtube", username: "TheDemoShow", displayName: "The Demo Show" }, { platform: "facebook", username: "thedemoshow", displayName: "The Demo Show" }] },
    "GET /api/host/social/queue": { slots: [{ datetime_utc: iso(1), available: true, is_full: false }], next: iso(1) },
    "GET /api/host/recordings/*/post-info": { seconds: 42, linkedin: { ok: true, why: "" } },
    "GET /api/host/clips/*/video": { file: "clip.mp4" },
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
      at.addGrant({ room: "studio-501", roomJoin: true, canPublish: true, canSubscribe: true, canPublishData: true, roomAdmin: true });
      return { url: "ws://127.0.0.1:7880", token: await at.toJwt(), name: "Demo Host" };
    },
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

export const ARTICLES = [hostYourPodcast, inviteAGuest, clipsWithCaptions, connectYoutube, postAClip, recordInYourStudio, changeYourPlan, findAGuest];
