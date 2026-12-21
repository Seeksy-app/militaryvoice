// Admin → Queues (Andrew approved the design, 19 Dec 2026; plan: queues-dashboard-engineering.md).
//
// One row per queue: what's waiting, in progress, how old the oldest is, what failed in 24 hours, and a red or amber
// flag whose rule is in plain words. Each row opens to its 10 oldest or stuck items, each with the podcaster it
// belongs to (show name and account; the page opens the account through Admin's view-as).
//
// The rules live here once: the page reads them, and so does the "Queues" System health check, whose Slack alert
// carries counts and queue names only, never a show or a person. Read-only: nothing here changes a row.
import type { Express, RequestHandler } from "express";
import { sql, type SQL } from "drizzle-orm";
import { db } from "./storage.js";
import { addHealthCheck, runHealth } from "./health.js";

export type QueueGroup = "worker" | "mail" | "social" | "workers" | "more";
export type QueueFlag = "ok" | "amber" | "red";
export type QueueRow = { key: string; group: QueueGroup; name: string; waiting: number; inProgress: number; oldestMin: number | null; failed24h: number; flag: QueueFlag; rule: string; link: { label: string; href: string } | null };
export type QueueItem = { id: number | string; what: string; state: "waiting" | "in progress" | "stuck" | "failed" | "held"; ageMin: number | null; error: string | null; link: { label: string; href: string } | null; account: { email: string; name: string; show: string } | null; note?: string | null };

type Agg = { waiting: number; running: number; waitMin: number | null; runMin: number | null; failed24h: number; special: number };
type Raw = { id: number | string; what: string; state: QueueItem["state"]; age_min: number | null; error: string | null; email: string | null; href: string | null; note?: string | null };

/** One queue: how to count it, when it's red or amber, and how to list its items. */
type Def = {
  key: string; group: QueueGroup; name: string;
  link: { label: string; href: string } | null;
  /** Red when the oldest waiting is over this (minutes). */
  waitRed?: number;
  /** Red when something has been in progress over this (minutes). */
  runRed?: number;
  /** Amber when anything failed in 24 h. */
  failedAmber?: boolean;
  /** Amber when the oldest waiting is over this (minutes), for queues that are slow by nature. */
  waitAmber?: number;
  /** The words for that amber, when "Waiting over N hours" isn't the point. */
  waitAmberRule?: string;
  /** `special` counts something that is red the moment there is one (a claim that never finished, a held email). */
  specialRed?: string;
  agg: () => SQL;
  items: () => SQL;
};

// ---- SQL helpers: times are ISO text columns; job blobs are JSON text with "status" and "at" ----
const ts = (col: string) => sql.raw(`nullif(${col}, '')::timestamptz`);
const mins = (col: string) => sql.raw(`floor(extract(epoch from (now() - nullif(${col}, '')::timestamptz)) / 60)::int`);
// ": ?": a blob Postgres itself rewrote has a space after the colon.
const jstat = (col: string) => sql.raw(`substring(${col} from '"status": ?"([a-z_]+)"')`);
const jat = (col: string) => `substring(${col} from '"at": ?"([^"]+)"')`;
/** When the run first started, which a retry or a minute-by-minute "still on it" doesn't move. */
const jsince = (col: string) => `coalesce(substring(${col} from '"since": ?"([^"]+)"'), ${jat(col)})`;
const jerr = (col: string) => sql.raw(`substring(${col} from '"error":"([^"]{0,200})')`);
const DAY = sql`now() - interval '24 hours'`;

/** A recording job kept as JSON in one column of recordings (episode edits, clean, music, suggest). */
function recJob(key: string, name: string, col: string, waitRed: number, runRed: number, at = jat(col)): Def {
  const st = jstat(col);
  return {
    key, group: "worker", name, link: { label: "Recordings & clips", href: "/admin/clips" }, waitRed, runRed, failedAmber: true,
    agg: () => sql`select
        count(*) filter (where ${st} = 'queued')::int as waiting,
        count(*) filter (where ${st} = 'running')::int as running,
        max(${mins(at)}) filter (where ${st} = 'queued') as "waitMin",
        max(${mins(at)}) filter (where ${st} = 'running') as "runMin",
        count(*) filter (where ${st} = 'failed' and ${ts(at)} > ${DAY})::int as "failed24h",
        0 as special
      from recordings where ${sql.raw(col)} like '%"status":%'`,
    items: () => sql`select id, coalesce(nullif(title, ''), 'Recording') as what,
        case ${st} when 'queued' then 'waiting' when 'running' then (case when ${mins(at)} > ${runRed} then 'stuck' else 'in progress' end) else 'failed' end as state,
        ${mins(at)} as age_min, ${jerr(col)} as error, email, null as href
      from recordings where ${st} in ('queued', 'running') or (${st} = 'failed' and ${ts(at)} > ${DAY})
      order by (${st} = 'failed'), ${ts(at)} asc nulls last limit 10`,
  };
}

