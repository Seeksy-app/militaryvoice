import type { RoomAway } from "@shared/roomLook";
import { AWAY_MESSAGE } from "@shared/roomLook";

/**
 * "We'll be right back" (Andrew, 23 Dec 2026): what the stage, the recording, the stream and the watch page show while
 * nobody is on stage. RoomPicture decides when (awayNow). `away` is null only until the look has loaded, so this always
 * draws something. A plain working version; the design is UI/UX's.
 */
export function AwayScreen({ away, bg, color, font }: { away: RoomAway | null; bg?: string; color?: string; font?: string }) {
  const image = away?.image || "";
  if (image) return <img src={image} alt="" className="absolute inset-0 h-full w-full object-cover" data-testid="stage-away" />;
  void bg;
  return (
    <div className="absolute inset-0 flex flex-col items-center justify-center text-center text-white" style={{ background: "#04102b", fontFamily: font ? `"${font}", sans-serif` : undefined }} data-testid="stage-away">
      <img src={away?.art.url || "/icons/mv-tile.png"} alt="" style={{ height: "22cqw", maxWidth: "50cqw", objectFit: "contain", borderRadius: "1.2cqw" }} />
      {away?.name && <p style={{ marginTop: "2.4cqw", fontSize: "3.4cqw", fontWeight: 700, lineHeight: 1.15, maxWidth: "80cqw" }}>{away.name}</p>}
      <p style={{ marginTop: "1.2cqw", fontSize: "2.4cqw", fontWeight: 500, color: color || "#F0A71F" }}>{away?.message || AWAY_MESSAGE}</p>
    </div>
  );
}
