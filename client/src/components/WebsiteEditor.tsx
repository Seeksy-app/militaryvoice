// Website: the podcast website editor (21 Dec 2026, Andrew via PM: "Podcast Website, a free site for every MV podcaster";
// his The Next Watch editor is the target, PodcastAI's Website screen the flow: pick a template, preview it on the real site,
// Apply, then Publish). Podcasting owns the server and the public site (shared/siteConfig.ts is the contract); this is the
// editor screen, its nav entry and the dashboard card.
//
// The draft saves as they type (no Save button). Visitors see only what was published: nothing changes for them until
// Publish site. The preview is the real site drawing the draft, private to them. GET /api/host/site/editor answers 404
// while the editor isn't open to an account (site-editor:mode): then there is no nav entry, no card and no screen.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { IconType } from "react-icons";
import { SiApplepodcasts, SiAudible, SiCastbox, SiDeezer, SiIheartradio, SiOvercast, SiPatreon, SiPocketcasts, SiPodcastaddict, SiRss, SiSpotify, SiSubstack, SiYoutube, SiYoutubemusic } from "react-icons/si";
import { ArrowLeft, Check, Copy, Eye, ExternalLink, Globe, ImageUp, Loader2, Lock, Monitor, Move, Plus, RotateCcw, Smartphone, Trash2, Wand2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, apiUpload } from "@/lib/queryClient";
import { SITE_EDITOR_KEY, fetchSiteEditor, useSiteEditor } from "@/lib/siteEditor";
import { SITE_PALETTES, colorWarnings, normalizeHex, sameColors } from "@/lib/sitePalettes";
import { HeroPlacer } from "@/components/HeroPlacer";
import { heroBox, heroPlace } from "@shared/pictureFit";
import { SITE_LIMITS, type ListenLink, type SiteConfig, type SiteEditorState, type SiteSections, type SiteTemplate } from "@shared/siteConfig";
import type { SiteVersionItem, SiteVersionsList, VersionBy } from "@shared/siteVersions";

type Err = Error & { status?: number; body?: { message?: string; upgrade?: boolean } };
const said = (e: unknown, fallback: string) => {
  const b = (e as Err)?.body;
  return (b && typeof b === "object" && b.message) || fallback;
};

// ── Listen links: the brand's own mark from Simple Icons, picked from the address. No mark for one we don't know. ──
const MARKS: { test: RegExp; icon: IconType; color: string; name: string }[] = [
  { test: /podcasts\.apple\.com|itunes\.apple\.com/i, icon: SiApplepodcasts, color: "#9933CC", name: "Apple Podcasts" },
  { test: /open\.spotify\.com|spotify\.link/i, icon: SiSpotify, color: "#1ED760", name: "Spotify" },
  { test: /music\.youtube\.com/i, icon: SiYoutubemusic, color: "#FF0000", name: "YouTube Music" },
  { test: /youtube\.com|youtu\.be/i, icon: SiYoutube, color: "#FF0000", name: "YouTube" },
  { test: /iheart\.com/i, icon: SiIheartradio, color: "#C6002B", name: "iHeartRadio" },
  { test: /pocketcasts\.com|pca\.st/i, icon: SiPocketcasts, color: "#F43E37", name: "Pocket Casts" },
  { test: /overcast\.fm/i, icon: SiOvercast, color: "#FC7E0F", name: "Overcast" },
  { test: /castbox\.fm/i, icon: SiCastbox, color: "#F55B23", name: "Castbox" },
  { test: /podcastaddict\.com/i, icon: SiPodcastaddict, color: "#F4842D", name: "Podcast Addict" },
  { test: /deezer\.com/i, icon: SiDeezer, color: "#A238FF", name: "Deezer" },
  { test: /audible\./i, icon: SiAudible, color: "#F8991C", name: "Audible" },
  { test: /patreon\.com/i, icon: SiPatreon, color: "#000000", name: "Patreon" },
  { test: /substack\.com/i, icon: SiSubstack, color: "#FF6719", name: "Substack" },
  { test: /\/(feed|rss)(\/|\.xml|$)|\.rss$|feeds\./i, icon: SiRss, color: "#FFA500", name: "RSS feed" },
];
const markFor = (url: string) => MARKS.find((m) => m.test.test(url));
function ListenMark({ url }: { url: string }) {
  const m = markFor(url);
  if (!m) return <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[6px] border border-border bg-background"><Globe className="h-4 w-4 text-muted-foreground" aria-hidden /></span>;
  const I = m.icon;
  return <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[6px] border border-black/10 bg-white" title={m.name}><I className="h-[18px] w-[18px]" style={{ color: m.color }} aria-hidden /></span>;
}
const httpsOk = (u: string) => /^https:\/\/[^\s/]+\.[^\s/]+/i.test(u.trim());
const newId = () => `l${Date.now().toString(36).slice(-5)}${Math.random().toString(36).slice(2, 5)}`;

