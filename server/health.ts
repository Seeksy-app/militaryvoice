// System health: is everything the site depends on answering right now?
//
// Each check asks its service something free (who am I, list one thing,
// account status), never anything that spends credits or sends anything.
// A service with no free question is checked for its key only, and says so.
// Two things can't be asked, only watched: the clip worker (on the Alex VPS since 22 Nov 2026) and
// Vercel's scheduled jobs. Both leave a heartbeat (beat()) as they work.
//
// /api/admin/health runs the checks for Admin → System health.
// /api/cron/health runs them every five minutes and posts to Slack when
// something goes down (after two misses in a row, so a blip doesn't page
// anyone) and again when it's back.
import { icSpending } from "./discovery.js";
import type { Express, RequestHandler } from "express";
import { eq, sql } from "drizzle-orm";
import { db, storage } from "./storage.js";
import { discoveryCache } from "../shared/schema.js";
import { egress, isLiveKitConfigured, rooms } from "./livekit.js";
import { stageStudios, mvEventStudios } from "./stageStudio.js";
import { explicitOn } from "./mvEvents.js";
import { signedRecordingUrl } from "./recordingStorage.js";
import { podscanUsedToday } from "./podscan.js";
import { fallbackSummary } from "./mvEvents.js";
import { SITE_ORIGIN } from "./origins.js";

export type HealthState = "ok" | "down" | "off";
export type HealthCheck = { key: string; name: string; group: string; powers: string; state: HealthState; detail: string; ms: number };

const env = (...names: string[]) => names.map((n) => (process.env[n] ?? "").trim()).find(Boolean) ?? "";
const now = () => new Date().toISOString();

