import { useQuery } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import type { SavedPost } from "@shared/savedPost";

export const SAVED_POSTS = "/api/host/saved-posts";

/** Posts kept for later with Save in the post window. Asked for again each time a screen opens: they may have saved one on another device. */
export function useSavedPosts(enabled = true) {
  return useQuery<SavedPost[]>({
    queryKey: [SAVED_POSTS],
    queryFn: async () => (await apiRequest("GET", SAVED_POSTS)).json(),
    enabled,
    staleTime: 0,
  });
}

/** A stored picture's lasting link (server/postCovers.ts), so a saved post's picture never runs out. */
export const coverLink = (key: string) => (key.startsWith("show-assets/") ? `/og/cover/${encodeURIComponent(key.slice("show-assets/".length))}` : "");
