import { AsyncLocalStorage } from "node:async_hooks";
// Upload-Post integration (https://docs.upload-post.com). Two things happen
// here. First, the hosted "connect your social accounts" flow: each podcaster
// gets an Upload-Post *user profile*, we send them to a short-lived connect
// URL, and when they come back we read which accounts they linked and show
// those on their public cards. Second, publishing a finished session to those
// accounts — only ever when the podcaster themselves presses the button.
//
// Requires UPLOAD_POST_API_KEY. When it's unset every call reports
// "not configured" and the UI hides the feature instead of erroring.

const API_KEY = process.env.UPLOAD_POST_API_KEY;
const BASE = "https://api.upload-post.com/api";

export const SOCIAL_PLATFORMS = [
  "instagram",
  "tiktok",
  "youtube",
  "x",
  "linkedin",
  "facebook",
  "threads",
] as const;
export type SocialPlatform = (typeof SOCIAL_PLATFORMS)[number];

export interface SocialAccount {
  platform: SocialPlatform;
  username: string; // handle without @ when we can tell
  displayName: string;
  url: string; // best-effort public profile URL ("" if we can't build one)
  image: string; // avatar URL from the platform, if provided
  followers?: number; // from /analytics when the platform reports it
  /** LinkedIn: the company page posts go out as (Upload-Post's pin); unset = personal profile. */
  pageId?: string;
  /** LinkedIn: how many company pages this login manages (0 hides the picker). */
  pages?: number;
}

export function isUploadPostConfigured(): boolean {
  return !!API_KEY;
}

// "Profile gone" (PM, 30 Nov): an account still names an Upload-Post profile that no longer exists there (mv-16,
// mv-1, mv-18), so our saved copy showed its accounts as connected and a post came back "Username not associated
// with any profile". The accounts read answers reconnect: true and a post answers with this sentence instead.
// Nothing on our side is cleared: Connect remakes the profile under the same name (ensureUploadPostProfile).
export const RECONNECT_MESSAGE = "Your social accounts need reconnecting. Press Connect and link them again, then post.";

/** Upload-Post's way of saying that profile doesn't exist. */
export function isProfileGoneError(status: number | undefined, message: string): boolean {
  return /not associated with any profile|profile not found/i.test(message) && (status === 400 || status === 404 || status === undefined);
}

/** A thrown error that means the profile is gone; routes answer it with reconnect: true. */
export function profileGone(err: unknown): boolean {
  return (err as { code?: string } | null)?.code === "PROFILE_GONE";
}

function goneError(status: number): Error {
  return Object.assign(new Error(RECONNECT_MESSAGE), { status, code: "PROFILE_GONE" });
}

const profileSeen = new Map<string, { exists: boolean; at: number }>();
/**
 * Does this Upload-Post profile still exist? Remembered for 5 minutes. Only a clear "not found" counts as gone;
 * an outage or any other answer reads as "exists", so a blip never tells anyone to reconnect.
 */
export async function uploadPostProfileExists(username: string): Promise<boolean> {
  if (!API_KEY || !username) return true;
  const hit = profileSeen.get(username);
  // "Gone" for a minute only: once they press Connect the profile is back, on whichever instance answers next.
  if (hit && Date.now() - hit.at < (hit.exists ? 5 * 60_000 : 60_000)) return hit.exists;
  let exists = true;
  try {
    const res = await fetch(`${BASE}/uploadposts/users/${encodeURIComponent(username)}`, { headers: { Authorization: `Apikey ${API_KEY}` } });
    if (!res.ok) exists = !isProfileGoneError(res.status, await res.text().catch(() => ""));
  } catch {
    exists = true;
  }
  profileSeen.set(username, { exists, at: Date.now() });
  return exists;
}

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  if (!API_KEY) throw new Error("Upload-Post is not configured (UPLOAD_POST_API_KEY missing).");
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      Authorization: `Apikey ${API_KEY}`,
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json: any = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    /* non-JSON error body */
  }
  if (!res.ok) {
    const msg = json?.message || json?.error || text || res.statusText;
    const err = new Error(`Upload-Post ${method} ${path} failed (${res.status}): ${msg}`);
    (err as any).status = res.status;
    throw err;
  }
  return json as T;
}

