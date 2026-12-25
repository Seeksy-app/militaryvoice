// Room phase 2 (20 Nov 2026), the data side: a creator's room look and its scenes, the files it
// uses (logo, background, intro, outro), and "Mark a clip" while recording.
//
// - The look is one JSON document per room (room_looks), saved whole on every change with a rev. It holds
//   the scene DEFINITIONS only: which scene is on air, and a banner showing, are live state, Engineering's,
//   in the LiveKit room metadata (server/roomStage.ts). onLookSaved() lets them hear about each save.
// - The recording page (/room/composite) has no login: it reads the look with the room's HMAC key
//   (GET /api/room/:studioId/look?k=, key from roomLookKey()).
// - Files go up with the usual R2 browser upload, then are registered here. Their URLs are stable
//   (/api/room-assets/:id → a fresh signed R2 link each time), so a long show never holds an expired
//   link. Asset ids are random: the URL is the permission.
// - Marks are seconds from the recording's start, by the server's clock. A Pōstify clip job on
//   that recording carries them (options.marks) and the moment picker builds clips around them.
import type { Express, Request, RequestHandler } from "express";
import crypto from "node:crypto";
import { and, asc, eq } from "drizzle-orm";
import { db, storage, schemaIsReady } from "./storage.js";
import { getSessionEmail } from "./session.js";
import { studioControl, studioEmailOf } from "./studioCohost.js";
import { cornerLogoOf, showCoverOf } from "./showLogo.js";
import { studioShow, studioShowKey, studioTitle, studioTypedTitle } from "./hostShows.js";
import { signedRecordingUrl } from "./recordingStorage.js";
import { libraryAsset, libraryReady, registerStudioLibrary, type LibraryItem, type LibrarySource } from "./studioLibrary.js";
import { personalStudios, recordings, roomAssets, roomLooks, roomMarks, type PersonalStudioRow, type RoomAssetRow } from "../shared/schema.js";
import { AWAY_MESSAGE, BOX_LIMIT, BOX_MIN, type RoomBox, type RoomAway, type RoomBoxKind } from "../shared/roomLook.js";
import { SITE_ORIGIN } from "./origins.js";
import { fileInUse } from "./studioSetups.js";

const ORIGIN = SITE_ORIGIN;
const SECRET = process.env.SESSION_SECRET || "dev-only-insecure-secret-change-me";
const now = () => new Date().toISOString();
// The owner, or a co-host's host on the routes that let co-hosts in (studioCohost.ts).
const me = (req: Request) => studioEmailOf(req);

export type Layout = "solo" | "side" | "grid" | "speaker" | "screen" | "pip";
const LAYOUTS: Layout[] = ["solo", "side", "grid", "speaker", "screen", "pip"];
// Contract v3 (Studio phase 3, Andrew's OK 21 Nov): files can also be video clips, sounds, music and a
// profile photo.
export type AssetKind = "logo" | "background" | "intro" | "outro" | "video" | "sound" | "music" | "photo";
const KINDS: AssetKind[] = ["logo", "background", "intro", "outro", "video", "sound", "music", "photo"];
export type Asset = { id: string; kind: AssetKind; name: string; mime: string; sec: number; url: string };
type Background = { kind: "color"; value: "blue" | "dark" | "light" } | { kind: "image"; asset: Asset };
type LogoCorner = "tl" | "tr" | "bl" | "br";
type SceneLook = { background?: Background; logo?: { asset: Asset; corner: LogoCorner } | null; banner?: string };

/**
 * v3 scene type and people on stage (Andrew, 21 Nov: "people per scene", on every scene, editable; never a
 * cap on how many scenes). Media is 0 by default (the media fills the scene); 1+ are tiles over it.
 */
export type SceneType = "single" | "two" | "group" | "media" | "profile";
const SCENE_TYPES: SceneType[] = ["single", "two", "group", "media", "profile"];
export const PEOPLE_DEFAULT: Record<SceneType, number> = { single: 1, two: 2, group: 3, media: 0, profile: 1 };
/** The profile scene: one person's card. who = a participant identity, if it's someone in the studio. Links are shown, not clickable (print only). */
export type Profile = { who: string; photo: Asset | null; name: string; title: string; line: string; links: string[] };
export type Scene = {
  id: string; n: number; name: string; layout: Layout; stage: string[];
  type: SceneType;
  /** People on stage in this scene: 1–9, or 0–9 for media (0 = the media fills it). Engineering's "onStage" is this. */
  people: number;
  /** look.background is always set in v3 (every scene has its own background). */
  look?: SceneLook;
  /** A media scene's picture or video (a background, photo, logo or video upload); also what a layout's media box shows. */
  media?: Asset | null;
  /** A media scene's video repeats (absent = true). false = plays once, then the host's page goes back to `back`. */
  loop?: boolean;
  /** The scene a play-once clip goes back to. */
  back?: string;
  profile?: Profile;
  /** The scene's own layout (the layout editor, 21 Nov); shape in shared/roomLook.ts RoomBox. Absent = the type's layout. */
  boxes?: RoomBox[];
};

