import { createContext, useContext } from "react";

/**
 * Co-hosts in My Studio (Andrew, 22 Dec: "we need to allow the host to add a co-host." "A co-host can see all of the
 * studio functionality."). A co-host is a guest the host made co-host. They have no account, so their browser claims a
 * key with its own room token and sends it on the host's studio routes (header x-cohost-key). Engineering's contract:
 * server/studioCohost.ts and shared/cohost.ts.
 *
 * The key lives in this browser per invite link (mv-cohost:<invite>), so a reconnect keeps the seat. Only a 401 with
 * cohost:false means the seat is over; a network error or a 5xx is a blip and the key stays.
 */

const storeKey = (invite: string) => `mv-cohost:${invite}`;
export function readCohostKey(invite: string): string {
  try { return window.localStorage.getItem(storeKey(invite)) || ""; } catch { return ""; }
}
export function saveCohostKey(invite: string, key: string) {
  try { if (key) window.localStorage.setItem(storeKey(invite), key); else window.localStorage.removeItem(storeKey(invite)); } catch { /* private mode: it works for this visit */ }
}

/** The host's studio routes a co-host's browser calls; nothing else gets the key. */
const isHostRoute = (url: string) => {
  try { return new URL(url, window.location.origin).origin === window.location.origin && new URL(url, window.location.origin).pathname.startsWith("/api/host/"); } catch { return false; }
};

let active: { key: string; onOver: () => void } | null = null;
let plain: typeof window.fetch | null = null;

/**
 * While co-hosting, every same-site /api/host/ call carries the key, whichever part of the studio makes it (apiRequest,
 * react-query's default fetch, uploads). Off again with stopCohostFetch().
 */
export function startCohostFetch(key: string, onOver: () => void) {
  active = { key, onOver };
  if (plain) return;
  plain = window.fetch.bind(window);
  const base = plain;
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const now = active;
    if (!now || !isHostRoute(url)) return base(input, init);
    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
    headers.set("x-cohost-key", now.key);
    const res = await base(input, { ...init, headers });
    if (res.status === 401) {
      // Over only when the server says so; a 401 from a route a co-host can't use is just that route.
      void res.clone().json().then((b: { cohost?: boolean }) => { if (b?.cohost === false && active === now) now.onOver(); }).catch(() => {});
    }
    return res;
  };
}
export function stopCohostFetch() {
  active = null;
  if (plain) { window.fetch = plain; plain = null; }
}

/**
 * Who runs the studio on this screen. `cohost`: this person is a co-host (the host's controls, less the account's).
 * `canMake`: the host, with co-hosts switched on for their studio, can make guests co-host. `ids`: who's co-host now.
 */
export type StudioRole = { cohost: boolean; show: string; canMake: boolean; ids: Set<string>; set: (identity: string, name: string, on: boolean) => Promise<void> };
export const StudioRoleContext = createContext<StudioRole>({ cohost: false, show: "", canMake: false, ids: new Set(), set: async () => {} });
export const useStudioRole = () => useContext(StudioRoleContext);
/** The account's own controls (billing, Connections, stream keys, setups, recordings, practice): the host only. */
export const useIsHost = () => !useStudioRole().cohost;
