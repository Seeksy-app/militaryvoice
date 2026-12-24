import {
  AccessToken,
  RoomServiceClient,
  EgressClient,
  IngressClient,
  IngressInput,
  EncodedFileType,
  EncodingOptionsPreset,
  EncodingOptions,
  StartEgressRequest,
  AudioCodec,
  VideoCodec,
  WebhookReceiver,
  TokenVerifier,
  RoomConfiguration,
} from "livekit-server-sdk";
import type { EncodedFileOutput, StreamOutput } from "livekit-server-sdk";

// The media layer. Everything in here is optional: without LIVEKIT_* set the
// studio still runs as show control — green room, stage, run of show — it just
// has no audio or video. That keeps local dev and preview deploys working for
// anyone who doesn't have the keys.

const LIVEKIT_URL = process.env.LIVEKIT_URL ?? "";
const LIVEKIT_API_KEY = process.env.LIVEKIT_API_KEY ?? "";
const LIVEKIT_API_SECRET = process.env.LIVEKIT_API_SECRET ?? "";

export function isLiveKitConfigured(): boolean {
  return Boolean(LIVEKIT_URL && LIVEKIT_API_KEY && LIVEKIT_API_SECRET);
}

/** LiveKit's wss:// URL has an https:// twin for the server-side REST API. */
function httpUrl(): string {
  return LIVEKIT_URL.replace(/^wss:/i, "https:").replace(/^ws:/i, "http:");
}

export function publicLiveKitUrl(): string {
  return LIVEKIT_URL;
}

/** One LiveKit room per studio, stable across restarts. */
export function roomName(studioId: number): string {
  return `mv-studio-${studioId}`;
}

let _rooms: RoomServiceClient | null = null;
export function rooms(): RoomServiceClient {
  if (!_rooms) _rooms = new RoomServiceClient(httpUrl(), LIVEKIT_API_KEY, LIVEKIT_API_SECRET);
  return _rooms;
}

let _ingress: IngressClient | null = null;
export function ingress(): IngressClient {
  if (!_ingress) _ingress = new IngressClient(httpUrl(), LIVEKIT_API_KEY, LIVEKIT_API_SECRET);
  return _ingress;
}

let _egress: EgressClient | null = null;
export function egress(): EgressClient {
  if (!_egress) _egress = new EgressClient(httpUrl(), LIVEKIT_API_KEY, LIVEKIT_API_SECRET);
  return _egress;
}

/**
 * How long a My Studio room stays open once everyone's connection has dropped (23 Dec 2026). LiveKit's own answer is 20
 * seconds: then the room closes, a returning host opens a NEW room, and the recorder and the stream are left filming the
 * old one. The empty-studio pass (myStudio.ts, every minute) is what ends a show nobody came back to, at two to three
 * minutes, so the room has to outlast it. It costs nothing while empty.
 */
export const STUDIO_ROOM_KEEP_S = 5 * 60;
/**
 * Every token into a My Studio room (my-<id>) carries it, because LiveKit applies it when a room opens and whoever comes
 * in first opens it (the host, a guest, the host's own stage view, a viewer).
 */
export function keepStudioRoom(at: AccessToken, room: string): AccessToken {
  if (/^my-\d+$/.test(room)) at.roomConfig = new RoomConfiguration({ departureTimeout: STUDIO_ROOM_KEEP_S });
  return at;
}

interface TokenArgs {
  room: string;
  identity: string;
  name: string;
  /** Speakers publish from the moment they arrive so the producer can see and
   *  hear them in the green room; what reaches the broadcast is decided by the
   *  composite, not by taking their camera away. */
  canPublish: boolean;
  /** Producers get roomAdmin so they can move people and stop the room. */
  admin?: boolean;
  attributes?: Record<string, string>;
  /**
   * Send data messages (chat, captions, cues). On unless false. A watch-only seat (a public viewer or listener) gets
   * false, so nobody watching can put words on the show, such as a fake caption line (UI/UX, 22 Dec).
   */
  canPublishData?: boolean;
}