/** A hosted-episode job column (audio, make a video, bookends) with its _at and _error columns. */
function epJob(key: string, name: string, col: string, wait: string[], run: string[], waitRed: number | undefined, runRed: number, errCol: string | null): Def {
  const at = `e.${col}_at`, w = sql.raw(wait.map((x) => `'${x}'`).join(",") || "''"), r = sql.raw(run.map((x) => `'${x}'`).join(","));
  const err = errCol ? sql.raw(`nullif(e.${errCol}, '')`) : sql`null`;
  return {
    key, group: "worker", name, link: null, waitRed, runRed, failedAmber: true,
    agg: () => sql`select
        count(*) filter (where e.${sql.raw(col)} in (${w}))::int as waiting,
        count(*) filter (where e.${sql.raw(col)} in (${r}))::int as running,
        max(${mins(at)}) filter (where e.${sql.raw(col)} in (${w})) as "waitMin",
        max(${mins(at)}) filter (where e.${sql.raw(col)} in (${r})) as "runMin",
        count(*) filter (where e.${sql.raw(col)} = 'failed' and (${ts(at)} > ${DAY} or ${ts(at)} is null))::int as "failed24h",
        0 as special
      from hosted_episodes e where e.${sql.raw(col)} <> ''`,
    items: () => sql`select e.id, coalesce(nullif(e.title, ''), 'Episode') as what,
        case when e.${sql.raw(col)} in (${w}) then 'waiting' when e.${sql.raw(col)} in (${r}) then (case when ${mins(at)} > ${runRed} then 'stuck' else 'in progress' end) else 'failed' end as state,
        ${mins(at)} as age_min, ${err} as error, s.email, null as href
      from hosted_episodes e left join hosted_shows s on s.id = e.show_id
      where e.${sql.raw(col)} in (${w}) or e.${sql.raw(col)} in (${r}) or (e.${sql.raw(col)} = 'failed' and (${ts(at)} > ${DAY} or ${ts(at)} is null))
      order by (e.${sql.raw(col)} = 'failed'), ${ts(at)} asc nulls last limit 10`,
  };
}

/** A table with a plain status column. */
function statusTable(o: {
  key: string; group: QueueGroup; name: string; link: Def["link"]; table: string; alias?: string;
  wait: string[]; run: string[]; failed?: string[];
  /** The status column, when it isn't "status" (clip text edits use edit_status). */
  col?: string;
  /** When waiting started counting (a due time for timed sends). */
  waitAt: string; runAt: string; failedAt?: string;
  /** Only these count as waiting (e.g. due now). */
  waitWhere?: string;
  waitRed?: number; runRed?: number; waitAmber?: number; failedAmber?: boolean;
  what: string; error: string | null; email: string | null; join?: string;
}): Def {
  const a = o.alias ?? "t", st = `${a}.${o.col ?? "status"}`, list = (x: string[]) => sql.raw(x.map((v) => `'${v}'`).join(",") || "''");
  const w = list(o.wait), r = list(o.run), f = list(o.failed ?? ["failed"]);
  const waitCond = sql.raw(`${st} in (${o.wait.map((v) => `'${v}'`).join(",") || "''"})${o.waitWhere ? ` and ${o.waitWhere}` : ""}`);
  const from = sql.raw(`${o.table} ${a}${o.join ? ` ${o.join}` : ""}`);
  const failedAt = o.failedAt ?? o.waitAt;
  return {
    key: o.key, group: o.group, name: o.name, link: o.link, waitRed: o.waitRed, runRed: o.runRed, waitAmber: o.waitAmber, failedAmber: o.failedAmber,
    agg: () => sql`select
        count(*) filter (where ${waitCond})::int as waiting,
        count(*) filter (where ${sql.raw(st)} in (${r}))::int as running,
        max(${mins(o.waitAt)}) filter (where ${waitCond}) as "waitMin",
        max(${mins(o.runAt)}) filter (where ${sql.raw(st)} in (${r})) as "runMin",
        count(*) filter (where ${sql.raw(st)} in (${f}) and ${ts(failedAt)} > ${DAY})::int as "failed24h",
        0 as special
      from ${from}`,
    items: () => sql`select ${sql.raw(a)}.id, ${sql.raw(o.what)} as what,
        case when ${waitCond} then 'waiting' when ${sql.raw(st)} in (${r}) then (case when ${mins(o.runAt)} > ${o.runRed ?? 1e9} then 'stuck' else 'in progress' end) else 'failed' end as state,
        case when ${sql.raw(st)} in (${r}) then ${mins(o.runAt)} when ${sql.raw(st)} in (${f}) then ${mins(failedAt)} else ${mins(o.waitAt)} end as age_min,
        ${o.error ? sql.raw(`nullif(${o.error}, '')`) : sql`null`} as error, ${o.email ? sql.raw(o.email) : sql`null`} as email, null as href
      from ${from}
      where ${waitCond} or ${sql.raw(st)} in (${r}) or (${sql.raw(st)} in (${f}) and ${ts(failedAt)} > ${DAY})
      order by (${sql.raw(st)} in (${f})), ${ts(o.waitAt)} asc nulls last limit 10`,
  };
}