// ---------------------------------------------------------------------------
// Heartbeats: the worker and the crons say they're alive as they go.
// ---------------------------------------------------------------------------
const lastWrite = new Map<string, number>();
/** "Still here." Written at most once a minute per server, so a busy loop doesn't hammer the database. */
export async function beat(key: string): Promise<void> {
  const t = Date.now();
  if (t - (lastWrite.get(key) ?? 0) < 60_000) return;
  lastWrite.set(key, t);
  const payload = JSON.stringify({ at: new Date(t).toISOString() });
  await db.insert(discoveryCache).values({ key: `health:beat:${key}`, payload, createdAt: now() })
    .onConflictDoUpdate({ target: discoveryCache.key, set: { payload, createdAt: now() } }).catch(() => {});
}
export async function lastBeat(key: string): Promise<number> {
  const [row] = await db.select().from(discoveryCache).where(eq(discoveryCache.key, `health:beat:${key}`));
  return row ? Date.parse(row.createdAt) : 0;
}
const ago = (ms: number) => {
  const m = Math.round(ms / 60_000);
  return m < 1 ? "just now" : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`;
};

// ---------------------------------------------------------------------------
// The checks
// ---------------------------------------------------------------------------
type Def = { key: string; name: string; group: string; powers: string; run: () => Promise<{ state: HealthState; detail: string }>; /** Uses our database: run one at a time (the pool is four connections). */ db?: boolean };

/** A GET that has to answer 2xx (or a status you name) within eight seconds. */
async function ping(url: string, init: RequestInit = {}, okStatus: (s: number) => boolean = (s) => s >= 200 && s < 300): Promise<{ state: HealthState; detail: string }> {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(8_000) });
  if (okStatus(res.status)) return { state: "ok", detail: "Answering" };
  const body = (await res.text().catch(() => "")).replace(/\s+/g, " ").slice(0, 120);
  return { state: "down", detail: `${res.status}${res.status === 401 || res.status === 403 ? " (the key was refused)" : ""}${body ? `: ${body}` : ""}` };
}
const keyOnly = (names: string[], what: string) => async () =>
  env(...names) ? { state: "ok" as const, detail: `Key set (${what})` } : { state: "off" as const, detail: `Not set here (${names[0]})` };

const DEFS: Def[] = [
  // The platform
  { key: "db", db: true, name: "Database", group: "The platform", powers: "Everything: accounts, shows, the lineup", run: async () => { await db.execute(sql`select 1`); return { state: "ok", detail: "Answering" }; } },
  {
    key: "livekit", name: "LiveKit", group: "The platform", powers: "Studio, green room, Rooms, going live",
    run: async () => {
      if (!isLiveKitConfigured()) return { state: "off", detail: "Not set up (LIVEKIT_URL)" };
      const list = await rooms().listRooms();
      return { state: "ok", detail: `${list.length} room${list.length === 1 ? "" : "s"} open` };
    },
  },
  {
    key: "egress", db: true, name: "LiveKit egress (broadcast and recording)", group: "The platform", powers: "Going live to YouTube and the destinations, recording the show",
    // LiveKit's own list of what's running, checked against what the studio believes is running.
    run: async () => {
      if (!isLiveKitConfigured()) return { state: "off", detail: "Not set up (LIVEKIT_URL)" };
      const all = await egress().listEgress({ active: true });
      const running = new Set(all.filter((e) => /^(0|1)$|STARTING|ACTIVE/i.test(String(e.status))).map((e) => e.egressId));
      const ev = await storage.getFeaturedEvent();
      const lost: string[] = [];
      let live = 0, recording = 0;
      // The featured event's studios as before, plus each LIVE stage's studio (Packet B), each counted once.
      // Track R (R-C), events:explicit:health on: every MV event on now (Radio's days included), all its studios.
      const studios = (await explicitOn("health")) ? [] : await storage.listStudios(ev.id);
      const extra = (await explicitOn("health"))
        ? (await mvEventStudios({ radio: true, liveOnly: true }).catch(() => [])).map((s) => s.event.id)
        : [];
      for (const id of extra) for (const st of await storage.listStudios(id)) if (!studios.some((x) => x.id === st.id)) studios.push(st);
      for (const s of await stageStudios().catch(() => [])) if (!studios.some((x) => x.id === s.studio.id)) studios.push(s.studio);
      for (const st of studios) {
        if (st.broadcastEgressId) { if (running.has(st.broadcastEgressId)) live++; else lost.push(`${st.name || "Studio"}'s broadcast`); }
        if (st.recordingEgressId) { if (running.has(st.recordingEgressId)) recording++; else lost.push(`${st.name || "Studio"}'s recording`); }
      }
      if (lost.length) return { state: "down", detail: `The studio thinks it's running but LiveKit has stopped: ${lost.join(", ")}` };
      return { state: "ok", detail: live || recording ? `${live ? "Broadcasting" : ""}${live && recording ? " and " : ""}${recording ? "recording" : ""} now · ${running.size} running` : running.size ? `${running.size} running` : "Ready (nothing on air)" };
    },
  },
  {
    key: "r2", name: "Recording storage (Cloudflare R2)", group: "The platform", powers: "Recordings, episodes, uploads, the Library",
    // A file that isn't there answers 404 when the key is good, 403 when it isn't.
    run: async () => {
      if (!env("R2_ACCESS_KEY_ID")) return { state: "off", detail: "Not set up (R2_ACCESS_KEY_ID)" };
      const r = await ping(await signedRecordingUrl("health/ping.txt", 120), { method: "GET" }, (s) => s === 404 || s === 200);
      return r.state === "ok" ? { state: "ok", detail: "Answering, key accepted" } : r;
    },
  },
  {
    key: "supabase", name: "Photo storage (Supabase)", group: "The platform", powers: "Headshots, show art, magazine pictures",
    run: async () => {
      const url = env("SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_URL").replace(/\/+$/, "");
      const key = env("SUPABASE_SERVICE_ROLE_KEY", "SUPABASE_SECRET_KEY");
      if (!url || !key) return { state: "off", detail: "Not set up (SUPABASE_URL)" };
      return ping(`${url}/storage/v1/bucket`, { headers: { Authorization: `Bearer ${key}`, apikey: key } });
    },
  },
  {
    key: "worker", db: true, name: "Clip worker (VPS)", group: "The platform", powers: "Clips, MP3s, imports, transcripts, magazine segments",
    run: async () => {
      const t = await lastBeat("worker");
      if (!t) return { state: "down", detail: "Hasn't checked in yet" };
      // It asks for work every few seconds; three quiet minutes means it's stopped,
      // unless every slot is full: then it doesn't ask, and the jobs' own progress is the sign of life.
      // When the VPS worker last started (its "started" note), so a redeploy can be seen rolling without the box.
      const notes = JSON.parse((await storage.getSetting("worker_notes").catch(() => "")) || "[]") as string[];
      const startedAt = Date.parse(notes.find((n) => / vps: started /.test(n))?.split(" ")[0] ?? "");
      const started = startedAt ? ` · started ${ago(Date.now() - startedAt)}` : "";
      if (Date.now() - t < 3 * 60_000) return { state: "ok", detail: `Asking for work (${ago(Date.now() - t)})${started}` };
      const running = ((await db.execute(sql`select clip_progress from recordings where clip_status = 'running'`)) as unknown as { rows?: { clip_progress: string }[] } & { clip_progress: string }[]);
      const list = (running.rows ?? running) as { clip_progress: string }[];
      const last = Math.max(0, ...list.map((r) => { try { return Date.parse(JSON.parse(r.clip_progress || "{}").at) || 0; } catch { return 0; } }));
      if (last && Date.now() - last < 3 * 60_000) return { state: "ok", detail: `Busy with ${list.length} ${list.length === 1 ? "clip" : "clips"} (progress ${ago(Date.now() - last)})` };
      return { state: "down", detail: `Last asked for work ${ago(Date.now() - t)}` };
    },
  },
  {
    key: "captions", db: true, name: "Live captions (VPS)", group: "The platform", powers: "Captions on the watch page, in the stream and saved with recordings",
    // The captions worker asks for rooms every 15 seconds, on air or not. Off until it has checked in once (it ships
    // with the 30 Nov build), then down after three quiet minutes. Today's minutes against the cap ride along.
    run: async () => {
      const t = await lastBeat("captions");
      if (!t) return { state: "off", detail: "Hasn't checked in yet" };
      const u = JSON.parse((await storage.getSetting(`captions-usage:${new Date().toISOString().slice(0, 10)}`).catch(() => "")) || "{}") as { sec?: number };
      const capN = Number(await storage.getSetting("captions:cap-day-min").catch(() => null));
      const cap = Number.isFinite(capN) && capN > 0 ? capN : 600;
      const used = `${Math.round((u.sec ?? 0) / 60)} of ${cap} min today`;
      if (Date.now() - t < 3 * 60_000) return { state: "ok", detail: `Checking rooms (${ago(Date.now() - t)}) · ${used}` };
      return { state: "down", detail: `Last checked rooms ${ago(Date.now() - t)} · ${used}` };
    },
  },
  {
    key: "booth-captions", db: true, name: "Booth captions (VPS)", group: "The platform", powers: "Free captions in the Radio booth (whisper.cpp on the VPS)",
    // The worker asks which Radio booking is on air every 10 seconds, on air or not. Off until it has checked in once,
    // then down after three quiet minutes. Its own start-up note says whether whisper ran.
    run: async () => {
      const t = await lastBeat("booth-captions");
      if (!t) return { state: "off", detail: "Hasn't checked in yet" };
      const notes = JSON.parse((await storage.getSetting("worker_notes").catch(() => "")) || "[]") as string[];
      const note = notes.find((n) => /booth captions/.test(n));
      const tail = note ? ` · ${note.split(" ").slice(1).join(" ").slice(0, 120)}` : "";
      if (Date.now() - t < 3 * 60_000) return { state: "ok", detail: `Checking the station (${ago(Date.now() - t)})${tail}` };
      return { state: "down", detail: `Last checked the station ${ago(Date.now() - t)}${tail}` };
    },
  },
  {
    key: "queue", db: true, name: "Worker queue (VPS)", group: "The platform", powers: "How much work is waiting for the clip worker, and whether any of it is stuck",
    // Every queue the worker takes from, counted where it lives. Red when work piles up or a job
    // has been "running" for over half an hour (the worker died holding it and hasn't handed it on).
    run: async () => {
      const stale = new Date(Date.now() - 30 * 60_000).toISOString();
      // One query, one connection: ten at once took the pool from every other check.
      const [row] = (await db.execute(sql`
        select
          count(*) filter (where clip_status = 'queued')::int as clips_wait,
          count(*) filter (where clip_status = 'running')::int as clips_run,
          count(*) filter (where clip_status = 'running' and clip_claimed_at <> '' and clip_claimed_at < ${stale})::int as clips_stuck,
          count(*) filter (where status = 'Importing')::int as imports,
          count(*) filter (where episode_edit like '%"status":"queued"%' or episode_edit like '%"status":"running"%')::int as edits,
          count(*) filter (where music_mix like '%"status":"queued"%' or music_mix like '%"status":"running"%')::int as music,
          count(*) filter (where edit_suggest like '%"status":"queued"%' or edit_suggest like '%"status":"running"%')::int as suggest,
          (select count(*) from segment_cuts where status in ('queued', 'claimed'))::int as cuts,
          (select count(*) from hosted_episodes where audio_job in ('queued', 'copy', 'running', 'copying'))::int as audio,
          (select count(*) from show_transcripts where status in ('queued', 'running'))::int as transcripts,
          (select count(*) from show_transcripts where status = 'queued' and created_at < ${new Date(Date.now() - 3 * 3600_000).toISOString()})::int as transcripts_old
        from recordings`)) as unknown as Record<string, number>[];
      const v = (k: string) => Number(row?.[k] ?? 0);
      const [clipsWait, clipsRun, clipsStuck, imports, edits, music, suggest, cuts, audio, transcripts] = ["clips_wait", "clips_run", "clips_stuck", "imports", "edits", "music", "suggest", "cuts", "audio", "transcripts"].map(v);
      const parts = ([[clipsWait, "clips waiting"], [clipsRun, "clips running"], [imports, "imports"], [edits, "episode edits"], [music, "music mixes"], [suggest, "edit suggestions"], [cuts, "magazine segments"], [audio, "episode MP3s"], [transcripts, "transcripts for Ask my show"]] as const)
        .filter(([c]) => c > 0).map(([c, label]) => `${c} ${label}`);
      // Transcripts come in batches (a whole back catalogue when Ask my show is switched on), so they
      // count against "backing up" only when one has waited over three hours.
      const transcriptsOld = v("transcripts_old");
      const total = clipsWait + clipsRun + imports + edits + music + suggest + cuts + audio;
      if (transcriptsOld) return { state: "down", detail: `${transcriptsOld} transcript${transcriptsOld === 1 ? " has" : "s have"} waited over 3 hours · ${parts.join(", ")}` };
      if (clipsStuck) return { state: "down", detail: `${clipsStuck} clip job${clipsStuck === 1 ? "" : "s"} stuck over 30 min${parts.length ? ` · ${parts.join(", ")}` : ""}` };
      if (total >= 15) return { state: "down", detail: `Backing up: ${parts.join(", ")}` };
      return { state: "ok", detail: total + transcripts ? parts.join(", ") : "Empty, nothing waiting" };
    },
  },
  {
    key: "cron", db: true, name: "Scheduled jobs (Vercel cron)", group: "The platform", powers: "Reminders, nudges, channel go-live, Listen Notes, reach",
    run: async () => {
      const t = await lastBeat("cron");
      if (!t) return { state: "down", detail: "No run seen yet" };
      return Date.now() - t < 5 * 60_000 ? { state: "ok", detail: `Last ran ${ago(Date.now() - t)}` } : { state: "down", detail: `Last ran ${ago(Date.now() - t)}` };
    },
  },
  {
    key: "ingest", db: true, name: "Ingest box (own RTMP server)", group: "The platform", powers: "Stream in on our own server: StreamYard and OBS feeds recorded to the Library",
    run: async () => {
      // Off until the box is switched on (INGEST_TOKEN set and the engine chosen); then its 30-second heartbeat is the proof it is up.
      const on = !!(process.env.INGEST_TOKEN ?? "").trim() && (await storage.getSetting("streamin:engine")) === "own";
      const t = await lastBeat("ingest");
      if (!on) return { state: "off", detail: t ? `Not the engine in use (last heard ${ago(Date.now() - t)})` : "Not in use yet" };
      if (!t) return { state: "down", detail: "The box hasn't checked in yet" };
      return Date.now() - t < 3 * 60_000 ? { state: "ok", detail: `Answering (${ago(Date.now() - t)})` } : { state: "down", detail: `Silent since ${ago(Date.now() - t)}. New stream keys fall back to LiveKit.` };
    },
  },
  // Mail and messages
  {
    key: "resend", name: "Email (Resend)", group: "Mail and messages", powers: "Every email we send, and hello@ coming in",
    run: async () => (env("RESEND_API_KEY") ? ping("https://api.resend.com/domains", { headers: { Authorization: `Bearer ${env("RESEND_API_KEY")}` } }) : { state: "off", detail: "Not set up (RESEND_API_KEY)" }),
  },
  { key: "slack", name: "Slack alerts", group: "Mail and messages", powers: "Inbox alerts, and these health alerts", run: async () => (/^https:\/\/hooks\.slack\.com\//.test(env("SLACK_INBOX_WEBHOOK_URL")) ? { state: "ok", detail: "Webhook set" } : { state: "off", detail: "Not set up (SLACK_INBOX_WEBHOOK_URL)" }) },
  { key: "push", name: "App notifications (Web Push)", group: "Mail and messages", powers: "Phone and desktop notifications", run: keyOnly(["VAPID_PRIVATE_KEY"], "VAPID") },
  // SI
  {
    key: "anthropic", name: "Claude (Anthropic)", group: "SI", powers: "Alex, magazine drafts, inbox replies, SI search",
    // A one-token message, not the model list (8 Oct: the list answered while every call failed
    // with "credit balance is too low", so Alex, clips and inbox replies were down with a green light).
    run: async () => {
      const k = env("ANTHROPIC_API_KEY");
      if (!k) return { state: "off", detail: "Not set up (ANTHROPIC_API_KEY)" };
      const res = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: { "x-api-key": k, "anthropic-version": "2023-06-01", "content-type": "application/json" },
        body: JSON.stringify({ model: "claude-haiku-4-5-20251001", max_tokens: 1, messages: [{ role: "user", content: "ok" }] }),
        signal: AbortSignal.timeout(10_000),
      }).catch((e: Error) => ({ ok: false, status: 0, text: async () => e.message }) as unknown as Response);
      if (res.ok) return { state: "ok", detail: "Answering" };
      const body = await res.text().catch(() => "");
      if (/credit balance/i.test(body)) return { state: "down", detail: "Out of credit: Alex, clip moments and inbox replies are failing. Top up in the Anthropic console (Plans & Billing)." };
      return { state: "down", detail: `${res.status}: ${body.slice(0, 120)}` };
    },
  },
  {
    key: "fal", name: "fal", group: "SI", powers: "Photo cut-outs, styles and living photos on Social Bio Links",
    // No status call, but an empty request is refused before it costs anything, and a locked account says so (Exhausted balance, 17 Nov).
    run: async () => {
      const k = env("FAL_KEY");
      if (!k) return { state: "off", detail: "Not set up (FAL_KEY)" };
      const res = await fetch("https://fal.run/fal-ai/birefnet", { method: "POST", headers: { Authorization: `Key ${k}`, "Content-Type": "application/json" }, body: "{}", signal: AbortSignal.timeout(8_000) });
      const body = await res.text().catch(() => "");
      if (res.status === 403 && /balance|locked/i.test(body)) return { state: "down", detail: "Out of balance: cut-outs and styles are failing. Top up at fal.ai/dashboard/billing" };
      if (res.status === 401 || res.status === 403) return { state: "down", detail: `${res.status} (the key was refused)` };
      return { state: "ok", detail: "Key set, balance available" };
    },
  },
  {
    key: "elevenlabs", name: "ElevenLabs", group: "SI", powers: "Voice in clips and reads",
    run: async () => {
      const k = env("ELEVENLABS_API_KEY", "ELEVEN_LABS_API_KEY");
      if (!k) return { state: "off", detail: "Runs on the clip worker; no key here" };
      // Credit left, not just "answering" (7 Oct: it ran out and clipping quietly made slices). Under 5% left
      // counts as down, so the five-minute check Slacks the team before transcription stops.
      const sub = await fetch("https://api.elevenlabs.io/v1/user/subscription", { headers: { "xi-api-key": k }, signal: AbortSignal.timeout(8_000) }).catch(() => null);
      if (sub?.ok) {
        const j = (await sub.json().catch(() => ({}))) as { character_count?: number; character_limit?: number; next_character_count_reset_unix?: number };
        const used = Number(j.character_count) || 0, limit = Number(j.character_limit) || 0;
        if (limit > 0) {
          const left = Math.max(0, limit - used);
          const reset = j.next_character_count_reset_unix ? `, resets ${new Date(j.next_character_count_reset_unix * 1000).toLocaleDateString("en-US", { month: "short", day: "numeric" })}` : "";
          const detail = `${left.toLocaleString("en-US")} of ${limit.toLocaleString("en-US")} credits left${reset}`;
          return left / limit < 0.05 ? { state: "down", detail: `Almost out: ${detail}. Top up, or transcription for clips stops.` } : { state: "ok", detail };
        }
      }
      const res = await fetch("https://api.elevenlabs.io/v1/user", { headers: { "xi-api-key": k }, signal: AbortSignal.timeout(8_000) });
      if (res.ok) return { state: "ok", detail: "Answering" };
      const body = await res.text().catch(() => "");
      // A key limited to voice work can't read the account; being told so means the key itself was accepted.
      if (/missing the permission/i.test(body)) return { state: "ok", detail: "Key accepted (limited to voice work)" };
      return { state: "down", detail: `${res.status}${res.status === 401 ? " (the key was refused)" : ""}` };
    },
  },
  // Social, podcasts and data
  {
    key: "uploadpost", name: "Upload-Post", group: "Social and podcasts", powers: "Connected accounts, posting, the social calendar",
    run: async () => (env("UPLOAD_POST_API_KEY") ? ping("https://api.upload-post.com/api/uploadposts/users", { headers: { Authorization: `Apikey ${env("UPLOAD_POST_API_KEY")}` } }) : { state: "off", detail: "Not set up (UPLOAD_POST_API_KEY)" }),
  },
  { key: "google", name: "YouTube (Google sign-in)", group: "Social and podcasts", powers: "Connect YouTube, going live to a channel", run: keyOnly(["GOOGLE_CLIENT_ID"], "OAuth app") },
  {
    key: "zoom", name: "Zoom", group: "Social and podcasts", powers: "Zoom recordings into the Library",
    // The Client ID isn't secret: it's in every Connect Zoom link. The development app only lets in
    // Andrew's own Zoom account, so the production one has to be the one live.
    run: async () => {
      const id = env("ZOOM_CLIENT_ID");
      if (!id) return { state: "off", detail: "Not set up (ZOOM_CLIENT_ID)" };
      if (!env("ZOOM_CLIENT_SECRET") || !env("ZOOM_WEBHOOK_SECRET")) return { state: "down", detail: "The client secret or the webhook secret token is missing" };
      // The secret's last five characters only (the masked-key pattern), to match against Zoom's app page.
      const tail = env("ZOOM_CLIENT_SECRET").slice(-5);
      if (id === "_TSk8NSeTVi0F49DvYLN8g") return { state: "ok", detail: `Production app (approved by Zoom) · secret ends …${tail} · webhook token set` };
      if (id === "cexDlz0aTiS2L9byinKIsQ") return { state: "down", detail: "The development app's keys are live: only Andrew's own Zoom can connect. Switch Vercel to the production Client ID and secret" };
      return { state: "ok", detail: "Key set (an app we don't recognise)" };
    },
  },
  { key: "listennotes", name: "Listen Notes", group: "Social and podcasts", powers: "Podcast search, Listen Notes listing", run: keyOnly(["LISTEN_API_KEY"], "requests are counted, so not spent on a check") },
  {
    key: "podchaser", name: "Podchaser", group: "Social and podcasts", powers: "Hosts & guests search",
    run: async () => {
      const k = env("PODCHASER_API_KEY", "PODCHASER_CLIENT_ID", "PODCHASER_KEY");
      // Podscan leads Hosts & guests since 7 Oct; Podchaser is paid again (12 Oct) and kept beside it, so it's checked too.
      if (!k) return { state: "off", detail: "Not set up (PODCHASER_API_KEY)" };
      const r = await ping("https://developers.podchaser.com/api/rest/v1/usage", { headers: { "x-api-key": k } });
      return env("PODSCAN_API_KEY") && r.state === "ok" ? { ...r, detail: `${r.detail} · alongside Podscan` } : r;
    },
  },
  {
    key: "podscan", name: "Podscan", group: "Social and podcasts", powers: "Hosts & guests in Discovery (people from episode transcripts)",
    // No call here: every request counts against the day (100 on the trial), and this runs every five minutes.
    run: async () => {
      if (!env("PODSCAN_API_KEY")) return { state: "off", detail: "Not set up (PODSCAN_API_KEY); Hosts & guests uses Listen Notes" };
      const u = await podscanUsedToday().catch(() => null);
      return { state: "ok", detail: `Key set${u ? `; ${u.used} of ${u.cap} requests used today` : ""}` };
    },
  },
  {
    key: "influencers", name: "Influencers Club", group: "Social and podcasts", powers: "Discovery creator search and profiles",
    run: async () => {
      // Credits are scarce (100 on 7 Oct): show what's been spent against the daily cap.
      const spend = await icSpending().catch(() => null);
      const spent = spend ? `; spent ${spend.today.toFixed(1)} of ${spend.cap} credits today, ${spend.month.toFixed(1)} this month` : "";
      const k = env("INFLUENCER_CLUB_API_KEY");
      if (!k) return { state: "off", detail: "Not set up (INFLUENCER_CLUB_API_KEY)" };
      const res = await fetch("https://api-dashboard.influencers.club/public/v1/account/credits", { headers: { Authorization: `Bearer ${k}` }, signal: AbortSignal.timeout(8_000) });
      if (res.ok) return { state: "ok", detail: `Answering${spent}` };
      const body = await res.text().catch(() => "");
      // Their API answers a bad key in JSON; an HTML page means the address, not the key (they have no free status call).
      if (body.trimStart().startsWith("<")) return { state: "ok", detail: `Reachable, key set${spent}` };
      return { state: "down", detail: `${res.status}${res.status === 401 || res.status === 403 ? " (the key was refused)" : ""}: ${body.slice(0, 100)}` };
    },
  },
  {
    key: "serpapi", name: "SerpApi", group: "Social and podcasts", powers: "Brand prospects (Meta's ad library) and Travel's flight fares",
    // The account call is free (it uses no search): plan and searches left this month.
    run: async () => {
      const names = ["SERPAPI_API_KEY", "SERP_API_KEY", "SEARCHAPI_API_KEY", "SEARCH_API_KEY", "SEARCHAPI_KEY"];
      const used = names.find((n) => (process.env[n] ?? "").trim());
      const k = (env(...names) ?? "").trim().replace(/^["']|["']$/g, "");
      if (!k) return { state: "off", detail: "Not set here (SERPAPI_API_KEY)" };
      const res = await fetch(`https://serpapi.com/account.json?api_key=${encodeURIComponent(k)}`, { signal: AbortSignal.timeout(8000) });
      const j = (await res.json().catch(() => ({}))) as { plan_name?: string; total_searches_left?: number; searches_per_month?: number; error?: string };
      // Which variable it read and the key's length (never the key): enough to spot a wrong name or a cut-off paste.
      if (!res.ok || j.error) return { state: "down", detail: `${res.status}${res.status === 401 ? " (the key was refused)" : ""}: ${String(j.error ?? "").slice(0, 100)} [${used}, ${k.length} characters]` };
      const left = Number(j.total_searches_left);
      return { state: Number.isFinite(left) && left <= 0 ? "down" : "ok", detail: `${String(j.plan_name || "SerpApi").replace(/\s*plan$/i, "")} plan: ${j.total_searches_left ?? "?"} searches left this month${j.searches_per_month ? ` of ${j.searches_per_month}` : ""}${used !== "SERPAPI_API_KEY" ? ` (key read from ${used})` : ""}` };
    },
  },
  {
    // Brands that fit your show (brandsFit.ts): the last run, the week's searches against the cap, the switch. Never "down".
    key: "brands-fit", db: true, name: "Brands that fit", group: "Social and podcasts", powers: "Sponsor matches from each show's topics (SerpApi searches, weekly cap)",
    run: async () => (await import("./brandsFit.js")).healthLine(),
  },
  { key: "parallel", name: "Parallel", group: "Social and podcasts", powers: "Sponsor finder research", run: keyOnly(["PARALLEL_API_KEY", "PARALLEL_AI_API_KEY", "PARALLELAI_API_KEY", "PARALLEL_KEY", "PARALLEL_WEB_API_KEY"], "no free status call") },
  // Money and safety
  {
    key: "stripe", name: "Stripe", group: "Payments and safety", powers: "Pōstify plans and tokens",
    // Says live or test too: a test key takes no real money, which is the
    // first thing to know before opening paid plans.
    run: async () => {
      const k = env("STRIPE_SECRET_KEY");
      if (!k) return { state: "off", detail: "Not set up (STRIPE_SECRET_KEY)" };
      const r = await ping("https://api.stripe.com/v1/balance", { headers: { Authorization: `Bearer ${k}` } });
      const mode = /^(sk|rk)_live_/.test(k) ? "live mode" : /^(sk|rk)_test_/.test(k) ? "TEST mode (no real charges)" : "";
      const hook = env("STRIPE_WEBHOOK_SECRET") ? "webhook set" : "no webhook secret";
      return r.state === "ok" ? { ...r, detail: [r.detail, mode, hook].filter(Boolean).join(" · ") } : r;
    },
  },
  { key: "turnstile", name: "Cloudflare Turnstile", group: "Payments and safety", powers: "The \"are you human\" check on public forms", run: keyOnly(["TURNSTILE_SECRET_KEY"], "site key pair") },
  {
    // Track R (26 Nov): which areas still lean on the featured event. Never "down" (it's a to-do list, not an outage), so it never pages anyone.
    key: "event-fallbacks", db: true, name: "Featured-event fallbacks", group: "The platform", powers: "Track R: each area is ready to switch once its count reads zero for 24 hours",
    run: async () => {
      const f = (await fallbackSummary()).filter((x) => x.last24h > 0 || x.explicit);
      const leaning = f.filter((x) => x.last24h > 0).sort((a, b) => b.last24h - a.last24h).map((x) => `${x.area} ${x.last24h}`);
      const on = f.filter((x) => x.explicit).map((x) => x.area);
      return { state: "ok", detail: [leaning.length ? `Last 24 h: ${leaning.join(", ")}` : "None in the last 24 h", on.length ? `Switched: ${on.join(", ")}` : ""].filter(Boolean).join(" · ") };
    },
  },
];

/** Checks that need the main routes' helpers (e.g. a channel's YouTube sign-in) are added from there. */
const EXTRA: Def[] = [];
export function addHealthCheck(d: Omit<Def, "db"> & { db?: boolean }): void {
  if (!EXTRA.some((x) => x.key === d.key)) EXTRA.push(d);
}

type HealthResult = { checkedAt: string; checks: HealthCheck[]; ok: number; down: number; off: number };
let inflight: Promise<HealthResult> | null = null;
let last: { at: number; r: HealthResult } | null = null;

/** The checks, run once at a time: callers within fifteen seconds share a run (the page and the top-bar light ask together). */
export async function runHealth(fresh = false): Promise<HealthResult> {
  if (!fresh && last && Date.now() - last.at < 15_000) return last.r;
  if (inflight) return inflight;
  inflight = runAll().then((r) => { last = { at: Date.now(), r }; return r; }).finally(() => { inflight = null; });
  return inflight;
}

async function runAll(): Promise<HealthResult> {
  const all = [...DEFS.slice(0, DEFS.findIndex((d) => d.key === "uploadpost")), ...EXTRA, ...DEFS.slice(DEFS.findIndex((d) => d.key === "uploadpost"))];
  const one = async (d: Def): Promise<HealthCheck> => {
    const t = Date.now();
    try {
      const r = await Promise.race([d.run(), new Promise<{ state: HealthState; detail: string }>((resolve) => setTimeout(() => resolve({ state: "down", detail: "No answer in 10 seconds" }), 10_000))]);
      return { key: d.key, name: d.name, group: d.group, powers: d.powers, ...r, ms: Date.now() - t };
    } catch (err) {
      return { key: d.key, name: d.name, group: d.group, powers: d.powers, state: "down", detail: ((err as Error).message || "Error").slice(0, 160), ms: Date.now() - t };
    }
  };
  // Outside services all at once; our database ones in turn, alongside them.
  const byKey = new Map<string, HealthCheck>();
  await Promise.all([
    Promise.all(all.filter((d) => !d.db).map(async (d) => byKey.set(d.key, await one(d)))),
    (async () => { for (const d of all.filter((x) => x.db)) byKey.set(d.key, await one(d)); })(),
  ]);
  const checks = all.map((d) => byKey.get(d.key)!);
  return { checkedAt: now(), checks, ok: checks.filter((c) => c.state === "ok").length, down: checks.filter((c) => c.state === "down").length, off: checks.filter((c) => c.state === "off").length };
}

// ---------------------------------------------------------------------------
// Alerts
// ---------------------------------------------------------------------------
type Memory = Record<string, { state: HealthState; misses: number; alerted: boolean }>;

async function slack(text: string): Promise<void> {
  const url = env("SLACK_INBOX_WEBHOOK_URL");
  if (!/^https:\/\/hooks\.slack\.com\//.test(url)) return;
  await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text }), signal: AbortSignal.timeout(8_000) }).catch(() => {});
}