/** Create the Upload-Post profile if it doesn't exist yet. Idempotent. */
export async function ensureUploadPostProfile(username: string): Promise<void> {
  profileSeen.delete(username);
  try {
    await call("POST", "/uploadposts/users", { username });
  } catch (err: any) {
    // Already exists → fine. Upload-Post answers 400/409 with a message
    // mentioning the duplicate; anything else is a real failure.
    const status = err?.status;
    const msg = String(err?.message || "").toLowerCase();
    if ((status === 400 || status === 409) && (msg.includes("exist") || msg.includes("already"))) return;
    // Fall back to a lookup so a differently-worded duplicate error doesn't block.
    try {
      await call("GET", `/uploadposts/users/${encodeURIComponent(username)}`);
      return;
    } catch {
      throw err;
    }
  }
}

/** Delete the profile at Upload-Post, with every social account linked to it (admin clean-up only). */
export async function deleteUploadPostProfile(username: string): Promise<void> {
  await call("DELETE", "/uploadposts/users", { username });
}

export async function createConnectUrl(input: {
  username: string;
  redirectUrl: string;
  logoUrl: string;
  /** Leave Facebook off the page (an account with Facebook switched off). */
  withoutFacebook?: boolean;
}): Promise<string> {
  const res = await call<{ success: boolean; access_url: string }>("POST", "/uploadposts/users/generate-jwt", {
    username: input.username,
    redirect_url: input.redirectUrl,
    logo_image: input.logoUrl,
    redirect_button_text: "Back to MilitaryVoices.io",
    connect_title: "MilitaryVoices.io", // also names us in Upload-Post's "How your data is used" box (PM, 2 Dec)
    connect_description:
      "Link the accounts where listeners can follow your podcast. They'll show on your MilitaryVoices.io profile.",
    platforms: SOCIAL_PLATFORMS.filter((p) => !(input.withoutFacebook && p === "facebook")),
    show_calendar: false,
    language: "en",
  });
  if (!res?.access_url) throw new Error("Upload-Post did not return a connect URL.");
  return res.access_url;
}

/** Fetch the profile and normalize whatever Upload-Post reports as connected. */
export async function fetchConnectedAccounts(username: string): Promise<SocialAccount[]> {
  const res = await call<{ success: boolean; profile?: { social_accounts?: Record<string, unknown> } }>(
    "GET",
    `/uploadposts/users/${encodeURIComponent(username)}`,
  );
  return normalizeSocialAccounts(res?.profile?.social_accounts ?? {});
}

function cleanHandle(v: unknown): string {
  return typeof v === "string" ? v.trim().replace(/^@+/, "") : "";
}