const NOW = "to_char(now() at time zone 'utc', 'YYYY-MM-DD\"T\"HH24:MI:SS')";
/** A "scheduled" post from before we kept Upload-Post request ids, over 14 days past its time: nothing can check it,
 *  so it's listed with a note but never counted or flagged (PM, 19 Dec: post 2, 26 Sep). Under 14 days it counts. */
const LEGACY_POST = "(status = 'scheduled' and coalesce(request_id, '') = '' and scheduled_at < to_char((now() - interval '14 days') at time zone 'utc', 'YYYY-MM-DD\"T\"HH24:MI:SS'))";
export const LEGACY_POST_NOTE = "Before we tracked posts; can't be checked here";

export const QUEUES: Def[] = [
  // ---- Worker (the clipper on the Alex VPS) ----
  {
    key: "clips", group: "worker", name: "Clip jobs", link: { label: "Recordings & clips", href: "/admin/clips" }, waitRed: 60, runRed: 30, failedAmber: true,
    agg: () => sql`select
        count(*) filter (where clip_status = 'queued')::int as waiting,
        count(*) filter (where clip_status = 'running')::int as running,
        max(${mins("coalesce(nullif(ended_at, ''), started_at)")}) filter (where clip_status = 'queued') as "waitMin",
        max(${mins("clip_claimed_at")}) filter (where clip_status = 'running') as "runMin",
        count(*) filter (where clip_status = 'failed' and ${ts("coalesce(nullif(ended_at, ''), started_at)")} > ${DAY})::int as "failed24h",
        0 as special
      from recordings where clip_status in ('queued', 'running', 'failed')`,
    items: () => sql`select id, coalesce(nullif(title, ''), 'Recording') as what,
        case clip_status when 'queued' then 'waiting' when 'running' then (case when ${mins("clip_claimed_at")} > 30 then 'stuck' else 'in progress' end) else 'failed' end as state,
        case when clip_status = 'running' then ${mins("clip_claimed_at")} else ${mins("coalesce(nullif(ended_at, ''), started_at)")} end as age_min,
        nullif(clip_error, '') as error, email, null as href
      from recordings where clip_status in ('queued', 'running') or (clip_status = 'failed' and ${ts("coalesce(nullif(ended_at, ''), started_at)")} > ${DAY})
      order by (clip_status = 'failed'), ${ts("coalesce(nullif(ended_at, ''), started_at)")} asc nulls last limit 10`,
  },
  recJob("edits", "Episode edits (intro and outro too)", "episode_edit", 60, 30),
  statusTable({ key: "clip-edits", group: "worker", name: "Clip text edits", link: { label: "Recordings & clips", href: "/admin/clips" }, table: "clips", col: "edit_status", wait: ["queued"], run: ["running"], waitAt: "t.edit_at", runAt: "t.edit_at", waitRed: 30, runRed: 15, failedAmber: true, what: "coalesce(nullif(t.title, ''), 'Clip')", error: "t.edit_error", email: "t.email" }),
  recJob("clean", "Clean episode", "clean", 180, 45, jsince("clean")),
  recJob("music", "Music mix", "music_mix", 30, 30),
  recJob("suggest", "Suggest edits", "edit_suggest", 30, 30),
  statusTable({ key: "imports", group: "worker", name: "Zoom and link imports", link: { label: "Recordings & clips", href: "/admin/clips" }, table: "recordings", wait: ["Importing"], run: [], waitAt: "t.started_at", runAt: "t.import_claimed_at", failedAt: "t.started_at", waitRed: 60, what: "coalesce(nullif(t.title, ''), 'Import')", error: "t.error", email: "t.email" }),
  epJob("audio", "Episode audio and copies from an old host", "audio_job", ["queued", "copy"], ["running", "copying"], 120, 30, "audio_error"),
  epJob("video", "Make a video (audio-only episodes)", "video_job", ["queued"], ["running"], 120, 40, "video_error"),
  epJob("bookends", "Bookends (intro and outro stitched on)", "bookend_job", [], ["running"], undefined, 30, null),
  statusTable({ key: "transcripts", group: "worker", name: "Ask my show transcripts", link: null, table: "show_transcripts", wait: ["queued"], run: ["running"], waitAt: "t.created_at", runAt: "t.claimed_at", waitRed: 180, runRed: 60, failedAmber: true, what: "coalesce(nullif(t.title, ''), 'Episode')", error: "t.error", email: "t.email" }),
  statusTable({ key: "cuts", group: "worker", name: "Magazine segment cuts", link: { label: "Magazine", href: "/admin/magazine" }, table: "segment_cuts", wait: ["queued"], run: ["claimed"], waitAt: "t.updated_at", runAt: "t.claimed_at", waitRed: 60, runRed: 30, failedAmber: true, what: "'Segment ' || t.signup_id", error: "t.error", email: null }),
  statusTable({ key: "media", group: "worker", name: "Media checks", link: null, table: "media_checks", wait: ["queued"], run: ["claimed", "running"], waitAt: "t.created_at", runAt: "t.claimed_at", failedAt: "coalesce(nullif(t.checked_at, ''), t.created_at)", waitRed: 30, runRed: 30, failedAmber: true, what: "coalesce(nullif(t.tag, ''), 'Media check')", error: "t.reason", email: null }),

  // ---- Mail, texts and timed sends (the 5-minute outbox cron) ----
  statusTable({ key: "outbox", group: "mail", name: "Timed mail", link: { label: "Campaigns", href: "/admin/campaigns" }, table: "outbox_mail", wait: ["queued"], run: ["sending"], waitWhere: `t.send_at <= ${NOW}`, waitAt: "t.send_at", runAt: "t.send_at", failedAt: "t.created_at", waitRed: 15, runRed: 10, failedAmber: true, what: "coalesce(nullif(t.subject, ''), 'Email')", error: "t.error", email: "t.\"to\"" }),
  statusTable({ key: "texts", group: "mail", name: "Scheduled texts", link: { label: "Texts", href: "/admin/texts" }, table: "scheduled_texts", wait: ["queued"], run: ["sending"], waitWhere: `t.send_at <= ${NOW}`, waitAt: "t.send_at", runAt: "t.send_at", failedAt: "t.created_at", waitRed: 15, runRed: 10, failedAmber: true, what: "coalesce(nullif(t.kind, ''), 'Text')", error: "t.error", email: "nullif(t.email, '')" }),
  {
    key: "grants", group: "mail", name: "Scheduled credit grants", link: null, waitRed: 15,
    agg: () => sql`select count(*) filter (where done_at = '' and grant_at <= ${sql.raw(NOW)})::int as waiting, 0 as running,
        max(${mins("grant_at")}) filter (where done_at = '' and grant_at <= ${sql.raw(NOW)}) as "waitMin", null::int as "runMin", 0 as "failed24h", 0 as special from scheduled_grants`,
    items: () => sql`select id, credits || ' credits' as what, 'waiting' as state, ${mins("grant_at")} as age_min, null as error, email, null as href
      from scheduled_grants where done_at = '' and grant_at <= ${sql.raw(NOW)} order by grant_at asc limit 10`,
  },
  {
    key: "held", group: "mail", name: "Emails held by the link guard", link: { label: "Inbox", href: "/admin/crm" }, specialRed: "Held over 1 hour",
    agg: () => sql`select count(*)::int as waiting, 0 as running,
        max(${mins("substring(value from '\"at\":\"([^\"]+)\"')")}) as "waitMin", null::int as "runMin", 0 as "failed24h",
        count(*) filter (where ${mins("substring(value from '\"at\":\"([^\"]+)\"')")} > 60)::int as special
      from site_settings where key like 'mail:held:%' and value <> ''`,
    items: () => sql`select key as id, coalesce(substring(value from '"subject":"([^"]{0,120})'), 'Email') as what, 'held' as state,
        ${mins("substring(value from '\"at\":\"([^\"]+)\"')")} as age_min, substring(value from '"why":"([^"]{0,200})') as error,
        substring(value from '"to":"([^"]+)"') as email, null as href
      from site_settings where key like 'mail:held:%' and value <> '' order by key limit 10`,
  },
  {
    key: "failed-sends", group: "mail", name: "Failed sends", link: { label: "Inbox", href: "/admin/crm" }, failedAmber: true,
    agg: () => sql`select 0 as waiting, 0 as running, null::int as "waitMin", null::int as "runMin", count(*)::int as "failed24h", 0 as special
      from mail_log where ok = false and ${ts("sent_at")} > ${DAY}`,
    items: () => sql`select id, coalesce(nullif(subject, ''), 'Email') as what, 'failed' as state, ${mins("sent_at")} as age_min, nullif(error, '') as error, to_email as email, null as href
      from mail_log where ok = false and ${ts("sent_at")} > ${DAY} order by sent_at desc limit 10`,
  },
  {
    key: "inbound", group: "mail", name: "Mail needing a reply", link: { label: "Inbox", href: "/admin/crm" }, waitAmber: 24 * 60,
    agg: () => sql`select count(*)::int as waiting, 0 as running, max(${mins("received_at")}) as "waitMin", null::int as "runMin", 0 as "failed24h", 0 as special
      from inbound_emails where status in ('new', 'drafted') and archived = false`,
    items: () => sql`select id, coalesce(nullif(subject, ''), 'Email') as what, 'waiting' as state, ${mins("received_at")} as age_min, null as error, from_email as email, null as href
      from inbound_emails where status in ('new', 'drafted') and archived = false order by received_at asc limit 10`,
  },
  {
    key: "automations", group: "mail", name: "Automations and follow-ups", link: { label: "Automations", href: "/admin/automations" }, waitRed: 120, specialRed: "A step claimed and never finished",
    agg: () => sql`select
        (select count(*) from automation_runs where status = 'active' and next_at <> '' and next_at <> '9999' and next_at <= ${sql.raw(NOW)})::int
          + (select count(*) from follow_ups where sent_at = '' and due_at_utc <= ${sql.raw(NOW)})::int as waiting,
        0 as running,
        greatest((select max(${mins("next_at")}) from automation_runs where status = 'active' and next_at <> '' and next_at <> '9999' and next_at <= ${sql.raw(NOW)}),
                 (select max(${mins("due_at_utc")}) from follow_ups where sent_at = '' and due_at_utc <= ${sql.raw(NOW)})) as "waitMin",
        null::int as "runMin", 0 as "failed24h",
        (select count(*) from automation_runs where next_at = '9999' and status = 'active')::int as special`,
    items: () => sql`(select id, 'Automation step' as what, case when next_at = '9999' then 'stuck' else 'waiting' end as state,
          case when next_at = '9999' then null else ${mins("next_at")} end as age_min, null as error, email, null as href
        from automation_runs where status = 'active' and (next_at = '9999' or (next_at <> '' and next_at <= ${sql.raw(NOW)})) order by (next_at = '9999') desc, next_at asc limit 10)
      union all
      (select id, 'Follow-up' as what, 'waiting' as state, ${mins("due_at_utc")} as age_min, null as error, email, null as href
        from follow_ups where sent_at = '' and due_at_utc <= ${sql.raw(NOW)} order by due_at_utc asc limit 10)`,
  },

  // ---- Social ----
  {
    key: "posts", group: "social", name: "Scheduled posts", link: { label: "Social calendar", href: "/admin/social" }, runRed: 30, failedAmber: true,
    // "scheduled" = handed to Upload-Post with a time; it posts them itself, so a past time is only amber (PM, 19 Dec).
    waitAmber: 24 * 60, waitAmberRule: "Upload-Post hasn't confirmed",
    agg: () => sql`select
        count(*) filter (where status = 'scheduled' and scheduled_at <= ${sql.raw(NOW)} and not ${sql.raw(LEGACY_POST)})::int as waiting,
        count(*) filter (where status = 'sending')::int as running,
        max(${mins("scheduled_at")}) filter (where status = 'scheduled' and scheduled_at <= ${sql.raw(NOW)} and not ${sql.raw(LEGACY_POST)}) as "waitMin",
        max(${mins("coalesce(nullif(scheduled_at, ''), created_at)")}) filter (where status = 'sending') as "runMin",
        count(*) filter (where status = 'failed' and ${ts("coalesce(nullif(scheduled_at, ''), created_at)")} > ${DAY})::int as "failed24h",
        0 as special
      from host_posts`,
    items: () => sql`select id, coalesce(nullif(title, ''), 'Post') as what,
        case status when 'scheduled' then 'waiting' when 'sending' then 'stuck' else 'failed' end as state,
        ${mins("coalesce(nullif(scheduled_at, ''), created_at)")} as age_min, nullif(error, '') as error, email, null as href,
        case when ${sql.raw(LEGACY_POST)} then ${LEGACY_POST_NOTE} else concat_ws(' · ', nullif(platforms, ''), 'for ' || nullif(scheduled_at, ''),
          case when coalesce(job_id, '') <> '' then 'Upload-Post job set' when coalesce(request_id, '') <> '' then 'Upload-Post request set' else 'no Upload-Post job' end,
          'last heard: ' || coalesce(nullif(substring(results from '"status":"([a-z_ -]{1,30})"'), ''), case when coalesce(results, '') = '' then 'nothing' else 'no status' end)) end as note
      from host_posts where (status = 'scheduled' and scheduled_at <= ${sql.raw(NOW)}) or status = 'sending'
        or (status = 'failed' and ${ts("coalesce(nullif(scheduled_at, ''), created_at)")} > ${DAY})
      order by ${sql.raw(LEGACY_POST)}, (status = 'failed'), scheduled_at asc limit 10`,
  },
  statusTable({ key: "campaign-posts", group: "social", name: "Campaign posts", link: { label: "Social calendar", href: "/admin/social" }, table: "campaign_posts", wait: ["scheduled"], run: ["posting"], waitWhere: `t.scheduled_for <= ${NOW}`, waitAt: "t.scheduled_for", runAt: "t.updated_at", failedAt: "t.updated_at", waitRed: 60, runRed: 30, failedAmber: true, what: "coalesce(nullif(t.kind, ''), 'Post')", error: "t.error", email: null }),
  {
    key: "youtube", group: "social", name: "Episodes to YouTube", link: null, runRed: 30, failedAmber: true,
    agg: () => sql`select 0 as waiting,
        count(*) filter (where ${jstate("e.youtube")} = 'working')::int as running, null::int as "waitMin",
        max(${mins(jat("e.youtube"))}) filter (where ${jstate("e.youtube")} = 'working') as "runMin",
        count(*) filter (where ${jstate("e.youtube")} = 'failed' and ${ts(jat("e.youtube"))} > ${DAY})::int as "failed24h", 0 as special
      from hosted_episodes e where e.youtube like '%"state":%'`,
    items: () => sql`select e.id, coalesce(nullif(e.title, ''), 'Episode') as what,
        case when ${jstate("e.youtube")} = 'working' then (case when ${mins(jat("e.youtube"))} > 30 then 'stuck' else 'in progress' end) else 'failed' end as state,
        ${mins(jat("e.youtube"))} as age_min, ${jerr("e.youtube")} as error, s.email, null as href
      from hosted_episodes e left join hosted_shows s on s.id = e.show_id
      where ${jstate("e.youtube")} = 'working' or (${jstate("e.youtube")} = 'failed' and ${ts(jat("e.youtube"))} > ${DAY})
      order by ${ts(jat("e.youtube"))} asc nulls last limit 10`,
  },

  // ---- Stream in ----
  {
    key: "stream-in", group: "workers", name: "Stream-in claims", link: null, specialRed: "A claim pending over 5 minutes",
    agg: () => sql`select 0 as waiting, count(*) filter (where egress_id = 'pending')::int as running, null::int as "waitMin",
        max(${mins("coalesce(nullif(live_since, ''), created_at)")}) filter (where egress_id = 'pending') as "runMin", 0 as "failed24h",
        count(*) filter (where egress_id = 'pending' and ${mins("coalesce(nullif(live_since, ''), created_at)")} > 5)::int as special
      from stream_keys`,
    items: () => sql`select id, 'Stream key' as what, 'stuck' as state, ${mins("coalesce(nullif(live_since, ''), created_at)")} as age_min, nullif(problem, '') as error, owner_email as email, null as href
      from stream_keys where egress_id = 'pending' order by created_at asc limit 10`,
  },
];
function jstate(col: string) { return sql.raw(`substring(${col} from '"state":"([a-z_]+)"')`); }

