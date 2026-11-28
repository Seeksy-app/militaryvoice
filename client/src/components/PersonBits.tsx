import { PlatformIcon, platformLabel, formatFollowers } from "@/components/SocialIcons";
import { resolveUploadUrl } from "@/lib/queryClient";
import type { SocialPlatform } from "@shared/schema";

/**
 * The bits a row about a person shares across admin tables (Directories and People, 28 Nov 2026):
 * their face (photo, else initials) and their platforms with follower counts.
 */

const PLATFORMS = ["instagram", "tiktok", "youtube", "x", "linkedin", "facebook", "threads"];
export const asPlatform = (p: string): SocialPlatform | null => {
  const k = p === "twitter" ? "x" : p;
  return PLATFORMS.includes(k) ? (k as SocialPlatform) : null;
};

export function initialsOf(name: string, email = ""): string {
  const words = (name || email.split("@")[0] || "").replace(/[^A-Za-z0-9\u00C0-\u024F ]/g, " ").trim().split(/\s+/).filter(Boolean);
  if (!words.length) return "?";
  return (words.length === 1 ? words[0].slice(0, 2) : words[0][0] + words[words.length - 1][0]).toUpperCase();
}

/** A round face: the photo when there is one, else their initials on navy. */
export function Face({ url, name = "", email = "", size = 34 }: { url: string; name?: string; email?: string; size?: number }) {
  if (url) return <img src={resolveUploadUrl(url)} alt="" className="shrink-0 rounded-full object-cover ring-2 ring-card" style={{ width: size, height: size }} />;
  // No photo and nobody named (a directory's stacked faces before anyone joins): a plain grey disc.
  if (!name && !email) return <span aria-hidden className="shrink-0 rounded-full bg-gradient-to-br from-slate-200 to-slate-400 ring-2 ring-card dark:from-slate-600 dark:to-slate-800" style={{ width: size, height: size }} />;
  return (
    <span aria-hidden className="flex shrink-0 select-none items-center justify-center rounded-full bg-[#053877] font-semibold text-white ring-2 ring-card dark:bg-[#1d4e8f]" style={{ width: size, height: size, fontSize: Math.round(size * 0.36) }}>
      {initialsOf(name, email)}
    </span>
  );
}

/** Each platform's icon with its follower count; a dash when we know of none. */
export function PlatformList({ platforms, className = "" }: { platforms: { platform: string; followers: number | null }[]; className?: string }) {
  const known = platforms.map((p) => ({ k: asPlatform(p.platform), n: p.followers })).filter((p): p is { k: SocialPlatform; n: number | null } => !!p.k);
  if (!known.length) return <span className={`text-xs text-muted-foreground ${className}`}>—</span>;
  return (
    <span className={`flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-muted-foreground ${className}`}>
      {known.map((p) => (
        <span key={p.k} className="inline-flex items-center gap-1 whitespace-nowrap" title={platformLabel(p.k)}>
          <PlatformIcon platform={p.k} className="h-3.5 w-3.5" />{formatFollowers(p.n ?? undefined) ?? ""}
        </span>
      ))}
    </span>
  );
}

/** Engagement as a percent: two places under 1%, one above (0.36%, 4.3%). */
export const formatEngagement = (n: number | null | undefined): string | null =>
  n == null || !Number.isFinite(n) ? null : `${n.toFixed(n < 1 ? 2 : 1)}%`;
