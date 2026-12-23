// Where a shared screen goes on stage (Andrew, 20 Dec: his share replaced his camera, and his Media box stayed empty).
// Pure, so the host's stage, the watch page and the recorder (all RoomPicture) decide it the same way, and it's tested.
import type { RoomBox, RoomLive, RoomScene } from "@shared/roomLook";

/** People stacked beside a shared screen; anyone past this is still heard. */
export const SHARE_MAX_PEOPLE = 5;

type Person<S> = { identity: string; screen?: S | null };
type Rect = { x: number; y: number; w: number; h: number };

/** The host's own picture (not one of their extra cameras). */
/**
 * A share and its kept copy (keepShare.ts) overlap for a moment as the sharer steps off or comes back. The one that arrived
 * last is the one to show: the copy as they leave, their own as they return, so each swap happens while both are alive.
 * `order` is this page's memory of what arrived when.
 */
export function newestOfPair<T extends { sid?: string }, P extends { identity: string; screen?: T | null; shareKey?: string }>(people: P[], copies: P[], order: Map<string, number>): P[] {
  const all = [...people, ...copies].filter((p) => p.screen);
  const id = (p: P) => `${p.identity}|${p.screen!.sid ?? ""}`;
  const here = new Set(all.map(id));
  Array.from(order.keys()).forEach((k) => { if (!here.has(k)) order.delete(k); });
  for (const p of all) if (!order.has(id(p))) order.set(id(p), Math.max(0, ...Array.from(order.values())) + 1);
  const at = (p: P) => order.get(id(p)) ?? 0;
  const older = new Set<P>();
  for (const c of copies) {
    if (!c.screen) { older.add(c); continue; }
    const own = people.find((p) => p.screen?.sid && p.screen.sid === c.shareKey);
    if (own) older.add(at(c) > at(own) ? own : c);
  }
  // The person stays (they may still be on stage); only their screen steps aside.
  return [...people.map((p) => (older.has(p) ? { ...p, screen: null, shareAudio: null } : p)), ...copies.filter((c) => !older.has(c))];
}

const isHost = (id: string) => /^owner-/.test(id) && !/-cam-/.test(id);

/** Whose shared screen is shown: anyone on stage who is sharing, the host first. */
export function sharedScreen<S>(people: Person<S>[]): S | null {
  return (people.find((t) => t.screen && isHost(t.identity)) ?? people.find((t) => t.screen))?.screen ?? null;
}

/**
 * What the stage does with a share. `playing` (a card, the intro or the outro) keeps the whole frame and no share is
 * shown. A scene with a Media box puts the screen in it and draws its boxes as usual (mediaBox). Any other scene, a
 * clip, picture or profile scene included, shows the screen big with `beside` stacked next to it (the people the scene
 * draws; nobody = the screen alone); `drawn` is who that picture draws, so everyone else is still heard.
 * Nothing is saved and the scene on air never changes, so when the share stops the scene is exactly as it was.
 */
export function sharePlan<S, P extends Person<S>>(o: { people: P[]; playing: boolean; boxes?: RoomBox[] | null; boxDrawn?: string[] | null; drawn: P[]; extra?: string[] }):
  { screen: S | null; mediaBox: boolean; beside: P[]; drawn: string[] } {
  const screen = o.playing ? null : sharedScreen<S>(o.people);
  if (!screen) return { screen: null, mediaBox: false, beside: [], drawn: [] };
  const boxed = !!o.boxes?.length;
  const extra = o.extra ?? [];
  // Someone on stage with no box (makeRoom) means the boxes can't hold everyone: the screen goes big with them beside it.
  if (boxed && !extra.length && o.boxes!.some((b) => b.kind === "media")) return { screen, mediaBox: true, beside: [], drawn: o.boxDrawn ?? [] };
  const pool = boxed ? [...(o.boxDrawn ?? []), ...extra].map((id) => o.people.find((t) => t.identity === id)).filter((t): t is P => !!t) : o.drawn;
  const beside = pool.slice(0, SHARE_MAX_PEOPLE);
  return { screen, mediaBox: false, beside, drawn: beside.map((t) => t.identity) };
}