/** Who a room token we issued belongs to: its identity and room, or null when it isn't ours, has expired, or is no room token. */
export async function verifyStudioToken(jwt: string): Promise<{ identity: string; room: string } | null> {
  if (!LIVEKIT_API_KEY || !LIVEKIT_API_SECRET || !jwt) return null;
  try {
    const claims = await new TokenVerifier(LIVEKIT_API_KEY, LIVEKIT_API_SECRET).verify(jwt);
    const identity = String(claims.sub ?? "");
    const room = String(claims.video?.room ?? "");
    return identity && room && claims.video?.roomJoin ? { identity, room } : null;
  } catch {
    return null;
  }
}

export async function studioToken({ room, identity, name, canPublish, admin, attributes, canPublishData }: TokenArgs): Promise<string> {
  const at = new AccessToken(LIVEKIT_API_KEY, LIVEKIT_API_SECRET, {
    identity,
    name,
    ttl: "6h", // longer than any single slot, short enough to expire after the event
    attributes,
  });
  at.addGrant({
    room,
    roomJoin: true,
    canPublish,
    canSubscribe: true,
    canPublishData: canPublishData !== false,
    canUpdateOwnMetadata: true,
    roomAdmin: admin === true,
  });
  return keepStudioRoom(at, room).toJwt();
}

/**
 * Mirrors "green room" / "on stage" onto the LiveKit participant so the
 * composite layout and every other client can see it without polling us.
 * Never throws: the participant may not have connected yet.
 */
/**
 * Puts the studio's own state on the room itself, so the broadcast template
 * (and every client) learns about it without asking us. This is what turns
 * "Start video now" into a real hard cut on air rather than a flag in our UI.
 */
export async function syncRoomMetadata(room: string, data: Record<string, unknown>): Promise<void> {
  if (!isLiveKitConfigured()) return;
  try {
    await rooms().updateRoomMetadata(room, JSON.stringify(data));
  } catch {
    /* the room may not exist until someone joins; the template reads it on join */
  }
}

export async function syncParticipantState(room: string, identity: string, state: string, extra?: Record<string, string>): Promise<void> {
  if (!isLiveKitConfigured()) return;
  try {
    await rooms().updateParticipant(room, identity, { attributes: { state, ...(extra ?? {}) } });
  } catch {
    /* not connected yet — they'll carry the state in their own token instead */
  }
}

export interface BroadcastTarget {
  /** rtmp:// or rtmps:// ingest URL with the stream key already appended. */
  url: string;
  label: string;
}

// Recordings are written straight from LiveKit's egress into Supabase Storage
// over its S3-compatible endpoint, so the file never passes through us. The S3
// access keys are separate from the service-role key: Supabase dashboard →
// Storage → S3 Access Keys.
// Where recordings land. Two options, because Supabase's project-wide upload
// ceiling (50MB on the free plan) is far below a 25-minute slot: point
// R2_* at a Cloudflare R2 bucket and it wins, otherwise we fall back to
// Supabase's S3 endpoint. Same protocol either way — only the credentials
// differ, so nothing above this line has to know.
const R2_ACCOUNT_ID = process.env.R2_ACCOUNT_ID ?? "";
const R2_ACCESS_KEY_ID = process.env.R2_ACCESS_KEY_ID ?? "";
const R2_SECRET_ACCESS_KEY = process.env.R2_SECRET_ACCESS_KEY ?? "";
const R2_BUCKET = process.env.R2_BUCKET || "militaryvoice-recordings";

const SB_BUCKET = process.env.RECORDINGS_BUCKET || "recordings";
const SB_ACCESS_KEY = process.env.SUPABASE_S3_ACCESS_KEY_ID ?? "";
const SB_SECRET = process.env.SUPABASE_S3_SECRET_ACCESS_KEY ?? "";
const SB_REGION = process.env.SUPABASE_S3_REGION ?? "";
const SUPABASE_URL = process.env.SUPABASE_URL ?? "";
const SB_ENDPOINT =
  process.env.SUPABASE_S3_ENDPOINT || `${SUPABASE_URL.replace(/\/$/, "")}/storage/v1/s3`;

