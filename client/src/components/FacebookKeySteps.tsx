import { useState, type ReactNode } from "react";
import { ArrowUpRight, Check, X } from "lucide-react";

/**
 * Getting a Facebook stream key, in five steps with Facebook's own screens (Andrew, 29 Nov: "We definitely need to put
 * a tutorial in", then "A, build it"). Used under the Facebook Live row in Integrations → Live streaming, in the Studio's
 * Add a destination → Facebook, and on /help/facebook. The pictures are redacted copies in /help/facebook/: a fake key,
 * "Your name" and a plain grey person, never a real account. The navy ring marks the exact control.
 */

export const FB_PRODUCER = "https://www.facebook.com/live/producer";
const link = "font-semibold text-[#053877] hover:underline dark:text-[#8ab4f8]";

/** Ring box in % of the picture: [left, top, width, height]. */
export type FbPic = { src: string; w: number; h: number; ring: [number, number, number, number] | null; alt: string; note?: string };
const P = (name: string, w: number, h: number, ring: FbPic["ring"], alt: string, note?: string): FbPic => ({ src: `/help/facebook/${name}.webp`, w, h, ring, alt, note });

export type FbStep = { title: string; body: ReactNode; pics: FbPic[] };
export const FB_STEPS: FbStep[] = [
  {
    title: "Open Live Producer",
    body: <>In Facebook, open <b>Live Producer</b>. Under <b>Choose where to post</b>, pick your profile or your Page. <a href={FB_PRODUCER} target="_blank" rel="noreferrer" className={link}>Open Live Producer<ArrowUpRight className="-mt-0.5 ml-0.5 inline h-3.5 w-3.5" /></a></>,
    pics: [P("1-where", 424, 390, [3.3, 74.6, 92.9, 17.2], "Choose where to post, in Facebook's Live Producer")],
  },
  { title: "Set up a live video", body: <>Under <b>Go live</b>, click <b>Set up live video</b>.</>, pics: [P("2-setup", 810, 418, [2.5, 81.6, 42.7, 10.0], "The Set up live video button")] },
  { title: "Choose Streaming software", body: <>Under <b>Select a video source</b>, choose <b>Streaming software</b>.</>, pics: [P("3-source", 590, 302, [51.7, 17.5, 42.9, 36.4], "Streaming software, chosen as the video source")] },
  {
    title: "Turn on Persistent stream key",
    body: <>Open <b>Advanced settings</b> and turn on <b>Persistent stream key</b>, so the same key works every time you go live. Leave <b>Backup stream</b> off.</>,
    pics: [P("4-persistent", 970, 527, [85.6, 34.9, 11.1, 11.4], "Persistent stream key, turned on")],
  },
  {
    title: "Copy the key to us",
    body: <>Copy the <b>Stream key</b> into our <b>Stream key</b> box and click <b>Save key</b>. We've filled in Facebook's <b>Server URL</b> for you; it's the same for everyone.</>,
    pics: [P("5-key", 970, 164, [67.8, 50.6, 13.0, 44.5], "The Copy button beside the Stream key"), P("5-server", 970, 118, null, "Facebook's Server URL", "Already filled in for you")],
  },
];

/** Facebook's screen, never drawn larger than Facebook draws it (the pictures are 2x), with the ring on the control. */
export function FbShot({ p }: { p: FbPic }) {
  const [x, y, w, h] = p.ring ?? [0, 0, 0, 0];
  return (
    <div>
      <div className="relative w-full overflow-hidden rounded-lg border border-[#e4e7ec] bg-white dark:border-white/15" style={{ aspectRatio: `${p.w} / ${p.h}`, maxWidth: Math.round(p.w * 0.62) }}>
        <img src={p.src} alt={p.alt} className="block h-full w-full" loading="lazy" />
        {p.ring && <span className="pointer-events-none absolute rounded-[10px] border-[3px] border-[#053877] shadow-[0_0_0_4px_rgba(5,56,119,0.16)]" style={{ left: `calc(${x}% - 5px)`, top: `calc(${y}% - 5px)`, width: `calc(${w}% + 10px)`, height: `calc(${h}% + 10px)` }} />}
      </div>
      {p.note && <p className="mt-1 flex items-center gap-1 text-[12.5px] text-muted-foreground"><Check className="h-3.5 w-3.5 text-[#067647] dark:text-[#75e0a7]" />{p.note}</p>}
    </div>
  );
}

