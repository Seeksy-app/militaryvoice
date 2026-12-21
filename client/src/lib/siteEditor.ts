// The website editor's state (shared/siteConfig.ts): one query for the nav entry, the dashboard card and the editor.
// GET /api/host/site/editor answers 404 while the editor isn't open to an account (site-editor:mode): then it's an error,
// data stays undefined, and nothing about the editor shows.
import { useQuery } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import type { SiteEditorState } from "@shared/siteConfig";

export const SITE_EDITOR_KEY = ["/api/host/site/editor"];
export const fetchSiteEditor = async (): Promise<SiteEditorState> => (await apiRequest("GET", "/api/host/site/editor")).json();

export function useSiteEditor(enabled = true) {
  return useQuery<SiteEditorState>({ queryKey: SITE_EDITOR_KEY, queryFn: fetchSiteEditor, enabled, retry: false, staleTime: 60_000 });
}