/** A layout's boxes as the client sent them: known kinds only, inside the frame, at most 9. */
function cleanBoxes(raw: unknown): RoomBox[] {
  const out: RoomBox[] = [];
  const num = (v: unknown, lo: number, hi: number) => { const n = Number(v); return Math.round(Math.max(lo, Math.min(hi, Number.isFinite(n) ? n : lo)) * 10000) / 10000; };
  for (const b of (Array.isArray(raw) ? raw : []).slice(0, BOX_LIMIT) as any[]) {
    const kind = (["camera", "media", "grid"] as RoomBoxKind[]).includes(b?.kind) ? (b.kind as RoomBoxKind) : null;
    if (!kind) continue;
    const w = num(b.w, BOX_MIN, 1), h = num(b.h, BOX_MIN, 1);
    const id = /^[\w-]{1,24}$/.test(String(b?.id ?? "")) && !out.some((x) => x.id === b.id) ? String(b.id) : crypto.randomBytes(4).toString("hex");
    const who = kind === "camera" ? (b.who === "host" || b.who === "next" ? b.who : String(b.who ?? "").trim().slice(0, 80) || "next") : undefined;
    out.push({
      id, kind, x: num(b.x, 0, 1 - w), y: num(b.y, 0, 1 - h), w, h,
      ...(who ? { who } : {}),
      shape: b.shape === "square" || b.shape === "circle" ? b.shape : "rounded",
      fit: b.fit === "contain" || b.fit === "cover" ? b.fit : kind === "media" ? "contain" : "cover",
    });
  }
  return out;
}

/** v3 style: one set for the whole studio. Fonts are a short hosted list, OFL only. */
export const FONTS = ["Inter", "Montserrat", "Oswald", "Bebas Neue", "Source Sans 3", "Merriweather", "Playfair Display", "Zilla Slab"] as const;
export type Style = {
  preset: string;
  brandColor: string;
  nameTag: "bar" | "pill" | "block" | "plain";
  showNames: boolean;
  textSize: "s" | "m" | "l";
  font: (typeof FONTS)[number];
};
const freshStyle = (): Style => ({ preset: "classic", brandColor: "#F0A71F", nameTag: "bar", showNames: true, textSize: "m", font: "Inter" });

/** Media → Video clips: uploads (intro and outro are just tagged ones), each with its own Loop. */
export type VideoClip = { asset: Asset; role: "" | "intro" | "outro"; loop: boolean };
/**
 * Sounds (the pads, played once) and music (the bed). id is what the live keys name (sound {id, at}, music {id, at}):
 * "lib-<slug>" for our library, the asset id for their own upload. source is set for library items (the licence line).
 * One volume for all sounds and one for music, 0–1 (look.soundVolume, look.musicVolume).
 */
export type SoundItem = { id: string; name: string; asset: Asset; source?: LibrarySource };
export type MusicItem = SoundItem;
/**
 * Our built-in cards, drawn live by Engineering on the stage and the recording in the owner's look (UI/UX spec,
 * 21 Nov): never files. ids are Engineering's playing slots. The countdown's minutes are chosen when it's played,
 * and it ends on "We're starting": the host takes the next scene (never a switch on the clock).
 */
export const CARDS = [
  { id: "brb", title: "Be right back" },
  { id: "soon", title: "Starting soon" },
  { id: "thanks", title: "Thank you for watching" },
  { id: "countdown", title: "We're starting" },
] as const;

export type Look = {
  rev: number;
  /** v3: the background a NEW scene starts with (and the fallback); each scene carries its own. */
  background: Background;
  logo: { asset: Asset; corner: LogoCorner } | null;
  /** Their show's icon in the bottom-left when no logo is picked (default on). Media > Logo > None turns it off (PM, 25 Nov). */
  showIcon?: boolean;
  /** Where that icon sits (Studio v2, 26 Nov: Media > Logo > Where it shows); default bottom left. */
  iconCorner?: LogoCorner;
  logos: Asset[];
  /** Uploaded background pictures to pick from. */
  backgrounds: Asset[];
  /** seconds 0 = no timer (stays until clicked off); ticker = scrolls across the bottom (Studio v2, 26 Nov). */
  banners: { id: string; text: string; seconds: number; ticker?: boolean }[];
  /** Kept for the players that know intro/outro: always the videos tagged intro and outro. */
  intro: Asset | null;
  outro: Asset | null;
  scenes: Scene[];
  style: Style;
  videos: VideoClip[];
  sounds: SoundItem[];
  music: MusicItem[];
  /** 0–1. Defaults 0.8 and 0.25. */
  soundVolume: number;
  musicVolume: number;
  /** The music bed loops (default on). */
  musicLoop: boolean;
  cards: typeof CARDS;
};