/** The worker heartbeats, as System health already reads them. */
const BEATS: { key: string; health: string; name: string }[] = [
  { key: "beat-clipper", health: "clipper", name: "Clip worker (VPS)" },
  { key: "beat-captions", health: "captions", name: "Live captions (VPS)" },
  { key: "beat-booth", health: "booth-captions", name: "Booth captions (VPS)" },
  { key: "beat-desk", health: "inbox-desk", name: "Inbox desk" },
];

const n = (v: unknown) => (v === null || v === undefined || v === "" ? 0 : Number(v) || 0);
const nOrNull = (v: unknown) => (v === null || v === undefined || v === "" ? null : Number(v));
type Rows = Record<string, unknown>[];
const rows = async (q: SQL): Promise<Rows | { rows?: Rows }> => (await db.execute(q)) as unknown as Rows | { rows?: Rows };
const list = (r: Rows | { rows?: Rows }): Rows => (Array.isArray(r) ? r : r.rows ?? []);

/** Red or amber, and the rule in plain words. */
export function flagOf(d: Def, a: Agg): { flag: QueueFlag; rule: string } {
  if (d.specialRed && a.special > 0) return { flag: "red", rule: d.specialRed };
  if (d.runRed !== undefined && a.runMin !== null && a.runMin > d.runRed) return { flag: "red", rule: `In progress over ${d.runRed} min` };
  if (d.waitRed !== undefined && a.waitMin !== null && a.waitMin > d.waitRed) return { flag: "red", rule: `Waiting over ${d.waitRed >= 120 ? `${d.waitRed / 60} hours` : `${d.waitRed} min`}` };
  if (d.waitAmber !== undefined && a.waitMin !== null && a.waitMin > d.waitAmber) return { flag: "amber", rule: d.waitAmberRule ?? `Waiting over ${d.waitAmber / 60} hours` };
  if (d.failedAmber && a.failed24h > 0) return { flag: "amber", rule: "Failed in the last 24 hours" };
  const parts = [d.specialRed, d.waitRed !== undefined ? `red when waiting over ${d.waitRed} min` : "", d.runRed !== undefined ? `red when in progress over ${d.runRed} min` : ""].filter(Boolean);
  return { flag: "ok", rule: parts.join(" · ") };
}