function profileUrlFor(platform: SocialPlatform, handle: string): string {
  if (!handle) return "";
  // Some platforms hand back a full URL as the "username"; keep it if so.
  if (/^https?:\/\//i.test(handle)) return handle;
  switch (platform) {
    case "instagram":
      return `https://instagram.com/${handle}`;
    case "tiktok":
      return `https://www.tiktok.com/@${handle}`;
    case "youtube":
      // Channel IDs look like "UC" + 22 chars; everything else is a handle.
      return /^UC[\w-]{22}$/.test(handle) ? `https://www.youtube.com/channel/${handle}` : `https://www.youtube.com/@${handle}`;
    case "x":
      return `https://x.com/${handle}`;
    case "threads":
      return `https://www.threads.net/@${handle}`;
    case "linkedin":
      // Upload-Post returns an id for personal profiles more often than a
      // vanity slug; only link when it looks like a slug.
      return /^[a-z0-9-]{3,100}$/i.test(handle) && !/^\d+$/.test(handle) ? `https://www.linkedin.com/in/${handle}` : "";
    case "facebook":
      // Works for both numeric page ids and vanity names.
      return `https://www.facebook.com/${handle}`;
    default:
      return "";
  }
}

export function normalizeSocialAccounts(raw: Record<string, unknown>): SocialAccount[] {
  const out: SocialAccount[] = [];
  for (const platform of SOCIAL_PLATFORMS) {
    const entry = raw[platform];
    if (!entry) continue; // null / "" / missing → not connected
    let username = "";
    let displayName = "";
    let image = "";
    if (typeof entry === "string") {
      username = cleanHandle(entry);
    } else if (typeof entry === "object") {
      const e = entry as Record<string, unknown>;
      displayName = typeof e.display_name === "string" ? e.display_name.trim() : "";
      if (platform === "facebook") {
        // Facebook: `username` is the numeric account/Page id (needed for the
        // Page URL and analytics); the human name lives in handle/display_name.
        const id = cleanHandle(e.username);
        username = /^\d+$/.test(id) ? id : cleanHandle(e.handle) || id;
        displayName = displayName || cleanHandle(e.handle);
      } else {
        username = cleanHandle(e.handle) || cleanHandle(e.username);
      }
      image = typeof e.social_images === "string" ? e.social_images : "";
      if (!username && !displayName) continue;
    } else {
      continue;
    }
    out.push({
      platform,
      username,
      displayName: displayName || username,
      url: profileUrlFor(platform, username),
      image,
    });
  }
  return out;
}

/** Parse the JSON we store on profiles/signups; tolerate old empty strings. */
export function parseSocialAccounts(json: string | null | undefined): SocialAccount[] {
  if (!json) return [];
  try {
    const v = JSON.parse(json);
    return Array.isArray(v) ? (v as SocialAccount[]) : [];
  } catch {
    return [];
  }
}

// ---------------------------------------------------------------------------
// Follower counts. GET /analytics/{username}?platforms=... returns per-platform
// metrics including `followers`. Facebook needs a Page id; Upload-Post links a
// personal account first, so when it complains we read the manageable Page out
// of the error, pin it, and retry — which also gives us the Page's real name.
// ---------------------------------------------------------------------------
type AnalyticsResponse = Record<string, { followers?: number; success?: boolean; error?: string } | undefined>;

async function analytics(username: string, platforms: string[], pageId?: string): Promise<AnalyticsResponse> {
  const q = new URLSearchParams({ platforms: platforms.join(",") });
  if (pageId) q.set("page_id", pageId);
  return call<AnalyticsResponse>("GET", `/analytics/${encodeURIComponent(username)}?${q.toString()}`);
}

async function pinFacebookPage(username: string, pageId: string): Promise<void> {
  try {
    await call("POST", "/uploadposts/users/facebook-page", { profile_username: username, facebook_page_id: pageId, page_id: pageId });
  } catch (err) {
    console.warn("Upload-Post: pin facebook page failed (non-fatal):", (err as Error).message);
  }
}

/**
 * The untouched analytics payload for a set of platforms.
 *
 * `enrichWithFollowers` below reads one field out of this. The audience
 * snapshot needs the rest of it — reach, impressions, engagement — and needs
 * to see the failure blocks too, so it can tell "this account reports nothing"
 * apart from "this account wasn't asked".
 */
export async function rawAnalytics(username: string, platforms: string[], pageId?: string): Promise<Record<string, unknown>> {
  return (await analytics(username, platforms, pageId)) as unknown as Record<string, unknown>;
}

/** Adds `followers` to each account where the platform reports it. Never throws. */
export async function enrichWithFollowers(username: string, accounts: SocialAccount[]): Promise<SocialAccount[]> {
  if (accounts.length === 0) return accounts;
  const out = accounts.map((a) => ({ ...a }));
  const byPlatform = new Map(out.map((a) => [a.platform, a]));
  try {
    const fb = byPlatform.get("facebook");
    const pageId = fb && /^\d+$/.test(fb.username) ? fb.username : undefined;
    let res = await analytics(username, out.map((a) => a.platform), pageId);

    // Facebook: personal account id was linked, not a Page. Pull the Page out
    // of the error text ("Use one of: OCS Blog (233012933525655)") and retry.
    const fbErr = res.facebook && res.facebook.success === false ? String(res.facebook.error || "") : "";
    const m = fbErr.match(/([^:,]+?)\s*\((\d{6,})\)/);
    if (fb && m) {
      const [, pageName, newPageId] = m;
      fb.username = newPageId;
      fb.displayName = pageName.trim();
      fb.url = `https://www.facebook.com/${newPageId}`;
      await pinFacebookPage(username, newPageId);
      try {
        const retry = await analytics(username, ["facebook"], newPageId);
        res = { ...res, facebook: retry.facebook };
      } catch {
        /* keep going without facebook followers */
      }
    }

    for (const a of out) {
      const r = res[a.platform];
      if (r && typeof r.followers === "number" && Number.isFinite(r.followers)) a.followers = Math.max(0, Math.round(r.followers));
    }
  } catch (err) {
    console.warn("Upload-Post analytics failed (followers omitted):", (err as Error).message);
  }
  return out;
}

// ---------------------------------------------------------------------------
// LinkedIn pages. One LinkedIn login can manage several company pages. Upload-Post
// keeps one "pinned" page per profile, and every upload from that profile goes out
// as that page: now, scheduled, queued and retried. No pin means the personal
// profile. Its own connect page has the same dropdown, so the pin is the one
// source of truth for where LinkedIn posts land (Andrew, 23 Nov: he picked
// SmartLoads there, and our row went on saying YourVABenefits, then Podlogix,
// which were only the labels on his login).
// ---------------------------------------------------------------------------
export interface LinkedinPage { id: string; name: string; picture: string; followers?: number; vanity: string }

export async function linkedinPages(username: string): Promise<{ pages: LinkedinPage[]; selectedId: string | null; selectedName: string | null }> {
  let res: any;
  try {
    res = await call<any>("GET", `/uploadposts/users/linkedin-page?profile_username=${encodeURIComponent(username)}`);
  } catch (err: any) {
    // 404: no LinkedIn connected, or a login with no pages. Either way, personal only.
    if (err?.status === 404) return { pages: [], selectedId: null, selectedName: null };
    throw err;
  }
  const pages: LinkedinPage[] = (Array.isArray(res?.pages) ? res.pages : [])
    .filter((p: any) => p && typeof p.id === "string" && p.id)
    .map((p: any) => ({
      id: p.id,
      name: String(p.name ?? "").trim() || "LinkedIn page",
      picture: typeof p.picture === "string" ? p.picture : "",
      followers: typeof p.followers === "number" && Number.isFinite(p.followers) ? Math.max(0, Math.round(p.followers)) : undefined,
      vanity: typeof p.vanityName === "string" ? p.vanityName : "",
    }));
  const selectedId = typeof res?.selected_page_id === "string" && res.selected_page_id ? res.selected_page_id : null;
  const selectedName = typeof res?.selected_page_name === "string" && res.selected_page_name ? res.selected_page_name : null;
  return { pages, selectedId, selectedName };
}

/** Pin a page (every LinkedIn upload goes out as it), or null for the personal profile. */
export async function setLinkedinPage(username: string, pageId: string | null): Promise<void> {
  if (pageId) await call("POST", "/uploadposts/users/linkedin-page", { profile_username: username, linkedin_page_id: pageId });
  else await call("DELETE", "/uploadposts/users/linkedin-page", { profile_username: username });
}

/**
 * Make the LinkedIn account read as where posts really go: the pinned page's
 * name, logo, link and followers, or "Personal profile" when nothing is pinned
 * and Upload-Post's label is one of the pages (it labels a login with a page
 * name). Never throws; on any failure the account is left as it was.
 */
export async function withLinkedinPage(username: string, accounts: SocialAccount[]): Promise<SocialAccount[]> {
  const li = accounts.find((a) => a.platform === "linkedin");
  if (!li) return accounts;
  try {
    const { pages, selectedId, selectedName } = await linkedinPages(username);
    const page = selectedId ? pages.find((p) => p.id === selectedId || p.id.endsWith(`:${selectedId}`)) : undefined;
    const out = accounts.map((a) => ({ ...a }));
    const x = out.find((a) => a.platform === "linkedin")!;
    x.pages = pages.length;
    if (selectedId) {
      x.pageId = selectedId;
      x.displayName = page?.name || selectedName || x.displayName;
      x.username = x.displayName;
      if (page?.picture) x.image = page.picture;
      x.url = page?.vanity ? `https://www.linkedin.com/company/${page.vanity}` : "";
      x.followers = page?.followers;
    } else {
      x.pageId = undefined;
      if (pages.some((p) => p.name.toLowerCase() === x.displayName.toLowerCase())) {
        x.displayName = "Personal profile";
        x.username = "";
        x.url = "";
      }
    }
    return out;
  } catch (err) {
    console.warn("Upload-Post linkedin pages failed (row left as is):", (err as Error).message);
    return accounts;
  }
}

/** One post on a connected account, whether or not it went out through us. */
export interface AccountPost { id: string; text: string; url: string; at: string }
/**
 * An account's newest posts, words and links only. LinkedIn: company pages only (LinkedIn doesn't let apps list a
 * person's own posts), and always name the page: without one Upload-Post reads the first page the login manages.
 */
export async function accountPosts(username: string, platform: SocialPlatform, pageId?: string): Promise<AccountPost[]> {
  if (platform === "linkedin" && !pageId) return [];
  const q = new URLSearchParams({ user: username, platform, limit: "20", ...(platform === "linkedin" ? { page_urn: pageId! } : {}) });
  const res = await call<{ media?: { id?: unknown; caption?: unknown; permalink?: unknown; timestamp?: unknown }[] }>("GET", `/uploadposts/media?${q}`);
  return (res?.media ?? []).map((m) => ({ id: String(m.id ?? ""), text: String(m.caption ?? ""), url: String(m.permalink ?? ""), at: String(m.timestamp ?? "") })).filter((m) => m.id);
}

export interface PublishResult {
  ok: boolean;
  raw: unknown;
  /** A scheduled or queued post's job: reschedule and cancel use it. */
  jobId?: string;
  requestId?: string;
  /** When it goes out: the time asked for, or the slot the queue gave it. */
  scheduledDate?: string;
  /** A video that includes YouTube: what is needed to send its YouTube upload again if the daily limit stops it (youtube_holds). */
  youtubeRetry?: PublishVideoInput;
}

/** The ids and time out of an upload's reply. */
function publishIds(json: unknown): Pick<PublishResult, "jobId" | "requestId" | "scheduledDate"> {
  const j = (json ?? {}) as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === "string" && v ? v : undefined);
  return { jobId: str(j.job_id), requestId: str(j.request_id), scheduledDate: str(j.scheduled_date) ?? str(j.queue_slot) };
}