/** Library items as look entries. A fresh studio gets every ready library sound on its pads. */
const libEntry = (x: LibraryItem): SoundItem => ({ id: `lib-${x.slug}`, name: x.name, asset: libraryAsset(x) as Asset, source: x.source });
const librarySounds = () => libraryReady().filter((x) => x.kind === "sound").map(libEntry);

export const freshLook = (): Look => ({
  rev: 0,
  background: { kind: "color", value: "blue" },
  logo: null,
  logos: [],
  backgrounds: [],
  banners: [],
  intro: null,
  outro: null,
  scenes: [
    { id: "s1", n: 1, name: "Just us", layout: "side", stage: [], type: "two", people: 2, look: { background: { kind: "color", value: "blue" } } },
    { id: "s2", n: 2, name: "Sharing a screen", layout: "screen", stage: [], type: "media", people: 1, look: { background: { kind: "color", value: "blue" } } },
  ],
  style: freshStyle(),
  videos: [],
  sounds: librarySounds(),
  music: [],
  soundVolume: 0.8,
  musicVolume: 0.25,
  musicLoop: true,
  cards: CARDS,
});

/** A scene type from a v2 layout, for looks saved before v3. */
const typeFromLayout = (l: Layout): SceneType => (l === "solo" || l === "speaker" ? "single" : l === "side" ? "two" : l === "grid" ? "group" : "media");
const peopleRange = (t: SceneType, n: number) => Math.max(t === "media" ? 0 : 1, Math.min(9, Math.round(n)));

/** v2 → v3 on read: every scene gets a type, people and its own background; intro/outro become video clips. */
export function upgrade(l: Look): Look {
  const scenes = l.scenes.map((s) => {
    const type = SCENE_TYPES.includes(s.type) ? s.type : typeFromLayout(s.layout);
    const people = Number.isFinite(s.people) ? peopleRange(type, s.people) : type === "group" ? Math.max(3, Math.min(9, s.stage.length || 3)) : PEOPLE_DEFAULT[type];
    return { ...s, type, people, look: { ...(s.look ?? {}), background: s.look?.background ?? l.background } };
  });
  let videos = Array.isArray(l.videos) ? l.videos : [];
  for (const role of ["intro", "outro"] as const) {
    const a = l[role];
    if (a && !videos.some((v) => v.role === role)) videos = [...videos, { asset: a, role, loop: false }];
  }
  // Library entries are re-read from the library each time, so a withdrawn item drops out of every studio.
  const live = (xs: SoundItem[] | undefined) => (Array.isArray(xs) ? xs : []).flatMap((x) => {
    if (!x?.id?.startsWith("lib-")) return x?.asset ? [x] : [];
    const it = libraryReady().find((i) => `lib-${i.slug}` === x.id);
    return it ? [libEntry(it)] : [];
  });
  const v01 = (v: unknown, d: number) => (typeof v === "number" && v >= 0 && v <= 1 ? v : d);
  return {
    ...l, scenes, videos, style: { ...freshStyle(), ...(l.style ?? {}) },
    sounds: Array.isArray(l.sounds) ? live(l.sounds) : librarySounds(), music: live(l.music),
    soundVolume: v01(l.soundVolume, 0.8), musicVolume: v01(l.musicVolume, 0.25), musicLoop: l.musicLoop !== false, cards: CARDS,
  };
}

/** The key the recording page passes to read a room's look without a login. */
export const roomLookKey = (studioId: number) => crypto.createHmac("sha256", SECRET).update(`room-look:${studioId}`).digest("base64url").slice(0, 24);
const keyOk = (studioId: number, k: unknown) => {
  const want = Buffer.from(roomLookKey(studioId));
  const got = Buffer.from(String(k ?? ""));
  return got.length === want.length && crypto.timingSafeEqual(got, want);
};
const assetUrl = (id: string) => `${ORIGIN}/api/room-assets/${id}`;
export const toAsset = (a: RoomAssetRow): Asset => ({ id: a.id, kind: a.kind as AssetKind, name: a.name, mime: a.mime, sec: a.sec, url: assetUrl(a.id) });

async function studioOf(email: string): Promise<PersonalStudioRow | undefined> {
  await schemaIsReady();
  const [s] = await db.select().from(personalStudios).where(eq(personalStudios.ownerEmail, email)).limit(1);
  return s;
}

