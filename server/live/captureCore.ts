import { randomUUID } from "node:crypto";
import type { CaptureView } from "../../shared/stageCapture.js";

export type Scope = { production: number; stage: number; studio: number; event: number };
export type Take = Scope & {
  attempt: string;
  sessionId: number;
  title: string;
  path: string;
  fileId?: string;
  actor: string;
  requestedAt: string;
  endRequestedAt?: string;
  state: CaptureView["state"];
  startedAt?: string;
  endedAt?: string;
  captions?: boolean;
};
export type Command = {
  action: "start" | "end" | "check";
  sessionId: number;
  attempt?: string;
  confirmed?: boolean;
  version?: number;
};
export class Conflict extends Error {}
export function visible(t: Take | null): CaptureView {
  if (!t) return { state: "idle" };
  const { state, attempt, sessionId, title, startedAt, endedAt, captions } = t;
  return { state, attempt, sessionId, title, startedAt, endedAt, captions };
}
export interface Recorder {
  swap: (before: Take | null, after: Take) => Promise<boolean>;
  approved: (session: number, version: number) => Promise<string | null>;
  start: (path: string) => Promise<string>;
  inspect: (id: string) => Promise<{ status: number; start?: string; end?: string; roomMatches: boolean } | null>;
  isProgram: (id: string) => boolean;
  stopFile: (id: string) => Promise<void>;
  saved: (path: string) => Promise<boolean>;
  captioned: (start: string, end: string) => Promise<boolean>;
}
export function checkScope(scope: Scope, t: Take | null) {
  if (
    t &&
    (scope.production !== t.production ||
      scope.stage !== t.stage ||
      scope.studio !== t.studio ||
      scope.event !== t.event)
  )
    throw new Conflict("Recording belongs to another stage. Check assignment.");
}
export async function capture(scope: Scope, old: Take | null, c: Command, actor: string, r: Recorder): Promise<Take> {
  checkScope(scope, old);
  const now = () => new Date().toISOString();
  async function save(prev: Take | null, next: Take) {
    if (!(await r.swap(prev, next))) throw new Conflict("Status changed. Refresh before continuing.");
    return next;
  }
  if (c.action === "start") {
    if (!c.confirmed || !c.version || (old && (!["ready", "failed"].includes(old.state) || old.attempt !== c.attempt)))
      throw new Conflict("Confirm the current session and finish the previous take.");
    const title = await r.approved(c.sessionId, c.version);
    if (!title) throw new Conflict("Select a confirmed session on the current approved plan.");
    const attempt = randomUUID();
    const pending = await save(old, {
      ...scope,
      actor,
      requestedAt: now(),
      attempt,
      title,
      sessionId: c.sessionId,
      state: "starting",
      path: ["live-session", scope.production, scope.stage, c.sessionId, attempt + ".mp4"].join("/"),
    });
    // Never retry a timed-out provider call or stop an unknown egress.
    let fileId: string;
    try {
      fileId = await r.start(pending.path);
    } catch {
      return save(pending, { ...pending, state: "uncertain" });
    }
    if (!fileId || r.isProgram(fileId)) return save(pending, { ...pending, state: "uncertain" });
    return save(pending, { ...pending, fileId });
  }
  if (!old || !old.fileId || old.attempt !== c.attempt || old.sessionId !== c.sessionId || r.isProgram(old.fileId))
    throw new Conflict("No matching session recording.");
  if (["ready", "failed"].includes(old.state)) return old;
  const info = await r.inspect(old.fileId);
  if (!info?.roomMatches) throw new Conflict("Cannot verify the recording in this studio.");
  const t = { ...old, startedAt: info.start || old.startedAt };
  if (info.status === 3) {
    if (!info.start || !info.end || Date.parse(info.end) <= Date.parse(info.start) || !(await r.saved(t.path)))
      throw new Conflict("File or actual recording times unverified. Check again.");
    return save(old, { ...t, state: "ready", endedAt: info.end, captions: await r.captioned(info.start, info.end) });
  }
  if ([4, 5, 6].includes(info.status)) return save(old, { ...t, state: "failed", endedAt: info.end });
  if (info.status === 2) return save(old, { ...t, state: "finalizing" });
  if (info.status !== 1 || !info.start) return old;
  if (c.action === "check") return save(old, { ...t, state: old.endRequestedAt ? "finalizing" : "recording" });
  if (c.action !== "end" || !c.confirmed || old.state !== "recording" || old.endRequestedAt)
    throw new Conflict("Confirm the end of the active session.");
  const ending = await save(old, { ...t, state: "finalizing", endRequestedAt: now() });
  try {
    await r.stopFile(old.fileId);
  } catch {
    return save(ending, { ...ending, state: "uncertain" });
  }
  return ending;
}