/**
 * Publishes one video to the podcaster's own connected accounts.
 *
 * `videoUrl` is a signed link to the recording rather than the file itself:
 * Upload-Post accepts a public URL in the same field as a binary upload, and
 * that keeps a multi-gigabyte MP4 from being pulled through our server.
 */
export interface PublishVideoInput {
  username: string;
  platforms: string[];
  videoUrl: string;
  title: string;
  description?: string;
  /** ISO-8601; Upload-Post holds it and publishes then. */
  scheduledDate?: string;
  timezone?: string;
  /** YouTube's own settings, used when YouTube is one of the platforms. */
  youtube?: {
    title?: string; description?: string; privacyStatus?: "public" | "unlisted" | "private"; tags?: string[]; thumbnailUrl?: string; madeForKids?: boolean; notifySubscribers?: boolean;
    /**
     * A caption track (.srt/.vtt link Upload-Post can fetch): they add it with YouTube's Captions API right after
     * the upload, and a failed track never stops the post (Andrew via PM, 30 Nov). Language defaults to "en".
     */
    subtitleUrl?: string; subtitleLanguage?: string; subtitleName?: string;
    /** A playlist (or YouTube podcast) on the same channel: added after it's published; a failure never stops the post (2 Dec). */
    playlistId?: string;
  };
  /** The next open slot in their posting queue, instead of a time. */
  addToQueue?: boolean;
  /** Our own id for it, read back from Upload-Post's history (live links, status). */
  externalId?: string;
  /**
   * The cover every platform shows (LinkedIn, YouTube, Facebook video, X all read
   * `thumbnail_url`). A whole episode opens on a black frame, and LinkedIn takes the
   * first frame, so without this the post sits there black (Andrew, 23 Nov).
   * A thumbnail they uploaded for YouTube wins.
   */
  thumbnailUrl?: string;
}

