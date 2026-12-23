import { useState } from "react";
import { Clapperboard } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ClipCard, ClipPreview } from "@/components/PostStudio";
import { FolderGrip, MoveToFolder, dragToFolder, useLibraryFolders } from "@/components/LibraryFolders";
import type { ClipRow, HostPostRow, RecordingRow } from "@shared/schema";

/**
 * Library > Clips: every clip, newest first, with where each one stands
 * (ready, scheduled, posted). The same card as Pōstify's, so Post, Trim and
 * Edit the title work here too; one episode's clips with the filter.
 */
export function ClipsLibrary({ clips, posts, recordings, episode, onEpisode, bare = false }: {
  clips: ClipRow[];
  posts: HostPostRow[];
  recordings: RecordingRow[];
  episode: number | null;
  onEpisode: (id: number | null) => void;
  /** Inside an open folder: just the cards, no episode filter or empty note. */
  bare?: boolean;
}) {
  const [playing, setPlaying] = useState<ClipRow | null>(null);
  const lib = useLibraryFolders();
  // Each clip's standing, from its posts: out, or waiting in the queue.
  const standing = new Map<number, "Scheduled" | "Posted">();
  for (const p of posts) {
    if (p.kind !== "clip" || p.status === "failed") continue;
    const waiting = p.status === "scheduled" && Date.parse(p.scheduledAt) > Date.now();
    standing.set(p.refId, standing.get(p.refId) === "Posted" || !waiting ? "Posted" : "Scheduled");
  }
  const titleOf = new Map(recordings.map((r) => [r.id, r.title.replace(/ \((clean|edited)\)$/i, "") || "Recording"]));
  const withClips = Array.from(new Set(clips.map((c) => c.recordingId))).filter((id) => titleOf.has(id));
  const shown = clips.filter((c) => episode == null || c.recordingId === episode).sort((a, b) => b.id - a.id);

  return (
    <div data-testid="clips-library">
      {!bare && <div className="mb-4 flex flex-wrap items-center gap-3">
        <Select value={episode == null ? "all" : String(episode)} onValueChange={(v) => onEpisode(v === "all" ? null : Number(v))}>
          <SelectTrigger className="h-9 w-72 max-w-full" data-testid="clips-filter"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All recordings ({clips.length})</SelectItem>
            {withClips.map((id) => <SelectItem key={id} value={String(id)}>{titleOf.get(id)} ({clips.filter((c) => c.recordingId === id).length})</SelectItem>)}
          </SelectContent>
        </Select>
        <span className="text-sm text-muted-foreground">{shown.length} clip{shown.length === 1 ? "" : "s"}</span>
      </div>}
      {shown.length === 0 ? (bare ? null :
        <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-border p-12 text-center text-sm text-muted-foreground">
          <Clapperboard className="h-6 w-6" />
          No clips yet. Open a recording in <a href="/host/dashboard/postify" className="font-semibold text-[#053877] hover:underline dark:text-white">Pōstify</a> and it makes them for you.
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
          {shown.map((c) => {
            const st = standing.get(c.id);
            return (
              <div key={c.id} {...dragToFolder(lib, { kind: "clip", id: c.id })} className="relative flex min-w-0 flex-col">
                <FolderGrip lib={lib} className="absolute left-1.5 top-1.5 z-10" />
                <ClipCard c={c} onPreview={() => setPlaying(c)} status={st} menuExtra={lib && <MoveToFolder item={{ kind: "clip", id: c.id }} current={c.folderId ?? 0} />} />
                <p className="mt-1 truncate px-1 text-[11px] text-muted-foreground">{titleOf.get(c.recordingId) ?? ""}</p>
              </div>
            );
          })}
        </div>
      )}
      <ClipPreview c={playing && (clips.find((c) => c.id === playing.id) ?? playing)} onClose={() => setPlaying(null)} />
    </div>
  );
}