/** A room's look (the starting one if it has never been saved). */
export async function getLook(studioId: number): Promise<Look> {
  await schemaIsReady();
  const [row] = await db.select().from(roomLooks).where(eq(roomLooks.studioId, studioId)).limit(1);
  if (!row) return freshLook();
  try { return upgrade({ ...freshLook(), ...(JSON.parse(row.look) as Partial<Look>), rev: row.rev }); } catch { return { ...freshLook(), rev: row.rev }; }
}

// ---- checking what the client sends: only known shapes, short strings, our own assets ----
const str = (v: unknown, max: number) => String(v ?? "").trim().slice(0, max);
const id8 = (v: unknown) => (/^[\w-]{1,24}$/.test(String(v ?? "")) ? String(v) : "");

export function clean(raw: any, assets: Map<string, Asset>): Look | string {
  if (!raw || typeof raw !== "object") return "That look didn't come through.";
  const asset = (v: any, kind?: AssetKind): Asset | null => {
    const a = assets.get(String(v?.id ?? ""));
    return a && (!kind || a.kind === kind) ? a : null;
  };
  const bg = (v: any): Background | undefined => {
    if (v?.kind === "color" && ["blue", "dark", "light"].includes(v.value)) return { kind: "color", value: v.value };
    if (v?.kind === "image") { const a = asset(v.asset, "background"); if (a) return { kind: "image", asset: a }; }
    return undefined;
  };
  const logo = (v: any) => {
    if (v === null) return null;
    const a = asset(v?.asset, "logo");
    return a ? { asset: a, corner: (["tl", "tr", "bl", "br"].includes(v.corner) ? v.corner : "tr") as LogoCorner } : undefined;
  };
  const banners = (Array.isArray(raw.banners) ? raw.banners : []).slice(0, 10)
    // A ticker line can run to 200 characters (it scrolls); a banner sits still, so 80. Timer 0 = Off.
    .map((b: any) => ({ id: id8(b?.id) || crypto.randomBytes(4).toString("hex"), text: str(b?.text, b?.ticker === true ? 200 : 80), seconds: b?.ticker === true || Number(b?.seconds) === 0 ? 0 : Math.max(2, Math.min(60, Math.round(Number(b?.seconds) || 6))), ...(b?.ticker === true ? { ticker: true } : {}) }))
    .filter((b: { text: string }) => b.text);
  const fallbackBg: Background = bg(raw.background) ?? { kind: "color", value: "blue" };
  const seen = new Set<string>();
  const scenes: Scene[] = [];
  for (const s of (Array.isArray(raw.scenes) ? raw.scenes : []).slice(0, 9)) {
    const id = id8(s?.id) || crypto.randomBytes(4).toString("hex");
    if (seen.has(id)) continue;
    seen.add(id);
    const look: SceneLook = {};
    if (s?.look && typeof s.look === "object") {
      const b = bg(s.look.background); if (b) look.background = b;
      const l = logo(s.look.logo); if (l !== undefined) look.logo = l;
      if (typeof s.look.banner === "string" && banners.some((x: { id: string }) => x.id === s.look.banner)) look.banner = s.look.banner;
    }
    const layout: Layout = LAYOUTS.includes(s?.layout) ? s.layout : "side";
    const type: SceneType = SCENE_TYPES.includes(s?.type) ? s.type : typeFromLayout(layout);
    const people = Number.isFinite(Number(s?.people)) && s?.people !== null && s?.people !== "" ? peopleRange(type, Number(s.people))
      : type === "group" && Array.isArray(s?.stage) && s.stage.length ? Math.max(3, Math.min(9, s.stage.length)) : PEOPLE_DEFAULT[type];
    // Every scene has its own background (v3); one that came without gets the starting one.
    look.background = look.background ?? fallbackBg;
    const p = s?.profile;
    const profile: Profile | undefined = type === "profile" && p && typeof p === "object" ? {
      who: str(p.who, 80),
      photo: p.photo ? asset(p.photo, "photo") ?? asset(p.photo, "logo") : null,
      name: str(p.name, 60), title: str(p.title, 80), line: str(p.line, 140),
      links: (Array.isArray(p.links) ? p.links : []).map((u: unknown) => str(u, 200)).filter((u: string) => /^https:\/\/[^\s]+\.[^\s]+$/.test(u)).slice(0, 3),
    } : undefined;
    const boxes = cleanBoxes(s?.boxes);
    scenes.push({
      id, n: scenes.length + 1, name: str(s?.name, 30) || `Scene ${scenes.length + 1}`,
      layout,
      stage: (Array.isArray(s?.stage) ? s.stage : []).map((x: unknown) => str(x, 80)).filter(Boolean).slice(0, 12),
      type, people,
      look,
      ...(boxes.length ? { boxes } : {}),
      ...(type === "media" || boxes.some((b) => b.kind === "media") ? { media: ((a) => (a && ["background", "photo", "logo", "video"].includes(a.kind) ? a : null))(asset(s?.media)) } : {}),
      ...(profile ? { profile } : {}),
      ...(type === "media" && typeof s?.loop === "boolean" ? { loop: s.loop } : {}),
      ...(type === "media" && id8(s?.back) ? { back: id8(s.back) } : {}),
    });
  }
  if (!scenes.length) return "Keep at least one scene.";

  // Video clips: intro and outro are tagged uploads (one of each at most); old looks sent intro/outro.
  const roles = new Set<string>();
  const videos: VideoClip[] = [];
  for (const v of (Array.isArray(raw.videos) ? raw.videos : []).slice(0, 12)) {
    const a = asset(v?.asset);
    if (!a || !["video", "intro", "outro"].includes(a.kind) || videos.some((x) => x.asset.id === a.id)) continue;
    let role: VideoClip["role"] = v?.role === "intro" || v?.role === "outro" ? v.role : "";
    if (role && roles.has(role)) role = "";
    if (role) roles.add(role);
    videos.push({ asset: a, role, loop: v?.loop === true });
  }
  for (const role of ["intro", "outro"] as const) {
    const a = raw[role] ? asset(raw[role], role) : null;
    if (a && !roles.has(role) && !raw.videos) { videos.push({ asset: a, role, loop: false }); roles.add(role); }
  }
  // Sounds and music: a library item by its id ("lib-<slug>", only when its licence line is complete), or
  // one of their own uploads of that kind. No duplicates; the order is theirs (the pads).
  const lib = libraryReady();
  const items = (list: unknown, kind: "sound" | "music"): SoundItem[] => {
    const out: SoundItem[] = [];
    for (const v of (Array.isArray(list) ? list : []).slice(0, 12) as any[]) {
      const id = String(v?.id ?? v?.asset?.id ?? "");
      if (!id || out.some((x) => x.id === id)) continue;
      if (id.startsWith("lib-")) { const it = lib.find((i) => `lib-${i.slug}` === id && i.kind === kind); if (it) out.push(libEntry(it)); continue; }
      const a = asset({ id }, kind);
      if (a) out.push({ id: a.id, name: str(v?.name, 40) || a.name || (kind === "sound" ? "Sound" : "Music"), asset: a });
    }
    return out;
  };
  const sounds = items(raw.sounds, "sound");
  const music = items(raw.music, "music");
  const v01 = (v: unknown, d: number) => (Number.isFinite(Number(v)) && v !== null && v !== "" ? Math.round(Math.max(0, Math.min(1, Number(v))) * 100) / 100 : d);

  const st = raw.style && typeof raw.style === "object" ? raw.style : {};
  const base = freshStyle();
  const style: Style = {
    preset: id8(st.preset) || base.preset,
    brandColor: /^#[0-9a-fA-F]{6}$/.test(String(st.brandColor ?? "")) ? String(st.brandColor).toUpperCase() : base.brandColor,
    nameTag: ["bar", "pill", "block", "plain"].includes(st.nameTag) ? st.nameTag : base.nameTag,
    showNames: st.showNames !== false,
    textSize: ["s", "m", "l"].includes(st.textSize) ? st.textSize : base.textSize,
    // Roboto Slab (Apache 2.0) was swapped for Zilla Slab (OFL) on 21 Nov; old saves carry over.
    font: (FONTS as readonly string[]).includes(st.font) ? st.font : st.font === "Roboto Slab" ? "Zilla Slab" : base.font,
  };
  const pick = (role: "intro" | "outro") => videos.find((v) => v.role === role)?.asset ?? null;
  return {
    rev: 0,
    background: fallbackBg,
    logo: logo(raw.logo) ?? null,
    showIcon: raw.showIcon !== false,
    ...(["tl", "tr", "bl", "br"].includes(raw.iconCorner) ? { iconCorner: raw.iconCorner as LogoCorner } : {}),
    logos: (Array.isArray(raw.logos) ? raw.logos : []).map((v: any) => asset(v, "logo")).filter(Boolean).slice(0, 6) as Asset[],
    backgrounds: (Array.isArray(raw.backgrounds) ? raw.backgrounds : []).map((v: any) => asset(v, "background")).filter(Boolean).slice(0, 6) as Asset[],
    banners,
    intro: pick("intro"), outro: pick("outro"), scenes,
    style, videos, sounds, music,
    soundVolume: v01(raw.soundVolume, 0.8), musicVolume: v01(raw.musicVolume, 0.25), musicLoop: raw.musicLoop !== false,
    cards: CARDS,
  };
}