/**
 * Direct YouTube (22 Dec 2026): who is posting, for the one place that needs it. routes.ts runs a post inside this, so
 * publishVideo can tell whose switch to read without every caller passing an email.
 */
export const publishContext = new AsyncLocalStorage<{ email: string }>();
/** A plan to send a post's YouTube upload ourselves: run `enqueue` once the other platforms went out. */
export interface YoutubeDirectPlan { enqueue: () => Promise<void> }
/** Set by server/youtubeUpload.ts: decides, per post, whether YouTube goes through our own app. Null/throw = Upload-Post as always. */
export const youtubeDirect: { decide: null | ((input: PublishVideoInput, who: { email: string }) => Promise<YoutubeDirectPlan | null>) } = { decide: null };

export async function publishVideo(input: PublishVideoInput): Promise<PublishResult> {
  const who = publishContext.getStore();
  const plan = who && youtubeDirect.decide && input.platforms.includes("youtube")
    ? await youtubeDirect.decide(input, who).catch((e: Error) => { console.warn("YouTube direct decision:", e.message); return null; })
    : null;
  if (!plan) return publishViaUploadPost(input);
  const rest = input.platforms.filter((p) => p !== "youtube");
  const out: PublishResult = rest.length
    ? await publishViaUploadPost({ ...input, platforms: rest })
    : { ok: true, raw: { direct: true }, requestId: input.externalId, scheduledDate: input.scheduledDate };
  await plan.enqueue();
  // The YouTube half is ours now (youtube_uploads falls back to Upload-Post and the daily-limit hold by itself).
  return { ...out, youtubeRetry: undefined };
}

