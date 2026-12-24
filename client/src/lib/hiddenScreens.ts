import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";

/**
 * Dashboard screens set aside for now (Andrew via PM, 24 Dec: "for now, let's hide email, search profiles, and travel").
 * The server says which ones for the account being shown (server/hiddenMenu.ts), so any of them comes back without a
 * release. No answer, or signed out: all three stay hidden.
 */
export type HideableScreen = "fans" | "discovery" | "travel";
export const HIDEABLE: readonly HideableScreen[] = ["fans", "discovery", "travel"];

/** A help article or search entry about a screen (`screen` on it) shows only to an account that has that screen. */
export const helpShown = (hidden: ReadonlySet<string>) => (e: { screen?: HideableScreen }): boolean => !e.screen || !hidden.has(e.screen);

/** `ready` is false only until the first answer is in, or has failed. */
export function useHiddenScreens(): { hidden: ReadonlySet<string>; ready: boolean } {
  const { data, errorUpdateCount } = useQuery<{ hidden?: unknown }>({ queryKey: ["/api/host/hidden-menu"] });
  const list = data?.hidden;
  const hidden = useMemo(() => new Set<string>(Array.isArray(list) ? HIDEABLE.filter((s) => list.includes(s)) : HIDEABLE), [list]);
  return { hidden, ready: data !== undefined || errorUpdateCount > 0 };
}
