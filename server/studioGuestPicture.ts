// The guest's picture on the Studios page (Andrew via PM, 24 Dec 2026: "a studio tied to a guest shows the guest's picture, not
// the host's"). A studio is tied to a guest by its latest recording (episodePicture.ts says whose photo that is, the same one the
// episode has everywhere) or by an invitation: one sent from that studio, or one with no studio whose time is the studio's own.
// Not sure, or no photo: nothing here, and the card stays as it was.
import { sql } from "drizzle-orm";
import { db } from "./storage.js";
import { recordingPictures } from "./episodePicture.js";

export type Tied = { id: number; setup: string; when: string; photo: boolean };
type Studio = { id: string; scheduledAt?: string | null; recordingId?: number | null; /** Made for a guest (guestStudio.ts): who. */ guest?: string[] };
const HOUR = 3600_000;

/** Which invitation's photo each studio shows: `next` is the guest who's coming, `last` one whose time has passed. */
export function invitesFor(studios: Studio[], invites: Tied[], now: number): Map<string, { next?: Tied; last?: Tied }> {
  const out = new Map<string, { next?: Tied; last?: Tied }>();
  const at = (i: Tied) => Date.parse(i.when) || 0;
  const tied = new Map<string, Tied[]>();
  for (const i of invites) {
    const near = i.setup ? studios.filter((s) => s.id === i.setup) : at(i) ? studios.filter((s) => (s.guest ? s.guest.includes(`i:${i.id}`) : !!s.scheduledAt && Math.abs(Date.parse(s.scheduledAt) - at(i)) <= HOUR)) : [];
    // Two studios at the same time: not sure which, so neither.
    if (near.length === 1) tied.set(near[0].id, [...(tied.get(near[0].id) ?? []), i]);
  }
  for (const [id, list] of Array.from(tied)) {
    // An hour's grace: the guest who's on now is still the next one. No time set yet counts as coming.
    const coming = list.filter((i) => !at(i) || at(i) >= now - HOUR).sort((a, b) => (at(a) || Infinity) - (at(b) || Infinity) || b.id - a.id);
    const past = list.filter((i) => at(i) && at(i) < now - HOUR).sort((a, b) => at(b) - at(a));
    out.set(id, { next: coming[0], last: past[0] });
  }
  return out;
}

/** The guest's picture for each of this host's studios, by studio id. A failed look is no picture, never a failed page. */
export async function studioGuestPictures(owner: string, studios: Studio[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (!studios.length) return out;
  try {
    const [byRec, rows] = await Promise.all([
      recordingPictures(studios.flatMap((s) => (s.recordingId ? [{ id: s.recordingId }] : []))),
      // The table is made the first time somebody invites a guest.
      db.execute(sql`select id, studio_setup, when_iso, (status = 'answered' and photo_key <> '') as photo from guest_invites where owner_email = ${owner} order by id desc limit 500`).catch(() => []),
    ]);
    const list = ((rows as { rows?: Record<string, unknown>[] }).rows ?? (rows as unknown as Record<string, unknown>[])).map((r) => ({ id: Number(r.id), setup: String(r.studio_setup ?? ""), when: String(r.when_iso ?? ""), photo: r.photo === true }));
    const inv = invitesFor(studios, list, Date.now()), url = (i: Tied) => `/api/host/guest-invites/${i.id}/photo`;
    for (const s of studios) {
      const { next, last } = inv.get(s.id) ?? {}, rec = s.recordingId ? byRec.get(s.recordingId)?.url : undefined;
      // Recorded with somebody we have no photo of: an older invitation could be another guest, so it isn't used.
      const pic = next?.photo ? url(next) : rec ?? (!s.recordingId && !next && last?.photo ? url(last) : "");
      if (pic) out.set(s.id, pic);
    }
  } catch (e) { console.error("[studio picture] not looked up:", String((e as { cause?: Error }).cause?.message ?? (e as Error).message).slice(0, 200)); }
  return out;
}
