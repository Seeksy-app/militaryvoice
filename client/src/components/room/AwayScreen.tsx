import type { RoomAway } from "@shared/roomLook";
import { AWAY_MESSAGE } from "@shared/roomLook";

/** Dark brand colors vanish on this screen's dark wash, so those fall back to white. */
const readable = (c?: string) => {
  if (!/^#[0-9a-f]{6}$/i.test(c ?? "")) return "#F0A71F";
  const n = parseInt(c!.slice(1), 16), lin = (v: number) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4);
  return 0.2126 * lin(n >> 16) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255) > 0.2 ? c! : "#ffffff";
};

/**
 * "We'll be right back" (Andrew, 23 Dec 2026: "show art or logo, show name, that line"): what the stage, the recording,
 * the stream and the watch page show while nobody is on stage. RoomPicture decides when (awayNow). `away` is null only
 * until the look has loaded, so this always draws something. The same look as the ready-made cards (RoomCard), over the
 * room's own background. Everything is in cqw: filmed at 1920×1080, and whole on a phone's small stage too.
 * No way in or out: it's there the moment the stage empties and gone the moment someone is back.
 */
export function AwayScreen({ away, bg = "", color, font }: { away: RoomAway | null; bg?: string; color?: string; font?: string }) {
  if (away?.image) return <img src={away.image} alt="" className="absolute inset-0 h-full w-full object-cover" data-testid="stage-away" />;
  const accent = readable(color);
  const art = away?.art;
  const plate = art?.kind === "logo" && art.plate && art.plate !== "none" ? (art.plate === "light" ? "rgba(255,255,255,0.94)" : "rgba(0,7,65,0.9)") : "";
  const solid = /^#[0-9a-f]{6}$/i.test(bg);
  return (
    <div className="absolute inset-0 overflow-hidden bg-gradient-to-br from-[#0a3a8f] to-[#04102b] text-white" style={{ containerType: "inline-size" }} data-testid="stage-away">
      {bg && <div className="absolute inset-0 bg-cover bg-center" style={solid ? { background: bg } : { backgroundImage: `url(${JSON.stringify(bg)})` }} aria-hidden="true" />}
      <div className="absolute inset-0 bg-[#04102b]/55" aria-hidden="true" />
      <div className="relative flex h-full w-full flex-col items-center justify-center px-[7cqw] text-center" style={{ fontFamily: font ? `'${font}', 'Inter', sans-serif` : "'General Sans', 'Inter', sans-serif" }}>
        <div className="flex items-center justify-center" style={plate ? { background: plate, padding: "1.6cqw 2.2cqw", borderRadius: "1.6cqw" } : undefined}>
          <img src={art?.url || "/icons/mv-tile.png"} alt="" className={art?.kind === "logo" ? "object-contain" : "object-cover"}
            style={art?.kind === "logo" ? { height: "11cqw", maxWidth: "38cqw" } : { height: "17cqw", width: "17cqw", borderRadius: "1.8cqw", boxShadow: "0 1.2cqw 3.2cqw rgba(0,0,0,0.35)" }} />
        </div>
        {away?.name && <p className="line-clamp-2 font-bold [text-wrap:balance]" style={{ marginTop: "2.6cqw", color: accent, fontSize: "max(2.4cqw, 10px)", lineHeight: 1.2 }}>{away.name}</p>}
        <p className="font-semibold [text-wrap:balance]" style={{ marginTop: away?.name ? "1cqw" : "2.6cqw", fontSize: "5.6cqw", lineHeight: 1.15 }}>{away?.message || AWAY_MESSAGE}</p>
        <div className="rounded-full" style={{ marginTop: "2.4cqw", height: "0.5cqw", width: "12cqw", background: accent }} aria-hidden="true" />
      </div>
    </div>
  );
}
