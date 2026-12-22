// Who may put a line on the "captions" topic (UI/UX, 22 Dec: any guest in a studio could post a caption line, since
// the pages showed every message on the topic). LiveKit can't limit a topic to one sender, so every page that shows
// captions checks the sender with this. It can trust the identity: the server names every seat (guest-<random>,
// owner-<id>-<random>, viewer-<random>, …) and no browser can choose its own.
//
// The senders: My Studio's captioner (captions-<studioId>, only in that studio's room my-<studioId>), the booth's
// (booth-captions), and a LiveKit agent (an agent's kind is set by LiveKit itself, never by a token we hand out).

export function isCaptionSender(sender: { identity?: string; isAgent?: boolean } | null | undefined, room: string): boolean {
  if (!sender?.identity) return false;
  if (sender.isAgent === true) return true;
  if (sender.identity === "booth-captions") return true;
  const m = /^captions-(\d+)$/.exec(sender.identity);
  return !!m && room === `my-${m[1]}`;
}