async function one(d: Def): Promise<QueueRow> {
  try {
    const [r] = list(await rows(d.agg()));
    const a: Agg = { waiting: n(r?.waiting), running: n(r?.running), waitMin: nOrNull(r?.waitMin), runMin: nOrNull(r?.runMin), failed24h: n(r?.failed24h), special: n(r?.special) };
    const f = flagOf(d, a);
    return { key: d.key, group: d.group, name: d.name, waiting: a.waiting, inProgress: a.running, oldestMin: a.waitMin ?? a.runMin, failed24h: a.failed24h, ...f, link: d.link };
  } catch (e) {
    console.error(`queues ${d.key}:`, (e as Error).message);
    return { key: d.key, group: d.group, name: d.name, waiting: 0, inProgress: 0, oldestMin: null, failed24h: 0, flag: "amber", rule: "Couldn't count this one just now", link: d.link };
  }
}

let memo: { at: number; v: QueueRow[] } | null = null;
let counting: Promise<QueueRow[]> | null = null;
/** Every queue, counted one after another (one connection, like the health check), cached 30 s. No heartbeats: the
 *  "Queues" health check reads this, so it must never wait on runHealth (that would wait on itself). */
export async function countQueues(fresh = false): Promise<QueueRow[]> {
  if (!fresh && memo && Date.now() - memo.at < 30_000) return memo.v;
  if (counting) return counting;
  counting = (async () => {
    const out: QueueRow[] = [];
    for (const d of QUEUES) out.push(await one(d));
    memo = { at: Date.now(), v: out };
    return out;
  })().finally(() => { counting = null; });
  return counting;
}

