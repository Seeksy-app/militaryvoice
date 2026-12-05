// The camera and mic check's shared parts: the Studio's entry screen and the Radio's check-in show the same scan, framing
// guide, mic word and device messages (Andrew, 5 Dec: "Just like we do in the their studio").
import { Check, Loader2 } from "lucide-react";
import type { LookTip } from "@/components/room/lookCheck";

/** The tips that are about where the head sits; the others (light, moving sideways) leave the guide's lines green. */
export const FRAMING_TIPS: LookTip[] = ["face", "back", "closer", "top", "raise"];

/** Plain words for a camera or mic that wouldn't start (PM, 5 Dec: the Radio gets the Studio's wording). */
export function mediaProblem(e: { name?: string }): string {
  return e.name === "NotAllowedError" ? "Allow your camera and microphone for this site (the icon in the address bar), then reload."
    : e.name === "NotFoundError" ? "We can't find a camera or mic. Plug one in, or go in with them off."
      : "Your camera or mic is busy in another app. Close it there, then reload.";
}

/** The scan (Andrew, 27 Nov): a soft line sweeping over the picture while it's checked, about three seconds. */
export function ScanSweep() {
  return (
    <div aria-live="polite" className="pointer-events-none absolute inset-0" data-testid="look-scan">
      <style>{"@keyframes mv-scan{from{top:-24%}to{top:100%}}.mv-scan-band{animation:mv-scan 1.5s cubic-bezier(.45,0,.55,1) infinite alternate}@media (prefers-reduced-motion:reduce){.mv-scan-band{display:none}}"}</style>
      <div className="absolute inset-0 bg-[rgba(5,24,64,0.18)]" />
      <div className="mv-scan-band absolute inset-x-0 h-[24%] bg-gradient-to-b from-transparent to-[rgba(125,211,252,0.32)]">
        <div className="absolute inset-x-0 bottom-0 h-[2px] bg-[#bae6fd] shadow-[0_0_12px_3px_rgba(125,211,252,0.65)]" />
      </div>
      <div className="absolute left-1/2 top-4 flex -translate-x-1/2 items-center gap-2 whitespace-nowrap rounded-full bg-[rgba(5,18,48,0.78)] px-3 py-1.5 text-[13px] font-semibold text-white">
        <Loader2 className="h-3.5 w-3.5 animate-spin" /> Checking your picture…
      </div>
    </div>
  );
}

/**
 * A faint framing guide: eyes about a third of the way down, a little room above the head. The lines turn green once the
 * head sits right. Andrew, 24 Nov: lines that show on a light wall and a dark room alike (a soft dark shadow under each).
 */
export function FramingGuide({ framed }: { framed: boolean }) {
  return (
    <div aria-hidden className={`pointer-events-none absolute inset-0 transition-opacity duration-500 ${framed ? "opacity-70" : "opacity-100"}`} data-testid="framing-guide" data-framed={framed ? "1" : "0"}>
      <div className={`absolute inset-x-0 top-[7%] border-t-2 transition-colors [filter:drop-shadow(0_1px_1.5px_rgba(0,0,0,0.55))] ${framed ? "border-[#6ce9a6]" : "border-white/80"}`} />
      <span className="absolute left-4 top-[calc(7%+6px)] text-[11px] font-semibold sm:text-[13px] text-white/95 [text-shadow:0_1px_3px_rgba(0,0,0,0.85),0_0_8px_rgba(0,0,0,0.45)]">A little room above your head</span>
      <div className={`absolute inset-x-0 top-[33%] border-t-2 border-dashed transition-colors [filter:drop-shadow(0_1px_1.5px_rgba(0,0,0,0.55))] ${framed ? "border-[#6ce9a6]" : "border-white/90"}`} />
      <span className="absolute right-4 top-[calc(33%+6px)] text-[11px] font-semibold sm:top-[calc(33%-24px)] sm:text-[13px] text-white/95 [text-shadow:0_1px_3px_rgba(0,0,0,0.85),0_0_8px_rgba(0,0,0,0.45)]">Eyes about here</span>
    </div>
  );
}

/** The mic check's word beside the level bar: plain text, green with a check once we hear them (no pills, PM 4 Dec). */
export function MicStatus({ mic, problem, heard, dark = false }: { mic: boolean; problem?: string | null; heard: boolean; dark?: boolean }) {
  const grey = dark ? "text-white/75" : "text-[#475467]";
  if (!mic || problem) return <span className={`shrink-0 whitespace-nowrap text-[13px] font-semibold ${grey}`}>{mic ? "No sound yet" : "Your mic is off"}</span>;
  if (heard) return <span className={`flex shrink-0 items-center gap-1 whitespace-nowrap text-[13px] font-bold ${dark ? "text-[#6ce9a6]" : "text-[#067647]"}`} data-testid="mic-working"><Check className="h-4 w-4" aria-hidden /> Mic is working</span>;
  return <span className={`shrink-0 whitespace-nowrap text-[13px] font-semibold ${grey}`}>Say something to test it</span>;
}
