import type { ReactNode } from "react";
import { Check, ChevronDown } from "lucide-react";
import { SiApple, SiGooglecalendar } from "react-icons/si";
import { PiMicrosoftOutlookLogoFill } from "react-icons/pi";
import { CalendarDays } from "lucide-react";
import type { CalendarKind } from "@shared/booking";
import { zoneShort } from "@shared/studioSchedule";
import { COMMON_ZONES, allTimeZones } from "@/lib/schedule";

/**
 * The pieces the booking screens share (Andrew approved the mockup, 29 Nov: "they all look good, A everywhere"):
 * real radio and check controls, a segmented choice that's solid navy when chosen, a native select drawn like ours,
 * the calendar icons, and the time formatting in the viewer's own zone.
 */

export const NAVY = "#053877";
export const link = "font-semibold text-[#053877] hover:underline dark:text-[#8ab4f8]";
export const navyBtn = "inline-flex h-10 items-center justify-center gap-1.5 rounded-lg bg-[#053877] px-5 text-sm font-bold text-white hover:bg-[#0a4a99] disabled:opacity-50";
export const field = "h-10 w-full min-w-0 rounded-lg border border-[#d0d5dd] bg-white px-3 text-sm outline-none focus:border-[#053877] focus:ring-2 focus:ring-[#053877]/15 dark:border-white/20 dark:bg-transparent";
export const quietBtn = "inline-flex h-10 items-center gap-2 rounded-lg border border-[#d0d5dd] px-3.5 text-sm font-semibold hover:border-[#98a2b3] dark:border-white/20";

export function Radio({ on }: { on: boolean }) {
  return <span className={`flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full border-2 ${on ? "border-[#053877] dark:border-[#8ab4f8]" : "border-[#98a2b3]"}`}>{on && <span className="h-2 w-2 rounded-full bg-[#053877] dark:bg-[#8ab4f8]" />}</span>;
}
export function Box({ on }: { on: boolean }) {
  return <span className={`flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-[5px] border-2 ${on ? "border-[#053877] bg-[#053877] text-white dark:border-[#8ab4f8] dark:bg-[#8ab4f8] dark:text-[#000741]" : "border-[#98a2b3]"}`}>{on && <Check className="h-3 w-3" strokeWidth={3} />}</span>;
}

/** A segmented choice: solid navy on the chosen one, plain otherwise. */
export function Seg<T extends string | number>({ items, on, set, label, show }: { items: readonly T[]; on: T; set: (v: T) => void; label: string; show: (v: T) => string }) {
  return (
    <div className="inline-flex max-w-full overflow-x-auto rounded-lg border border-[#d0d5dd] dark:border-white/20" role="radiogroup" aria-label={label}>
      {items.map((x, i) => (
        <button key={String(x)} type="button" role="radio" aria-checked={x === on} onClick={() => set(x)}
          className={`h-9 shrink-0 whitespace-nowrap px-3.5 text-sm font-semibold tabular-nums ${i ? "border-l border-[#d0d5dd] dark:border-white/20" : ""} ${x === on ? "bg-[#053877] text-white" : "text-foreground hover:bg-black/[0.03] dark:hover:bg-white/5"}`}>{show(x)}</button>
      ))}
    </div>
  );
}

/** A native select, drawn like our fields. */
export function SelectBox<T extends string | number>({ value, set, options, w = "w-36", label, testid }: { value: T; set: (v: T) => void; options: readonly { v: T; label: string }[]; w?: string; label: string; testid?: string }) {
  return (
    <span className={`relative inline-flex ${w}`}>
      <select aria-label={label} value={String(value)} data-testid={testid}
        onChange={(e) => { const o = options.find((x) => String(x.v) === e.target.value); if (o) set(o.v); }}
        className="h-9 w-full appearance-none rounded-lg border border-[#d0d5dd] bg-white pl-3 pr-8 text-sm tabular-nums outline-none focus:border-[#053877] focus:ring-2 focus:ring-[#053877]/15 dark:border-white/20 dark:bg-transparent">
        {options.map((o) => <option key={String(o.v)} value={String(o.v)}>{o.label}</option>)}
      </select>
      <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
    </span>
  );
}