/** The page: the queues, then the worker heartbeats as System health reads them (given up after 8 s). */
export async function queueRows(fresh = false): Promise<{ checkedAt: string; rows: QueueRow[] }> {
  const out = [...(await countQueues(fresh))];
  const health = await Promise.race([runHealth().catch(() => null), new Promise<null>((r) => setTimeout(() => r(null), 8000).unref?.())]);
  for (const b of BEATS) {
    const c = health?.checks.find((x) => x.key === b.health);
    if (!c) continue;
    out.push({ key: b.key, group: "workers", name: b.name, waiting: 0, inProgress: 0, oldestMin: null, failed24h: 0, flag: c.state === "down" ? "red" : "ok", rule: c.state === "down" ? c.detail : c.state === "off" ? "Switched off" : "Heartbeat in the last few minutes", link: { label: "System health", href: "/admin/health" } });
  }
  return { checkedAt: new Date().toISOString(), rows: out };
}

/** The account behind an item: their show's name and their own name, for the expanded row (admin only). */
async function accountOf(email: string | null, cache: Map<string, QueueItem["account"]>): Promise<QueueItem["account"]> {
  const e = (email ?? "").trim().toLowerCase();
  if (!e || !e.includes("@")) return null;
  if (cache.has(e)) return cache.get(e)!;
  let show: Record<string, unknown> | undefined;
  try { [show] = list(await rows(sql`select title, coalesce(nullif(owner_name, ''), author, '') as who from hosted_shows where lower(email) = ${e} and coalesce(archived_at, '') = '' order by id limit 1`)); } catch { show = undefined; }
  const acct = { email: e, name: String(show?.who ?? ""), show: String(show?.title ?? "") };
  cache.set(e, acct);
  return acct;
}

