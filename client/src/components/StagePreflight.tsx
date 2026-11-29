// Pre-flight for a LIVE stage studio (run of show v2, Packet B2, L8): before the show, the console plays each
// transition and break video once, start to end, and names any that won't play. Muted and fast (16×), one at a
// time, in this browser, so a file that's gone, expired or won't decode is found before it's needed on air.
// Studios with no stage (Radio, the Marathon) get nothing.
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { CheckCircle2, Loader2, PlayCircle, XCircle } from "lucide-react";
import { adminGet } from "@/lib/adminApi";

type Item = { sceneId: number; name: string; part: string; url: string };
type Result = { sceneId: number; name: string; ok: boolean; why: string };

/** Plays one video to its end, muted at 16×. Resolves with why it failed, or "" when it played. */
function playOnce(url: string): Promise<string> {
  return new Promise((resolve) => {
    const v = document.createElement("video");
    v.muted = true;
    v.playsInline = true;
    v.preload = "auto";
    let done = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const finish = (why: string) => {
      if (done) return;
      done = true;
      if (timer) clearTimeout(timer);
      v.removeAttribute("src");
      v.load();
      resolve(why);
    };
    // Generous: a slow link still gets through; a stall doesn't hold the check for ever.
    const arm = (ms: number) => { if (timer) clearTimeout(timer); timer = setTimeout(() => finish("It stopped partway and didn't finish."), ms); };
    arm(30_000);
    v.addEventListener("loadedmetadata", () => {
      if (Number.isFinite(v.duration) && v.duration > 0) arm(Math.max(30_000, (v.duration / 16) * 1000 + 30_000));
      v.playbackRate = 16;
    });
    v.addEventListener("ended", () => finish(""));
    v.addEventListener("error", () => {
      const code = v.error?.code;
      finish(code === 4 ? "This browser can't play the file, or it's gone." : code === 2 ? "The file didn't download." : code === 3 ? "The file is damaged." : "It wouldn't play.");
    });
    v.src = url;
    v.play().catch(() => { /* the error event says why */ });
  });
}

export function StagePreflight({ studioId }: { studioId: number }) {
  const { data } = useQuery<{ stage: boolean; items: Item[] }>({
    queryKey: ["/api/admin/studio/preflight", studioId],
    queryFn: () => adminGet(`/api/admin/studio/preflight?studioId=${studioId}`),
    refetchInterval: 60_000,
  });
  const [running, setRunning] = useState<number | null>(null);
  const [results, setResults] = useState<Result[] | null>(null);
  const items = data?.items ?? [];
  if (!data?.stage || !items.length) return null;

  const run = async () => {
    setResults(null);
    const out: Result[] = [];
    for (let i = 0; i < items.length; i++) {
      setRunning(i);
      const why = await playOnce(items[i].url);
      out.push({ sceneId: items[i].sceneId, name: items[i].name, ok: !why, why });
    }
    setRunning(null);
    setResults(out);
  };
  const failed = results?.filter((r) => !r.ok) ?? [];
  const n = items.length;

  return (
    <div className="shrink-0 border-b border-white/10 px-3 py-2 text-[12px]" data-testid="stage-preflight">
      <div className="flex items-center gap-2">
        {running !== null ? (
          <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-white/60" />
        ) : results && !failed.length ? (
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#22C55E]" />
        ) : failed.length ? (
          <XCircle className="h-3.5 w-3.5 shrink-0 text-[#ED1C24]" />
        ) : (
          <PlayCircle className="h-3.5 w-3.5 shrink-0 text-white/60" />
        )}
        <span className="min-w-0 flex-1 truncate font-semibold text-white/80">
          {running !== null
            ? `Playing ${running + 1} of ${n}…`
            : results
              ? failed.length
                ? `${failed.length} of ${n} won't play`
                : `All ${n} transition and break videos play`
              : `Pre-flight: ${n} transition and break video${n === 1 ? "" : "s"}`}
        </span>
        {running === null && (
          <button
            type="button"
            onClick={() => void run()}
            className="shrink-0 rounded-md px-2 py-1 font-semibold text-[#F0A71F] hover:bg-white/10"
            data-testid="button-preflight"
          >
            {results ? "Play again" : "Play them"}
          </button>
        )}
      </div>
      {failed.length > 0 && (
        <ul className="mt-1.5 space-y-1">
          {failed.map((r) => (
            <li key={r.sceneId} className="text-white/70">
              <span className="font-semibold text-white">{r.name}</span> · {r.why}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