/** The step numbers, clickable; done ones ticked. Plain circles, solid on the current one. */
function Dots({ i, set }: { i: number; set: (n: number) => void }) {
  return (
    <ol className="flex items-center gap-1.5" aria-label="Steps">
      {FB_STEPS.map((s, n) => (
        <li key={n}>
          <button type="button" onClick={() => set(n)} aria-label={`Step ${n + 1}: ${s.title}`} aria-current={n === i ? "step" : undefined}
            className={`flex h-6 w-6 items-center justify-center rounded-full text-[12px] font-bold tabular-nums ${n === i ? "bg-[#053877] text-white dark:bg-white dark:text-[#053877]" : n < i ? "border border-[#053877] text-[#053877] dark:border-[#8ab4f8] dark:text-[#8ab4f8]" : "border border-[#d0d5dd] text-[#667085] dark:border-white/25 dark:text-white/60"}`}
            data-testid={`fb-step-dot-${n + 1}`}>
            {n < i ? <Check className="h-3.5 w-3.5" /> : n + 1}
          </button>
        </li>
      ))}
    </ol>
  );
}

const navyBtn = "inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#053877] px-4 text-sm font-bold text-white hover:bg-[#0a4a99]";
const quiet = "h-9 px-2 text-sm font-semibold text-[#667085] hover:text-[#344054] dark:text-white/70 dark:hover:text-white";

/** One step at a time: words on the left, Facebook's screen on the right (stacked on a phone), Next and Back. */
export function FacebookKeySteps({ onDone, doneLabel = "Add my key", onClose }: { onDone: () => void; doneLabel?: string; onClose?: () => void }) {
  const [i, setI] = useState(0);
  const s = FB_STEPS[i];
  const last = i === FB_STEPS.length - 1;
  const buttons = (
    <>
      {last
        ? <button type="button" onClick={onDone} className={navyBtn} data-testid="fb-steps-done">{doneLabel}</button>
        : <button type="button" onClick={() => setI(i + 1)} className={navyBtn} data-testid="fb-steps-next">Next</button>}
      {i > 0 && <button type="button" onClick={() => setI(i - 1)} className={quiet} data-testid="fb-steps-back">Back</button>}
    </>
  );
  return (
    <div className="mt-3 rounded-xl border border-border p-4" data-testid="fb-steps">
      <div className="mb-3 flex items-center gap-3">
        <p className="text-[13px] font-semibold text-muted-foreground max-sm:hidden">Get your Facebook key</p>
        <span className="flex-1" />
        <Dots i={i} set={setI} />
        {onClose && <button type="button" onClick={onClose} aria-label="Close the steps" className="-mr-1 rounded-full p-1 text-[#667085] hover:bg-[#f2f4f7] dark:hover:bg-white/10" data-testid="fb-steps-close"><X className="h-4 w-4" /></button>}
      </div>
      <div className="grid gap-4 md:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] md:items-start">
        <div>
          <p className="text-[15px] font-semibold [text-wrap:balance]"><span className="tabular-nums text-muted-foreground">{i + 1}.</span> {s.title}</p>
          <p className="mt-1 text-sm leading-relaxed text-foreground/85">{s.body}</p>
          <div className="mt-4 flex items-center gap-2 max-md:hidden">{buttons}</div>
        </div>
        <div className="space-y-2">{s.pics.map((p) => <FbShot key={p.src} p={p} />)}</div>
      </div>
      <div className="mt-4 flex items-center gap-2 md:hidden">{buttons}</div>
    </div>
  );
}
