import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { BrandMark } from "@/components/BrandMark";

// Spotify's own player for the show (Andrew, 10 Dec: "Yes, ship it"). It plays the show and carries Spotify's
// save/follow button inside, with no sign-in of ours and nothing stored. Spotify's player is shown as it is:
// we never restyle, crop or cover it, only give it room. No Spotify show page, no frame.
//
// One tap (PM, 10 Dec): when the server says one-tap is on (GET /api/spotify/follow/status → { oneTap }), a
// "Save on Spotify" button under the player sends them through Spotify's sign-in and back here with
// ?spotify=followed|cancelled|failed. "Save", not "Follow": Spotify's own wording. Off, nothing changes.

/** The show id from an open.spotify.com/show/<id> link ("" for an episode, a profile or anything else). */
export function spotifyShowId(url: string | null | undefined): string {
  const m = String(url ?? "").trim().match(/^https:\/\/open\.spotify\.com\/(?:intl-[a-z]{2}(?:-[a-z]{2})?\/)?show\/([A-Za-z0-9]{10,40})(?![A-Za-z0-9])/i);
  return m ? m[1] : "";
}

const RETURNS: Record<string, string> = {
  followed: "Saved. The show is in your Spotify library now.",
  cancelled: "Not saved. You can try again any time.",
  failed: "Spotify couldn't save it just now. Please try again.",
};

export function SpotifyFollow({ url, title, className = "", preview = false, onTap }: { url: string | null | undefined; title: string; className?: string; preview?: boolean; onTap?: () => void }) {
  const id = spotifyShowId(url);
  const status = useQuery<{ oneTap?: boolean }>({
    queryKey: ["/api/spotify/follow/status"],
    queryFn: async () => { const r = await fetch("/api/spotify/follow/status"); return r.ok ? r.json() : { oneTap: false }; },
    enabled: !!id && !preview,
    retry: false,
    staleTime: 10 * 60_000,
  });
  // Back from Spotify: one line saying how it went, and the address cleaned so a reload doesn't say it again.
  const [back, setBack] = useState("");
  useEffect(() => {
    if (preview) return;
    const u = new URL(window.location.href);
    const v = u.searchParams.get("spotify");
    if (v === null) return;
    if (RETURNS[v]) setBack(RETURNS[v]);
    u.searchParams.delete("spotify");
    window.history.replaceState(window.history.state, "", u.pathname + u.search + u.hash);
  }, [preview]);
  if (!id) return null;
  // Just saved: the line says so, and the button doesn't ask again.
  const oneTap = !preview && status.data?.oneTap === true && back !== RETURNS.followed;
  const href = `/api/spotify/follow?show=${encodeURIComponent(id)}&back=${encodeURIComponent(window.location.pathname)}`;
  return (
    <div className={className} data-testid="spotify-follow">
      <iframe
        src={`https://open.spotify.com/embed/show/${id}`}
        title={`${title || "This show"} on Spotify`}
        width="100%"
        height="152"
        loading="lazy"
        allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
        className="block w-full"
        style={{ border: 0, borderRadius: 12, height: 152 }}
      />
      {oneTap && (
        <a href={href} onClick={onTap} className="mt-2 flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-black text-sm font-bold text-white ring-1 ring-white/15 hover:bg-[#1a1a1a]" data-testid="spotify-save">
          <BrandMark brand="spotify" className="h-5 w-5" /> Save on Spotify
        </a>
      )}
      {back && <p role="status" className="mt-2 text-pretty text-sm font-medium opacity-80" data-testid="spotify-back">{back}</p>}
    </div>
  );
}