// ── Template thumbnails: each look drawn small, so the strip loads at once (the full look is the preview). ──
// Demo colours only (the real looks take the host's palette): cream, near-black, orange accent, ink.
const T_CREAM = "bg-[#faf7f2]", T_INK = "bg-[#1c2430]", T_ORANGE = "bg-[#c4501a]";
function Thumb({ id }: { id: SiteTemplate }) {
  const n: number = id;
  if (n === 4) return ( // Plain: one narrow column, big headline, a button, three ruled rows.
    <span className={`flex h-full w-full justify-center ${T_CREAM} p-1.5`}>
      <span className="flex w-[66%] flex-col gap-[2px]">
        <span className={`h-[3px] w-5 rounded-[1px] ${T_INK}`} />
        <span className={`mt-[2px] h-[5px] w-full rounded-[1px] ${T_INK}`} />
        <span className={`h-[5px] w-2/3 rounded-[1px] ${T_INK}`} />
        <span className={`h-1 w-5 rounded-[1px] ${T_ORANGE}`} />
        <span className="mt-auto flex flex-col">
          {[0, 1, 2].map((i) => <span key={i} className="flex items-center gap-1 border-t border-[#1c2430]/20 py-[1px]"><span className="h-[2px] w-2 bg-[#1c2430]/40" /><span className="h-[3px] flex-1 bg-[#1c2430]/70" /></span>)}
        </span>
      </span>
    </span>
  );
  if (n === 5) return ( // Night: a lighter left rail with name, button and links; headline, a framed card and rows on the right.
    <span className="flex h-full w-full bg-[#12151b]">
      <span className="flex w-1/3 flex-col gap-[3px] bg-white/[0.07] p-1">
        <span className="h-[3px] w-full rounded-[1px] bg-white/80" />
        <span className={`h-1 w-3/4 rounded-[1px] ${T_ORANGE}`} />
        <span className="mt-1 h-[2px] w-2/3 bg-white/35" />
        <span className="h-[2px] w-1/2 bg-white/35" />
        <span className="h-[2px] w-2/3 bg-white/35" />
      </span>
      <span className="flex flex-1 flex-col gap-[3px] p-1.5">
        <span className="h-[5px] w-full rounded-[1px] bg-white" />
        <span className="flex h-3.5 items-end rounded-[2px] border border-white/30 p-[2px]"><span className="h-[3px] w-2/3 bg-white/60" /></span>
        <span className="mt-auto border-t border-white/15 pt-[2px]"><span className="block h-[3px] w-3/4 bg-white/45" /></span>
        <span className="border-t border-white/15 pt-[2px]"><span className="block h-[3px] w-1/2 bg-white/45" /></span>
      </span>
    </span>
  );
  if (n === 6) return ( // Magazine: name between a double rule, square art with a headline, three small cards.
    <span className={`flex h-full w-full flex-col gap-[3px] ${T_CREAM} p-1.5`}>
      <span className="flex justify-center border-y-[3px] border-double border-[#1c2430] py-[2px]"><span className={`h-[3px] w-8 rounded-[1px] ${T_INK}`} /></span>
      <span className="flex gap-1">
        <span className="h-4 w-4 shrink-0 rounded-[1px] bg-[#d9c3a3]" />
        <span className="flex flex-1 flex-col gap-[2px]"><span className={`h-1 w-full rounded-[1px] ${T_INK}`} /><span className={`h-1 w-full rounded-[1px] ${T_INK}`} /><span className={`h-1 w-2/3 rounded-[1px] ${T_INK}`} /></span>
      </span>
      <span className="mt-auto flex gap-1">{[0, 1, 2].map((i) => <span key={i} className="h-2 flex-1 rounded-[1px] border border-[#1c2430]/15 bg-[#e8dcc4]" />)}</span>
    </span>
  );
  if (n === 7) return ( // Screen: a big video with a play dot, three small videos beside it, a grid below.
    <span className="flex h-full w-full flex-col gap-[3px] bg-[#e9ebee] p-1.5">
      <span className="flex gap-1">
        <span className="flex h-[30px] flex-1 items-center justify-center rounded-[2px] bg-[#12151b]"><span className={`h-2 w-2 rounded-full ${T_ORANGE}`} /></span>
        <span className="flex w-[17px] flex-col gap-[1px]">{[0, 1, 2].map((i) => <span key={i} className="h-[9.33px] rounded-[1px] bg-[#1c2430]/70" />)}</span>
      </span>
      <span className="grid flex-1 grid-cols-5 gap-[2px]">{[0, 1, 2, 3, 4].map((i) => <span key={i} className="rounded-[1px] bg-[#1c2430]/25" />)}</span>
    </span>
  );
  if (n === 8) return ( // Spotlight: a big dark picture with the headline and button on it, three episode rows below.
    <span className={`flex h-full w-full flex-col ${T_CREAM}`}>
      <span className="relative h-[60%] bg-gradient-to-b from-[#4a5363] to-[#12151b]">
        <span className="absolute bottom-1 left-1.5 flex flex-col gap-[2px]"><span className="h-1 w-10 rounded-[1px] bg-white" /><span className="h-1 w-7 rounded-[1px] bg-white" /><span className={`mt-[1px] h-1 w-5 rounded-[1px] ${T_ORANGE}`} /></span>
      </span>
      <span className="flex flex-1 flex-col justify-around px-1.5 py-[1px]">{[0, 1, 2].map((i) => <span key={i} className="flex items-center gap-1 border-b border-[#1c2430]/15 pb-[1px] last:border-0"><span className="h-[3px] w-[3px] rounded-full bg-[#c4501a]" /><span className="h-[3px] flex-1 bg-[#1c2430]/60" /></span>)}</span>
    </span>
  );
  if (n === 2) return (
    <span className="flex h-full w-full flex-col gap-1 bg-[#faf7f2] p-1.5">
      <span className="h-1 w-8 rounded-[1px] bg-[#1c2430]" />
      <span className="mt-0.5 flex gap-1"><span className="flex flex-1 flex-col gap-[3px]"><span className="h-1.5 w-full rounded-[1px] bg-[#1c2430]" /><span className="h-1.5 w-3/4 rounded-[1px] bg-[#1c2430]" /><span className="mt-0.5 h-1.5 w-6 rounded-[1px] bg-[#c4501a]" /></span><span className="h-8 w-8 rounded-[2px] bg-[#d9c3a3]" /></span>
      <span className="mt-auto h-1 w-full rounded-[1px] bg-[#e8dcc4]" />
    </span>
  );
  if (n === 3) return (
    <span className="flex h-full w-full flex-col gap-1 bg-[#0d0d0f] p-1.5">
      <span className="h-1 w-6 rounded-[1px] bg-white/80" />
      <span className="mt-0.5 h-2.5 w-full rounded-[1px] bg-white" />
      <span className="h-2.5 w-2/3 rounded-[1px] bg-white" />
      <span className="mt-auto flex gap-1"><span className="h-3 flex-1 rounded-[1px] bg-[#e11d48]" /><span className="h-3 flex-1 rounded-[1px] bg-white/25" /></span>
    </span>
  );
  return (
    <span className="flex h-full w-full flex-col gap-1 bg-[#0b1a33] p-1.5">
      <span className="flex items-center gap-1"><span className="h-3 w-3 rounded-full bg-white/70" /><span className="h-1 w-8 rounded-[1px] bg-white/70" /></span>
      <span className="mt-0.5 h-5 w-full rounded-[2px] bg-[#053877]" />
      <span className="flex gap-1"><span className="h-2 flex-1 rounded-[1px] bg-white/25" /><span className="h-2 flex-1 rounded-[1px] bg-white/25" /></span>
    </span>
  );
}