export async function assetsOf(studioId: number): Promise<Map<string, Asset>> {
  const rows = await db.select().from(roomAssets).where(eq(roomAssets.studioId, studioId)).orderBy(asc(roomAssets.createdAt));
  return new Map(rows.map((a) => [a.id, toAsset(a)]));
}

/**
 * Credits a recording owes (CC BY music, 21 Nov: the credit goes on the composite while it plays, Engineering's,
 * AND into that recording's episode and clip descriptions, ours). Engineering calls noteMusicPlayed() when a
 * music item starts. If the studio is recording and the item carries a credit, it's kept against that recording
 * (setting rec-credits:<recordingId>). creditsFor() gives the plain-text lines for the descriptions.
 */
export async function noteMusicPlayed(studioId: number, itemId: string): Promise<void> {
  const credit = libraryReady().find((i) => `lib-${i.slug}` === itemId)?.source.credit?.trim();
  if (!credit) return;
  const [s] = await db.select().from(personalStudios).where(eq(personalStudios.id, studioId)).limit(1);
  if (!s?.recordingEgressId) return;
  const [rec] = await db.select({ id: recordings.id }).from(recordings).where(eq(recordings.egressId, s.recordingEgressId)).limit(1);
  if (!rec) return;
  const k = `rec-credits:${rec.id}`;
  let list: string[] = [];
  try { list = JSON.parse((await storage.getSetting(k)) ?? "[]"); } catch { list = []; }
  if (!list.includes(credit)) await storage.setSetting(k, JSON.stringify([...list, credit].slice(0, 10)));
}
/** Plain text: the description with the recording's credits on their own lines at the end (once each). */
export async function withCredits(text: string, recordingId: number | null | undefined): Promise<string> {
  if (!recordingId) return text;
  const missing = (await creditsFor(recordingId)).filter((c) => !text.includes(c));
  return missing.length ? `${text.trim()}${text.trim() ? "\n\n" : ""}${missing.join("\n")}` : text;
}
export async function creditsFor(recordingId: number): Promise<string[]> {
  try { const v = JSON.parse((await storage.getSetting(`rec-credits:${recordingId}`)) ?? "[]"); return Array.isArray(v) ? v.map(String) : []; } catch { return []; }
}