export async function publishViaUploadPost(input: PublishVideoInput): Promise<PublishResult> {
  if (!API_KEY) throw new Error("Upload-Post is not configured (UPLOAD_POST_API_KEY missing).");
  if (input.platforms.length === 0) throw new Error("Pick at least one account to post to.");

  const form = new FormData();
  form.set("user", input.username);
  for (const p of input.platforms) form.append("platform[]", p);
  form.set("video", input.videoUrl);
  form.set("title", input.title.slice(0, 300));
  if (input.description) form.set("description", input.description.slice(0, 4000));
  if (input.scheduledDate) form.set("scheduled_date", input.scheduledDate);
  const yt = input.platforms.includes("youtube") ? input.youtube : undefined;
  if (yt) {
    if (yt.title) form.set("youtube_title", yt.title.slice(0, 100));
    if (yt.description) form.set("youtube_description", yt.description.slice(0, 5000));
    if (yt.privacyStatus) form.set("privacyStatus", yt.privacyStatus);
    for (const t of (yt.tags ?? []).slice(0, 30)) form.append("tags[]", t.slice(0, 60));
    form.set("selfDeclaredMadeForKids", yt.madeForKids ? "true" : "false");
    if (yt.notifySubscribers !== undefined) form.set("youtube_notify_subscribers", yt.notifySubscribers ? "true" : "false");
    if (yt.subtitleUrl) {
      form.set("youtube_subtitle_url", yt.subtitleUrl);
      form.set("youtube_subtitle_language", yt.subtitleLanguage || "en");
      if (yt.subtitleName) form.set("youtube_subtitle_name", yt.subtitleName);
    }
    if (yt.playlistId) form.set("youtube_playlist_id", yt.playlistId);
  }
  const thumb = yt?.thumbnailUrl || input.thumbnailUrl;
  if (thumb) {
    form.set("thumbnail_url", thumb);
    // A clip's frame is the clip's own shape, so it fits a Reel or a TikTok as their cover too
    // (TikTok only where the account allows custom covers; otherwise it's ignored with a warning).
    if (input.platforms.includes("instagram")) form.set("cover_url", thumb);
    if (input.platforms.includes("tiktok")) form.set("tiktok_cover_image_url", thumb);
  }
  if (input.timezone) form.set("timezone", input.timezone);
  if (input.addToQueue && !input.scheduledDate) form.set("add_to_queue", "true");
  if (input.externalId) form.set("external_id", input.externalId);
  // A full session can take a while to fetch and transcode; don't hold the
  // request open waiting for it.
  form.set("async_upload", "true");

  const res = await fetch(`${BASE}/upload`, {
    method: "POST",
    headers: { Authorization: `Apikey ${API_KEY}` },
    body: form,
  });
  const text = await res.text();
  let json: unknown = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    /* non-JSON body */
  }
  if (!res.ok) {
    const msg = (json as any)?.message || (json as any)?.error || text || res.statusText;
    if (isProfileGoneError(res.status, String(msg))) throw goneError(res.status);
    throw new Error(`Upload-Post couldn't post that (${res.status}): ${msg}`);
  }
  // The YouTube half, kept by the caller so the daily limit can't lose it (shared/youtubeHold.ts): YouTube alone, now.
  const youtubeRetry: PublishVideoInput | undefined = input.platforms.includes("youtube") ? { ...input, platforms: ["youtube"], scheduledDate: undefined, addToQueue: false } : undefined;
  return { ok: true, raw: json, ...publishIds(json), youtubeRetry };
}

