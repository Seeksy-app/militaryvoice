// Whether the host's own stage view shows "We'll be right back" now. RoomStage says so and the people row and the scene
// cards read it, so a label never says "On stage" beside an empty stage (PM, 23 Dec).
import { useSyncExternalStore } from "react";

let away = false;
const subs = new Set<() => void>();

export function setStageAway(v: boolean): void {
  if (away === v) return;
  away = v;
  subs.forEach((f) => f());
}

export function useStageAway(): boolean {
  return useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => away);
}
