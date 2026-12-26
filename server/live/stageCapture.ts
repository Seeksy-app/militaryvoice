import type { Express } from "express";
import { and, eq, gte, lte } from "drizzle-orm";
import { db, storage } from "../storage.js";
import { events, productions, stages, studios, siteSettings, transcriptLines } from "../../shared/schema.js";
import { getSessionEmail, getAdminEmail } from "../session.js";
import {
  egressInfoById,
  isRecordingConfigured,
  roomName,
  startSegmentRecording,
  stopEgressById,
  usingR2,
} from "../livekit.js";
import { listRecordingObjects } from "../recordingStorage.js";
import { SITE_ORIGIN } from "../origins.js";
import { audit, requireProductionRole, type LiveReq } from "./access.js";
import { runOfShow } from "./programme.js";
import { capture, checkScope, Conflict, visible, type Take } from "./captureCore.js";

const iso = (ns: bigint) => (Number(ns) > 0 ? new Date(Number(ns) / 1e6).toISOString() : undefined);

export function registerStageCapture(app: Express) {
  const path = "/api/production/productions/:id/stages/:stage/capture";
  app.all(path, ...requireProductionRole("mv_admin"), async (req, res) => {
    const { live, productionId } = req as LiveReq;
    const actor = getAdminEmail(req)?.trim().toLowerCase();
    const member = getSessionEmail(req)?.trim().toLowerCase();
    if (!live.admin || !actor || (member && actor !== member)) return res.sendStatus(403);
    if (req.method !== "GET" && req.method !== "POST") return res.sendStatus(405);
    if (req.method === "POST" && (!req.is("application/json") || req.get("origin") !== SITE_ORIGIN))
      return res.sendStatus(403);
    const stage = Number(req.params.stage);
    const production = productionId!;
    if (!Number.isSafeInteger(stage) || stage <= 0) return res.sendStatus(404);
    // This pilot cannot start on production or an arbitrary production/stage pair.
    if (
      process.env.VERCEL_ENV === "production" ||
      process.env.NODE_ENV !== "development" ||
      process.env.LIVE_CAPTURE_REHEARSAL !== production + ":" + stage ||
      !usingR2() ||
      !isRecordingConfigured()
    )
      return res.status(503).json({ message: "Session recording is off. Isolated rehearsal configuration required." });
    try {
      const [link] = await db
        .select({
          studio: studios.id,
          event: events.id,
          program: studios.broadcastEgressId,
          legacy: studios.recordingEgressId,
          phase: productions.status,
        })
        .from(stages)
        .innerJoin(productions, eq(productions.id, stages.productionId))
        .innerJoin(studios, eq(studios.id, stages.studioId))
        .innerJoin(events, eq(events.id, studios.eventId))
        .where(and(eq(stages.productionId, production), eq(stages.id, stage)));
      if (!link) return res.sendStatus(404);
      const scope = { production, stage, studio: link.studio, event: link.event };
      const key = "live-capture:" + scope.studio;
      const raw = await storage.getSetting(key);
      const old: Take | null = raw === null ? null : JSON.parse(raw);
      checkScope(scope, old);
      const blocked = link.phase !== "rehearsal" || !!link.legacy;
      if (req.method === "GET") return res.json({ ...visible(old), blocked });
      const { action, attempt, sessionId, confirmed, version, studioId, eventId } = req.body ?? {};
      if (studioId !== link.studio || eventId !== link.event)
        throw new Conflict("Stage assignment changed. Refresh before acting.");
      if (
        !["start", "check", "end"].includes(action) ||
        !Number.isSafeInteger(sessionId) ||
        (confirmed !== true && action !== "check")
      )
        return res.sendStatus(400);
      if (action === "start" && blocked) throw new Conflict("Requires rehearsal phase and an idle segment recorder.");
      const room = roomName(scope.studio);
      const result = await capture(scope, old, { action, attempt, sessionId, confirmed, version }, actor, {
        async approved(id, v) {
          const assignments = await db.select({ id: stages.id }).from(stages).where(eq(stages.studioId, scope.studio));
          if (assignments.length !== 1 || assignments[0].id !== stage) return null;
          const ros = await runOfShow(production, stage, "mv_admin", actor);
          if (ros.state !== "approved" || ros.approvedVersion !== v || ros.version !== v) return null;
          return (
            ros.sessions.find(
              (s) =>
                s.productionId === production &&
                s.stageId === stage &&
                s.id === id &&
                s.status === "confirmed" &&
                !s.mvOnly,
            )?.title ?? null
          );
        },
        async swap(prev, next) {
          const value = JSON.stringify(next);
          // Archive terminal takes before replacing the per-studio slot. CAS rejects double taps.
          if (prev && prev.attempt !== next.attempt)
            await db
              .insert(siteSettings)
              .values({ key: key + ":" + prev.attempt, value: JSON.stringify(prev) })
              .onConflictDoNothing();
          const rows = prev
            ? await db
                .update(siteSettings)
                .set({ value })
                .where(and(eq(siteSettings.key, key), eq(siteSettings.value, JSON.stringify(prev))))
                .returning({ key: siteSettings.key })
            : await db
                .insert(siteSettings)
                .values({ key, value })
                .onConflictDoNothing()
                .returning({ key: siteSettings.key });
          return rows.length === 1;
        },
        start: (file) => startSegmentRecording(room, file, SITE_ORIGIN + "/studio/composite"),
        isProgram: (id) => id === link.program || id === link.legacy,
        async inspect(id) {
          const info = await egressInfoById(id);
          const request = info?.request.case === "roomComposite" ? info.request.value : null;
          const fileOnly =
            request &&
            !request.streamOutputs.length &&
            !request.segmentOutputs.length &&
            request.output.case !== "stream" &&
            request.output.case !== "segments" &&
            (request.output.case === "file"
              ? request.output.value.filepath === old?.path
              : request.fileOutputs.length === 1 && request.fileOutputs[0].filepath === old?.path);
          return info
            ? {
                roomMatches: !!fileOnly && info.egressId === id && info.roomName === room && !info.streamResults.length,
                start: iso(info.startedAt),
                end: iso(info.endedAt),
                status: Number(info.status),
              }
            : null;
        },
        stopFile: stopEgressById,
        saved: async (file) => (await listRecordingObjects(file)).some((o) => o.key === file && o.size > 0),
        async captioned(start, end) {
          const rows = await db
            .select({ id: transcriptLines.id })
            .from(transcriptLines)
            .where(
              and(
                eq(transcriptLines.studioId, scope.studio),
                eq(transcriptLines.eventId, scope.event),
                gte(transcriptLines.startMs, String(Date.parse(start))),
                lte(transcriptLines.endMs, String(Date.parse(end))),
                gte(transcriptLines.endMs, String(Date.parse(start))),
              ),
            )
            .limit(1);
          return !!rows.length;
        },
      });
      if (old?.state !== result.state)
        await audit(production, actor, "capture." + result.state, "session", sessionId, null, {
          stage,
          attempt: result.attempt,
        });
      return res.json({ ...visible(result), blocked });
    } catch (e) {
      return res
        .status(e instanceof Conflict ? 409 : 503)
        .json({ message: e instanceof Conflict ? e.message : "Recorder status unavailable. Refresh before acting." });
    }
  });
}