/**
 * Post an image to the networks they've connected. Same shape as publishVideo
 * but hits /upload_photos, which takes photos[] instead of video.
 */
export async function publishPhoto(input: {
  username: string;
  platforms: string[];
  photoUrl: string;
  title: string;
  description?: string;
  /**
   * Instagram's whole caption. Upload-Post ignores `description` on Instagram
   * and posts `title` there, so without this a short title is all IG gets.
   */
  instagramCaption?: string;
  /** Post later: an ISO date, read in `timezone` (default UTC). Returns 202 and a job. */
  scheduledDate?: string;
  timezone?: string;
  addToQueue?: boolean;
  externalId?: string;
}): Promise<PublishResult> {
  if (!API_KEY) throw new Error("Upload-Post is not configured (UPLOAD_POST_API_KEY missing).");
  if (input.platforms.length === 0) throw new Error("Pick at least one account to post to.");

  const form = new FormData();
  form.set("user", input.username);
  for (const p of input.platforms) form.append("platform[]", p);
  form.append("photos[]", input.photoUrl);
  if (input.instagramCaption && input.platforms.includes("instagram")) form.set("instagram_title", input.instagramCaption.slice(0, 2200));
  if (input.addToQueue && !input.scheduledDate) form.set("add_to_queue", "true");
  if (input.externalId) form.set("external_id", input.externalId);
  // Several networks use the title as the caption, so it carries the post.
  form.set("title", input.title.slice(0, 300));
  if (input.description) form.set("description", input.description.slice(0, 4000));
  if (input.scheduledDate) {
    form.set("scheduled_date", input.scheduledDate);
    if (input.timezone) form.set("timezone", input.timezone);
  }

  const res = await fetch(`${BASE}/upload_photos`, {
    method: "POST",
    headers: { Authorization: `Apikey ${API_KEY}` },
    body: form,
  });
  const text = await res.text();
  let json: unknown = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    /* non-JSON body */
  }
  if (!res.ok) {
    const msg = (json as any)?.message || (json as any)?.error || text || res.statusText;
    if (isProfileGoneError(res.status, String(msg))) throw goneError(res.status);
    throw new Error(String(msg));
  }
  return { ok: true, raw: json, ...publishIds(json) };
}

/** The posts waiting to go out, optionally for one profile. */
export async function listScheduledPosts(username?: string): Promise<Array<{ job_id: string; scheduled_date: string; post_type: string; profile_username: string; title: string }>> {
  if (!API_KEY) throw new Error("Upload-Post is not configured (UPLOAD_POST_API_KEY missing).");
  const q = username ? `?profile_username=${encodeURIComponent(username)}` : "";
  const res = await fetch(`${BASE}/uploadposts/schedule${q}`, { headers: { Authorization: `Apikey ${API_KEY}` } });
  if (!res.ok) throw new Error(await res.text());
  const json = (await res.json()) as { scheduled_posts?: Array<{ job_id: string; scheduled_date: string; post_type: string; profile_username: string; title: string }> };
  return json.scheduled_posts ?? [];
}

/** Take a scheduled post back before it goes out. */
export async function cancelScheduledPost(jobId: string): Promise<void> {
  if (!API_KEY) throw new Error("Upload-Post is not configured (UPLOAD_POST_API_KEY missing).");
  const res = await fetch(`${BASE}/uploadposts/schedule/${encodeURIComponent(jobId)}`, { method: "DELETE", headers: { Authorization: `Apikey ${API_KEY}` } });
  if (!res.ok) throw new Error(await res.text());
}

