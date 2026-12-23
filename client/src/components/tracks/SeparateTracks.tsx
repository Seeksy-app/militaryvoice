import { useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, Loader2 } from "lucide-react";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { RecordingTracks } from "@shared/tracks";

/**
 * Separate tracks per person (Andrew, 22 Dec: "Pro only"). Everyone's voice is saved on its own next to the full
 * recording; each person's camera too when the host ticks the box beside Record. Engineering's server decides who has
 * it: nothing here shows until GET /api/host/my-studio answers tracks.on, or a recording comes back with hasTracks.
 */
export type StudioTracks = { on: boolean; video: boolean };

const say = (e: unknown) => ((e as Error).message ?? "").replace(/^\d+:\s*/, "").replace(/^\{"message":"|"\}$/g, "") || "Try again in a moment.";

/**
 * "Also record each person's camera", beside Record. It saves on the click and stays set for this studio's next
 * recordings. `row`: the slim line under the top bar on phones and small windows, where the bar has no room for it.
 */
export function CameraTracksBox({ tracks, cohost, row = false }: { tracks?: StudioTracks; cohost?: boolean; row?: boolean }) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const [want, setWant] = useState<boolean | null>(null);
  if (!tracks?.on) return null;
  const on = want ?? tracks.video;
  const change = async (video: boolean) => {
    setWant(video);
    try {
      const r = (await (await apiRequest("POST", "/api/host/my-studio/tracks", { video })).json()) as { tracks: StudioTracks };
      qc.setQueryData(["/api/host/my-studio"], (s: unknown) => (s && typeof s === "object" ? { ...s, tracks: r.tracks } : s));
    } catch (e) { toast({ title: "That didn't change", description: say(e), variant: "destructive" }); }
    finally { setWant(null); }
  };
  const box = (
    <label title={cohost ? "The host chooses this." : "Everyone's sound is saved on its own already. Tick this to save each camera too."}
      className={`flex shrink-0 items-center gap-2 font-semibold leading-[15px] text-[#344054] ${cohost ? "opacity-60" : "cursor-pointer"} ${row ? "min-h-11 text-[13px]" : "h-[42px] text-left text-xs"}`} data-testid={row ? "tracks-camera-row" : "tracks-camera"}>
      <input type="checkbox" checked={on} disabled={cohost || want !== null} onChange={(e) => void change(e.target.checked)} className="h-[18px] w-[18px] shrink-0 accent-[#053877]" />
      {row ? <span>Also record each person's camera</span> : <span>Also record each<br />person's camera</span>}
    </label>
  );
  return row
    ? <div className="flex shrink-0 items-center justify-end border-b border-[#e4e7ec] bg-white px-4 min-[1160px]:hidden">{box}</div>
    : <div className="hidden min-[1160px]:block">{box}</div>;
}

const clock = (sec: number) => {
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = Math.round(sec % 60);
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}` : `${m}:${String(s).padStart(2, "0")}`;
};

const file = "inline-flex h-10 items-center justify-center gap-1.5 whitespace-nowrap rounded-sm border border-border bg-card px-3 text-sm font-semibold hover:border-[#053877]";

/** A recording's separate tracks, from its card or ⋯ menu in the Library: each person's sound (and camera) to download. */
export function RecordingTracksDialog({ recordingId, title, onClose }: { recordingId: number | null; title: string; onClose: () => void }) {
  // While the window fades out the parent has already cleared the id: keep showing the recording it opened for.
  const last = useRef<{ id: number; title: string } | null>(null);
  if (recordingId != null) last.current = { id: recordingId, title };
  const shown = last.current;
  const q = useQuery<RecordingTracks>({
    queryKey: ["/api/host/recordings", shown?.id ?? null, "tracks"], enabled: recordingId != null, retry: false,
    // The download links are signed for a few hours, so they're asked for again each time the window opens.
    staleTime: 0, refetchOnWindowFocus: false,
    refetchInterval: (x) => (x.state.data?.status === "processing" || x.state.data?.status === "recording" ? 10_000 : false),
    queryFn: async () => (await apiRequest("GET", `/api/host/recordings/${shown!.id}/tracks`)).json(),
  });
  const t = q.data;
  const people = t?.people ?? [];
  const cameras = people.some((p) => p.videoUrl);
  const line = (text: string, busy = false) => <p className="flex items-start gap-2 text-pretty py-4 text-sm" role="status" data-testid="tracks-note">{busy && <Loader2 className="mt-0.5 h-4 w-4 shrink-0 animate-spin" />}{text}</p>;
  return (
    <Dialog open={recordingId != null} onOpenChange={(v) => { if (!v) onClose(); }}>
      <DialogContent className="max-h-[90dvh] max-w-xl overflow-y-auto" data-testid="tracks-dialog">
        <DialogHeader>
          <DialogTitle>Separate tracks</DialogTitle>
          <DialogDescription className="truncate">{shown?.title ?? title}</DialogDescription>
        </DialogHeader>
        {q.isLoading ? line("Getting your tracks…", true)
          : q.isError || !t ? line("We couldn't load the tracks. Try again in a minute.")
          : t.status === "recording" ? line("You're still recording. Your tracks come after you stop.", true)
          : t.status === "processing" ? line("We're lining up everyone's tracks with the recording. You can close this and come back.", true)
          : t.status === "failed" ? line("We couldn't make the tracks this time. Your full recording is safe in your Library.")
          : !people.length ? line("We didn't hear anyone's mic in this recording, so there are no tracks.")
          : (
            <div className="space-y-4">
              <p className="text-pretty text-sm text-muted-foreground">{cameras ? "Everyone's sound and camera are files of their own" : "Everyone's sound is a file of its own"}, each as long as the whole recording, so they line up in your editor.</p>
              <ul className="divide-y divide-border rounded-xl border border-border" data-testid="tracks-people">
                {people.map((p) => (
                  <li key={p.person} className="flex flex-wrap items-center gap-x-3 gap-y-2.5 px-4 py-3">
                    <div className={`min-w-0 ${p.audioUrl && p.videoUrl ? "basis-full sm:flex-1 sm:basis-0" : "flex-1"}`}>
                      <p className="truncate font-semibold">{p.name}</p>
                      <p className="text-xs tabular-nums text-muted-foreground">{clock(p.durationSec)}{!p.audioUrl && p.videoUrl ? " · camera only" : ""}</p>
                    </div>
                    {p.audioUrl && <a href={p.audioUrl} className={`${file} ${p.audioUrl && p.videoUrl ? "flex-1 sm:flex-none" : ""}`} aria-label={`Download ${p.name}'s sound`}><Download className="h-4 w-4" />Sound</a>}
                    {p.videoUrl && <a href={p.videoUrl} className={`${file} ${p.audioUrl && p.videoUrl ? "flex-1 sm:flex-none" : ""}`} aria-label={`Download ${p.name}'s camera`}><Download className="h-4 w-4" />Camera</a>}
                  </li>
                ))}
              </ul>
              {t.zipUrl && people.filter((p) => p.audioUrl).length > 1 && (
                <a href={t.zipUrl} className="flex h-11 w-full items-center justify-center gap-2 rounded-sm bg-[#053877] px-5 text-sm font-semibold text-white hover:bg-[#0a4a99] sm:ml-auto sm:w-fit" data-testid="tracks-zip"><Download className="h-4 w-4" />Download everyone's sound</a>
              )}
            </div>
          )}
      </DialogContent>
    </Dialog>
  );
}