/** Engineering's hook (server/roomStage.ts): told after every save, e.g. to refresh a room that's live. */
type LookListener = (studioId: number, look: Look) => void | Promise<void>;
const listeners: LookListener[] = [];
export function onLookSaved(fn: LookListener): void { listeners.push(fn); }

/** Saves the look if rev matches; null when someone saved first. */
export async function saveLook(studioId: number, rev: number, look: Look): Promise<Look | null> {
  const next = { ...look, rev: rev + 1 };
  const body = JSON.stringify({ ...next, rev: undefined });
  if (rev === 0) {
    const [made] = await db.insert(roomLooks).values({ studioId, look: body, rev: 1, updatedAt: now() }).onConflictDoNothing().returning();
    if (!made) return null;
  } else {
    const [out] = await db.update(roomLooks).set({ look: body, rev: rev + 1, updatedAt: now() }).where(and(eq(roomLooks.studioId, studioId), eq(roomLooks.rev, rev))).returning();
    if (!out) return null;
  }
  // Awaited (at most 3 s), so the room hears about this save before the client's next call, e.g. the scene switch
  // right after Present: unawaited, the two wrote the room's metadata at once and the switch could drop lookRev,
  // leaving the filmed page on the scene's old picture for a whole clip (studio 13, 24 Nov).
  const told = Promise.allSettled(listeners.map((fn) => Promise.resolve().then(() => fn(studioId, next)).catch((e) => console.warn("onLookSaved:", (e as Error).message))));
  await Promise.race([told, new Promise((r) => setTimeout(r, 3000))]);
  return next;
}