/** Upload-Post's reply as JSON, or a readable error. */
async function upCall<T>(path: string, init: RequestInit = {}): Promise<T> {
  if (!API_KEY) throw new Error("Upload-Post is not configured (UPLOAD_POST_API_KEY missing).");
  const res = await fetch(`${BASE}${path}`, { ...init, headers: { Authorization: `Apikey ${API_KEY}`, ...(init.body ? { "Content-Type": "application/json" } : {}), ...(init.headers ?? {}) } });
  const text = await res.text();
  let json: any = null;
  try { json = text ? JSON.parse(text) : null; } catch { /* not JSON */ }
  if (!res.ok) throw new Error(String(json?.error || json?.message || text || res.statusText));
  return json as T;
}

/** Move a scheduled post (or change its words) before it goes out. */
export async function editScheduledPost(jobId: string, v: { scheduledDate?: string; timezone?: string; title?: string; caption?: string }): Promise<{ scheduled_date?: string }> {
  const body: Record<string, string> = {};
  if (v.scheduledDate) body.scheduled_date = v.scheduledDate;
  if (v.timezone) body.timezone = v.timezone;
  if (v.title !== undefined) body.title = v.title;
  if (v.caption !== undefined) body.caption = v.caption;
  return upCall(`/uploadposts/schedule/${encodeURIComponent(jobId)}`, { method: "PATCH", body: JSON.stringify(body) });
}

export interface QueueSettings { timezone: string; slots: { hour: number; minute: number }[]; days_of_week: number[]; max_posts_per_slot: number }
export interface QueueSlot { datetime_utc: string; datetime_local: string; available: boolean; post_count: number; is_full: boolean; scheduled_posts?: { job_id: string; title: string; platforms: string[] }[] }

/** When their queue posts: the times of day and the days of the week. */
export async function queueSettings(username: string): Promise<QueueSettings> {
  const j = await upCall<{ queue_settings: QueueSettings }>(`/uploadposts/queue/settings?profile_username=${encodeURIComponent(username)}`);
  return j.queue_settings;
}
export async function saveQueueSettings(username: string, v: Partial<QueueSettings>): Promise<QueueSettings> {
  const j = await upCall<{ queue_settings: QueueSettings }>(`/uploadposts/queue/settings`, { method: "POST", body: JSON.stringify({ profile_username: username, ...v }) });
  return j.queue_settings;
}
/** The next slots, open or taken. */
export async function queuePreview(username: string, count = 21): Promise<{ timezone: string; slots: QueueSlot[]; next_available?: string }> {
  return upCall(`/uploadposts/queue/preview?profile_username=${encodeURIComponent(username)}&count=${Math.min(50, count)}`);
}

/**
 * Totals for a profile over a range: views/reach (the default, one number per
 * platform so nothing's counted twice) or named metrics, each per platform
 * and per day.
 */
export async function totalImpressions(username: string, o: { start: string; end: string; metrics?: string[] }): Promise<{ total_impressions?: number; metrics?: Record<string, number>; per_platform?: Record<string, any>; per_day?: Record<string, any> }> {
  const q = new URLSearchParams({ start_date: o.start, end_date: o.end, breakdown: "true" });
  if (o.metrics?.length) q.set("metrics", o.metrics.join(","));
  return upCall(`/uploadposts/total-impressions/${encodeURIComponent(username)}?${q}`);
}

/** One post's live numbers on each platform (100 calls per 5 minutes across the account). */
export async function postAnalytics(requestId: string): Promise<{ platforms?: Record<string, { success?: boolean; post_url?: string; post_metrics?: Record<string, number>; post_metrics_error?: string }> }> {
  return upCall(`/uploadposts/post-analytics/${encodeURIComponent(requestId)}`);
}

export interface HistoryItem { platform: string; success: boolean; post_url: string | null; error_message: string | null; error_code?: string | null; upload_timestamp: string; job_id?: string | null; request_id?: string | null; external_id?: string | null; fallback_to_inbox?: boolean }
/** What happened to one post of ours (by the external id we gave it), a row per platform. */
export async function postHistory(externalId: string): Promise<{ history: HistoryItem[]; in_progress: unknown[] }> {
  const j = await upCall<{ history?: HistoryItem[]; in_progress?: unknown[] }>(`/uploadposts/history?external_id=${encodeURIComponent(externalId)}&limit=20`);
  return { history: j.history ?? [], in_progress: j.in_progress ?? [] };
}
