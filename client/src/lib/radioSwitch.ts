import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";

// MilitaryVoices Radio's off switch (Andrew, 14 Dec: "Turn off the radio for now"). The server says `off: true` on
// /api/radio while the station is on a break; without it, Radio is on. Everything that shows Radio asks here, so
// turning the switch back on brings all of it back.

export type RadioSwitch = "on" | "off" | "loading";
const KEY = "mv_radio_switch";
const last = (): RadioSwitch => { try { const v = localStorage.getItem(KEY); return v === "on" || v === "off" ? v : "loading"; } catch { return "loading"; } };

/** "loading" only on someone's first visit; after that the last answer holds until the new one is in, so the menu never jumps. */
export function useRadioSwitch(): RadioSwitch {
  const { data, errorUpdateCount } = useQuery<{ off?: boolean }>({ queryKey: ["/api/radio"], staleTime: 30_000, retry: false });
  // errorUpdateCount, not isError: a page that asks again puts a failed request back to "pending", and the gate around
  // it would then blank the page, which asks again when it returns, for ever.
  const state: RadioSwitch = data ? (data.off ? "off" : "on") : errorUpdateCount > 0 ? "on" : last();
  useEffect(() => { if (data) try { localStorage.setItem(KEY, data.off ? "off" : "on"); } catch { /* private window */ } }, [data]);
  return state;
}
