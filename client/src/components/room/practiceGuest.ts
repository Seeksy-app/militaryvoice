// The practice guest (Andrew, 24 Nov, approved with the mockup): the creator's own guide (shared/guides.ts) sits in a
// people box with the name tag "Practice guest", so a host can try their scenes before a real guest joins. It lives
// only on the host's own page: it isn't a room participant, so the recording, the live show and guests never see it.
// Record and Go live ask to remove it first, so what the host sees matches what goes out.
import { useSyncExternalStore } from "react";
import type { StageTile } from "@/components/StageView";
import { DEFAULT_AGE, DEFAULT_GUIDE, guideFace } from "@shared/guides";

export const PRACTICE_ID = "guest-practice";
export const PRACTICE_NAME = "Practice guest";

let on = false;
/** Backstage (Andrew, 19 Dec: "when you remove someone from stage, they should remain in the back stage"): still in the
 *  row, not drawn on stage or in the scene pictures, and the talking guest is paused. Off the stage is never removed. */
let back = false;
/** When it last came on stage (ms), so it takes its seat in turn with real guests (seats fill in on-stage order). */
let since = 0;
/** Recording or live now. Viewers can't see the practice guest, so then it no longer counts as someone on stage. */
let onAir = false;
let face = guideFace(DEFAULT_GUIDE, DEFAULT_AGE);
let guideName = "Lori";
const subs = new Set<() => void>();
const tell = () => subs.forEach((f) => f());
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };

let asked = false;
/** Their own guide's face and name, once (the default guide when they haven't picked one). */
function loadGuide() {
  if (asked) return;
  asked = true;
  void fetch("/api/guide/me", { credentials: "include" })
    .then((r) => (r.ok ? r.json() : null))
    .then((g: { enabled?: boolean; avatarUrl?: string; name?: string } | null) => {
      if (g?.enabled && g.avatarUrl) { face = g.avatarUrl; guideName = g.name || guideName; tell(); }
    })
    .catch(() => {});
}

export const practice = {
  isOn: () => on,
  set(v: boolean) { if (v) loadGuide(); if (on !== v) { on = v; back = false; since = v ? Date.now() : 0; tell(); } },
  isBack: () => back,
  /** On and on stage: what Record and Go live ask about. */
  onStage: () => on && !back,
  setBack(v: boolean) { if (on && back !== v) { back = v; if (!v) since = Date.now(); tell(); } },
  setOnAir(v: boolean) { if (onAir !== v) { onAir = v; tell(); } },
  since: () => since,
  face: () => face,
  guideName: () => guideName,
};

/** counts: the stage has someone on it when the host steps off (Andrew, 23 Dec: "my guest should appear"). */
export function usePractice(): { on: boolean; back: boolean; face: string; name: string; counts: boolean } {
  const isOn = useSyncExternalStore(subscribe, () => on);
  const isBack = useSyncExternalStore(subscribe, () => back);
  const counts = useSyncExternalStore(subscribe, () => on && !back && !onAir);
  const f = useSyncExternalStore(subscribe, () => face);
  const n = useSyncExternalStore(subscribe, () => guideName);
  return { on: isOn, back: isBack, face: f, name: n, counts };
}

/** The tile the host's own stage view draws for it: a guest with a photo and no camera or mic. */
export function practiceTile(photoUrl: string, talk?: { name: string; speaking: boolean } | null): StageTile {
  return { identity: PRACTICE_ID, name: talk ? `${talk.name} · AI practice guest` : PRACTICE_NAME, video: null, audio: null, speaking: !!talk?.speaking, photoUrl, photoFill: true, since: since || undefined };
}
