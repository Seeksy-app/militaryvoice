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

/** The wall-clock parts of a moment in a zone: { date: "2026-12-04", time: "19:00" }, for a date and a time input. */
export function partsInZone(at: Date, tz: string): { date: string; time: string } {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(at).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}

/**
 * "2026-12-04" + "19:00" in America/New_York → the UTC ISO time. Null for a bad date, time or zone.
 * Known edge, left for now (PM, 28 Nov): a time that doesn't exist on the spring-forward night (2:00–3:00 am in the US)
 * lands an hour early instead of an hour late. Every other time, DST included, round-trips.
 */
export function zonedToUtc(date: string, time: string, tz: string): string | null {
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date), t = /^(\d{2}):(\d{2})$/.exec(time);
  if (!d || !t) return null;
  const want = Date.UTC(+d[1], +d[2] - 1, +d[3], +t[1], +t[2]);
  try {
    // Guess it as UTC, see what the zone's clock says then, and move by the difference (twice, for a DST edge).
    let guess = want;
    for (let i = 0; i < 2; i++) {
      const p = partsInZone(new Date(guess), tz);
      const [y, m, dd] = p.date.split("-").map(Number), [h, mi] = p.time.split(":").map(Number);
      guess += want - Date.UTC(y, m - 1, dd, h, mi);
    }
    return new Date(guess).toISOString();
  } catch { return null; }
}

/** "Live Fri, Dec 4 · 7:00 pm ET" / "Recording Thu, Dec 3 · 2:00 pm ET". */
export function scheduleLabel(at: string | null | undefined, tz?: string | null, kind?: ScheduleKind | null): string {
  const when = scheduleTime(at, tz);
  if (!when) return "";
  return `${kind === "recording" ? "Recording" : "Live"} ${when}`;
}

/** "Scheduled Tue, Dec 22 · 3:00 pm CT": the one wording for a coming recording, on Podcast → Episodes and the Studios card. */
export function scheduledLine(at: string | null | undefined, tz?: string | null): string {
  const when = scheduleTime(at, tz);
  return when ? `Scheduled ${when}` : "";
}
