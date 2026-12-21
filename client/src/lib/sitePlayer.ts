import { useSyncExternalStore } from "react";

// One player for a whole show website (12 Oct 2026, moved here 22 Dec so every template shares it).
// Kept outside React so it keeps playing as listeners move between the home page and episodes.
export const hms = (sec: number) => { const s = Math.max(0, Math.round(sec)); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60; return h ? `${h}:${String(m).padStart(2, "0")}:${String(x).padStart(2, "0")}` : `${m}:${String(x).padStart(2, "0")}`; };
export type Track = { slug: string; title: string; audio: string; artworkUrl: string };
type Snap = { track: Track | null; playing: boolean; at: number; dur: number };
export type Player = Snap & { play: (t: Track, from?: number) => void; toggle: () => void; seek: (s: number) => void };
let snap: Snap = { track: null, playing: false, at: 0, dur: 0 };
const subs = new Set<() => void>();
let audio: HTMLAudioElement | null = null;
const emit = (next: Partial<Snap>) => { snap = { ...snap, ...next }; subs.forEach((f) => f()); };
function el(): HTMLAudioElement {
  if (audio) return audio;
  const a = new Audio();
  a.preload = "metadata";
  a.addEventListener("play", () => emit({ playing: true }));
  a.addEventListener("pause", () => emit({ playing: false }));
  a.addEventListener("ended", () => emit({ playing: false }));
  a.addEventListener("timeupdate", () => emit({ at: a.currentTime }));
  a.addEventListener("loadedmetadata", () => emit({ dur: Number.isFinite(a.duration) ? a.duration : 0 }));
  audio = a;
  return a;
}
const actions = {
  play: (t: Track, from?: number) => {
    const a = el();
    if (snap.track?.audio !== t.audio) { a.src = t.audio; emit({ track: t, at: 0, dur: 0 }); }
    if (typeof from === "number") a.currentTime = from;
    void a.play().catch(() => {});
  },
  toggle: () => { const a = el(); if (!snap.track) return; if (a.paused) void a.play().catch(() => {}); else a.pause(); },
  seek: (s: number) => { el().currentTime = s; },
};
export function usePlayer(): Player {
  const s = useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => snap, () => snap);
  return { ...s, ...actions };
}
