// The cameras in a clip that switches between them, as they're kept and as the page will get them (Andrew, 24 Dec 2026). How they're told
// apart is in agent/cameraViews.ts. The clip maker uses it (agent/cameraCut.ts), behind a switch; the window comes next.
import type { Frame, FramedShape } from "./clipFraming.js";

/** One camera. id: ours, and it stays with this camera whatever the clip is trimmed to. at: a good moment to show, and on: when it's on screen, in the recording's own seconds. */
export type CameraView = { id: string; at: number; on: [number, number][]; auto: Partial<Record<FramedShape, Frame>> };
/** With what it looks like, 32 by 18 points, to know it again. For the server and the worker only. */
export type SavedView = CameraView & { print: string };
export const MOST_VIEWS = 6;
export const isCameraId = (v: unknown): v is string => typeof v === "string" && /^c[1-9]\d{0,3}$/.test(v);
/** A podcaster's own place, by camera and shape. */
export type Places = Partial<Record<FramedShape, Record<string, Frame>>>;

/** What draws each camera in a shape: their own place where they chose one, ours where they didn't. Null: a camera with neither, so the clip is made as it is today. */
export function framesFor(views: CameraView[], places: Places, shape: FramedShape): Record<string, Frame> | null {
  const out: Record<string, Frame> = {};
  for (const v of views) { const f = places[shape]?.[v.id] ?? v.auto[shape]; if (!f) return null; out[v.id] = f; }
  return views.length ? out : null;
}
