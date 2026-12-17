/**
 * Back from Google or LinkedIn to where Connect was pressed (Andrew, 17 Dec: "I connected my YT channel while in the
 * studio; and then I was redirected back to the entry"). The server sends both back to /my-studio?youtube=… (or
 * ?linkedin=…). Pressed inside the studio: straight back in with the same name, title and devices, Go live open.
 * Pressed on the Studios page: back to the Studios page. This tab only (sessionStorage), and only for 30 minutes.
 */
const MARK = "mv:studio-return";
const SETUP = "mv:studio-setup";
const FRESH = 30 * 60_000;

type Mark = { at: number; from: "room" | "studios" };
export type StudioReturn<T> = { provider: "youtube" | "linkedin"; result: string; setup: T };

const read = <T,>(k: string): T | null => { try { return JSON.parse(window.sessionStorage.getItem(k) || "null") as T | null; } catch { return null; } };
const write = (k: string, v: unknown) => { try { window.sessionStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode: they land on the entry screen, as before */ } };

/** Call on the Connect link's click. */
export const markStudioReturn = (from: Mark["from"]) => write(MARK, { at: Date.now(), from } satisfies Mark);
/** The entry screen's choices, kept for a return from Connect. */
export const saveStudioSetup = (setup: unknown) => write(SETUP, setup);

/** Once used: a later ?youtube=… in this tab doesn't resume again. */
export const clearStudioReturn = () => { try { window.sessionStorage.removeItem(MARK); } catch { /* nothing to clear */ } };

/** On landing on /my-studio. No side effect but the Studios page hand-back, so a double render is safe; clear it once used. */
export function takeStudioReturn<T>(): StudioReturn<T> | null {
  if (typeof window === "undefined") return null;
  const q = new URLSearchParams(window.location.search);
  const provider = q.get("youtube") ? "youtube" : q.get("linkedin") ? "linkedin" : null;
  if (!provider) return null;
  const mark = read<Mark>(MARK);
  if (!mark || Date.now() - mark.at > FRESH) return null;
  const result = q.get(provider)!;
  if (mark.from === "studios") {
    clearStudioReturn();
    // Started on the Studios page: finish there (its own toast reads the same ?youtube=…).
    window.location.replace(`/host/dashboard/studio?${provider}=${encodeURIComponent(result)}`);
    return null;
  }
  const setup = read<T>(SETUP);
  return setup ? { provider, result, setup } : null;
}
