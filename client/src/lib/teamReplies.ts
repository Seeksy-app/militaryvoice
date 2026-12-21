// The team's emailed answer to a question asked in Ask Alex (or the account's AI guide) comes into the chat too, and the
// chat pops open with it, once: closing the chat counts as seen (Andrew, 21 Dec 2026: "we send an email, and follow up
// with the answer in the chat. And pop-up the chat."). Only the person signed in gets theirs (server/helpReplies.ts).
// Never on a live surface (a studio room, a booth, Radio, LIVE), where it would cover the show: it waits for the next
// ordinary page.
import { useEffect, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";

export type TeamReply = { id: number; question: string; text: string };

/** The words the chat shows: which question, that it went by email too, then the answer as sent. */
export const teamReplyText = (r: TeamReply) => {
  const q = r.question.trim();
  // "…saved?" ends the sentence itself; anything else gets a full stop.
  const asked = q ? ` “${q}”${/[?!.]$/.test(q) ? "" : "."}` : ".";
  return `Here's the team's answer to your question${asked} We emailed it to you too.\n\n${r.text}`;
};

/** Calls show(replies) once for each new answer (open the chat and add them); seen() when the chat closes. */
export function useTeamReplies(onAir: boolean, show: (replies: TeamReply[]) => void): { seen: () => void } {
  const { data } = useQuery<{ signedIn: boolean; replies: TeamReply[] }>({
    queryKey: ["/api/help/replies"],
    // Signed out: nothing to ask for until they sign in (the query runs again on the next page load).
    refetchInterval: (q) => (q.state.data?.signedIn === false ? false : 60_000),
    refetchOnWindowFocus: true,
    retry: false,
  });
  const shown = useRef(new Set<number>());
  const unseen = useRef<number[]>([]);
  const showRef = useRef(show);
  showRef.current = show;
  useEffect(() => {
    const fresh = (data?.replies ?? []).filter((r) => !shown.current.has(r.id));
    if (!fresh.length || onAir) return;
    for (const r of fresh) { shown.current.add(r.id); unseen.current.push(r.id); }
    showRef.current(fresh);
  }, [data, onAir]);
  return {
    seen: () => {
      if (!unseen.current.length) return;
      const ids = unseen.current;
      unseen.current = [];
      void apiRequest("POST", "/api/help/replies/seen", { ids }).catch(() => {});
    },
  };
}

/** A studio room, a booth, Radio or LIVE: hold the pop-up for the next ordinary page. */
export const onAirPath = (path: string) => /^\/(studio|booth|live|radio)(\/|$)/.test(path);
