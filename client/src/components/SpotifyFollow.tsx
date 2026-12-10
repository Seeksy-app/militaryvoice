// Spotify's own player for the show (Andrew, 10 Dec: "Yes, ship it"). It plays the show and carries Spotify's
// save/follow button inside, with no sign-in of ours and nothing stored. Spotify's player is shown as it is:
// we never restyle, crop or cover it, only give it room. No Spotify show page, no frame.

/** The show id from an open.spotify.com/show/<id> link ("" for an episode, a profile or anything else). */
export function spotifyShowId(url: string | null | undefined): string {
  const m = String(url ?? "").trim().match(/^https:\/\/open\.spotify\.com\/(?:intl-[a-z]{2}(?:-[a-z]{2})?\/)?show\/([A-Za-z0-9]{10,40})(?![A-Za-z0-9])/i);
  return m ? m[1] : "";
}

export function SpotifyFollow({ url, title, className = "" }: { url: string | null | undefined; title: string; className?: string }) {
  const id = spotifyShowId(url);
  if (!id) return null;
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
    </div>
  );
}