export const CAL_NAME: Record<CalendarKind, string> = { google: "Google Calendar", outlook: "Outlook", apple: "Apple Calendar", ics: "Your calendar" };
export function CalIcon({ kind, className = "h-5 w-5" }: { kind: CalendarKind; className?: string }) {
  if (kind === "google") return <SiGooglecalendar className={className} style={{ color: "#4285F4" }} aria-hidden />;
  if (kind === "outlook") return <PiMicrosoftOutlookLogoFill className={className} style={{ color: "#0078D4" }} aria-hidden />;
  if (kind === "apple") return <SiApple className={`${className} text-black dark:text-white`} aria-hidden />;
  return <CalendarDays className={`${className} text-muted-foreground`} aria-hidden />;
}

/** "9:00 AM" in a zone. */
export const timeIn = (iso: string, tz: string) => new Date(iso).toLocaleTimeString("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit" });
/** "Wednesday, December 2" in a zone. */
export const dayIn = (iso: string, tz: string) => new Date(iso).toLocaleDateString("en-US", { timeZone: tz, weekday: "long", month: "long", day: "numeric" });
/** A YYYY-MM-DD as "Wednesday, December 2" (it's already a calendar day, so read it at noon UTC). */
export const dateLabel = (date: string, opts: Intl.DateTimeFormatOptions = { weekday: "long", month: "long", day: "numeric" }) => new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", ...opts });
/** "Eastern Time (ET)" for a zone. */
export function zoneName(tz: string) {
  const short = zoneShort(new Date(), tz);
  const common = COMMON_ZONES.find((z) => z.id === tz)?.label.replace(/^US /, "");
  const long = (() => { try { return new Intl.DateTimeFormat("en-US", { timeZone: tz, timeZoneName: "longGeneric" }).formatToParts(new Date()).find((p) => p.type === "timeZoneName")?.value ?? ""; } catch { return ""; } })();
  const name = long || common || tz.replace(/_/g, " ");
  return short && short !== name ? `${name} (${short})` : name;
}

/** The zone list: the common ones first, then every zone the browser knows. */
export function zoneOptions(current: string): { v: string; label: string }[] {
  const seen = new Set<string>();
  const out: { v: string; label: string }[] = [];
  const add = (id: string, label?: string) => { if (seen.has(id)) return; seen.add(id); out.push({ v: id, label: label ?? id.replace(/_/g, " ") }); };
  if (current) add(current, zoneName(current));
  for (const z of COMMON_ZONES) add(z.id, z.label);
  for (const z of allTimeZones()) add(z);
  return out;
}

/** "9:00 AM" for "09:00"; "Midnight" for "24:00". */
export function hhmmLabel(v: string) {
  if (v === "24:00") return "Midnight";
  const [h, m] = v.split(":").map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}
/** 00:00, 00:30 … 23:30, then 24:00 (midnight, for an end time). */
export const HALF_HOURS = Array.from({ length: 49 }, (_, i) => `${String(Math.floor(i / 2)).padStart(2, "0")}:${i % 2 ? "30" : "00"}`);

/** Their photo, or plain initials when there's none: never a sample face. */
export function HostFace({ photo, name, size = "h-14 w-14", ring = "" }: { photo: string | null | undefined; name: string; size?: string; ring?: string }) {
  if (photo) return <img src={photo} alt="" className={`${size} ${ring} shrink-0 rounded-full object-cover`} />;
  const ini = name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("") || "?";
  return <span className={`${size} ${ring} flex shrink-0 items-center justify-center rounded-full bg-[#053877] text-lg font-bold text-white`} aria-hidden>{ini}</span>;
}

export function Note({ children, tone = "plain" }: { children: ReactNode; tone?: "plain" | "error" }) {
  return <p className={`text-[13px] ${tone === "error" ? "text-[#b42318] dark:text-[#fda29b]" : "text-muted-foreground"}`}>{children}</p>;
}

/** A SmartLink "Book a meeting" block that points at their own booking page (militaryvoices.io/<handle>/book). */
export function isOwnBooking(url: string | undefined, handle: string): boolean {
  if (!url || !handle) return false;
  try {
    const u = new URL(url, "https://www.militaryvoices.io");
    return /(^|\.)militaryvoices\.ai$/i.test(u.hostname) && u.pathname.replace(/\/+$/, "").toLowerCase() === `/${handle.toLowerCase()}/book`;
  } catch { return false; }
}