/**
 * Does the scene on air show the share? (Andrew, 20 Dec: "We should be able to keep screensharing on, but move to
 * different scenes.") The share stays on in the room; each scene is drawn as it's designed:
 * - a scene with a place for a share shows it there: a Media box (own layout), or a stock clip scene with no clip;
 * - any other scene shows it only if it's the scene that was on air when the share started (Share there "moves
 *   everybody over", as before). Pick another scene and it's drawn exactly as saved, the share hidden, not stopped.
 * Until the room says where this share started (`live.share` for this track, `key`), the scene on air counts as that
 * scene, which is how it worked before. No scene (the v2 stage) shows it, as before.
 */
export function shareInScene(scene: RoomScene | undefined, share: RoomLive["share"], key: string): boolean {
  if (!scene) return true;
  if (scene.boxes?.length ? scene.boxes.some((b) => b.kind === "media") : scene.type === "media" && !scene.media?.url) return true;
  const startedOn = share && key && share.key === key ? share.scene : scene.id;
  return startedOn === scene.id;
}

/** Where the screen and the people go while someone shares in a scene with no Media box, as fractions of the frame. */
export function shareLayout(n: number, logoTopRight: boolean): { screen: Rect; people: Rect[] } {
  // Nobody beside it: the screen alone, 16:9, centred.
  if (n <= 0) return { screen: { x: 0.05, y: 0.05, w: 0.9, h: 0.9 }, people: [] };
  const count = Math.min(n, SHARE_MAX_PEOPLE);
  const gap = 0.025, x = 0.785, w = 0.19;
  // Below the logo when it sits top right; each picture 4:3 at most, smaller when there are more of them.
  const top = logoTopRight ? 0.17 : 0.05, bottom = 0.95;
  const h = Math.min(w * (16 / 9) * (3 / 4), (bottom - top - gap * (count - 1)) / count);
  const y0 = top + (bottom - top - (h * count + gap * (count - 1))) / 2;
  return {
    // A 16:9 screen exactly fills a box with w === h (the frame is 16:9), so no bars above and below it.
    screen: { x: 0.025, y: 0.5 - Math.min(0.9, 0.74) / 2, w: 0.74, h: Math.min(0.9, 0.74) },
    people: Array.from({ length: count }, (_, i) => ({ x, y: y0 + i * (h + gap), w, h })),
  };
}

/**
 * A person's pictures, from their published tracks: `last` is whichever video they send (the older stages' one picture),
 * `camera` everything but a share, `screen` the share. A muted track (camera off) counts as none.
 */
export function videosOf<T>(pubs: Iterable<{ kind: string; source: string; isMuted: boolean; track?: T | null }>): { last: T | null; camera: T | null; screen: T | null } {
  let last: T | null = null, camera: T | null = null, screen: T | null = null;
  const list = Array.from(pubs);
  for (let i = 0; i < list.length; i++) {
    const pub = list[i];
    if (!pub.track || pub.kind !== "video" || pub.isMuted) continue;
    last = pub.track;
    if (pub.source === "screen_share") screen = pub.track; else camera = pub.track;
  }
  return { last, camera, screen };
}

/**
 * A scene's own layout when someone put On stage has no box (Andrew, 20 Dec: Teresa was on stage in "Media + me in the
 * corner" and wasn't drawn). Nothing is saved: the scene's layout comes back as soon as they go backstage.
 * - none: everyone has a box; draw the scene's boxes.
 * - beside: the scene has a Media box with something in it, so the media stays big and everyone stacks beside it.
 * - grid: everyone in one grid.
 */
export function makeRoom(o: { boxes: RoomBox[]; boxDrawn: string[]; extra: string[]; hasMedia: boolean }): { mode: "none" | "beside" | "grid"; ids: string[] } {
  if (!o.extra.length) return { mode: "none", ids: o.boxDrawn };
  const all = [...o.boxDrawn, ...o.extra];
  if (o.hasMedia && o.boxes.some((b) => b.kind === "media")) return { mode: "beside", ids: all.slice(0, SHARE_MAX_PEOPLE) };
  return { mode: "grid", ids: all.slice(0, 9) };
}
