// How each help article's screenshots are taken: the clicks through the real screens, what to mark, and what to crop.
// File names match the `shot` of each step in client/src/lib/helpGuides.ts. Extra /api answers for one article go in
// its `routes` (on top of fixtures.mjs).
import { DEMO_EMAIL, iso } from "./fixtures.mjs";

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

export const ARTICLES = [hostYourPodcast, inviteAGuest, clipsWithCaptions];