/**
 * fal.ai just refused a customer's request (no balance, or the key was refused): tell Slack at once, not after the five-minute check has missed twice.
 * At most once every six hours, however many requests fail meanwhile.
 */
export async function noteFalRefused(where: string): Promise<void> {
  try {
    const [row] = await db.select().from(discoveryCache).where(eq(discoveryCache.key, "fal:alerted"));
    if (row && Date.now() - Date.parse(row.createdAt) < 6 * 3600_000) return;
    await db.insert(discoveryCache).values({ key: "fal:alerted", payload: where, createdAt: now() }).onConflictDoUpdate({ target: discoveryCache.key, set: { payload: where, createdAt: now() } });
    await slack(`:red_circle: *fal.ai refused a request* (${where}). The balance is probably used up. Photo styles, Fix up, cut-outs and talking intros stop until it's topped up: fal.ai/dashboard/billing\n<${SITE_ORIGIN}/admin/health|Open System health>`);
  } catch { /* an alert that can't be sent must never break the customer's request */ }
}

/** Run the checks, remember them, and tell Slack what changed. */
export async function healthAlerts(): Promise<{ down: string[]; alerted: string[]; recovered: string[] }> {
  const r = await runHealth(true);
  const [row] = await db.select().from(discoveryCache).where(eq(discoveryCache.key, "health:memory"));
  const mem: Memory = (() => { try { return row ? JSON.parse(row.payload) : {}; } catch { return {}; } })();
  const alerted: string[] = [];
  const recovered: string[] = [];
  for (const c of r.checks) {
    const prev = mem[c.key] ?? { state: "ok", misses: 0, alerted: false };
    if (c.state === "down") {
      const misses = prev.misses + 1;
      // Two misses in a row (ten minutes) before anyone is told: a single slow answer isn't an outage.
      if (misses >= 2 && !prev.alerted) { alerted.push(c.key); await slack(`:red_circle: *${c.name} is down.* ${c.detail}\nIt powers: ${c.powers}.\n<${SITE_ORIGIN}/admin/health|Open System health>`); }
      mem[c.key] = { state: "down", misses, alerted: prev.alerted || misses >= 2 };
    } else {
      if (prev.alerted) { recovered.push(c.key); await slack(`:large_green_circle: *${c.name} is back.* ${c.detail}`); }
      mem[c.key] = { state: c.state, misses: 0, alerted: false };
    }
  }
  const payload = JSON.stringify(mem);
  await db.insert(discoveryCache).values({ key: "health:memory", payload, createdAt: now() }).onConflictDoUpdate({ target: discoveryCache.key, set: { payload, createdAt: now() } });
  return { down: r.checks.filter((c) => c.state === "down").map((c) => c.key), alerted, recovered };
}

export function registerHealth(app: Express, requireAdmin: RequestHandler): void {
  app.get("/api/admin/health", requireAdmin, async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.json(await runHealth(req.query.fresh === "1"));
  });
  app.get("/api/cron/health", async (req, res) => {
    const secret = process.env.CRON_SECRET;
    if (secret && (req.headers.authorization ?? "").replace(/^Bearer\s+/i, "") !== secret) return res.status(401).json({ message: "Not authorised." });
    await beat("cron");
    res.json(await healthAlerts());
  });
}