const clock = (sec: number) => { const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60; return h ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}` : `${m}:${String(s).padStart(2, "0")}`; };

/** A recording's marks, in seconds, for the clip job. */
export async function marksFor(recordingId: number): Promise<number[]> {
  const rows = await db.select({ atSec: roomMarks.atSec }).from(roomMarks).where(eq(roomMarks.recordingId, recordingId)).orderBy(asc(roomMarks.atSec));
  return rows.map((r) => r.atSec);
}

export function registerRoomKit(app: Express, requireHostSession: RequestHandler): void {
  // The look, banners and media are in the room, so a co-host can use them too (studioCohost.ts).
  const control = studioControl(requireHostSession);
  registerStudioLibrary(app, control);
  // ---- the look ----
  app.get("/api/host/room/look", control, async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const s = await studioOf(me(req));
    if (!s) return res.status(404).json({ message: "Open your studio first." });
    res.json({ look: await getLook(s.id) });
  });

  app.put("/api/host/room/look", control, async (req, res) => {
    const s = await studioOf(me(req));
    if (!s) return res.status(404).json({ message: "Open your studio first." });
    const cur = await getLook(s.id);
    const rev = Number(req.body?.rev);
    if (rev !== cur.rev) return res.status(409).json({ message: "Your look changed in another window. Here's the latest.", look: cur });
    const look = clean(req.body?.look, await assetsOf(s.id));
    if (typeof look === "string") return res.status(400).json({ message: look });
    const out = await saveLook(s.id, cur.rev, look);
    if (!out) return res.status(409).json({ message: "Your look changed in another window. Here's the latest.", look: await getLook(s.id) });
    res.json({ look: out });
  });

  /** For the recording page and guests: no login, the room's key. */
  app.get("/api/room/:studioId/look", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const id = Number(req.params.studioId);
    if (!Number.isInteger(id) || !keyOk(id, req.query.k)) return res.status(404).json({ message: "Not found." });
    const { logos: _logos, backgrounds: _backgrounds, ...look } = await getLook(id);
    // Their show logo (else their cover) for the corner when they haven't picked a logo in Media (Andrew, 23 Nov).
    // The room's own show, not just their first (Riccoh's Warriors' Voice studio showed his Devil Dawg cover, 24 Nov).
    const [owner] = await db.select({ email: personalStudios.ownerEmail, name: personalStudios.name }).from(personalStudios).where(eq(personalStudios.id, id)).limit(1).catch(() => []);
    const ofRoom = { name: owner?.name ?? "", show: req.query.show ?? (await storage.getSetting(studioShowKey(id)).catch(() => null)) ?? "" };
    const own = owner?.email ? await cornerLogoOf(owner.email, ofRoom).catch(() => null) : null;
    // No show logo or cover: our MilitaryVoices icon tile (Andrew, 26 Nov: "We need a Military Voices icon instead of
    // just putting up the frequency"), so the corner and the ready-made cards always have a proper mark.
    const corner = own?.url ? own : { url: `${ORIGIN}/icons/mv-tile.png`, plate: "none" as const };
    // "We'll be right back" (Andrew, 23 Dec): the cover of the studio's own show first, else their logo, else our mark.
    const cover = owner?.email ? await showCoverOf(owner.email, ofRoom).catch(() => "") : "";
    let title = owner?.email ? (await studioTitle(owner.email, id, owner.name, req.query.show).catch(() => owner.name)).trim() : "";
    // A studio with no show is called "My studio" or after the host themselves (mine() in myStudio.ts): neither is a show's
    // name to put on air.
    if (owner?.email && title === owner.name.trim() && !(await studioTypedTitle(id)) && !(await studioShow(owner.email, id, owner.name, req.query.show).catch(() => null))) {
      const host = (await storage.getProfileByEmail(owner.email).catch(() => undefined))?.hostName?.trim() || "";
      if (/^my studio$/i.test(title) || title.toLowerCase() === host.toLowerCase()) title = "";
    }
    const away: RoomAway = {
      art: cover ? { kind: "cover", url: cover, plate: "none" } : own?.url ? { kind: "logo", url: own.url, plate: own.plate } : { kind: "mark", url: `${ORIGIN}/icons/mv-tile.png`, plate: "none" },
      name: title, message: AWAY_MESSAGE, image: "",
    };
    res.json({ look, corner, away });
  });

  // ---- files ----
  app.post("/api/host/room/assets", control, async (req, res) => {
    const s = await studioOf(me(req));
    if (!s) return res.status(404).json({ message: "Open your studio first." });
    const key = String(req.body?.storageKey ?? "");
    const kind = String(req.body?.kind ?? "") as AssetKind;
    if (!/^show-assets\/[\w.-]+$/.test(key) || !KINDS.includes(kind)) return res.status(400).json({ message: "That file didn't come through." });
    // What's really there: its type and size from storage, not from the browser.
    let mime = "", size = 0;
    try {
      const r = await fetch(await signedRecordingUrl(key, 300), { headers: { Range: "bytes=0-0" } });
      mime = (r.headers.get("content-type") ?? "").split(";")[0].trim();
      size = Number((r.headers.get("content-range") ?? "").split("/")[1]) || Number(r.headers.get("content-length")) || 0;
      if (!r.ok) throw new Error(String(r.status));
    } catch {
      return res.status(400).json({ message: "We couldn't find that file. Upload it again." });
    }
    const image = /^image\/(png|jpeg|webp|gif|svg\+xml)$/.test(mime);
    const media = /^(video|audio)\//.test(mime);
    const audio = /^audio\//.test(mime);
    if ((kind === "logo" || kind === "background" || kind === "photo") && !image) return res.status(400).json({ message: "Use a picture: PNG, JPG, WebP or SVG." });
    if ((kind === "intro" || kind === "outro" || kind === "video") && !media) return res.status(400).json({ message: "Use a video or audio file." });
    if ((kind === "sound" || kind === "music") && !audio) return res.status(400).json({ message: "Use an audio file: MP3, WAV or M4A." });
    // Their own clips, sounds and music (v3): they confirm they have the rights ("I have the rights to use this").
    if ((kind === "video" || kind === "sound" || kind === "music") && req.body?.rights !== true) return res.status(400).json({ message: "Check \"I have the rights to use this\" first." });
    if (image && size > 10 * 1024 * 1024) return res.status(400).json({ message: "That picture is over 10 MB. Use a smaller one." });
    if (media && size > 500 * 1024 * 1024) return res.status(400).json({ message: "That file is over 500 MB. Use a shorter or smaller one." });
    const sec = Math.max(0, Math.min(3600, Math.round(Number(req.body?.sec) || 0)));
    const [a] = await db.insert(roomAssets).values({
      id: crypto.randomBytes(12).toString("base64url"), studioId: s.id, kind, name: str(req.body?.name, 80), storageKey: key, mime, sizeBytes: size, sec, createdAt: now(),
    }).returning();
    res.json({ asset: toAsset(a) });
  });

  app.delete("/api/host/room/assets/:assetId", control, async (req, res) => {
    const s = await studioOf(me(req));
    if (!s) return res.status(404).json({ message: "Open your studio first." });
    const id = String(req.params.assetId), theirs = and(eq(roomAssets.studioId, s.id), eq(roomAssets.id, id));
    if (!(await db.select({ id: roomAssets.id }).from(roomAssets).where(theirs).limit(1)).length) return res.status(404).json({ message: "No such file." });
    // Media is per studio (Andrew via PM, 25 Dec): out of the open studio wherever it was used, and only that one. The file's
    // record goes once no saved studio uses it; while one does, it stays theirs there. The stored file is never removed here.
    let out = false;
    for (let i = 0; i < 3 && !out; i++) {
      const cur = await getLook(s.id);
      if (cur.rev === 0) { out = true; break; }
      const rest = await assetsOf(s.id); rest.delete(id);
      const fixed = clean(cur, rest);
      out = typeof fixed !== "string" && !!(await saveLook(s.id, cur.rev, fixed));
    }
    // Not out of the look (another window kept saving): the record stays, so nothing points at a missing file.
    if (!out) return res.status(409).json({ message: "Your studio changed in another window. Try again." });
    if (!(await fileInUse(s.id, id))) await db.delete(roomAssets).where(theirs);
    res.json({ ok: true });
  });

  /** A room's file, for anyone with its link (the recording page has no login). */
  app.get("/api/room-assets/:assetId", async (req, res) => {
    await schemaIsReady();
    const [a] = await db.select().from(roomAssets).where(eq(roomAssets.id, String(req.params.assetId))).limit(1);
    if (!a) return res.status(404).type("text/plain").send("Not found.");
    res.setHeader("Cache-Control", "private, max-age=300");
    res.redirect(302, await signedRecordingUrl(a.storageKey, 6 * 3600));
  });

  // ---- Mark a clip ----
  app.post("/api/host/room/mark", control, async (req, res) => {
    const email = me(req);
    const s = await studioOf(email);
    if (!s?.recordingEgressId || !s.recordingSince) return res.status(409).json({ message: "Start recording first, then mark a clip." });
    const [rec] = await db.select({ id: recordings.id }).from(recordings).where(eq(recordings.egressId, s.recordingEgressId)).limit(1);
    if (!rec) return res.status(409).json({ message: "Start recording first, then mark a clip." });
    const atSec = Math.max(0, Math.round((Date.now() - Date.parse(s.recordingSince)) / 1000));
    const [m] = await db.insert(roomMarks).values({ studioId: s.id, recordingId: rec.id, email, atSec, createdAt: now() }).returning();
    res.json({ id: m.id, recordingId: rec.id, atSec, label: clock(atSec) });
  });

  app.delete("/api/host/room/mark/:id", control, async (req, res) => {
    const [gone] = await db.delete(roomMarks).where(and(eq(roomMarks.id, Number(req.params.id) || 0), eq(roomMarks.email, me(req)))).returning();
    if (!gone) return res.status(404).json({ message: "No such mark." });
    res.json({ ok: true });
  });

  app.get("/api/host/recordings/:id/marks", requireHostSession, async (req, res) => {
    await schemaIsReady();
    const rows = await db.select().from(roomMarks).where(and(eq(roomMarks.recordingId, Number(req.params.id) || 0), eq(roomMarks.email, me(req)))).orderBy(asc(roomMarks.atSec));
    res.json(rows.map((m) => ({ id: m.id, atSec: m.atSec, label: clock(m.atSec) })));
  });
}
