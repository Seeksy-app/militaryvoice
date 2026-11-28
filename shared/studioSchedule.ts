// One way to show when a studio is on (PM, 28 Nov): the Studio header chip, its Schedule popover and the Studios page
// all read "Live Fri, Dec 4 · 7:00 pm ET". Lowercase am/pm and the short zone the creator picked.
export type ScheduleKind = "live" | "recording";

/** "ET", "CT", "PT" for US zones; a short abbreviation ("GMT+1", "AEST") elsewhere. */
export function zoneShort(at: Date, tz: string): string {
  const part = (style: "shortGeneric" | "short") => {
    try {
      return new Intl.DateTimeFormat("en-US", { timeZone: tz, timeZoneName: style }).formatToParts(at).find((p) => p.type === "timeZoneName")?.value ?? "";
    } catch { return ""; }
  };
  const generic = part("shortGeneric");
  return generic && !/\s/.test(generic) && generic.length <= 5 ? generic : part("short");
}

/** "Fri, Dec 4 · 7:00 pm ET", in the creator's own zone. Empty for a missing or bad time. */
export function scheduleTime(at: string | null | undefined, tz?: string | null): string {
  const d = at ? new Date(at) : null;
  if (!d || Number.isNaN(d.getTime())) return "";
  // A zone this browser doesn't know shows Eastern, labelled as Eastern.
  let zone = tz || "America/New_York";
  try { new Intl.DateTimeFormat("en-US", { timeZone: zone }); } catch { zone = "America/New_York"; }
  const fmt = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-US", { ...o, timeZone: zone }).format(d);
  const date = fmt({ weekday: "short", month: "short", day: "numeric" });
  const time = fmt({ hour: "numeric", minute: "2-digit" }).replace(/\s?([AP])M$/i, (_m, x: string) => ` ${x.toLowerCase()}m`);
  const z = zoneShort(d, zone);
  return `${date} · ${time}${z ? ` ${z}` : ""}`;
}

/** "Live Fri, Dec 4 · 7:00 pm ET" / "Recording Thu, Dec 3 · 2:00 pm ET". */
export function scheduleLabel(at: string | null | undefined, tz?: string | null, kind?: ScheduleKind | null): string {
  const when = scheduleTime(at, tz);
  if (!when) return "";
  return `${kind === "recording" ? "Recording" : "Live"} ${when}`;
}