export async function queueItems(key: string): Promise<{ key: string; name: string; items: QueueItem[] } | null> {
  const d = QUEUES.find((x) => x.key === key);
  if (!d) return null;
  const cache = new Map<string, QueueItem["account"]>();
  const raw = list(await rows(d.items())) as unknown as Raw[];
  const items: QueueItem[] = [];
  for (const r of raw.slice(0, 10)) {
    items.push({ id: typeof r.id === "number" || typeof r.id === "string" ? r.id : String(r.id), what: String(r.what ?? "").slice(0, 160), state: r.state, ageMin: nOrNull(r.age_min), error: r.error ? String(r.error).slice(0, 300) : null, link: r.href ? { label: "Open", href: r.href } : null, account: await accountOf(r.email, cache), ...(r.note ? { note: String(r.note).slice(0, 200) } : {}) });
  }
  return { key: d.key, name: d.name, items };
}

/** Off until PM has read the first real results; then this goes true in its own commit. */
const QUEUES_ALERT = true;

/** The System health check: red when any queue is red. Counts and queue names only (it goes to Slack). */
const queuesCheck = () => addHealthCheck({
  key: "queues", db: true, name: "Queues", group: "The platform", powers: "Every queue on Admin → Queues: red when one is stuck",
  run: async () => {
    const r = await countQueues();
    const red = r.filter((x) => x.flag === "red");
    const said = red.map((x) => `${x.name}: ${x.rule.toLowerCase()} (${x.waiting + x.inProgress})`).join(" · ");
    // Report-only until PM has seen the first real results (19 Dec): old stuck rows mustn't page #mv-inbox on day one.
    if (red.length) return QUEUES_ALERT ? { state: "down", detail: said } : { state: "ok", detail: `Report only, not alerting yet · ${said}` };
    const amber = r.filter((x) => x.flag === "amber").length;
    return { state: "ok", detail: amber ? `${amber} to look at, none stuck` : "Nothing stuck" };
  },
});

export function registerQueues(app: Express, requireAdmin: RequestHandler): void {
  queuesCheck();
  app.get("/api/admin/queues", requireAdmin, async (_req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.json(await queueRows());
  });
  app.get("/api/admin/queues/:key", requireAdmin, async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const out = await queueItems(String(req.params.key));
    if (!out) return res.status(404).json({ message: "No such queue." });
    res.json(out);
  });
}