export function usingR2(): boolean {
  return Boolean(R2_ACCOUNT_ID && R2_ACCESS_KEY_ID && R2_SECRET_ACCESS_KEY);
}

export interface StorageTarget {
  provider: "r2" | "supabase";
  bucket: string;
  endpoint: string;
  region: string;
  accessKey: string;
  secret: string;
}

export function storageTarget(): StorageTarget | null {
  if (usingR2()) {
    return {
      provider: "r2",
      bucket: R2_BUCKET,
      endpoint: `https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
      region: "auto",
      accessKey: R2_ACCESS_KEY_ID,
      secret: R2_SECRET_ACCESS_KEY,
    };
  }
  if (SB_ACCESS_KEY && SB_SECRET && SB_REGION && SUPABASE_URL) {
    return {
      provider: "supabase",
      bucket: SB_BUCKET,
      endpoint: SB_ENDPOINT,
      region: SB_REGION,
      accessKey: SB_ACCESS_KEY,
      secret: SB_SECRET,
    };
  }
  return null;
}

export function isRecordingConfigured(): boolean {
  return Boolean(isLiveKitConfigured() && storageTarget());
}

export function recordingsBucket(): string {
  return storageTarget()?.bucket ?? SB_BUCKET;
}

function s3Upload() {
  const t = storageTarget();
  if (!t) throw new Error("No recording storage configured.");
  return {
    accessKey: t.accessKey,
    secret: t.secret,
    region: t.region,
    bucket: t.bucket,
    endpoint: t.endpoint,
    forcePathStyle: true,
  };
}

function mp4Output(filepath: string): EncodedFileOutput {
  return {
    fileType: EncodedFileType.MP4,
    filepath,
    output: { case: "s3", value: s3Upload() },
  } as unknown as EncodedFileOutput;
}

/**
 * The long broadcast: one composite of the stage pushed to every destination
 * at once, running for the whole event. Returns the egress id, which is what
 * later add/remove calls need.
 */
export async function startBroadcast(
  room: string,
  targets: BroadcastTarget[],
  templateBaseUrl?: string,
  opts: { linkedin?: boolean } = {},
): Promise<string> {
  const stream: StreamOutput | undefined = targets.length
    ? ({ protocol: 1 /* RTMP, rtmps:// included */, urls: targets.map((t) => secureIngest(t.url)) } as StreamOutput)
    : undefined;
  // 1080p30 with a keyframe every 2 s and 48 kHz audio for every broadcast (PM, 17 Dec): one encode feeds every
  // destination, and Facebook, Twitch, Kick, X, LinkedIn and YouTube all want keyframes at 2 s (X: 3 s at most).
  void opts;
  const info = await egress().startRoomCompositeEgress(room, { stream }, { ...compositeOptions(templateBaseUrl), encodingOptions: broadcastEncoding() });
  return info.egressId;
}

/**
 * Twitch's default ingest over RTMPS (17 Dec): keys saved with rtmp://live.twitch.tv/app go out encrypted. Applied the
 * same way when adding and removing a destination, so the egress still matches the URL it was given.
 */
export function secureIngest(url: string): string {
  return url.replace(/^rtmp:\/\/live\.twitch\.tv(?::1935)?\/app\//i, "rtmps://ingest.global-contribute.live-video.net:443/app/");
}

/**
 * The broadcast encoding (LinkedIn's rules, 4 Dec 2026, now for every broadcast since 17 Dec): H.264 and AAC, 1080p30,
 * video 4.5 Mbps, audio 128 kbps at 48 kHz, a keyframe every 2 seconds. LiveKit's H264_1080P_30 preset matches on size and
 * bitrate but streams a keyframe every 4 s and audio at 44.1 kHz, which Facebook and Twitch flag.
 */
export function broadcastEncoding(): EncodingOptions {
  return new EncodingOptions({
    width: 1920, height: 1080, framerate: 30, videoCodec: VideoCodec.H264_MAIN, videoBitrate: 4500,
    audioCodec: AudioCodec.AAC, audioBitrate: 128, audioFrequency: 48000, keyFrameInterval: 2,
  });
}

/**
 * Our own page renders the broadcast when we can reach it publicly; otherwise
 * LiveKit's stock grid. Egress runs on LiveKit's servers, so a localhost
 * template would just be a blank screen — hence the fallback rather than a
 * hard requirement.
 */
function compositeOptions(templateBaseUrl?: string) {
  return templateBaseUrl
    ? { layout: "stage", customBaseUrl: templateBaseUrl }
    : { layout: "grid" };
}

/**
 * The short one: a separate composite recorded to a single MP4 for one
 * podcaster's slot. Runs alongside the broadcast, so stopping it never touches
 * what's going out.
 */
export async function startSegmentRecording(
  room: string,
  filepath: string,
  templateBaseUrl?: string,
): Promise<string> {
  // 1080p for every recording (Andrew, 28 Nov: "1080p for everyone"); LiveKit's default is 720p.
  const info = await egress().startRoomCompositeEgress(
    room,
    { file: mp4Output(filepath) },
    { ...compositeOptions(templateBaseUrl), encodingOptions: EncodingOptionsPreset.H264_1080P_30 },
  );
  return info.egressId;
}

/**
 * One person's own recording (separate tracks, 22 Dec 2026): their camera and mic, as LiveKit received them, to an MP4
 * at 720p. It stops by itself when they leave the room; stopEgressById ends it sooner (backstage, or the recording's end).
 */
export async function startPersonRecording(room: string, identity: string, filepath: string): Promise<string> {
  const info = await egress().startParticipantEgress(room, identity, { file: mp4Output(filepath) }, { encodingOptions: EncodingOptionsPreset.H264_720P_30 });
  return info.egressId;
}

/** One mic, copied as it arrives (no transcoding) into an Ogg file. Exported so a test can read exactly what we ask for. */
export function micRecordingRequest(room: string, trackSid: string, filepath: string): StartEgressRequest {
  return new StartEgressRequest({
    roomName: room,
    source: { case: "media", value: { audio: { routes: [{ match: { case: "trackId", value: trackSid } }] } } },
    // Passthrough takes one track by its id and a file with no type set: LiveKit picks Ogg for a mic.
    encoding: { case: "preset", value: EncodingOptionsPreset.PASSTHROUGH },
    outputs: [{ config: { case: "file", value: { filepath, disableManifest: true } } }],
    storage: { provider: { case: "s3", value: s3Upload() } },
  });
}

/**
 * One person's mic on its own (separate tracks without cameras, Andrew 22 Dec: "Audio + video opt-in"). LiveKit's newer
 * egress call: StartTrackEgress, which did this before, is on its way out. It ends by itself when the mic is unpublished
 * or they leave; stopEgressById ends it sooner.
 */
export async function startMicRecording(room: string, trackSid: string, filepath: string): Promise<string> {
  return (await egress().startEgress(micRecordingRequest(room, trackSid, filepath))).egressId;
}

/**
 * An outside show, recorded: the room's one feed (an RTMP stream) to a single
 * MP4, in LiveKit's own speaker layout (the feed fills the frame).
 */
export async function startRoomRecording(room: string, filepath: string): Promise<string> {
  const info = await egress().startRoomCompositeEgress(room, { file: mp4Output(filepath) }, { layout: "speaker", encodingOptions: EncodingOptionsPreset.H264_1080P_30 });
  return info.egressId;
}

/** Add or drop a destination without interrupting what's already going out. */
export async function updateBroadcastTargets(
  egressId: string,
  add: string[] = [],
  remove: string[] = [],
): Promise<void> {
  await egress().updateStream(egressId, add.map(secureIngest), remove.map(secureIngest));
}

/**
 * The egress ids LiveKit currently has running.
 *
 * Only STARTING and ACTIVE count. Everything else — complete, failed, aborted
 * — is over, whatever our own row still says about it.
 */
export async function runningEgressIds(): Promise<Set<string>> {
  const out = new Set<string>();
  for (const e of await egress().listEgress({})) {
    const status = String(e.status);
    if (status === "0" || status === "1" || /STARTING|ACTIVE/i.test(status)) out.add(e.egressId);
  }
  return out;
}

/** Whether an egress has finished starting and is pushing (so its outputs can be changed). */
export async function egressIsActive(egressId: string): Promise<boolean> {
  const [e] = await egress().listEgress({ egressId });
  const status = String(e?.status ?? "");
  return status === "1" || /ACTIVE/i.test(status);
}

/** How an egress actually ended, asked of LiveKit: for when its "ended" callback never arrived. */
export async function egressOutcome(egressId: string): Promise<{ ok: boolean; filename: string; durationSec: number; size: string; error: string } | null> {
  const [e] = await egress().listEgress({ egressId });
  if (!e) return null;
  type F = { filename?: string; duration?: bigint | number; size?: bigint | number };
  const x = e as unknown as { fileResults?: F[]; file?: F; result?: { case?: string; value?: F } };
  // Newer servers fill fileResults; a composite's file can also come back in the older "file" field.
  const file = x.fileResults?.[0] ?? x.file ?? (x.result?.case === "file" ? x.result.value : undefined);
  return {
    ok: Number(e.status) === 3,
    filename: file?.filename ? String(file.filename) : "",
    durationSec: file?.duration ? Math.round(Number(file.duration) / 1_000_000_000) : 0,
    size: file?.size ? String(file.size) : "0",
    error: String((e as unknown as { error?: string }).error ?? ""),
  };
}

/** One egress as LiveKit reports it now (status, times, file results), or null. For when its webhook never came. */
export async function egressInfoById(egressId: string) {
  const [e] = await egress().listEgress({ egressId });
  return e ?? null;
}

export async function stopEgressById(egressId: string): Promise<void> {
  await egress().stopEgress(egressId);
}

let _hooks: WebhookReceiver | null = null;
/** Verifies the Authorization header LiveKit signs its webhooks with. */
export function webhooks(): WebhookReceiver {
  if (!_hooks) _hooks = new WebhookReceiver(LIVEKIT_API_KEY, LIVEKIT_API_SECRET);
  return _hooks;
}

// ---- Ingress -----------------------------------------------------------------
// The other direction: instead of a podcaster coming to our studio page, we
// hand them an RTMP URL and key and they push their own produced feed in from
// OBS, StreamYard, Riverside — whatever they already run. It arrives in the
// room as an ordinary participant, so the producer promotes them to the stage
// exactly like anyone else. This is also the pipe Zoom will use.

export interface IngressCredentials {
  ingressId: string;
  url: string;
  streamKey: string;
}

export async function createRtmpIngress(args: {
  room: string;
  identity: string;
  name: string;
}): Promise<IngressCredentials> {
  const info = await ingress().createIngress(IngressInput.RTMP_INPUT, {
    name: args.name || args.identity,
    roomName: args.room,
    participantIdentity: args.identity,
    participantName: args.name || args.identity,
    // RTMP always needs transcoding — the encoder's output won't match what
    // the room's other participants are negotiating.
    enableTranscoding: true,
  });
  return { ingressId: info.ingressId, url: info.url, streamKey: info.streamKey };
}

export async function deleteIngress(ingressId: string): Promise<void> {
  await ingress().deleteIngress(ingressId);
}

/** Which encoder feeds exist, and whether anything is arriving on them. */
export async function listIngressForRoom(room: string) {
  return ingress().listIngress({ roomName: room });
}
