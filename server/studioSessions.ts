// What each saved studio was used for (20-21 Dec: "if a studio is used multiple times, the podcaster can see when it
// was used for a session"): one line per Record or Go live, both together as one. Edits, tests and practice never call
// these. Pure, so it's tested without a database.
export type Session = { kind: "recorded" | "live"; at: string; endedAt?: string; recordingId?: number };
export type PastRecording = { id: number; title: string; status: string; durationSec: number; startedAt: string; hidden?: boolean };
const MAX_SESSIONS = 50;

/** A Record or Go live started. `otherRunning`: the other one is already on, so both make one line (kind "live"). */
export function addSession(list: Session[] | undefined, kind: Session["kind"], at: string, recordingId: number | undefined, otherRunning: boolean): Session[] {
  const all = list ?? [];
  const head = all[0];
  if (otherRunning && head && !head.endedAt) {
    if (kind === "recorded" && head.kind === "live" && !head.recordingId) return [{ ...head, ...(recordingId ? { recordingId } : {}) }, ...all.slice(1)];
    if (kind === "live" && head.kind === "recorded") return [{ ...head, kind: "live" }, ...all.slice(1)];
  }
  return [{ kind, at, ...(recordingId ? { recordingId } : {}) }, ...all].slice(0, MAX_SESSIONS);
}

/** Ends the newest open line of this kind started since `since` (a minute's slack), or null if there's none. */
export function closeSession<T extends { sessions?: Session[] }>(setups: T[], kind: Session["kind"], since: string, endedAt: string): T[] | null {
  const from = Date.parse(since) - 60_000;
  const open = setups.flatMap((x) => x.sessions ?? []).filter((y) => y.kind === kind && !y.endedAt && !(Date.parse(y.at) < from)).sort((a, b) => b.at.localeCompare(a.at))[0];
  return open ? setups.map((x) => (x.sessions?.includes(open) ? { ...x, sessions: x.sessions.map((y) => (y === open ? { ...y, endedAt } : y)) } : x)) : null;
}

/**
 * The lines the Studios page draws. `sec` is the recording's length once it's ready, else end minus start, else
 * nothing. A studio from before sessions were kept shows its one known recording.
 */
export function sessionLines(list: Session[] | undefined, latest: number | undefined, recs: PastRecording[]) {
  const by = new Map(recs.map((r) => [r.id, r]));
  const all = [...(list ?? [])];
  const old = latest ? by.get(latest) : undefined;
  if (old && !all.some((y) => y.recordingId === old.id)) all.push({ kind: "recorded", at: old.startedAt, recordingId: old.id });
  return all.sort((a, b) => b.at.localeCompare(a.at)).map((y) => {
    const r = y.recordingId ? by.get(y.recordingId) : undefined;
    const ready = r?.status === "Ready";
    const span = y.endedAt ? Math.max(0, Math.round((Date.parse(y.endedAt) - Date.parse(y.at)) / 1000)) : null;
    const sec = ready && r.durationSec ? r.durationSec : span;
    // A recording that was deleted or hidden from the Library keeps its line, without the link.
    const link = r && !r.hidden && r.status !== "Failed" ? { recordingId: r.id, ready, ...(ready ? { durationSec: r.durationSec } : {}) } : {};
    return { kind: y.kind, at: y.at, ...(y.endedAt ? { endedAt: y.endedAt } : {}), ...link, sec };
  });
}

/**
 * Past recordings to studios, only where it's certain or near it: "exact", the studio saved that recording as its latest;
 * "name", the recording's title (before its date) is the name of exactly one studio. Never guessed from times.
 */
export function matchPast<T extends { id: string; name: string; auto?: boolean; recordingId?: number; sessions?: Session[] }>(setups: T[], past: PastRecording[]) {
  const mine = setups.filter((x) => !x.auto);
  const have = new Set(setups.flatMap((x) => (x.sessions ?? []).map((y) => y.recordingId)));
  const norm = (s: string) => s.trim().toLowerCase();
  const matches: { setupId: string; rule: "exact" | "name"; rec: PastRecording }[] = [];
  const unmatched: PastRecording[] = [];
  let listed = 0;
  for (const rec of past) {
    if (have.has(rec.id)) { listed++; continue; }
    const exact = mine.find((x) => x.recordingId === rec.id);
    if (exact) { matches.push({ setupId: exact.id, rule: "exact", rec }); continue; }
    const base = norm(rec.title.replace(/ · [A-Z][a-z]{2} \d{1,2}, \d{4}$/, ""));
    const named = mine.filter((x) => norm(x.name) === base && !/^untitled studio( \d+)?$/.test(base));
    if (named.length === 1) matches.push({ setupId: named[0].id, rule: "name", rec });
    else unmatched.push(rec);
  }
  return { matches, unmatched, listed };
}