// ── The preview: the real site in a frame, drawn at a desktop width and scaled to fit, or at phone width. ──
const DESKTOP_W = 1280;
const PHONE_W = 390;
function PreviewFrame({ src, device, testid }: { src: string; device: "desktop" | "mobile"; testid: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    setSize({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, []);
  // Two frames: the new one loads hidden and takes over once drawn, so a save never flashes the preview white.
  const [shown, setShown] = useState(src);
  const [next, setNext] = useState<string | null>(null);
  useEffect(() => { if (src !== shown) setNext(src); }, [src, shown]);
  const frameW = device === "desktop" ? DESKTOP_W : PHONE_W;
  const scale = size.w ? Math.min(1, (size.w - (device === "mobile" ? 32 : 0)) / frameW) : 0;
  const frameH = size.h && scale ? (size.h - (device === "mobile" ? 32 : 0)) / scale : 0;
  const frame = (url: string, hidden: boolean, onLoad?: () => void) => (
    <iframe
      key={url}
      src={url}
      title="Your website preview"
      onLoad={onLoad}
      className={`absolute left-0 top-0 origin-top-left border-0 bg-white ${hidden ? "pointer-events-none opacity-0" : ""}`}
      style={{ width: frameW, height: frameH, transform: `scale(${scale})` }}
      data-testid={hidden ? `${testid}-next` : testid}
    />
  );
  return (
    <div ref={box} className={`relative h-full w-full overflow-hidden ${device === "mobile" ? "bg-muted/40" : ""}`}>
      {scale > 0 && (
        <div className={`absolute ${device === "mobile" ? "top-4 overflow-hidden rounded-[18px] border border-border shadow-sm" : "left-0 top-0"}`} style={device === "mobile" ? { left: (size.w - frameW * scale) / 2, width: frameW * scale, height: frameH * scale } : { width: size.w, height: size.h }}>
          {frame(shown, false)}
          {next && frame(next, true, () => { setShown(next); setNext(null); })}
        </div>
      )}
    </div>
  );
}

function Seg<T extends string>({ value, options, onChange, label }: { value: T; options: { v: T; label: string; icon?: ReactNode; disabled?: boolean; title?: string; testid: string }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="inline-flex overflow-hidden rounded-[6px] border border-input" role="tablist" aria-label={label}>
      {options.map((o) => (
        <button key={o.v} type="button" role="tab" aria-selected={value === o.v} disabled={o.disabled} title={o.title} onClick={() => onChange(o.v)}
          className={`flex items-center gap-1.5 px-3 py-1.5 text-sm disabled:cursor-not-allowed disabled:opacity-40 ${value === o.v ? "bg-[#053877] font-semibold text-white" : "text-foreground hover:bg-muted"}`}
          data-testid={o.testid}>{o.icon}{o.label}</button>
      ))}
    </div>
  );
}

function Field({ label, hint, children, htmlFor }: { label: string; hint?: ReactNode; children: ReactNode; htmlFor?: string }) {
  return (
    <div className="border-b border-border py-4">
      <label htmlFor={htmlFor} className="mb-1.5 block text-sm font-semibold text-foreground">{label}</label>
      {children}
      {hint && <p className="mt-1.5 text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

const COLOR_NAMES: { k: keyof SiteConfig["colors"]; name: string }[] = [
  { k: "accent", name: "Accent" }, { k: "ink", name: "Text" }, { k: "sand", name: "Sand" }, { k: "paper", name: "Paper" },
];
/** A color's hex code, typed. Saves only a whole code; a half-typed one stays on screen, and a wrong one says how to write it. */
function HexBox({ value, name, onColor }: { value: string; name: string; onColor: (hex: string) => void }) {
  const [text, setText] = useState(value);
  const [left, setLeft] = useState(false);
  const box = useRef<HTMLInputElement>(null);
  // The swatch, a set or Undo changed it: show the new code (while they're typing in this box, keep what they typed).
  useEffect(() => { if (document.activeElement !== box.current || normalizeHex(text) !== value) setText(value); setLeft(false); }, [value]); // eslint-disable-line react-hooks/exhaustive-deps
  const ok = normalizeHex(text);
  const wrong = !ok && (left || /[^#0-9a-f\s]/i.test(text) || text.replace(/[#\s]/g, "").length > 6);
  const id = `website-hex-${name.toLowerCase()}`;
  return (
    <span className="flex min-w-0 flex-col">
      <input ref={box} id={id} value={text} spellCheck={false} autoComplete="off" maxLength={9}
        onChange={(e) => { const v = e.target.value; setText(v); setLeft(false); const n = normalizeHex(v); if (n && n !== value) onColor(n); }}
        onBlur={() => { if (ok) setText(ok); else setLeft(true); }}
        aria-label={`${name} color, hex code`} aria-invalid={wrong || undefined} aria-describedby={wrong ? `${id}-err` : undefined}
        className={`h-10 w-full min-w-0 rounded-[6px] border bg-background px-2 font-mono text-sm lowercase text-foreground outline-none focus-visible:ring-2 focus-visible:ring-[#053877]/40 ${wrong ? "border-[#b42318] dark:border-[#f97066]" : "border-border"}`}
        data-testid={`website-hex-${name.toLowerCase()}`} />
      {wrong && <span id={`${id}-err`} className="mt-0.5 text-[11px] text-[#b42318] dark:text-[#f97066]" data-testid={`website-hex-${name.toLowerCase()}-err`}>Use a hex like #053877</span>}
    </span>
  );
}

const SECTIONS: { k: keyof SiteSections; name: string; hint: string }[] = [
  { k: "latest", name: "Latest episodes", hint: "Your newest episodes, with a play button on each." },
  { k: "guests", name: "Be a guest", hint: "A form for people who want on your show. It lands in your Social Bio Link Messages." },
  { k: "newsletter", name: "Newsletter signup", hint: "An email box. Signups join your Audience list." },
  { k: "sponsors", name: "Sponsors and media kit", hint: "A link to your media kit, for brands." },
];

type Patch = Partial<SiteConfig>;

/** The website's own menu (Andrew via PM, 22 Dec: "Website management menu"). Only what works shows; AI Website Assistant,
 *  Custom Domain, SEO & AI Visibility and Analytics join it the day each one works (no dead ends). Phones get the short names
 *  so all four fit on one line. Version History shows only when its routes answer (they follow the editor's own switch). */
type WebTab = "design" | "pages" | "history" | "settings";
const WEB_TABS: { k: WebTab; label: string; short: string }[] = [
  { k: "design", label: "Design & Templates", short: "Design" },
  { k: "pages", label: "Pages & Content", short: "Pages" },
  { k: "history", label: "Version History", short: "History" },
  { k: "settings", label: "Website Settings", short: "Settings" },
];
const tabFromHash = (): WebTab => { const h = typeof window === "undefined" ? "" : window.location.hash.slice(1); return h === "pages" || h === "settings" || h === "history" ? h : "design"; };
/** Who or what made a version, in the history's own words. */
const VERSION_BY: Record<VersionBy, string> = { host: "You", template: "New look", ai: "Write it for me", restore: "Restore", admin: "Our team" };
/** "Today, 3:42 PM", "Yesterday, 9:05 AM", "Dec 19, 3:42 PM" (and the year when it isn't this one), in the host's own time. */
const versionTime = (iso: string) => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const now = new Date();
  const time = d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  const day0 = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((day0(now) - day0(d)) / 864e5);
  if (days === 0) return `Today, ${time}`;
  if (days === 1) return `Yesterday, ${time}`;
  return `${d.toLocaleDateString("en-US", { month: "short", day: "numeric", ...(d.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }) })}, ${time}`;
};
const shortDate = (iso: string) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }); };

export function WebsiteEditor({ onBilling }: { onBilling: () => void }) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const q = useSiteEditor();
  const st = q.data;
  const [draft, setDraft] = useState<SiteConfig | null>(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [rev, setRev] = useState(0);
  const [trying, setTrying] = useState<SiteTemplate | null>(null);
  const [device, setDevice] = useState<"desktop" | "mobile">("desktop");
  const [page, setPage] = useState<"home" | "episode">("home");
  const [phonePreview, setPhonePreview] = useState(false);
  const [busy, setBusy] = useState<"" | "publish" | "revert" | "write" | "logoUrl" | "heroUrl" | "on" | "off" | "restore" | "restore-publish">("");
  const [suggestion, setSuggestion] = useState("");
  /** Main picture: its Move and Zoom are open. */
  const [placing, setPlacing] = useState(false);
  const [copied, setCopied] = useState(false);
  const [tab, setTabState] = useState<WebTab>(tabFromHash);
  /** The episode the preview shows on its Episode page (Pages & Content's Preview); the newest one otherwise. */
  const [epPick, setEpPick] = useState("");
  const [askOff, setAskOff] = useState(false);
  /** Version History: the version in the preview (null = their draft), and the row asking "Restore this version?". */
  const [viewing, setViewing] = useState<{ id: number; createdAt: string; url: string } | null>(null);
  const [opening, setOpening] = useState<number | null>(null);
  const [askRestore, setAskRestore] = useState<number | null>(null);
  const pending = useRef<Patch>({});
  /** The colors when the editor opened, for Undo colors. */
  const openedColors = useRef<SiteConfig["colors"] | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const fileFor = useRef<"logoUrl" | "heroUrl">("logoUrl");
  const fileInput = useRef<HTMLInputElement>(null);

  // The draft is theirs once loaded: a refetch never overwrites what they're typing (only Publish or Discard reload it).
  useEffect(() => {
    if (st && !draft) { setDraft(st.draft); setDirty(st.dirty); openedColors.current ??= st.draft.colors; }
  }, [st, draft]);

  // The newest episode, for the Episode tab.
  const pub = useQuery<{ episodes?: { slug: string; title: string; publishedAt: string }[] }>({
    queryKey: ["/api/public/site", st?.handle ?? ""],
    queryFn: async () => (await apiRequest("GET", `/api/public/site/${encodeURIComponent(st!.handle)}`)).json(),
    enabled: !!st?.handle,
    retry: false,
    staleTime: 5 * 60_000,
  });
  const episodes = pub.data?.episodes ?? [];
  const epSlug = (epPick && episodes.some((e) => e.slug === epPick) ? epPick : episodes[0]?.slug) ?? "";

  // "From your cover art": four colors read from the show's own cover (already made readable). Asked once when the editor
  // opens, never blocking it; hidden when there's no cover, no color in it, or any error.
  const cover = useQuery<{ ok: boolean; colors?: SiteConfig["colors"]; reason?: string }>({
    queryKey: ["/api/host/site/cover-colors"],
    queryFn: async () => (await apiRequest("GET", "/api/host/site/cover-colors")).json(),
    enabled: !!st,
    retry: false,
    staleTime: 6 * 60 * 60_000,
  });
  // Version History: newest first. A 404 means the routes are closed to this account (the editor's switch), so the tab hides.
  const versions = useQuery<SiteVersionsList>({
    queryKey: ["/api/host/site/versions"],
    queryFn: async () => (await apiRequest("GET", "/api/host/site/versions")).json(),
    enabled: !!st,
    retry: false,
  });
  const hasHistory = versions.isSuccess;

  const coverColors = cover.data?.ok && cover.data.colors ? cover.data.colors : null;

  const flush = async () => {
    window.clearTimeout(timer.current);
    const body = pending.current;
    if (!Object.keys(body).length) return true;
    pending.current = {};
    setSaving("saving");
    try {
      const r = await (await apiRequest("PUT", "/api/host/site/draft", body)).json() as { dirty: boolean };
      setDirty(r.dirty);
      setSaving("saved");
      setRev((n) => n + 1);
      return true;
    } catch (e) {
      setSaving("error");
      toast({ title: "Couldn't save that", description: said(e, "Check your connection and try again."), variant: "destructive" });
      return false;
    }
  };
  // Save before they leave the screen.
  useEffect(() => () => { void flush(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const change = (p: Patch, wait = 700) => {
    setDraft((d) => (d ? { ...d, ...p } : d));
    setDirty(true);
    // Listen links go up only when whole (https and a name); a half-typed one stays on screen until it is.
    const send: Patch = { ...p };
    if (p.listen) send.listen = p.listen.filter((l) => l.label.trim() && httpsOk(l.url));
    pending.current = { ...pending.current, ...send };
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => { void flush(); }, wait);
  };

  const reload = async () => {
    const fresh = await qc.fetchQuery<SiteEditorState>({ queryKey: SITE_EDITOR_KEY, queryFn: fetchSiteEditor, staleTime: 0 });
    setDraft(fresh.draft);
    setDirty(fresh.dirty);
    setRev((n) => n + 1);
  };

  const publish = async () => {
    setBusy("publish");
    try {
      if (!(await flush())) return;
      await apiRequest("POST", "/api/host/site/publish");
      await reload();
      void qc.invalidateQueries({ queryKey: ["/api/host/site/versions"] });
      toast({ title: "Your website is live", description: st?.url.replace(/^https?:\/\/(www\.)?/, "") });
    } catch (e) {
      toast({ title: "Couldn't publish", description: said(e, "Try again in a moment."), variant: "destructive" });
    } finally { setBusy(""); }
  };
  const revert = async () => {
    setBusy("revert");
    try {
      window.clearTimeout(timer.current);
      pending.current = {};
      await apiRequest("POST", "/api/host/site/revert");
      setTrying(null);
      await reload();
    } catch (e) {
      toast({ title: "Couldn't discard your changes", description: said(e, "Try again in a moment."), variant: "destructive" });
    } finally { setBusy(""); }
  };
  const turnOn = async () => {
    setBusy("on");
    try { await apiRequest("POST", "/api/host/site", { on: true }); await qc.invalidateQueries({ queryKey: SITE_EDITOR_KEY }); }
    catch (e) { toast({ title: "Couldn't turn it on", description: said(e, "Try again in a moment."), variant: "destructive" }); }
    finally { setBusy(""); }
  };
  // Website Settings: the site's own on/off (the existing site-off switch), asked first because visitors lose it at once.
  const turnOff = async () => {
    setBusy("off");
    try { await apiRequest("POST", "/api/host/site", { on: false }); await qc.invalidateQueries({ queryKey: SITE_EDITOR_KEY }); setAskOff(false); }
    catch (e) { toast({ title: "Couldn't turn it off", description: said(e, "Try again in a moment."), variant: "destructive" }); }
    finally { setBusy(""); }
  };
  const setTab = (k: WebTab) => {
    setTabState(k);
    // The version preview belongs to Version History; anywhere else the preview shows their draft.
    if (k !== "history") { setViewing(null); setAskRestore(null); }
    else setTrying(null);
    try { window.history.replaceState(window.history.state, "", `${window.location.pathname}${window.location.search}${k === "design" ? "" : `#${k}`}`); } catch { /* fine */ }
  };
  const writeAbout = async () => {
    setBusy("write");
    try {
      const r = await (await apiRequest("POST", "/api/host/site/write-about")).json() as { text: string };
      setSuggestion(r.text);
      void qc.invalidateQueries({ queryKey: SITE_EDITOR_KEY });
    } catch (e) {
      toast({ title: "Couldn't write it", description: said(e, "Try again in a moment."), variant: "destructive" });
    } finally { setBusy(""); }
  };
  // Show one version in the preview: the real site drawn from it. Nothing is saved.
  const viewVersion = async (v: SiteVersionItem) => {
    setOpening(v.id);
    try {
      const r = await (await apiRequest("GET", `/api/host/site/versions/${v.id}/preview`)).json() as { previewUrl: string };
      setTrying(null);
      setViewing({ id: v.id, createdAt: v.createdAt, url: r.previewUrl });
      setPage("home");
      if (!window.matchMedia("(min-width: 1024px)").matches) { setDevice("mobile"); setPhonePreview(true); }
    } catch (e) {
      toast({ title: "Couldn't show that version", description: said(e, "Try again in a moment."), variant: "destructive" });
    } finally { setOpening(null); }
  };
  // Restore: that version becomes the draft (and, with publish, goes live). Unsaved typing is saved first, so the server keeps
  // it as a version of its own before the restore.
  const restore = async (v: SiteVersionItem, andPublish: boolean) => {
    setBusy(andPublish ? "restore-publish" : "restore");
    try {
      if (!(await flush())) return;
      await apiRequest("POST", `/api/host/site/versions/${v.id}/restore`, andPublish ? { publish: true } : {});
      setAskRestore(null);
      setViewing(null);
      setTrying(null);
      await reload();
      await qc.invalidateQueries({ queryKey: ["/api/host/site/versions"] });
      toast({ title: andPublish ? "Restored and published" : "Restored to your draft", description: andPublish ? `Your site shows the version from ${versionTime(v.createdAt)}.` : "Look it over, then press Publish changes when you're ready." });
    } catch (e) {
      toast({ title: "Couldn't restore that version", description: said(e, "Try again in a moment."), variant: "destructive" });
    } finally { setBusy(""); }
  };
  const pickImage = (k: "logoUrl" | "heroUrl") => { fileFor.current = k; fileInput.current?.click(); };
  const onFile = async (f: File | undefined) => {
    if (!f) return;
    const k = fileFor.current;
    setBusy(k);
    try {
      const fd = new FormData();
      fd.append("file", f);
      const r = await (await apiUpload("POST", "/api/host/bio/image/family", fd)).json() as { url: string };
      // A new picture starts on our own framing, with Move and Zoom open to change it.
      change(k === "heroUrl" ? { heroUrl: r.url, heroFit: null } : { [k]: r.url }, 0);
      if (k === "heroUrl") setPlacing(true);
    } catch (e) {
      toast({ title: "Couldn't use that picture", description: said(e, "Try a JPG or PNG."), variant: "destructive" });
    } finally { setBusy(""); if (fileInput.current) fileInput.current.value = ""; }
  };

  // Opened at #history on an account without it: show Design & Templates.
  const shownTab: WebTab = tab === "history" && versions.isError ? "design" : tab;
  if (q.isLoading) return <section className="flex items-center gap-2 pb-24 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Loading your website…</section>;
  if (!st || !draft) return (
    <section className="pb-24" data-testid="website-closed">
      <h1 className="mb-2 text-xl font-bold text-foreground">Website</h1>
      <p className="text-sm text-muted-foreground">Your website editor isn't open on your account yet.</p>
    </section>
  );

  // The main picture on the look they're on: which one it draws, and the shape it draws it in. A placement of a picture that isn't
  // their upload (their cover) says which picture it's for, so a new cover starts fresh.
  const look = trying ?? draft.template, spot = heroBox(look, device === "mobile" ? "phone" : "computer"), artwork = st.show?.artworkUrl ?? "";
  const heroSrc = draft.heroUrl || (look === 3 && artwork) || st.fallbackHeroUrl, placed = heroPlace(draft, heroSrc);
  // Screen draws the newest episode's picture until they add one, and Spotlight blurs a plain cover: nothing to place there yet.
  const blurs = look === 8 && !draft.heroUrl && heroSrc === artwork, canPlace = !!spot && !!heroSrc && (!!draft.heroUrl || (look !== 7 && (!blurs || !!placed)));
  const tmplName = (id: SiteTemplate) => st.templates.find((t) => t.id === id)?.name ?? `Template ${id}`;
  const address = st.url.replace(/^https?:\/\/(www\.)?/, "");
  const base = viewing ? viewing.url : trying ? `${st.previewUrlFor}${trying}` : st.previewUrl;
  const srcFor = (pg: "home" | "episode") => {
    if (!base) return "";
    const u = new URL(base, window.location.origin);
    if (pg === "episode" && epSlug) u.pathname = u.pathname.replace(/\/show\/?$/, `/show/${epSlug}`);
    u.searchParams.set("r", String(rev));
    // Always from this address: the site may only be framed by its own origin (frame-ancestors 'self').
    return `${window.location.origin}${u.pathname}${u.search}`;
  };
  const src = srcFor(page);
  const status = !st.everPublished ? "Not published yet" : dirty ? "Draft changes" : "Published";
  // Preview website: the whole page in a new tab on a computer; on a phone, the preview sheet.
  const previewSite = () => {
    // Always the home page: the site as a visitor arrives on it.
    if (window.matchMedia("(min-width: 1024px)").matches && src) { window.open(srcFor("home"), "_blank", "noopener"); return; }
    setPage("home"); setDevice("mobile"); setPhonePreview(true);
  };
  const previewEpisode = (slug: string) => { setEpPick(slug); setPage("episode"); if (!window.matchMedia("(min-width: 1024px)").matches) { setDevice("mobile"); setPhonePreview(true); } };
  const listen = draft.listen;
  const missing = st.directoryLinks.filter((d) => !listen.some((l) => l.url.trim().replace(/\/$/, "") === d.url.replace(/\/$/, "")));
  const setListen = (next: ListenLink[]) => change({ listen: next });

  const preview = (
    <div className="flex h-full min-h-0 flex-col">
      {viewing && (
        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 rounded-[6px] border border-[#053877]/25 bg-[#053877]/[0.06] px-3 py-2 text-sm dark:border-[#8fb5e8]/30 dark:bg-[#8fb5e8]/10" data-testid="website-version-bar">
          <span className="min-w-0 text-foreground">Viewing the version from <strong className="font-semibold">{versionTime(viewing.createdAt)}</strong></span>
          <button type="button" onClick={() => setViewing(null)} className="flex shrink-0 items-center gap-1 text-sm font-semibold text-[#053877] hover:underline dark:text-[#8fb5e8]" data-testid="website-version-back"><ArrowLeft className="h-3.5 w-3.5" aria-hidden />Back to your draft</button>
        </div>
      )}
      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
        <Seg label="Page" value={page} onChange={setPage} options={[
          { v: "home", label: "Home", testid: "website-page-home" },
          { v: "episode", label: "Episode", disabled: !epSlug, title: epSlug ? undefined : "Your first episode shows here once it's out", testid: "website-page-episode" },
        ]} />
        <Seg label="Device" value={device} onChange={setDevice} options={[
          { v: "desktop", label: "Desktop", icon: <Monitor className="h-4 w-4" />, testid: "website-device-desktop" },
          { v: "mobile", label: "Mobile", icon: <Smartphone className="h-4 w-4" />, testid: "website-device-mobile" },
        ]} />
      </div>
      <div className="min-h-0 flex-1 overflow-hidden rounded-lg border border-border bg-card">
        {src ? <PreviewFrame src={src} device={device} testid="website-preview" /> : <p className="p-6 text-sm text-muted-foreground">Your preview shows here once your podcast is set&nbsp;up.</p>}
      </div>
    </div>
  );

  return (
    <section className="pb-24" data-testid="website-editor">
      <input ref={fileInput} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => void onFile(e.target.files?.[0])} data-testid="website-file" />

      {/* Top (Andrew's layout): the site's name and where it stands, then Preview website and Publish changes. */}
      <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-3">
        {/* Phones: the name and its line take the full width; the buttons get their own row below. */}
        <div className="min-w-0 basis-full sm:flex-1 sm:basis-0">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Website</p>
          <h1 className="truncate text-xl font-bold text-foreground" data-testid="website-showname">{draft.showName || st.show?.title || address}</h1>
          <p className="mt-0.5 flex min-w-0 items-center gap-x-2 text-sm text-muted-foreground" data-testid="website-subline">
            <span className={`flex shrink-0 items-center gap-1.5 whitespace-nowrap font-medium ${dirty || !st.everPublished ? "text-foreground" : "text-[#067647] dark:text-[#47cd89]"}`} data-testid="website-status">
              <span className={`h-2 w-2 rounded-full ${!st.everPublished ? "bg-muted-foreground" : dirty ? "bg-[#F0A71F]" : "bg-[#17b26a]"}`} aria-hidden />{status}
            </span>
            <span aria-hidden className="shrink-0">·</span>
            <span className="min-w-0 truncate" data-testid="website-subline-address">{address}</span>
            {saving === "saving" && <span className="flex shrink-0 items-center gap-1 whitespace-nowrap text-xs"><Loader2 className="h-3 w-3 animate-spin" />Saving</span>}
            {saving === "saved" && <span className="shrink-0 text-xs" data-testid="website-saved">Saved</span>}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {dirty && st.everPublished && <Button type="button" variant="ghost" size="sm" className="order-last sm:order-none" onClick={revert} disabled={!!busy} data-testid="website-discard">{busy === "revert" && <Loader2 className="h-3.5 w-3.5 animate-spin" />}Discard changes</Button>}
          <Button type="button" variant="outline" size="sm" onClick={previewSite} disabled={!src} data-testid="website-preview-site"><Eye className="h-3.5 w-3.5" aria-hidden />Preview website</Button>
          <Button type="button" size="sm" className="bg-[#053877] text-white hover:bg-[#022a5c]" onClick={publish} disabled={!!busy || (st.everPublished && !dirty)} data-testid="website-publish">
            {busy === "publish" && <Loader2 className="h-3.5 w-3.5 animate-spin" />}{st.everPublished ? "Publish changes" : "Publish site"}
          </Button>
        </div>
      </div>

      {/* The website's menu: one row, so the preview keeps its room. */}
      <div className="mb-4 overflow-x-auto border-b border-border sm:-mx-1" data-testid="website-menu">
        <div role="tablist" aria-label="Website" className="flex min-w-max justify-between px-0.5 sm:justify-start sm:gap-1 sm:px-1">
          {WEB_TABS.filter((t) => t.k !== "history" || hasHistory).map((t) => (
            <button key={t.k} type="button" role="tab" id={`website-tab-${t.k}`} aria-selected={shownTab === t.k} aria-controls="website-panel" onClick={() => setTab(t.k)}
              className={`-mb-px whitespace-nowrap border-b-2 px-1 py-2 text-xs font-semibold tracking-tight sm:tracking-normal outline-none transition-colors focus-visible:ring-2 focus-visible:ring-[#053877]/30 sm:px-3 sm:text-sm ${shownTab === t.k ? "border-[#053877] text-[#053877] dark:border-[#8fb5e8] dark:text-[#8fb5e8]" : "border-transparent text-muted-foreground hover:text-foreground"}`}
              data-testid={`website-tab-${t.k}`}>
              <span className="sm:hidden">{t.short}</span><span className="hidden sm:inline">{t.label}</span>
            </button>
          ))}
        </div>
      </div>

      {!st.on && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-card px-4 py-3 text-sm" data-testid="website-off">
          <span>Your website is turned off, so visitors can't see it.</span>
          <Button type="button" size="sm" variant="outline" onClick={turnOn} disabled={!!busy}>{busy === "on" && <Loader2 className="h-3.5 w-3.5 animate-spin" />}Turn it on</Button>
        </div>
      )}

      {/* Templates: pick one to see it on your real site; Apply puts it in the draft. */}
      {shownTab === "design" && <div className="mb-5 rounded-lg border border-border bg-card p-3" data-testid="website-templates">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex gap-2.5 overflow-x-auto pb-0.5">
            {st.templates.map((t) => {
              const current = draft.template === t.id && !trying;
              const looking = trying === t.id;
              return (
                <button key={t.id} type="button" onClick={() => setTrying(t.id === draft.template ? null : t.id)} aria-pressed={current || looking} title={t.blurb}
                  className={`w-[104px] shrink-0 rounded-[6px] border p-1 text-left transition-colors ${looking ? "border-[#053877] ring-2 ring-[#053877]/40" : current ? "border-[#053877]" : "border-border hover:border-foreground/40"}`}
                  data-testid={`website-template-${t.id}`}>
                  <span className="block h-[58px] overflow-hidden rounded-[4px]"><Thumb id={t.id} /></span>
                  <span className="mt-1 flex items-center justify-between px-0.5 text-xs font-semibold text-foreground">{t.name}{draft.template === t.id && <Check className="h-3.5 w-3.5 text-[#053877] dark:text-[#8fb5e8]" aria-label="In use" />}</span>
                </button>
              );
            })}
          </div>
          {trying ? (
            <div className="ml-auto flex flex-wrap items-center justify-end gap-2.5" data-testid="website-trying">
              <p className="max-w-[300px] text-right text-xs text-muted-foreground">Previewing {tmplName(trying)} with your real site. Visitors see nothing until you publish.</p>
              <Button type="button" size="sm" variant="ghost" onClick={() => setTrying(null)} data-testid="website-template-cancel">Cancel</Button>
              <Button type="button" size="sm" className="bg-[#053877] text-white hover:bg-[#022a5c]" onClick={() => { change({ template: trying }, 0); setTrying(null); }} data-testid="website-template-apply">Apply</Button>
            </div>
          ) : (
            <p className="ml-auto max-w-[300px] text-right text-xs text-muted-foreground">Pick a look to preview it with your real&nbsp;site.</p>
          )}
        </div>
      </div>}

      <div className="grid gap-6 lg:grid-cols-[minmax(320px,400px)_minmax(0,1fr)]">
        <div className="min-w-0 border-t border-border" role="tabpanel" id="website-panel" aria-labelledby={`website-tab-${shownTab}`} data-testid={`website-panel-${shownTab}`}>
          {shownTab === "design" && <>
          <Field label="Show name" htmlFor="ws-name">
            <Input id="ws-name" value={draft.showName} maxLength={SITE_LIMITS.showName} onChange={(e) => change({ showName: e.target.value })} data-testid="website-name" />
          </Field>
          <Field label="Headline" htmlFor="ws-headline" hint="The big line at the top. Leave it empty to show your show's name.">
            <Input id="ws-headline" value={draft.headline} maxLength={SITE_LIMITS.headline} placeholder="One line about your show" onChange={(e) => change({ headline: e.target.value })} data-testid="website-headline" />
          </Field>
          <Field label="About" htmlFor="ws-about">
            <Textarea id="ws-about" rows={5} value={draft.about} maxLength={SITE_LIMITS.about} onChange={(e) => change({ about: e.target.value })} data-testid="website-about" />
            {suggestion ? (
              <div className="mt-2 rounded-[6px] border border-border bg-muted/40 p-3" data-testid="website-suggestion">
                <p className="whitespace-pre-line text-sm text-foreground">{suggestion}</p>
                <div className="mt-2 flex gap-2">
                  <Button type="button" size="sm" className="bg-[#053877] text-white hover:bg-[#022a5c]" onClick={() => { change({ about: suggestion }, 0); setSuggestion(""); }} data-testid="website-suggestion-use">Use this</Button>
                  <Button type="button" size="sm" variant="ghost" onClick={() => setSuggestion("")} data-testid="website-suggestion-keep">Keep mine</Button>
                </div>
              </div>
            ) : (
              <div className="mt-2 flex items-center gap-2.5">
                <Button type="button" size="sm" variant="outline" onClick={writeAbout} disabled={!!busy || st.writesLeft <= 0} data-testid="website-write">
                  {busy === "write" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Wand2 className="h-3.5 w-3.5" />}Write it for me
                </Button>
                <span className="text-xs text-muted-foreground">{st.writesLeft > 0 ? `${st.writesLeft} left today` : "That's all for today"}</span>
              </div>
            )}
          </Field>

          <Field label="Brand colors" hint="Your accent shows on buttons and links. Click a color or type its hex code, or pick a ready-made set.">
            <div className="grid grid-cols-2 gap-x-3 gap-y-2.5" data-testid="website-colors">
              {COLOR_NAMES.map(({ k, name }) => (
                <div key={k} className="min-w-0">
                  <label htmlFor={`website-hex-${name.toLowerCase()}`} className="mb-1 block text-xs text-muted-foreground">{name}</label>
                  <div className="flex items-start gap-2">
                    <span className="relative block h-10 w-10 shrink-0 overflow-hidden rounded-[6px] border border-black/15 shadow-sm dark:border-white/20" style={{ background: draft.colors[k] }}>
                      <input type="color" value={draft.colors[k]} onChange={(e) => change({ colors: { ...draft.colors, [k]: e.target.value } }, 900)} className="absolute inset-0 h-full w-full cursor-pointer opacity-0" aria-label={`${name} color, color picker`} data-testid={`website-color-${k}`} />
                    </span>
                    <HexBox value={draft.colors[k]} name={name} onColor={(hex) => change({ colors: { ...draft.colors, [k]: hex } }, 900)} />
                  </div>
                </div>
              ))}
            </div>
            <div aria-live="polite" data-testid="website-color-warnings">
              {colorWarnings(draft.colors).map((w) => <p key={w} className="mt-2 text-xs text-[#93370d] dark:text-[#fdb022]">{w}</p>)}
            </div>
            <p className="mb-1.5 mt-4 text-xs font-semibold text-foreground" id="website-palettes-label">Color sets</p>
            <div className="grid grid-cols-2 gap-1.5" role="group" aria-labelledby="website-palettes-label" data-testid="website-palettes">
              {cover.isFetching && !cover.data && (
                <span className="col-span-2 flex h-9 items-center gap-1.5 rounded-[6px] border border-dashed border-border px-2 text-xs text-muted-foreground" data-testid="website-palette-cover-loading">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />Looking at your cover…
                </span>
              )}
              {[...(coverColors ? [{ id: "cover", name: "From your cover art", colors: coverColors }] : []), ...SITE_PALETTES].map((p) => {
                const on = sameColors(draft.colors, p.colors);
                return (
                  <button key={p.id} type="button" aria-pressed={on} onClick={() => change({ colors: { ...p.colors } }, 300)}
                    className={`flex h-9 min-w-0 items-center gap-1.5 rounded-[6px] border px-1.5 text-left text-xs font-semibold transition-colors ${p.id === "cover" ? "col-span-2" : ""} ${on ? "border-[#053877] bg-[#053877] text-white dark:border-[#8fb5e8] dark:bg-[#8fb5e8] dark:text-[#06142b]" : "border-border text-foreground hover:border-foreground/40"}`}
                    data-testid={`website-palette-${p.id}`}>
                    <span className="flex h-5 w-6 shrink-0 overflow-hidden rounded-[3px] ring-1 ring-black/15 dark:ring-white/25" aria-hidden>
                      {(["accent", "ink", "sand", "paper"] as const).map((c) => <span key={c} className="flex-1" style={{ background: p.colors[c] }} />)}
                    </span>
                    <span className="min-w-0 truncate">{p.name}</span>
                  </button>
                );
              })}
            </div>
            {openedColors.current && !sameColors(draft.colors, openedColors.current) && (
              <Button type="button" size="sm" variant="ghost" className="mt-2 h-8 px-2 text-xs" onClick={() => change({ colors: { ...openedColors.current! } }, 300)} data-testid="website-colors-undo">
                <RotateCcw className="h-3.5 w-3.5" aria-hidden />Undo colors
              </Button>
            )}
          </Field>

          {(["logoUrl", "heroUrl"] as const).map((k) => (
            <Field key={k} label={k === "logoUrl" ? "Logo" : "Main picture"} hint={k === "heroUrl" && placing && canPlace ? undefined : k === "logoUrl" || look === 3 ? "Without one, your cover art shows." : look === 7 ? "Without one, your newest episode's picture shows." : spot ? "Without one, your Social Bio Link cover photo shows." : undefined}>
              <div className="flex items-center gap-3">
                <span className={`block shrink-0 overflow-hidden rounded-[6px] border border-border bg-muted bg-cover bg-center ${k === "logoUrl" ? "h-12 w-12" : "h-12 w-20"}`} style={{ backgroundImage: `url(${k === "heroUrl" ? heroSrc : draft.logoUrl || (st.show?.artworkUrl ?? "")})` }} data-testid={`website-${k}-thumb`} />
                <Button type="button" size="sm" variant="outline" onClick={() => pickImage(k)} disabled={!!busy} data-testid={`website-${k}-upload`}>
                  {busy === k ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ImageUp className="h-3.5 w-3.5" />}{draft[k] ? "Replace" : "Upload"}
                </Button>
                {k === "heroUrl" && canPlace && <Button type="button" size="sm" variant="outline" aria-expanded={placing} onClick={() => setPlacing((v) => !v)} data-testid="website-heroUrl-adjust">{!placing && <Move className="h-3.5 w-3.5" aria-hidden />}{placing ? "Done" : "Adjust"}</Button>}
                {draft[k] && <Button type="button" size="sm" variant="ghost" onClick={() => change(k === "heroUrl" ? { heroUrl: "", heroFit: null } : { [k]: "" }, 0)} data-testid={`website-${k}-remove`}>Remove</Button>}
              </div>
              {k === "heroUrl" && placing && canPlace && <HeroPlacer key={`${look}-${device}`} src={heroSrc} template={look} box={spot!} value={placed} keep={blurs} onChange={(fit) => change({ heroFit: fit && !draft.heroUrl ? { ...fit, src: heroSrc } : fit })} />}
              {k === "heroUrl" && !spot && <p className="mt-2 text-xs text-muted-foreground" data-testid="website-heroUrl-unused">{tmplName(look)} doesn't show this picture.</p>}
            </Field>
          ))}

          <Field label="Listen links" hint="Each one is a button on your site, with the app's own logo.">
            <div className="space-y-2" data-testid="website-listen">
              {listen.map((l, i) => {
                const bad = l.url.trim() !== "" && !httpsOk(l.url);
                return (
                  <div key={l.id} className="flex items-start gap-2" data-testid="website-listen-row">
                    <ListenMark url={l.url} />
                    <div className="grid min-w-0 flex-1 gap-1.5 sm:grid-cols-[136px_minmax(0,1fr)]">
                      <Input value={l.label} maxLength={SITE_LIMITS.label} placeholder="Button name" aria-label="Button name" className="h-8"
                        onChange={(e) => setListen(listen.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} data-testid="website-listen-label" />
                      <Input value={l.url} maxLength={SITE_LIMITS.url} placeholder="https://" aria-label="Link" className={`h-8 ${bad ? "border-destructive" : ""}`} inputMode="url"
                        onChange={(e) => {
                          const url = e.target.value;
                          const m = markFor(url);
                          setListen(listen.map((x, j) => (j === i ? { ...x, url, label: x.label || (m?.name ?? "") } : x)));
                        }} data-testid="website-listen-url" />
                      {bad && <p className="text-xs text-destructive sm:col-span-2">Use the full address, starting with https://</p>}
                    </div>
                    <button type="button" onClick={() => setListen(listen.filter((_, j) => j !== i))} className="mt-1.5 shrink-0 text-foreground hover:text-destructive" aria-label={`Remove ${l.label || "this link"}`} data-testid="website-listen-remove"><Trash2 className="h-4 w-4" /></button>
                  </div>
                );
              })}
              <div className="flex flex-wrap gap-x-4 gap-y-1 pt-1">
                {listen.length < SITE_LIMITS.listen && <button type="button" onClick={() => setListen([...listen, { id: newId(), label: "", url: "" }])} className="flex items-center gap-1 text-sm font-semibold text-[#053877] hover:underline dark:text-[#8fb5e8]" data-testid="website-listen-add"><Plus className="h-4 w-4" />Add a link</button>}
                {missing.length > 0 && listen.length < SITE_LIMITS.listen && (
                  <button type="button" onClick={() => setListen([...listen, ...missing.slice(0, SITE_LIMITS.listen - listen.length).map((d) => ({ ...d, id: newId() }))])} className="flex items-center gap-1 text-sm font-semibold text-[#053877] hover:underline dark:text-[#8fb5e8]" data-testid="website-listen-directory">
                    <Plus className="h-4 w-4" />Add from RSS &amp; Distribution ({missing.length})
                  </button>
                )}
              </div>
            </div>
          </Field>

          </>}

          {shownTab === "pages" && <>
          <Field label="Home page" hint="Your name, headline and about, then your latest episodes. Pick what else shows in Website Settings.">
            <Button type="button" size="sm" variant="outline" onClick={() => { setPage("home"); if (!window.matchMedia("(min-width: 1024px)").matches) { setDevice("mobile"); setPhonePreview(true); } }} data-testid="website-pages-home">
              <Eye className="h-3.5 w-3.5" aria-hidden />Preview
            </Button>
          </Field>
          <Field label="Episodes" hint="New episodes appear on your site by themselves, each on a page of its own with its notes and transcript.">
            {pub.isLoading ? (
              <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-3.5 w-3.5 animate-spin" />Loading your episodes…</p>
            ) : episodes.length ? (
              <>
                <p className="mb-1 text-xs text-muted-foreground" data-testid="website-episodes-count">{episodes.length === 1 ? "1 episode" : `${episodes.length} episodes`} on your site</p>
                <ul className="divide-y divide-border" data-testid="website-episodes">
                  {episodes.slice(0, 12).map((e) => (
                    <li key={e.slug} className="flex items-center justify-between gap-3 py-2">
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-medium text-foreground">{e.title}</span>
                        <span className="block text-xs text-muted-foreground">{shortDate(e.publishedAt)}</span>
                      </span>
                      <Button type="button" size="sm" variant="ghost" className={`shrink-0 ${page === "episode" && epSlug === e.slug ? "bg-muted text-[#053877] dark:text-[#8fb5e8]" : ""}`} aria-pressed={page === "episode" && epSlug === e.slug} onClick={() => previewEpisode(e.slug)} data-testid="website-episode-preview">Preview</Button>
                    </li>
                  ))}
                </ul>
                {episodes.length > 12 && <p className="pt-1 text-xs text-muted-foreground">And {episodes.length - 12} more.</p>}
              </>
            ) : (
              <p className="text-sm text-muted-foreground" data-testid="website-episodes-none">Your episodes show here once your first one is out.</p>
            )}
          </Field>
          </>}

          {shownTab === "history" && <>
          <Field label="Version history" hint={`A version is saved each time you publish, pick a new look, use Write it for me or restore. We keep your last ${versions.data?.keep ?? 30}.`}>
            {versions.isLoading ? (
              <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-3.5 w-3.5 animate-spin" />Loading your versions…</p>
            ) : !versions.data?.versions.length ? (
              <p className="text-sm text-muted-foreground" data-testid="website-versions-none">Your first version is saved when you publish your site.</p>
            ) : (
              <ul className="divide-y divide-border" data-testid="website-versions">
                {versions.data.versions.map((v) => {
                  const shown = viewing?.id === v.id;
                  return (
                    <li key={v.id} className={`py-2.5 ${shown ? "-mx-2 rounded-[6px] bg-muted/60 px-2" : ""}`} data-testid="website-version">
                      <div className="flex items-start justify-between gap-3">
                        <span className="min-w-0">
                          <span className="block text-sm font-medium text-foreground" data-testid="website-version-summary">{v.summary}</span>
                          <span className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                            <span data-testid="website-version-when">{versionTime(v.createdAt)}</span>
                            <span aria-hidden>·</span>
                            <span data-testid="website-version-by">{VERSION_BY[v.by] ?? "You"}</span>
                            {v.isPublished && <span className="flex items-center gap-1 font-medium text-[#067647] dark:text-[#47cd89]" data-testid="website-version-live"><span className="h-1.5 w-1.5 rounded-full bg-[#17b26a]" aria-hidden />Live now</span>}
                            {v.isDraft && !v.isPublished && <span className="flex items-center gap-1 font-medium text-foreground" data-testid="website-version-draft"><span className="h-1.5 w-1.5 rounded-full bg-[#F0A71F]" aria-hidden />Your draft</span>}
                          </span>
                        </span>
                        <span className="flex shrink-0 items-center gap-1">
                          <Button type="button" size="sm" variant="ghost" className={shown ? "bg-muted text-[#053877] dark:text-[#8fb5e8]" : ""} aria-pressed={shown} onClick={() => (shown ? setViewing(null) : void viewVersion(v))} disabled={opening === v.id} data-testid="website-version-preview">
                            {opening === v.id && <Loader2 className="h-3.5 w-3.5 animate-spin" />}Preview
                          </Button>
                          {!v.isDraft && <Button type="button" size="sm" variant="outline" onClick={() => setAskRestore(askRestore === v.id ? null : v.id)} disabled={!!busy} data-testid="website-version-restore"><RotateCcw className="h-3.5 w-3.5" aria-hidden />Restore</Button>}
                        </span>
                      </div>
                      {askRestore === v.id && (
                        <div className="mt-2 rounded-[6px] border border-border bg-card p-3" role="alertdialog" aria-labelledby={`website-restore-ask-${v.id}`} data-testid="website-restore-ask">
                          <p id={`website-restore-ask-${v.id}`} className="text-sm text-foreground">This becomes your draft. Your current version is saved first.</p>
                          <div className="mt-2 flex flex-wrap gap-2">
                            <Button type="button" size="sm" className="bg-[#053877] text-white hover:bg-[#022a5c]" onClick={() => void restore(v, false)} disabled={!!busy} data-testid="website-restore-confirm">{busy === "restore" && <Loader2 className="h-3.5 w-3.5 animate-spin" />}Restore</Button>
                            <Button type="button" size="sm" variant="outline" onClick={() => void restore(v, true)} disabled={!!busy} data-testid="website-restore-publish">{busy === "restore-publish" && <Loader2 className="h-3.5 w-3.5 animate-spin" />}Restore and publish</Button>
                            <Button type="button" size="sm" variant="ghost" onClick={() => setAskRestore(null)} disabled={!!busy} data-testid="website-restore-cancel">Cancel</Button>
                          </div>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </Field>
          </>}

          {shownTab === "settings" && <>
          <Field label="Your website">
            <div className="flex items-start justify-between gap-4" data-testid="website-onoff">
              <span>
                <span className="block text-sm font-medium text-foreground">{st.on ? "On" : "Off"}</span>
                <span className="block text-xs text-muted-foreground">{st.on ? (st.everPublished ? `Visitors see what you published${st.publishedAt ? ` on ${shortDate(st.publishedAt)}` : ""}.` : "Visitors see your old site until you publish this one.") : "Visitors can't see your site."}</span>
              </span>
              <Switch checked={st.on} disabled={!!busy} onCheckedChange={(v) => { if (v) void turnOn(); else setAskOff(true); }} aria-label="Website on" data-testid="website-on-switch" />
            </div>
            {askOff && (
              <div className="mt-2 rounded-[6px] border border-border bg-muted/40 p-3" role="alertdialog" aria-labelledby="website-off-ask" data-testid="website-off-ask">
                <p id="website-off-ask" className="text-sm text-foreground">Turn your website off? Visitors see nothing until you turn it back on. Your draft and your published site are kept.</p>
                <div className="mt-2 flex gap-2">
                  <Button type="button" size="sm" variant="destructive" onClick={turnOff} disabled={!!busy} data-testid="website-off-confirm">{busy === "off" && <Loader2 className="h-3.5 w-3.5 animate-spin" />}Turn it off</Button>
                  <Button type="button" size="sm" variant="ghost" onClick={() => setAskOff(false)} data-testid="website-off-cancel">Keep it on</Button>
                </div>
              </div>
            )}
          </Field>

          <Field label="On your site">
            <div className="divide-y divide-border" data-testid="website-sections">
              {SECTIONS.map(({ k, name, hint }) => (
                <label key={k} className="flex cursor-pointer items-start justify-between gap-4 py-2.5 first:pt-0">
                  <span><span className="block text-sm font-medium text-foreground">{name}</span><span className="block text-xs text-muted-foreground">{hint}</span></span>
                  <Switch checked={draft.sections[k]} onCheckedChange={(v) => change({ sections: { ...draft.sections, [k]: v } }, 0)} aria-label={name} data-testid={`website-section-${k}`} />
                </label>
              ))}
              <div className="flex items-start justify-between gap-4 py-2.5" data-testid="website-powered">
                <span>
                  <span className="flex items-center gap-1.5 text-sm font-medium text-foreground">{!st.plan.canRemovePoweredBy && <Lock className="h-3.5 w-3.5 text-muted-foreground" aria-label="Paid plans" />}Powered by Military Voices</span>
                  {st.plan.canRemovePoweredBy
                    ? <span className="block text-xs text-muted-foreground">The small line at the foot of your site.</span>
                    : <span className="block text-xs text-muted-foreground">{st.plan.upgradeLine} <button type="button" onClick={onBilling} className="font-semibold text-[#053877] hover:underline dark:text-[#8fb5e8]" data-testid="website-upgrade">Upgrade</button></span>}
                </span>
                <Switch checked={draft.poweredBy || !st.plan.canRemovePoweredBy} disabled={!st.plan.canRemovePoweredBy} onCheckedChange={(v) => change({ poweredBy: v }, 0)} aria-label="Powered by Military Voices" data-testid="website-powered-switch" />
              </div>
            </div>
          </Field>

          <Field label="Site address" hint={st.plan.canCustomDomain ? "Your own web address, like yourshow.com, is coming soon." : <span className="inline-flex items-center gap-1"><Lock className="h-3 w-3" aria-hidden />Your own web address, like yourshow.com, is coming soon on Scale and Pro.</span>}>
            <div className="flex flex-wrap items-center gap-2">
              <Input value={address} readOnly className="h-9 min-w-0 basis-full bg-muted/40 text-muted-foreground sm:flex-1 sm:basis-0" aria-label="Your site's address" data-testid="website-address" />
              {st.everPublished && <Button type="button" variant="outline" size="sm" asChild><a href={st.url} target="_blank" rel="noreferrer" aria-label="Open your site" data-testid="website-view"><ExternalLink className="h-3.5 w-3.5" />Open</a></Button>}
              <Button type="button" size="sm" variant="outline" aria-label="Copy the address" onClick={() => { void navigator.clipboard?.writeText(st.url); setCopied(true); window.setTimeout(() => setCopied(false), 1500); }} data-testid="website-copy">
                {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}{copied ? "Copied" : "Copy"}
              </Button>
            </div>
          </Field>

          </>}
        </div>

        <div className="hidden min-w-0 lg:block">
          <div className="sticky top-4 h-[calc(100vh-2rem)] max-h-[900px]">{preview}</div>
        </div>
      </div>

      {phonePreview && (
        <div className="fixed inset-0 z-[60] flex flex-col bg-background p-3 lg:hidden" role="dialog" aria-label="Preview your website" data-testid="website-phone-sheet">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-sm font-semibold">Preview</span>
            <button type="button" onClick={() => setPhonePreview(false)} className="rounded-[6px] p-1.5 hover:bg-muted" aria-label="Close the preview" data-testid="website-phone-close"><X className="h-5 w-5" /></button>
          </div>
          <div className="min-h-0 flex-1">{preview}</div>
        </div>
      )}
    </section>
  );
}

/** The dashboard card: their site is made already; it shows until they publish their own. */
export function WebsiteReadyCard({ onOpen }: { onOpen: () => void }) {
  const q = useSiteEditor();
  const st = q.data;
  if (!st || (st.everPublished && !st.prefilled)) return null;
  const address = st.url.replace(/^https?:\/\/(www\.)?/, "");
  return (
    <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl border border-border bg-card px-4 py-3 shadow-sm" data-testid="website-ready-card">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#053877] text-white"><Globe className="h-5 w-5" aria-hidden /></span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold text-foreground">Your website is ready</p>
        <p className="truncate text-xs text-muted-foreground">Pick a look, check your words, and publish it at {address}</p>
      </div>
      <Button type="button" size="sm" className="bg-[#053877] text-white hover:bg-[#022a5c]" onClick={onOpen} data-testid="website-ready-open">Open the editor</Button>
    </div>
  );
}
