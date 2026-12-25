import { DxTimes } from "@/components/DxTimes";
import { smartLinkShow } from "@/lib/showName";
import { backToPricing, pricingChoiceWaiting } from "@/lib/pricingReturn";
import { PLANS } from "@shared/tokens";
import { BrandGroup } from "@/components/BrandMark";
import { useEffect, useMemo, useState } from "react";
import { GuestsEditor } from "@/components/GuestsEditor";
import { useSearch, useLocation, Link } from "wouter";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Mic2,
  Users,
  LogOut,
  Download,
  Radio,
  Mail,
  KeyRound,
  ArrowLeft,
  Settings,
  Phone,
  Globe,
  Rss,
  Youtube,
  Link2,
  RefreshCw,
  CalendarClock,
  Trash2,
  Shield,
  BookOpen,
  CalendarDays,
  ChevronDown,
  ChevronRight,
  ArrowRight,
  PlayCircle,
  Compass,
  Megaphone,
  Plus,
  Wand2,
  Video,
  Sparkles,
  CircleHelp,
  Check,
  } from "lucide-react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { PlatformIcon, formatFollowers } from "@/components/SocialIcons";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { NavBar } from "@/components/NavBar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { Turnstile, useTurnstileSiteKey } from "@/components/Turnstile";
import { ProfileForm, type PendingSlotSummary } from "@/components/ProfileForm";
import { ShowMaterials } from "@/components/ShowMaterials";
import { EventSettings } from "@/components/EventSettings";
import { PlanBilling } from "@/components/PlanBilling";
import { RecentlyDeleted } from "@/components/RecentlyDeleted";
import { StudioHome } from "@/components/StudioHome";
import { FanEmails } from "@/components/FanEmails";
import { RecordingsScreen } from "@/components/RecordingsScreen";
import { PostStudio, NavCredits } from "@/components/PostStudio";
import { Art3D } from "@/components/ui/icon-tile";
import type { Icon3D } from "@/lib/icons3d";
import { SocialTrialLine, isSocialLocked402, socialLocked, useSocialUpgrade, type SocialTrial as SocialTrialT } from "@/components/SocialTrial";
import { FloatingChecklist } from "@/components/FloatingChecklist";
import { MyEvents } from "@/components/MyEvents";
import { MyOrganization, OrgInvites } from "@/components/MyOrganization";
import { BrandHome, BrandSetup } from "@/components/BrandHome";
import { BrandRequests } from "@/components/requests/BrandRequests";
import { Opportunities } from "@/components/requests/Opportunities";
import { buildSteps, goToStep } from "@/components/NextSteps";
import { HIDEABLE, useHiddenScreens } from "@/lib/hiddenScreens";
import { GuideLayer, HomeTour, homeTour, showGuide } from "@/components/Guide";
import { useGuide, useGuideName } from "@/components/LoriGuide";
import { GuideStep, guideOffered } from "@/components/GuidePicker";
import { AiToolsStep } from "@/components/AiToolsStep";
import { PromotionScreen } from "@/components/PromotionScreen";
import { SocialScreen } from "@/components/SocialScreen";
import { Travel } from "@/components/Travel";
import { GuestsScreen } from "@/components/GuestsScreen";
import { WebsiteEditor, WebsiteReadyCard } from "@/components/WebsiteEditor";
import { ClipsScreen } from "@/components/ClipsScreen";
import { GreenRoomScreen } from "@/components/GreenRoomScreen";
import { ZoomConnect } from "@/components/ZoomConnect";
import Discover from "@/pages/Discover";
import { ContactsScreen } from "@/components/ContactsScreen";
import { CommandCenter } from "@/components/CommandCenter";
import { IntentPicker } from "@/components/IntentPicker";
import { MyAnalytics } from "@/components/MyAnalytics";
import { PodcastChips, usePodcastSources, ListingChips, useListings } from "@/components/PodcastStats";
import { ConnectedAccountsStrip } from "@/components/ConnectedAccountsStrip";
import { HomeFiles } from "@/components/HomeFiles";
import { PodcastHosting, OPEN_SHOW_KEY, OPEN_TAB_KEY } from "@/components/PodcastHosting";
import { BRANDS_FIT_KEY, BRANDFIT_SCROLL_KEY, fetchBrandsFit, type BrandsFit } from "@/components/BrandFit";
import { BioBuilder } from "@/components/BioBuilder";
import { GetTheApp } from "@/components/GetTheApp";
import { isPodcaster, pathOf } from "@shared/schema";
import { StudioIcon } from "@/components/GreenRoomButton";
import { CrewDashboard, type CrewInfo } from "@/components/CrewDashboard";
import { CohostDashboard, type CohostInfo } from "@/components/CohostDashboard";
import { HostNav, AccountMenuContent, AccountAvatar } from "@/components/HostNav";
import { Shortcuts, type Shortcut } from "@/components/Shortcuts";
import { type FreeState } from "@/components/DiscoverFree";
import { useYourDiscoveryCard, YourDiscoverySheet } from "@/components/YourDiscovery";
import { IntegrationsScreen } from "@/components/IntegrationsScreen";
import { ThemeSwitch } from "@/components/ThemeSwitch";
import { DirectoryListing } from "@/components/DirectoryListing";
import { ProScreen } from "@/components/ProScreen";
import { AudienceConsent } from "@/components/AudienceConsent";
import { ConnectYoutube } from "@/components/ConnectYoutube";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { SocialTiles } from "@/components/SocialTiles";
import { apiRequest, apiUpload, API_BASE, resolveUploadUrl } from "@/lib/queryClient";
import type { PublicEvent, PublicSignup, ProfileRow, SocialAccount } from "@shared/schema";
import {
  detectLocalTimeZone,
  slotStart,
  slotEnd,
  totalSlots,
  formatDateInZone,
  formatTimeInZone,
  zoneLabel,
} from "@/lib/schedule";
import { isLiveOnlyBlock, LIVE_ONLY_LABEL } from "@shared/slots";
import { HostNotice } from "@/components/HostNotice";

interface HostSignup {
  id: number;
  slotIndex: number;
  podcastName: string;
  hostName: string;
  numPeople: number;
  status: string;
  createdAt: string;
}

interface HostContact {
  id: number;
  name: string;
  email: string;
  phone: string;
  createdAt: string;
  signupId: number;
}

interface SocialStatus {
  configured: boolean;
  accounts: SocialAccount[];
  /** Free Growth accounts: 30 days of posting (server/socialTrial.ts). */
  trial?: SocialTrialT;
}

interface HostDashboardData {
  email: string;
  event: PublicEvent;
  signups: PublicSignup[];
  mySignups: HostSignup[];
  contacts: HostContact[];
}

/** A slot the visitor picked on the schedule before signing in. */
interface PendingSlot {
  eventId: number;
  slotIndex: number;
}

const PENDING_KEY = "mv_pending_slot";
const INVITE_KEY = "mv_slot_invite";

/** The invite that came with the slot, kept for the claim across sign-in. */
function readInvite(): string {
  try {
    return sessionStorage.getItem(INVITE_KEY) ?? "";
  } catch {
    return "";
  }
}

function readPending(search: string): PendingSlot | null {
  const params = new URLSearchParams(search);
  if (params.get("invite")) {
    try {
      sessionStorage.setItem(INVITE_KEY, params.get("invite") ?? "");
    } catch {
      /* ignore */
    }
  }
  const slot = Number(params.get("slot"));
  const eventId = Number(params.get("event"));
  if (params.has("slot") && Number.isInteger(slot) && slot >= 0) {
    const p = { eventId: Number.isInteger(eventId) && eventId > 0 ? eventId : 0, slotIndex: slot };
    try {
      sessionStorage.setItem(PENDING_KEY, JSON.stringify(p));
    } catch {
      /* ignore */
    }
    return p;
  }
  try {
    const raw = sessionStorage.getItem(PENDING_KEY);
    return raw ? (JSON.parse(raw) as PendingSlot) : null;
  } catch {
    return null;
  }
}

function clearPendingStorage() {
  try {
    sessionStorage.removeItem(PENDING_KEY);
  } catch {
    /* ignore */
  }
}

function toHref(v: string): string {
  return /^https?:\/\//i.test(v) ? v : `https://${v}`;
}
function linkLabel(v: string): string {
  return v.replace(/^https?:\/\//i, "").replace(/^www\./i, "").replace(/\/$/, "");
}

// ---------------------------------------------------------------------------
// Sign-in card (email → 6-digit code). Shows the held slot when there is one.
// ---------------------------------------------------------------------------
/**
 * For an admin who is also on the lineup or the crew under other addresses:
 * the other seats, and the way back to the admin. Shown only when the admin
 * cookie is present beside the host one; everyone else sees nothing here.
 */
function SeatSwitcher({ current }: { current: string }) {
  const { data: me } = useQuery<{ email: string }>({ queryKey: ["/api/admin/me"], retry: false, staleTime: 300_000 });
  const { data: seats = [] } = useQuery<{ email: string; label: string; kind: string }[]>({
    queryKey: ["/api/admin/view-as"],
    enabled: !!me,
    retry: false,
    staleTime: 300_000,
  });
  if (!me) return null;
  const others = seats.filter((s) => s.email !== current.trim().toLowerCase());
  const viewingAs = me.email.trim().toLowerCase() !== current.trim().toLowerCase();

  return (
    <div className="flex flex-wrap items-center gap-1.5" data-testid="seat-switcher">
      {/* Viewing as somebody else: the way back is the loudest thing in the row. */}
      <a href="/admin" className={viewingAs ? "rounded-full bg-[#F0A71F] px-3 py-1 text-[11px] font-bold text-[#1a1200] hover:brightness-105" : "rounded-full border border-border bg-card px-2.5 py-1 text-[11px] font-semibold text-foreground hover:border-[#053877]/40"} data-testid="seat-admin">
        {viewingAs ? "← Back to admin" : "Admin"}
      </a>
      {/* One menu, not a pill per account: the list grows (crew, testers, paying test accounts). */}
      {others.length > 0 && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button type="button" className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-2.5 py-1 text-[11px] font-semibold text-foreground hover:border-[#053877]/40" data-testid="seat-menu">
              <Users className="h-3.5 w-3.5" /> View as <ChevronDown className="h-3.5 w-3.5" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-72">
            <DropdownMenuLabel className="text-xs text-muted-foreground">Switch to another account</DropdownMenuLabel>
            <DropdownMenuSeparator />
            {others.map((s) => {
              const [name, role] = s.label.split(" · ");
              return (
                <DropdownMenuItem
                  key={s.email}
                  onSelect={async () => {
                    await apiRequest("POST", "/api/admin/view-as", { email: s.email });
                    window.location.href = "/host/dashboard";
                  }}
                  className="flex flex-col items-start gap-0.5 py-2"
                  data-testid={`seat-${s.email}`}
                >
                  <span className="text-sm font-semibold text-foreground">{name}</span>
                  <span className="text-xs text-muted-foreground">{role ? `${role} · ` : ""}{s.email}</span>
                </DropdownMenuItem>
              );
            })}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  );
}

/**
 * The admin's Back to admin and View as, as items at the top of the account
 * menu (the nav's foot), instead of a bar on every screen. Nothing for anyone
 * who isn't an admin.
 */
function SeatMenuItems({ current }: { current: string }) {
  const { data: me } = useQuery<{ email: string }>({ queryKey: ["/api/admin/me"], retry: false, staleTime: 300_000 });
  const { data: seats = [] } = useQuery<{ email: string; label: string; kind: string }[]>({ queryKey: ["/api/admin/view-as"], enabled: !!me, retry: false, staleTime: 300_000 });
  const [find, setFind] = useState("");
  const { data: found = [] } = useQuery<{ email: string; name: string; show: string }[]>({
    queryKey: ["/api/admin/view-as/search", find],
    queryFn: async () => (await apiRequest("GET", `/api/admin/view-as/search?q=${encodeURIComponent(find.trim())}`)).json(),
    enabled: find.trim().length >= 2,
    staleTime: 30_000,
  });
  const stepInto = async (email: string) => { await apiRequest("POST", "/api/admin/view-as", { email }); window.location.href = "/host/dashboard"; };
  if (!me) return null;
  const others = seats.filter((s) => s.email !== current.trim().toLowerCase());
  const viewingAs = me.email.trim().toLowerCase() !== current.trim().toLowerCase();
  return (
    <>
      <DropdownMenuItem onSelect={() => { window.location.href = "/admin"; }} className={`gap-2 font-semibold ${viewingAs ? "text-[#8a5a00] dark:text-[#F0A71F]" : ""}`} data-testid="seat-admin">
        <ArrowLeft className="h-4 w-4" /> {viewingAs ? "Back to admin" : "Admin"}
      </DropdownMenuItem>
      {(
        <DropdownMenuSub>
          <DropdownMenuSubTrigger className="gap-2" data-testid="seat-menu"><Users className="h-4 w-4" /> View as</DropdownMenuSubTrigger>
          <DropdownMenuSubContent className="max-h-96 w-72 overflow-y-auto">
            <div className="p-1.5" onKeyDown={(e) => e.stopPropagation()}>
              <input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Any podcaster: name, show or email" className="h-9 w-full rounded-lg border border-border bg-background px-3 text-sm" data-testid="seat-search" autoFocus />
            </div>
            {find.trim().length >= 2 && found.filter((f) => f.email !== current.trim().toLowerCase()).map((f) => (
              <DropdownMenuItem key={`f-${f.email}`} onSelect={() => void stepInto(f.email)} className="flex flex-col items-start gap-0.5 py-2" data-testid={`seat-found-${f.email}`}>
                <span className="text-sm font-semibold text-foreground">{f.name}</span>
                <span className="text-xs text-muted-foreground">{f.show ? `${f.show} · ` : ""}{f.email}</span>
              </DropdownMenuItem>
            ))}
            {find.trim().length >= 2 && !found.length && <p className="px-3 py-2 text-xs text-muted-foreground">No one found.</p>}
            {find.trim().length < 2 && others.map((s) => {
              const [name, role] = s.label.split(" · ");
              return (
                <DropdownMenuItem
                  key={s.email}
                  onSelect={() => void stepInto(s.email)}
                  className="flex flex-col items-start gap-0.5 py-2"
                  data-testid={`seat-${s.email}`}
                >
                  <span className="text-sm font-semibold text-foreground">{name}</span>
                  <span className="text-xs text-muted-foreground">{role ? `${role} · ` : ""}{s.email}</span>
                </DropdownMenuItem>
              );
            })}
          </DropdownMenuSubContent>
        </DropdownMenuSub>
      )}
      <DropdownMenuSeparator />
    </>
  );
}

export function LoginCard({ pending, start = false }: { pending: PendingSlotSummary | null; start?: boolean }) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [step, setStep] = useState<"email" | "code">("email");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  // Every sign-in is kept (9 Oct 2026): the "keep me signed in for 30 days" box is gone for now.
  const remember = true;

  // Cloudflare check on the code request — the one form a bot can use to
  // make us send email. Off entirely when the server has no keys.
  const siteKey = useTurnstileSiteKey();
  const [human, setHuman] = useState<string | null>(null);
  const [humanReset, setHumanReset] = useState(0);
  const needsHuman = Boolean(siteKey);
  const [choice] = useState(pricingChoiceWaiting);

  const requestCode = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/host/request-code", { email, turnstileToken: human });
      return res.json();
    },
    onSuccess: () => {
      setStep("code");
      toast({ title: "Check your email", description: "We sent a 6-digit code to sign you in." });
    },
    onError: (err: Error) => toast({ title: "Couldn't send that", description: err.message, variant: "destructive" }),
    // Tokens are single-use, so the widget has to issue a fresh one either way.
    onSettled: () => setHumanReset((n) => n + 1),
  });

  const verifyCode = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/host/verify-code", { email, code, remember });
      return res.json();
    },
    onSuccess: () => {
      // staleTime is Infinity, and the nav fetches /api/host/profile while
      // signed out (returning null). Without clearing those, a returning
      // podcaster lands on the "Set up your show" form instead of their
      // dashboard. Drop every per-account query so they refetch as this user.
      // resetQueries, not removeQueries: removing drops the cache entry but
      // leaves the mounted observers as they were, so /api/host/dashboard kept
      // its signed-out error state, `enabled: !!data` never flipped, and a
      // correct code left you sitting on the code screen until you reloaded.
      // resetQueries refetches the active ones.
      // Every per-account query, not a hand-kept list: the events tab kept the
      // previous account's slots after a sign-out/sign-in and showed the wrong
      // person "Choose a time" for a slot they already held.
      queryClient.resetQueries({ predicate: (q) => String(q.queryKey[0]).startsWith("/api/host") });
      // Sent here from a Radio booth to sign in before uploading (?return=/booth/<id>, with its host link): go back.
      // Only a booth path, so the link can't be used to send someone anywhere else.
      const ret = new URLSearchParams(window.location.search).get("return") ?? "";
      if (/^\/booth\/\d+(\?g=[A-Za-z0-9_-]{1,64})?$/.test(ret)) window.location.assign(ret);
      // Chose a plan on Pricing while signed out: back there, with it still picked.
      backToPricing();
    },
    onError: (err: Error) => toast({ title: "That code didn't work", description: err.message, variant: "destructive" }),
  });

  return (
    <div className="mx-auto mt-10 max-w-md px-4 sm:mt-16">
      {pending && (
        <div className="mb-4 overflow-hidden rounded-2xl border border-[#F0A71F]/50 bg-card" data-testid="banner-pending-slot">
          <div className="flex items-center gap-2 bg-[#F0A71F] px-4 py-2 text-xs font-semibold uppercase tracking-wide text-[#1a1200]">
            <CalendarClock className="h-3.5 w-3.5" /> Step 2 of 3 · Your pick is held
          </div>
          <div className="flex items-center justify-between gap-3 px-4 py-3">
            <div>
              <div className="text-sm font-semibold">{formatDateInZone(pending.start, pending.zone)}</div>
              <div className="tabular-nums text-base font-bold text-primary">
                {formatTimeInZone(pending.start, pending.zone)}–{formatTimeInZone(pending.end, pending.zone)}
              </div>
              <div className="text-xs text-muted-foreground">
                {pending.eventName.trim()} · {zoneLabel(pending.zone)}
              </div>
            </div>
            <Link href="/schedule" className="text-xs text-muted-foreground underline-offset-2 hover:underline">
              Change
            </Link>
          </div>
        </div>
      )}
      <Card>
        <CardHeader>
          <div className="mb-1 flex items-center gap-2 text-primary">
            {step === "email" ? <Mail className="h-4 w-4" /> : <KeyRound className="h-4 w-4" />}
            <CardTitle className="text-base">{pending ? "Enter your email to hold it" : start ? "Create your free account" : "Sign in"}</CardTitle>
          </div>
          {/* Start free and Sign in are the same door — an email and a code —
              so the card says which one they came for. A new account is
              three short steps; saying so up front is what makes the code
              screen read as progress, not a wall. */}
          {start && !pending && (
            <p className="text-xs font-semibold uppercase tracking-wider text-[#8a5a00]" data-testid="text-start-step">
              Step {step === "email" ? 1 : 2} of 4 · {step === "email" ? "Your email" : "Your code"}
            </p>
          )}
          <CardDescription>
            {step === "email"
              ? pending
                ? "No password needed. We'll email you a one-time code, then you'll set up your show once."
                : start
                  ? "No password, no card. We'll email you a 6-digit code, then you'll tell us what you're here for and add your name. About two minutes."
                  : "Enter your email and we'll send you a one-time code. New here? This creates your free account."
              : `Enter the 6-digit code we sent to ${email}.`}
          </CardDescription>
          {choice && !pending && <CardDescription className="[text-wrap:balance]" data-testid="text-pricing-return">Then you'll go back to Pricing, with {PLANS[choice.plan].name} picked.</CardDescription>}
        </CardHeader>
        <CardContent>
          {step === "email" ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (email.trim()) requestCode.mutate();
              }}
              className="flex flex-col gap-3"
              data-testid="form-host-request-code"
            >
              <Label htmlFor="host-email" className="sr-only">
                Email
              </Label>
              <Input
                id="host-email"
                type="email"
                autoFocus
                placeholder="you@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                data-testid="input-host-email"
              />
              {siteKey && <Turnstile siteKey={siteKey} onToken={setHuman} resetSignal={humanReset} />}
              <Button
                type="submit"
                disabled={requestCode.isPending || !email.trim() || (needsHuman && !human)}
                data-testid="button-request-code"
              >
                {requestCode.isPending ? "Sending…" : pending ? "Send my code & hold the slot" : start ? "Send my code" : "Send me a code"}
              </Button>
            </form>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (code.trim()) verifyCode.mutate();
              }}
              className="flex flex-col gap-3"
              data-testid="form-host-verify-code"
            >
              <Label htmlFor="host-code" className="sr-only">
                Code
              </Label>
              <Input
                id="host-code"
                inputMode="numeric"
                autoComplete="one-time-code"
                autoFocus
                placeholder="123456"
                maxLength={12}
                value={code}
                // A pasted "123 456" or "Code: 123456" still works: digits only.
                onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                data-testid="input-host-code"
              />
              <Button type="submit" disabled={verifyCode.isPending || !code.trim()} data-testid="button-verify-code">
                {verifyCode.isPending ? "Checking…" : start ? "Continue" : "Sign in"}
              </Button>
              <button
                type="button"
                className="text-xs text-muted-foreground underline-offset-2 hover:underline"
                onClick={() => {
                  setStep("email");
                  setCode("");
                }}
                data-testid="button-host-use-different-email"
              >
                Use a different email
              </button>
              {/* The code lasts 15 minutes and email can be slow: a way to ask again without starting over. */}
              {siteKey && <Turnstile siteKey={siteKey} onToken={setHuman} resetSignal={humanReset} />}
              <button
                type="button"
                className="text-xs text-muted-foreground underline-offset-2 hover:underline disabled:opacity-50"
                disabled={requestCode.isPending || (needsHuman && !human)}
                onClick={() => requestCode.mutate()}
                data-testid="button-host-resend-code"
              >
                {requestCode.isPending ? "Sending a new code…" : needsHuman && !human ? "Checking you're human…" : "Didn't get it? Send a new code"}
              </button>
            </form>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Dashboard
// ---------------------------------------------------------------------------
/**
 * What the event view says about streaming: one line, read-only.
 *
 * The connect/disconnect controls live in Integrations. Having them in both
 * places meant YouTube appeared twice with the same channel name under it,
 * which reads as a bug even when both are working.
 */
function StreamStatusRow({ onOpen }: { onOpen: () => void }) {
  const { data } = useQuery<{ connected: boolean; channelTitle?: string }>({
    queryKey: ["/api/host/youtube"],
    queryFn: async () => (await apiRequest("GET", "/api/host/youtube")).json(),
  });
  const connected = Boolean(data?.connected);
  return (
    <button
      type="button"
      onClick={onOpen}
      className="flex w-full flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card p-5 text-left shadow-sm transition-colors hover-elevate"
      data-testid="row-stream-status"
    >
      <span className="flex min-w-0 items-start gap-3">
        <span
          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
            connected ? "bg-[#ED1C24]/10 text-[#ED1C24]" : "bg-muted text-muted-foreground"
          }`}
        >
          <Radio className="h-4.5 w-4.5" />
        </span>
        <span className="min-w-0">
          <span className="block text-sm font-semibold text-card-foreground">
            {connected ? `Also going out to your YouTube — ${data?.channelTitle ?? "your channel"}` : "Going out on MilitaryVoices.io only"}
          </span>
          <span className="mt-0.5 block text-sm text-muted-foreground">
            {connected
              ? "We'll open a broadcast on your channel when your slot starts."
              : "Connect your own channel and we'll broadcast there too. Optional — your slot airs either way."}
          </span>
        </span>
      </span>
      <span className="inline-flex shrink-0 items-center gap-1 text-sm font-medium text-primary">
        {connected ? "Change" : "Set it up"} <ChevronRight className="h-3.5 w-3.5" />
      </span>
    </button>
  );
}

/**
 * A section heading you can take a link to.
 *
 * The link icon appears on hover and copies the full address including the
 * tab, so what lands in someone's clipboard opens the right screen scrolled
 * to the right place — rather than the dashboard home with a fragment that
 * matches nothing.
 */
function AnchoredHeading({ id, icon: Icon, label }: { id: string; icon: typeof Radio; label: string }) {
  const { toast } = useToast();
  const href = `${window.location.origin}${window.location.pathname}#${id}`;
  return (
    <h2
      id={id}
      className="group mb-2 mt-10 flex scroll-mt-24 items-center gap-2 text-sm font-semibold uppercase tracking-[0.08em] text-foreground"
    >
      <Icon className="h-4 w-4" /> {label}
      <a
        href={`#${id}`}
        aria-label={`Copy a link to ${label}`}
        title="Copy a link to this section"
        className="opacity-0 transition-opacity focus:opacity-100 group-hover:opacity-60 hover:!opacity-100"
        onClick={(e) => {
          e.preventDefault();
          navigator.clipboard.writeText(href).then(
            () => toast({ title: "Link copied", description: "It opens this tab, scrolled to here." }),
            () => toast({ title: "Couldn't copy that link", variant: "destructive" }),
          );
        }}
        data-testid={`anchor-${id}`}
      >
        <Link2 className="h-3.5 w-3.5" />
      </a>
    </h2>
  );
}

/** Promotion and the green room belong to an event: the way back to its dashboard. */
function BackToEvent({ onGo }: { onGo: (s: "events") => void }) {
  return (
    <button
      type="button"
      onClick={() => onGo("events")}
      className="mb-1 inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline"
      data-testid="button-back-to-event"
    >
      <ArrowLeft className="h-3.5 w-3.5" /> Back to your event
    </button>
  );
}

/** The screens the dashboard nav switches between, and their URLs. */
const SCREENS = ["dashboard", "editProfile", "events", "promotion", "greenroom", "discovery", "verified", "recordings", "integrations", "contacts", "pro", "claim", "cohost", "analytics", "postify", "social", "podcast", "page", "billing", "trash", "studio", "fans", "myevents", "organization", "requests", "opportunities", "calendar", "podcaststats", "travel", "clips", "booking", "guestcalendar", "bookingpage", "findguests", "beguest", "website"] as const;
type Screen = (typeof SCREENS)[number];

/** /host/dashboard/<slug> ⇄ screen. Home has no slug; the rest are lowercase. */
const SCREEN_SLUG: Record<Screen, string> = {
  cohost: "cohost",
  myevents: "my-events",
  organization: "organization",
  requests: "requests",
  opportunities: "opportunities",
  // Rate card (was Analytics), Search profiles (was Discovery), Creator directory (was Verified creators), Guests: the new
  // nav (Andrew, 18 Dec 2026, "Yes, build it"). The old slugs still land, below.
  analytics: "rate-card",
  postify: "postify",
  billing: "billing",
  trash: "recently-deleted",
  studio: "studio",
  fans: "fans",
  social: "social",
  calendar: "calendar",
  podcaststats: "podcast-analytics",
  travel: "travel",
  clips: "clips",
  booking: "guests",
  guestcalendar: "guest-calendar",
  bookingpage: "booking-page",
  findguests: "find-guests",
  beguest: "be-a-guest",
  website: "website",
  podcast: "podcast",
  page: "page",
  greenroom: "green-room",
  discovery: "search-profiles",
  verified: "creator-directory",
  dashboard: "",
  editProfile: "profile",
  events: "events",
  promotion: "promotion",
  // The Library; /recordings still opens it (older links and emails).
  recordings: "library",
  integrations: "integrations",
  contacts: "contacts",
  pro: "pro",
  claim: "claim",
};
const LEGACY_PODCAST_TAB: Record<string, Screen | undefined> = { invite: "booking", guests: "findguests", pitch: "beguest" };
const SLUG_SCREEN = new Map<string, Screen>([
  ...(Object.entries(SCREEN_SLUG) as [Screen, string][]).filter(([, v]) => v).map(([k, v]) => [v, k] as [string, Screen]),
  ["recordings", "recordings"],
  ["rooms", "studio"], // the Studio screen was /host/dashboard/rooms until 21 Nov 2026; old links still land
  // The nav before 18 Dec 2026: old links, emails and bookmarks still land, and the bar shows the new address.
  ["booking", "booking"],
  ["analytics", "analytics"],
  ["discovery", "discovery"],
  ["verified", "verified"],
  ["podcast-analytics", "podcast"], // podcast stats are the Podcast screen's Analytics tab now (opened via OPEN_TAB_KEY below)
]);
export function hostScreenPath(screen: Screen): string {
  const slug = SCREEN_SLUG[screen];
  return slug ? `/host/dashboard/${slug}` : "/host/dashboard";
}


export default function HostDashboard({ tab }: { tab?: string } = {}) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const search = useSearch();
  const [, navigate] = useLocation();
  // The URL is the source of truth for which screen is showing, so a tab can
  // be linked, bookmarked and reached with the browser's back button.
  // The guest tabs on Podcast (?tab=invite|guests|pitch) are Guests pages since 18 Dec 2026: old links land there.
  const oldGuestTab = tab?.toLowerCase() === "podcast" ? LEGACY_PODCAST_TAB[new URLSearchParams(search).get("tab") ?? ""] : undefined;
  const asked: Screen = oldGuestTab || (tab && SLUG_SCREEN.get(tab.toLowerCase())) || "dashboard";
  const { data, isLoading: dashLoading, isError } = useQuery<HostDashboardData>({
    queryKey: ["/api/host/dashboard"],
    retry: false,
  });
  // A screen set aside for now: its old links and bookmarks open the Dashboard, with no message (Andrew via PM, 24 Dec).
  const { hidden, ready: hiddenReady } = useHiddenScreens();
  const mayHide = (HIDEABLE as readonly string[]).includes(asked);
  const isLoading = dashLoading || (mayHide && !hiddenReady);
  const setAside = !!data && hiddenReady && hidden.has(asked);
  const screen: Screen = setAside ? "dashboard" : asked;
  useEffect(() => { if (setAside) navigate("/host/dashboard", { replace: true }); }, [setAside, navigate]);
  // Podcast stats were /podcast-analytics: open the Podcast screen on its Analytics tab (set before it first renders).
  useState(() => { if (tab?.toLowerCase() === "podcast-analytics") { try { sessionStorage.setItem(OPEN_TAB_KEY, "analytics"); } catch { /* fine */ } } return 0; });
  // An old slug (/rooms, /recordings) shows the right screen; put its real address in the bar so the old name never shows.
  useEffect(() => {
    const slug = SCREEN_SLUG[screen];
    if (!tab || !slug) return;
    // The booking page setup sat under Invite a guest (/guests#booking) until 18 Dec; it's in Integrations now.
    // Then in Integrations (#calendar) until 22 Dec; its own page under Guests since (Andrew via PM: "under Guests").
    if (screen === "booking" && window.location.hash === "#booking") { navigate("/host/dashboard/booking-page", { replace: true }); return; }
    // Your invitations was inside Invite a guest until 24 Dec; it's Guest calendar now. The links in emails still open that guest.
    const asked = new URLSearchParams(window.location.search), guest = Number(asked.get("answers") || asked.get("invite"));
    if (screen === "booking" && !oldGuestTab && guest) { navigate(`/host/dashboard/guest-calendar?guest=invite-${guest}`, { replace: true }); return; }
    if (screen === "integrations" && window.location.hash === "#calendar") { navigate("/host/dashboard/booking-page#calendar", { replace: true }); return; }
    if (oldGuestTab) { window.history.replaceState(window.history.state, "", `/host/dashboard/${slug}${window.location.hash}`); return; }
    if (tab.toLowerCase() !== slug) window.history.replaceState(window.history.state, "", `/host/dashboard/${slug}${window.location.search}${window.location.hash}`);
  }, [tab, screen, oldGuestTab, navigate, search]);
  // An admin (in their own seat or viewing as someone): their buttons sit at
  // the top of each screen, not in the nav. Same query SeatSwitcher reads.
  const { data: adminMe } = useQuery<{ email: string }>({ queryKey: ["/api/admin/me"], retry: false, staleTime: 300_000 });
  // The side menu folds to a rail of icons: their choice (kept in this
  // browser), and on its own while editing in Pōstify, for room, until they
  // open it again or stop editing.
  const [editingNow, setEditingNow] = useState(false);
  /** The Go live door's choice: our room, or their own StreamYard/Restream/OBS (20 Nov 2026 mockup). */
  const [liveOpen, setLiveOpen] = useState(false);
  const [editNav, setEditNav] = useState<boolean | null>(null);
  const [navPref, setNavPref] = useState(() => { try { return localStorage.getItem("mv_nav_collapsed") === "1"; } catch { return false; } });
  useEffect(() => {
    const on = (e: Event) => { setEditingNow(Boolean((e as CustomEvent<boolean>).detail)); setEditNav(null); };
    window.addEventListener("mv:editing", on);
    return () => window.removeEventListener("mv:editing", on);
  }, []);
  const navTucked = editingNow ? editNav ?? true : navPref;
  const toggleNav = () => {
    if (editingNow) { setEditNav(!navTucked); return; }
    setNavPref(!navPref);
    try { localStorage.setItem("mv_nav_collapsed", navPref ? "0" : "1"); } catch { /* this visit only */ }
  };
  const [profileDirty, setProfileDirty] = useState(false);
  const [remindEventSetup, setRemindEventSetup] = useState(false);
  // What a new account said it came for, before the profile exists to hold it.
  const [interests, setInterests] = useState<string>(() => {
    try { return localStorage.getItem("mv_interests") ?? ""; } catch { return ""; }
  });
  // Skipped first-time setup for this visit (Andrew, 27 Nov: "they may not want to set up their show immediately, so
  // we need to just skip and go to my dashboard. I'll do it later"). Nothing is saved: the dashboard's first Next step
  // brings them back to the form, and the next visit asks again.
  const [skipped, setSkipped] = useState<boolean>(() => {
    try { return sessionStorage.getItem("mv_setup_skipped") === "1"; } catch { return false; }
  });
  const skipSetup = () => {
    try { sessionStorage.setItem("mv_setup_skipped", "1"); } catch { /* this render only */ }
    setSkipped(true);
    setProfileDirty(false);
    setScreen("dashboard");
  };
  // Which locked door was opened, so the Pro page scrolls to it.
  const [proFeature, setProFeature] = useState<string | undefined>(() => {
    const h = typeof window === "undefined" ? "" : window.location.hash.replace(/^#/, "");
    return ["campaigns", "crm", "studio"].includes(h) ? h : undefined;
  });

  // The nav is buttons, not links, so ProfileForm's own leave-guard (which
  // watches anchors and page unload) never sees these clicks.
  function setScreen(next: Screen) {
    navigate(hostScreenPath(next));
  }
  function goTo(next: Screen) {
    // Podcast stats are the Podcast screen's Analytics tab now (18 Dec 2026).
    if (next === "podcaststats") { try { sessionStorage.setItem(OPEN_TAB_KEY, "analytics"); } catch { /* fine */ } next = "podcast"; }
    if (profileDirty && !window.confirm("You have unsaved changes to your profile. Leave without saving?")) return;
    setProfileDirty(false);
    setScreen(next);
  }
  const [claimIndex, setClaimIndex] = useState<number | null>(null);
  const [pending, setPending] = useState<PendingSlot | null>(() => readPending(search));
  const zone = useMemo(detectLocalTimeZone, []);

  // If the URL carries a new slot pick, adopt it.
  useEffect(() => {
    const p = readPending(search);
    if (p && (p.slotIndex !== pending?.slotIndex || p.eventId !== pending?.eventId)) setPending(p);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);

  const guideName = useGuideName();
  const guide = useGuide();
  const { data: profile, isLoading: profileLoading } = useQuery<ProfileRow | null>({
    queryKey: ["/api/host/profile"],
    retry: false,
    enabled: !!data,
  });

  // Is there anywhere left to stand? Everything a podcaster sets up — their
  // show, their YouTube, their artwork — only means something attached to a
  // slot. With none free and none held, the whole setup is a form leading
  // nowhere, so it switches off rather than inviting the work.
  const { data: featuredSignups } = useQuery<{ slotIndex: number; status: string }[]>({
    queryKey: ["/api/signups", "featured-fill"],
    queryFn: async () => (await apiRequest("GET", "/api/signups")).json(),
  });
  // Just enough to know what's still outstanding for the checklist.
  const { data: hostEvents } = useQuery<{ show: { showName?: string; showFormat?: string; recordingUrl?: string } | null; slotIndex: number | null; event?: { id: number; name: string; closed?: boolean; startAtUtc: string; durationHours: number } }[]>({
    queryKey: ["/api/host/events"],
    queryFn: async () => (await apiRequest("GET", "/api/host/events")).json(),
    enabled: !!data,
  });
  const { data: hostAssets } = useQuery<unknown[]>({
    queryKey: ["/api/host/assets"],
    enabled: !!data,
  });

  const podcastSources = usePodcastSources();
  // Where their hosted shows are live (Apple Podcasts, Spotify…), from each show's Directories tab.
  const listings = useListings();
  const { data: social } = useQuery<SocialStatus>({
    queryKey: ["/api/host/social"],
    retry: false,
    enabled: !!data,
  });
  const socialUpgrade = useSocialUpgrade();

  const { data: cohostBoard } = useQuery<{ blocks: { mine: boolean; takenBy: unknown; yourShow: boolean }[] }>({
    queryKey: ["/api/host/cohost-slots", data?.event.id],
    queryFn: async () => {
      const r = await fetch(`/api/host/cohost-slots/${data!.event.id}`, { credentials: "include" });
      if (!r.ok) throw new Error("no board");
      return r.json();
    },
    enabled: !!data && (data.mySignups.length ?? 0) > 0,
    retry: false,
  });

  // The posting plan, for the number on the command center. Same query the
  // planner makes, so it is cached rather than fetched twice.
  const firstSignupId = data?.mySignups[0]?.id;
  const { data: plan } = useQuery<{ posts: { selected: boolean; status: string | null; postedAt: string | null }[] }>({
    queryKey: ["/api/host/campaign", firstSignupId],
    queryFn: async () => (await apiRequest("GET", `/api/host/campaign?signupId=${firstSignupId}`)).json(),
    enabled: !!firstSignupId,
    retry: false,
  });

  // Whether their own channel is wired up, for the checklist. StreamStatusRow
  // asks the same question lower down; both read the one cached answer.
  const { data: youtube } = useQuery<{ connected: boolean; channelTitle?: string }>({
    queryKey: ["/api/host/youtube"],
    queryFn: async () => (await apiRequest("GET", "/api/host/youtube")).json(),
    retry: false,
    enabled: !!data,
  });

  // Public events list so the held slot can be described before sign-in.
  const { data: events } = useQuery<PublicEvent[]>({ queryKey: ["/api/events"] });
  const featured = (events ?? []).find((e) => e.isFeatured);
  // For the checklist's free-plan steps: SmartLink up, a show hosted, any clips made.
  const { data: bioMine } = useQuery<{ page?: { published?: boolean; handle?: string; brandsOn?: boolean } }>({
    queryKey: ["/api/host/bio"],
    queryFn: async () => (await apiRequest("GET", "/api/host/bio")).json(),
    enabled: !!data,
    staleTime: 60_000,
  });
  const { data: hostingMine } = useQuery<{ shows?: { show?: { id?: number; title?: string; newFeedUrl?: string; archivedAt?: string | null }; episodes?: { status?: string; publishedAt?: string | null }[] }[] }>({
    queryKey: ["/api/host/hosting"],
    queryFn: async () => (await apiRequest("GET", "/api/host/hosting")).json(),
    enabled: !!data,
    staleTime: 60_000,
  });
  // Brands that fit your show: the Brands shortcut is offered only while its launch switch is on for this account.
  const { data: brandsFit } = useQuery<BrandsFit>({ queryKey: BRANDS_FIT_KEY, queryFn: fetchBrandsFit, enabled: !!data, staleTime: 5 * 60_000, retry: false });
  const { data: recsMine } = useQuery<{ clipStatus?: string }[]>({
    queryKey: ["/api/host/recordings"],
    queryFn: async () => (await apiRequest("GET", "/api/host/recordings")).json(),
    enabled: !!data,
    staleTime: 60_000,
  });
  const { data: myEventsList } = useQuery<unknown[]>({
    queryKey: ["/api/host/my-events"],
    queryFn: async () => (await apiRequest("GET", "/api/host/my-events")).json(),
    enabled: !!data,
    staleTime: 60_000,
  });
  // Still to come and still taking people: the only time an event's to-do list belongs on the checklist.
  const eventOpen = !!featured && Date.parse(featured.startAtUtc) + featured.durationHours * 3600_000 > Date.now();
  const eventIsFull =
    !!featured &&
    (featuredSignups ?? []).filter((x) => x.status !== "cancelled").length >=
      totalSlots(featured.durationHours, featured.slotMinutes);
  const noWayIn = eventIsFull && (data?.mySignups.length ?? 0) === 0;

  const pendingEvent: PublicEvent | undefined = useMemo(() => {
    if (!pending) return undefined;
    if (data?.event && (!pending.eventId || data.event.id === pending.eventId)) return data.event;
    return (events ?? []).find((e) => (pending.eventId ? e.id === pending.eventId : e.isFeatured));
  }, [pending, data?.event, events]);

  const pendingSummary: PendingSlotSummary | null = useMemo(() => {
    if (!pending || !pendingEvent) return null;
    const n = totalSlots(pendingEvent.durationHours, pendingEvent.slotMinutes);
    if (pending.slotIndex >= n) return null;
    return {
      eventName: pendingEvent.name,
      start: slotStart(pendingEvent.startAtUtc, pendingEvent.slotMinutes, pending.slotIndex),
      end: slotEnd(pendingEvent.startAtUtc, pendingEvent.slotMinutes, pending.slotIndex),
      zone,
    };
  }, [pending, pendingEvent, zone]);

  function clearPending() {
    setPending(null);
    clearPendingStorage();
    if (window.location.search) window.history.replaceState(null, "", window.location.pathname);
  }

  const connectSocial = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/host/social/connect", { returnTo: window.location.pathname });
      return (await res.json()) as { url: string };
    },
    onSuccess: ({ url }) => {
      window.location.href = url;
    },
    onError: (err: Error) => (isSocialLocked402(err) ? socialUpgrade.open() : toast({ title: "Couldn't open the connection page", description: err.message, variant: "destructive" })),
  });

  const refreshSocial = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/host/social/refresh");
      return (await res.json()) as SocialStatus;
    },
    onSuccess: (result) => {
      queryClient.setQueryData(["/api/host/social"], result);
      queryClient.invalidateQueries({ queryKey: ["/api/host/profile"] });
      queryClient.invalidateQueries({ queryKey: ["/api/signups"] });
      queryClient.invalidateQueries({ queryKey: ["/api/podcasters"] });
      queryClient.invalidateQueries({ queryKey: ["/api/host/dashboard"] });
      toast({
        title: result.accounts.length ? "Social accounts updated" : "No accounts connected yet",
        description: result.accounts.length
          ? `${result.accounts.length} account${result.accounts.length === 1 ? "" : "s"} will show on your card.`
          : "Connect at least one account and we'll add it to your card.",
      });
    },
    onError: (err: Error) => toast({ title: "Couldn't refresh your accounts", description: err.message, variant: "destructive" }),
  });

  /**
   * Scroll to a #section-… anchor once it exists.
   *
   * The browser's own hash scroll fires on load, which on this page is before
   * the dashboard query has come back and the section has rendered — so it
   * lands nowhere and the link looks broken. Polling briefly for the element
   * costs nothing and works whether the data is cached or cold.
   */
  useEffect(() => {
    const id = window.location.hash.replace(/^#/, "");
    if (!id) return;
    const started = Date.now();
    let frame = 0;
    const find = () => {
      const el = document.getElementById(id);
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "start" });
        return;
      }
      if (Date.now() - started < 6000) frame = requestAnimationFrame(find);
    };
    frame = requestAnimationFrame(find);
    return () => cancelAnimationFrame(frame);
  }, [screen, data]);

  // ?tab=integrations from an older link. Every one of these still works; it
  // just lands on the real address now instead of leaving the query string in
  // the bar and the URL disagreeing with the screen.
  useEffect(() => {
    const t = new URLSearchParams(search).get("tab");
    if (!t) return;
    // "fans" was folded into Promotion; old links still land somewhere sane.
    const target: Screen | undefined = t === "fans" ? "promotion" : (SCREENS as readonly string[]).includes(t) ? (t as Screen) : undefined;
    if (target) navigate(hostScreenPath(target), { replace: true });
  }, [search, navigate]);

  // Coming back from the Upload-Post connect page: ?social=connected
  useEffect(() => {
    if (!data) return;
    const params = new URLSearchParams(search);
    if (params.get("social") === "connected") {
      window.history.replaceState(null, "", window.location.pathname);
      refreshSocial.mutate();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search, !!data]);

  // How long this sign-in lasts, said under the address. Thirty days was
  // ticked and people were still being asked for a code the same afternoon;
  // the first step to finding out why is seeing what the browser holds.
  const session = useQuery<{ expiresAt: string; remember: boolean }>({
    queryKey: ["/api/host/session"],
    enabled: !!data,
    retry: false,
  });
  const sessionLine = session.data
    ? session.data.remember
      ? `Signed in until ${new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" }).format(new Date(session.data.expiresAt))}`
      : "Signed in for this visit"
    : null;

  const logout = useMutation({
    mutationFn: async () => apiRequest("POST", "/api/host/logout"),
    onSuccess: () => {
      queryClient.removeQueries({ predicate: (q) => String(q.queryKey[0]).startsWith("/api/host") });
      setScreen("dashboard");
      clearPending();
    },
  });

  const claim = useMutation({
    mutationFn: async (input: { slotIndex: number; eventId?: number }) => {
      if (!data) throw new Error("Not signed in");
      const targetEventId = input.eventId || data.event.id;

      // Check the daytime rule before releasing anything. The server enforces
      // it too, but this path gives up the slot they hold first — a rejection
      // after that would leave them with nothing.
      if (
        targetEventId === data.event.id &&
        isLiveOnlyBlock(
          slotStart(data.event.startAtUtc, data.event.slotMinutes, input.slotIndex),
          slotEnd(data.event.startAtUtc, data.event.slotMinutes, input.slotIndex),
        )
      ) {
        const show = await (await apiRequest("GET", `/api/host/shows/${targetEventId}`)).json();
        if (show?.showFormat === "prerecorded") {
          throw new Error(
            `Slots between ${LIVE_ONLY_LABEL} have to be broadcast live. Pick an evening or overnight time, or switch your show to "Go live" first.`,
          );
        }
      }

      // One slot per podcaster per event: moving to a new time releases the current one first.
      // Only on the same event: mySignups is the featured event's, and booking another
      // event (a MilitaryVoices Radio day) must never give up a slot held there.
      if (targetEventId === data.event.id) {
        for (const held of data.mySignups) {
          await apiRequest("DELETE", `/api/host/signups/${held.id}`);
        }
      }
      const res = await apiRequest("POST", "/api/signups", {
        eventId: targetEventId,
        slotIndex: input.slotIndex,
        timezone: zone,
        invite: readInvite() || undefined,
      });
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/signups"] });
      queryClient.invalidateQueries({ queryKey: ["/api/host/dashboard"] });
      queryClient.invalidateQueries({ queryKey: ["/api/podcasters"] });
      toast({
        title: data && data.mySignups.length > 0 ? "Moved to your new time" : "You're on the schedule",
        description: "This slot is now yours — we'll be in touch before air time.",
      });
      setScreen("dashboard");
      setClaimIndex(null);
      clearPending();
    },
    onError: (err: Error) => {
      queryClient.invalidateQueries({ queryKey: ["/api/host/dashboard"] });
      toast({ title: "Couldn't claim that slot", description: err.message, variant: "destructive" });
      setScreen("dashboard");
      setClaimIndex(null);
      clearPending();
    },
  });

  const release = useMutation({
    mutationFn: async (id: number) => apiRequest("DELETE", `/api/host/signups/${id}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/signups"] });
      queryClient.invalidateQueries({ queryKey: ["/api/host/dashboard"] });
      queryClient.invalidateQueries({ queryKey: ["/api/podcasters"] });
      toast({ title: "Slot released", description: "It's open again for someone else. Pick a new time below whenever you're ready." });
    },
    onError: (err: Error) => toast({ title: "Couldn't release that slot", description: err.message, variant: "destructive" }),
  });

  const loadingProfile = isLoading || (!!data && profileLoading);
  // A profile is about the person, so a name and a photo are what make it
  // complete. The show name moved to the event, and testing for it here sent
  // anyone without one back through first-time setup forever.
  // A name is enough to get in; the photo is a checklist item after, not a
  // wall before the dashboard (6 Oct onboarding audit).
  const hasProfile = !!profile && !!profile.hostName;

  // Signed in with a finished profile and a held slot → jump to confirmation.
  useEffect(() => {
    if (!data || loadingProfile || !pending || !hasProfile) return;
    const taken = data.signups.some((s) => s.slotIndex === pending.slotIndex && s.status !== "cancelled");
    if (taken) {
      const mine = data.mySignups.some((s) => s.slotIndex === pending.slotIndex);
      toast({
        title: mine ? "That slot is already yours" : "That slot was just taken",
        description: mine ? "You're all set." : "Pick another open time below.",
        variant: mine ? "default" : "destructive",
      });
      clearPending();
      return;
    }
    setClaimIndex(pending.slotIndex);
    setScreen("claim");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [!!data, loadingProfile, hasProfile, pending?.slotIndex]);

  // Crew without a show: a producer, say. Their dashboard is not the
  // podcaster's, and it must not ask them for a podcast they do not have.
  const [crewEventId, setCrewEventId] = useState<number | null>(() => {
    try { const v = Number(localStorage.getItem("mv_crew_event") ?? ""); return v || null; } catch { return null; }
  });
  const { data: crew } = useQuery<CrewInfo>({
    queryKey: ["/api/host/crew", crewEventId],
    queryFn: async () => (await apiRequest("GET", `/api/host/crew${crewEventId ? `?eventId=${crewEventId}` : ""}`)).json(),
    enabled: !!data,
    retry: false,
  });

  const { data: cohost } = useQuery<CohostInfo>({
    queryKey: ["/api/host/cohost"],
    queryFn: async () => (await apiRequest("GET", "/api/host/cohost")).json(),
    enabled: !!data,
  });
  // Hooks stay above every early return (7 Oct: these two sat below the signed-out return and blanked the page on sign-out).
  // Brands' requests waiting in their Opportunities (a badge in the menu). Peek doesn't mark them seen.
  const { data: oppsPeek } = useQuery<{ seen: boolean; status: string }[]>({
    queryKey: ["/api/host/opportunities", "peek"],
    queryFn: async () => (await apiRequest("GET", "/api/host/opportunities?peek=1")).json(),
    enabled: !!data && hasProfile && pathOf(profile?.interests) !== "brand",
    refetchInterval: 120_000,
  });
  // Discovery is a paid tool for creators (7 Oct): on Growth it shows Upgrade instead.
  const { data: discoverMe } = useQuery<{ locked?: boolean; verifiedLocked?: boolean; free?: FreeState | null }>({
    queryKey: ["/api/discover/me"],
    queryFn: async () => (await apiRequest("GET", "/api/discover/me")).json(),
    enabled: !!data && hasProfile,
    staleTime: 60_000,
  });
  // Your Discovery: their own profile as brands see it, the first card on the home screen (a cache-only peek on load).
  const [myDiscOpen, setMyDiscOpen] = useState(false);
  const yourDiscovery = useYourDiscoveryCard({ enabled: !!data && hasProfile && screen === "dashboard", onOpen: () => setMyDiscOpen(true), onConnect: () => goTo("integrations") });
  // "Do you already use an AI?" was skipped this visit. Every hook stays above the signed-out return below: a hook
  // after it made a signed-out visit render fewer hooks and go blank (React #300, 29 Nov).
  const [aiSkipped, setAiSkipped] = useState(() => { try { return sessionStorage.getItem("mv_ai_skip") === "1"; } catch { return false; } });
  if (isError) {
    return (
      <div className="min-h-screen">
        <NavBar />
        <LoginCard pending={pendingSummary} start={typeof window !== "undefined" && new URLSearchParams(window.location.search).has("start")} />
      </div>
    );
  }

  const slots = data
    ? Array.from({ length: totalSlots(data.event.durationHours, data.event.slotMinutes) }, (_, i) => {
        const start = slotStart(data.event.startAtUtc, data.event.slotMinutes, i);
        const end = slotEnd(data.event.startAtUtc, data.event.slotMinutes, i);
        const signup = data.signups.find((s) => s.slotIndex === i && s.status !== "cancelled");
        return { index: i, start, end, signup };
      })
    : [];
  const openSlots = slots.filter((s) => !s.signup);
  const selectedSlot = slots.find((s) => s.index === claimIndex);
  const cohostHours = cohost?.isCohost ? (cohost.hours?.length ?? 0) + ((cohost.shared?.length ?? 0) > 0 ? 1 : 0) : 0;
  // A co-host with no show of their own gets the co-host dashboard as their
  // dashboard. One who is also on the lineup gets it as a door in the nav.
  // After the event (8 Oct), crew and co-host dashboards give way to the person's own.
  const eventOver = (e?: { startAtUtc: string; durationHours: number }) => !!e && Date.parse(e.startAtUtc) + (e.durationHours + 12) * 3600_000 < Date.now();
  const crewLive = !!crew?.isCrew && !crew.over;
  const cohostOnly = !!data && !loadingProfile && !!cohost?.isCohost && !eventOver(cohost.event) && data.mySignups.length === 0 && !crewLive;
  const onTeamForGreenRoom = Boolean(crew?.isCrew || cohost?.isCohost);
  const crewMode = !!data && !loadingProfile && !hasProfile && crewLive;
  const inSetup = !!data && !loadingProfile && !hasProfile && !crewMode && !skipped;
  /** Past setup, or skipped it for now: the dashboard with its nav. */
  const ready = hasProfile || (skipped && !crewMode);
  /** No profile yet: the profile form is the first-time setup form, whether they're in setup or came back to it. */
  const firstTime = !hasProfile;
  const guideStep = guideOffered(guide) && hasProfile && !inSetup && !crewMode && screen === "dashboard";
  // Then, for a new account only (aiAsk: made since 29 Nov and not answered), "Do you already use an AI?". Skip hides
  // it for this visit; it can come back on a later one (aiSkipped is above the signed-out return).
  const aiStep = !guideStep && !aiSkipped && !!(profile as { aiAsk?: boolean } | null | undefined)?.aiAsk && hasProfile && !inSetup && !crewMode && screen === "dashboard";
  // Who's signed in, for the account menu (the nav's foot on a computer, the header on a phone).
  // The show this account has now: its hosted show (one that isn't moving away), so a move or a rename shows in the
  // account card and the greeting without anyone editing the profile's own show name (Andrew, 23 Nov: "the profile
  // title is still not changing").
  // With two or more shows, the one their SmartLink is for (Riccoh, 21 Dec: the card said Devil Dawg, his SmartLink is
  // The Warriors' Voice): the title that matches the profile's show name, give or take "The", apostrophes and spacing.
  const ownShows = (hostingMine?.shows ?? []).filter((h) => h.show?.title && !h.show.newFeedUrl);
  const linkShow = smartLinkShow(ownShows.map((h) => ({ ...h, title: h.show!.title })), profile?.podcastName);
  const showName = linkShow?.show?.title?.trim() || profile?.podcastName || "";
  const account = data ? {
    name: showName || profile?.hostName || data.email,
    email: data.email,
    photo: profile?.photoUrl ? resolveUploadUrl(profile.photoUrl) : "",
    onSignOut: () => logout.mutate(),
    admin: <SeatMenuItems current={data.email} />,
  } : undefined;

  // Signed in, past setup: this is a workspace, not a page of the website.
  // The public nav is for people deciding whether to take part; somebody who
  // has already taken a slot just loses a band of screen to it.
  const workspace = !!data && ready && !inSetup;
  /** Bought (or was given) a plan before setting up: Plan & billing still opens, so they can see it, change it or cancel (Andrew, 23 Dec). */
  const setupBilling = inSetup && screen === "billing";
  /** The welcome step: "Which one sounds like you?" */
  const welcomeStep = inSetup && !setupBilling && !pending && !profile?.interests && !interests;
  const newOpps = (oppsPeek ?? []).filter((o) => o.status === "new").length;
  // Growth creators have a free taste of Discovery now (3 searches, 3 full profiles): open, with its counter.
  const discoveryLocked = Boolean(discoverMe?.locked) && !discoverMe?.free;
  const verifiedLocked = Boolean(discoverMe?.verifiedLocked);
  const eventsCountNav = (hostEvents ?? []).filter((e) => e.slotIndex != null && (!e.event || Date.now() < new Date(e.event.startAtUtc).getTime() + e.event.durationHours * 3600_000)).length;
  // Set up for an event but with no time on it (never picked, or given up): the way back to its open times (Help via PM, 23 Dec).
  const eventsNoTime = (hostEvents ?? []).flatMap((e) => (e.slotIndex == null && e.show?.showName && e.event && !e.event.closed && Date.now() < new Date(e.event.startAtUtc).getTime() + e.event.durationHours * 3600_000 ? [{ id: e.event.id, name: e.event.name }] : []));
  // Which path they came in on (podcaster, creator, planner): the dashboard follows it.
  const path = pathOf(profile?.interests || interests);
  const checklistState = {
    hasShow: !!hostEvents?.some((e) => !!e.show?.showName),
    hasSlot: (data?.mySignups.length ?? 0) > 0,
    slotsOpen: !eventIsFull,
    hasAccounts: (social?.accounts?.length ?? 0) > 0,
    hasMaterials: (hostAssets?.length ?? 0) > 0 || Boolean(profile?.mediaAnswered),
    hasYouTube: Boolean(youtube?.connected),
    hasPhoto: Boolean(profile?.photoUrl),
    hasSmartLink: Boolean(bioMine?.page?.published),
    hasPodcast: (hostingMine?.shows?.length ?? 0) > 0,
    hasClips: (recsMine ?? []).some((r) => r.clipStatus === "done"),
    interests: profile?.interests || interests,
    hasProfile,
    eventOpen,
    hasOwnEvent: (myEventsList?.length ?? 0) > 0,
    openToBrands: Boolean(profile?.openToBrands),
    discoveryLocked,
    discoveryHidden: hidden.has("discovery"),
  };
  const checklistNav = {
    onGoEvents: () => goTo("events"),
    onGoIntegrations: () => goTo("integrations"),
    onGoPromotion: () => goTo("promotion"),
    onGoProfile: () => goTo("editProfile"),
    onGoPage: () => goTo("page"),
    onGoPodcast: () => goTo("podcast"),
    onGoDiscovery: () => goTo("discovery"),
    onGoPostify: () => goTo("postify"),
    onGoMyEvents: () => goTo("myevents"),
  };

  return (
    <div className="min-h-screen">
      {/* Signed in is the rule, not "finished setting up": somebody mid-setup
          is no more a visitor deciding whether to take part than somebody with
          a slot, and the band of public links costs them the same screen. */}
      {!data && <NavBar />}
      {/* Wide, like the admin: with a column of nav on the left, 1152px left
          the page itself narrower than a phone in landscape. */}
      {/* On a phone the tab bar sits at the bottom: room under the page so it never hides the end of it. */}
      <div className={workspace ? "px-4 pb-[calc(8.5rem+env(safe-area-inset-bottom))] pt-5 sm:px-6 lg:p-0" : "mx-auto max-w-[1560px] px-4 py-10 sm:px-6"}>
        {workspace ? (
          /* One line: the mark, who you are, and the way out. The page title
             is gone because the highlighted tab below already says
             "Integrations" — printing it twice, with the address bar saying it
             a third time, was three answers to a question nobody asked. */
          /* A navy bar across the top, the same navy as the nav and the
             command card, so the page is one frame: the mark on the left,
             who you are and the way out on the right. */
          /* No header bar on a computer: the mark heads the nav column, and
             who you are, View as and Sign out sit on the dashboard's own card
             (and the account card). A phone has no column, so it keeps one
             slim line. */
          null
        ) : (
          <div className={`flex items-start justify-between gap-4 ${setupBilling ? "mx-auto mb-8 max-w-3xl" : welcomeStep ? "mx-auto mb-8 max-w-6xl" : ""}`}>
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-foreground">
                {crewMode
                  ? "Crew"
                  : cohostOnly || screen === "cohost"
                    ? "Co-host"
                    : inSetup
                      ? welcomeStep || setupBilling
                        ? "Your account"
                        : pending || isPodcaster(profile?.interests || interests) ? "Set up your show" : "Set up your profile"
                      : "Your dashboard"}
              </h1>
              {data && (
                <p className="mt-1 text-sm text-muted-foreground">
                  {/* Four steps, counted the same on every screen: email, code, what you're here for, your name. */}
                  {inSetup && !setupBilling ? (welcomeStep ? "Step 3 of 4 · " : "Step 4 of 4 · ") : ""}
                  Signed in as {data.email}
                </p>
              )}
              {data && <div className="mt-2"><SeatSwitcher current={data.email} /></div>}
            </div>
            {data && (
              <Button
                variant="outline"
                size="sm"
                className="gap-1.5 rounded-full"
                onClick={() => logout.mutate()}
                disabled={logout.isPending}
                data-testid="button-host-logout"
              >
                <LogOut className="h-3.5 w-3.5" />
                Sign out
              </Button>
            )}
          </div>
        )}

        {/* A celebration waiting for them (bonus credits): pops up on any screen. */}
        {data && ready && !inSetup && <HostNotice />}
        {/* The nav down the left, like the admin's, with the page beside it.
            Hidden during first-time setup, where there is only one thing to
            do. */}
        <div className={data && ready && !inSetup ? (navTucked ? "lg:grid lg:grid-cols-[72px_minmax(0,1fr)]" : "lg:grid lg:grid-cols-[264px_minmax(0,1fr)]") : ""}>
        {data && ready && !inSetup && (
          <div className="contents">
          <HostNav
            path={path}
            hostsShow={(hostingMine?.shows?.length ?? 0) > 0}
            opportunities={newOpps}
            discoveryLocked={discoveryLocked}
            verifiedLocked={verifiedLocked}
            hidden={hidden}
            collapsed={navTucked}
            onToggle={toggleNav}
            screen={screen === "claim" ? "dashboard" : screen}
            // Only events they're actually on and that haven't happened yet (7 Oct: a "1" showed for an event they'd never joined).
            eventsCount={eventsCountNav}
            contactsCount={data?.contacts?.length ?? 0}
            pathFor={(sc) => hostScreenPath(sc)}
            onGo={(sc, feature) => { setProFeature(feature); goTo(sc); }}
            feature={proFeature}
            proOpen
            cohostHours={cohostHours}
            account={account}
          />
          </div>
        )}
        {/* Top-justified: whatever the screen is, it starts level with the
            top of the nav, not a band of white below it. */}
        <div className={`min-w-0 [&>*:first-child]:mt-0 [&>.mv-top+*]:mt-0 ${workspace ? "lg:mx-auto lg:w-full lg:max-w-[1440px] lg:px-8 lg:pb-36 lg:pt-6" : ""}`}>
        {/* No bar across the top (Andrew, 23 Nov: "remove the MilitaryVoices logo at top left and pull the page
            up"): credits, help and the account sit at the right of whatever the page's title line is, floated so
            the title row makes room for them. Phones keep credits and the account; Help is under More. */}
        {workspace && (
          <div className="mv-top float-right ml-3 mt-0.5 flex items-center gap-1 lg:ml-4 lg:mt-2 lg:gap-1.5" data-testid="topbar">
            {/* Home only: the tour sits in this row, left of credits (Andrew via PM, 23 Nov: it had dropped to a line of its own). */}
            {screen === "dashboard" && !guideStep && <button type="button" onClick={() => showGuide(homeTour(guideName))} className="mr-2 hidden whitespace-nowrap text-sm font-semibold text-[#053877] hover:underline dark:text-[#8ab4f8] sm:inline" data-testid="todo-tour">Show me around</button>}
            <NavCredits variant="pill" />
            <Tooltip>
              <TooltipTrigger asChild><a href="/help" aria-label="Help" className="hidden h-10 w-10 items-center justify-center rounded-full text-foreground/70 hover:bg-muted hover:text-foreground lg:flex"><CircleHelp className="h-5 w-5" /></a></TooltipTrigger>
              <TooltipContent side="bottom" className="text-xs">Help</TooltipContent>
            </Tooltip>
            {account ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button type="button" aria-label="Your account" className="ml-0.5 rounded-full p-0.5 hover:ring-2 hover:ring-[#053877]/25" data-testid="topbar-account"><AccountAvatar account={account} light /></button>
                </DropdownMenuTrigger>
                <AccountMenuContent account={account} onGo={(sc) => goTo(sc)} side="bottom" align="end" />
              </DropdownMenu>
            ) : (
              <Button variant="outline" size="sm" className="shrink-0 gap-1.5 rounded-full" onClick={() => logout.mutate()} disabled={logout.isPending} aria-label="Sign out" data-testid="button-host-logout">
                <LogOut className="h-3.5 w-3.5" />
              </Button>
            )}
          </div>
        )}
        {/* Back to admin and View as, top right of the page (the dashboard
            has them on its own dark card). */}


        {loadingProfile ? (
          <div className="mt-8 space-y-4">
            <Skeleton className="h-24 w-full rounded-xl" />
            <Skeleton className="h-48 w-full rounded-xl" />
          </div>
        ) : !data ? null : guideStep ? (
          // Once, after sign-up: pick an AI guide (or skip). Only while the server offers it.
          <section className="mt-6"><GuideStep /></section>
        ) : aiStep ? (
          <section className="mt-6"><AiToolsStep onDone={() => { try { sessionStorage.setItem("mv_ai_skip", "1"); } catch { /* private window */ } setAiSkipped(true); }} /></section>
        ) : (cohostOnly || screen === "cohost") && cohost?.isCohost ? (
          <section className="mt-6">
            <CohostDashboard info={cohost} onBack={cohostOnly ? undefined : () => goTo("dashboard")} />
          </section>
        ) : crewMode && crew ? (
          <section className="mt-6">
            <CrewDashboard
              crew={crew}
              cohost={cohost}
              email={data.email}
              onPickEvent={(id) => {
                setCrewEventId(id);
                try { localStorage.setItem("mv_crew_event", String(id)); } catch { /* fine */ }
              }}
            />
          </section>
        ) : setupBilling ? (
          <>
            <PlanBilling />
            <p className="mx-auto mt-6 max-w-3xl text-sm">
              <button type="button" onClick={() => goTo("dashboard")} className="font-semibold text-[#053877] hover:underline dark:text-[#8ab4f0]" data-testid="billing-finish-setup">Finish setting up your account</button>
            </p>
          </>
        ) : welcomeStep ? (
          // A new account, not arriving through a time on the schedule: ask
          // what they came for before asking about a show they may not have.
          <IntentPicker
            onDone={(picked) => {
              const v = picked.join(",");
              setInterests(v);
              try { localStorage.setItem("mv_interests", v); } catch { /* private window */ }
            }}
          />
        ) : inSetup && !pending && pathOf(profile?.interests || interests) === "brand" ? (
          // A brand or agency: who they are, then straight to finding creators.
          <BrandSetup onDone={() => goTo("dashboard")} />
        ) : inSetup || screen === "editProfile" ? (
          <section className="mt-6">
            {firstTime && (
              <div className="mb-6 max-w-2xl">
                <p className="text-sm text-muted-foreground">
                  {pending || isPodcaster(profile?.interests || interests)
                    ? "Tell us about you and your show once. Your directory card is built from these details, and it goes with you to every event you join."
                    : "Tell us about you once. Your directory card is built from these details — it's how organizers find you and invite you."}
                </p>
                {/* The way out for now (Andrew, 27 Nov). Not while they're booking a time they picked: that needs the form. */}
                {inSetup && !pending && (
                  <button type="button" onClick={skipSetup} className="mt-2 whitespace-nowrap text-sm font-semibold text-[#053877] underline underline-offset-4 hover:text-[#0a4a99] dark:text-[#8ab4f8]" data-testid="setup-skip">
                    Skip — go to my dashboard
                  </button>
                )}
              </div>
            )}
            {!firstTime && hasProfile && profile && <DirectoryListing hidden={!!profile.directoryHidden} hasPhoto={!!profile.photoUrl?.trim()} />}
            <ProfileForm
              interests={profile?.interests || interests || (pending ? "events" : "")}
              email={data.email}
              variant={firstTime ? "setup" : "profile"}
              profile={hasProfile ? (profile ?? null) : null}
              pendingSlot={firstTime ? pendingSummary : null}
              onDirtyChange={setProfileDirty}
              onSaved={async (next) => {
                if (firstTime && pending) {
                  // Setup asks about the show in the same pass, but the show
                  // belongs to the event — so write that record before
                  // claiming, or the claim has no show to attach to.
                  try {
                    const fresh = await (await apiRequest("GET", "/api/host/profile")).json();
                    const eventId = pending.eventId || (await (await apiRequest("GET", "/api/events")).json())[0]?.id;
                    const fd = new FormData();
                    fd.append("showName", fresh?.podcastName ?? "");
                    fd.append("showFormat", fresh?.showFormat || "live");
                    fd.append("recordingUrl", fresh?.recordingUrl ?? "");
                    fd.append("introStyle", fresh?.introStyle || "virtual");
                    await apiUpload("PUT", `/api/host/shows/${eventId}`, fd);
                  } catch (err) {
                    toast({
                      title: "Couldn't set up your show",
                      description: (err as Error).message,
                      variant: "destructive",
                    });
                    return;
                  }
                  claim.mutate({ slotIndex: pending.slotIndex, eventId: pending.eventId || undefined });
                  return;
                }
                setProfileDirty(false);
                try { localStorage.removeItem("mv_interests"); } catch { /* fine */ }
                const want = profile?.interests || interests;
                let startShow = false;
                try { startShow = localStorage.getItem("mv_start_show") === "1"; localStorage.removeItem("mv_start_show"); } catch { /* fine */ }
                if (firstTime && startShow) {
                  // Their podcast isn't out yet: free hosting is the next step.
                  setScreen("podcast");
                } else if (firstTime && pathOf(want) === "planner") {
                  // An event planner's next step is their own event.
                  setScreen("myevents");
                } else if (firstTime && !eventOpen) {
                  // No event coming up: the button said "go to my dashboard", and
                  // its checklist (built from what they came for) is the next step.
                  setScreen("dashboard");
                } else if (firstTime && want && !/\bevents\b/.test(want)) {
                  // Land where they said they were going.
                  if (/\bgrow\b/.test(want)) setScreen("integrations");
                  else if (/\bdiscover\b/.test(want)) navigate("/discover");
                  else setScreen("dashboard");
                } else if (firstTime && next === "events") {
                  setScreen("events");
                } else if (firstTime) {
                  // They chose to stop here, but a profile alone gets nobody
                  // on air — say so once, with the way there.
                  setScreen("dashboard");
                  setRemindEventSetup(true);
                } else {
                  setScreen("dashboard");
                }
              }}
              onCancel={hasProfile || skipped ? () => setScreen("dashboard") : undefined}
              eventOpen={eventOpen}
            />
          </section>
        ) : screen === "recordings" ? (
          <RecordingsScreen socialAccounts={profile?.socialAccounts} />
        ) : screen === "integrations" ? (
          <IntegrationsScreen
            social={social}
            profile={profile}
            onConnectSocial={() => connectSocial.mutate()}
            connecting={connectSocial.isPending}
            onRefreshSocial={() => refreshSocial.mutate()}
            refreshing={refreshSocial.isPending}
            onOpenLibrary={() => goTo("recordings")}
            onOpenPodcastStats={() => goTo("podcaststats")}
            youtubeLocked={noWayIn}
          />
        ) : screen === "billing" ? (
          <PlanBilling />
        ) : screen === "trash" ? (
          <RecentlyDeleted />
        ) : screen === "studio" ? (
          <StudioHome />
        ) : screen === "fans" ? (
          <FanEmails />
        ) : screen === "postify" ? (
          <PostStudio />
        ) : screen === "clips" ? (
          <ClipsScreen />
        ) : screen === "social" ? (
          <SocialScreen view="social" />
        ) : screen === "booking" ? (
          <GuestsScreen view="invite" onInvite={() => goTo("booking")} />
        ) : screen === "guestcalendar" ? (
          <GuestsScreen view="calendar" onInvite={() => goTo("booking")} />
        ) : screen === "bookingpage" ? (
          <GuestsScreen view="booking" onInvite={() => goTo("booking")} />
        ) : screen === "findguests" ? (
          <GuestsScreen view="find" onInvite={() => goTo("booking")} />
        ) : screen === "website" ? (
          <WebsiteEditor onBilling={() => goTo("billing")} />
        ) : screen === "beguest" ? (
          <GuestsScreen view="be" onInvite={() => goTo("booking")} />
        ) : screen === "travel" ? (
          <Travel serviceStatus={profile?.serviceStatus} />
        ) : screen === "calendar" ? (
          <SocialScreen view="calendar" />
        ) : screen === "podcast" ? (
          <PodcastHosting />
        ) : screen === "myevents" ? (
          <MyEvents inCount={eventsCountNav} onOpenIn={() => goTo("events")} noTime={eventsNoTime} onPickTime={(id) => { try { sessionStorage.setItem("mv_open_event", String(id)); } catch { /* private window */ } goTo("events"); }} />
        ) : screen === "requests" ? (
          <BrandRequests />
        ) : screen === "opportunities" ? (
          <Opportunities />
        ) : screen === "organization" ? (
          <MyOrganization defaultKind={path === "planner" ? "organizer" : "brand"} />
        ) : screen === "page" ? (
          <BioBuilder />
        ) : screen === "analytics" ? (
          <section className="mt-6 space-y-8">
            <MyAnalytics onConnect={() => goTo("integrations")} socialSection={<SocialScreen view="analytics" />} navLeft />
          </section>
        ) : screen === "pro" ? (
          <ProScreen feature={proFeature} />
        ) : screen === "contacts" ? (
          <ContactsScreen contacts={data?.contacts ?? []} />
        ) : (screen === "discovery" && discoveryLocked) || (screen === "verified" && (discoveryLocked || verifiedLocked)) ? (
          <DiscoveryUpgrade which={screen} onPlans={screen === "discovery"} onUpgrade={() => goTo("billing")} />
        ) : screen === "discovery" ? (
          <Discover embedded part="search" />
        ) : screen === "verified" ? (
          <section>
            {/* What this page is for (7 Oct: "Select" and "Add to a list" said nothing on their own). */}
            <div className="mt-6 max-w-3xl">
              <h1 className="text-2xl font-bold tracking-tight">Creator directory</h1>
              <p className="mt-1 text-sm text-muted-foreground [text-wrap:pretty]">Military and veteran podcasters and creators on MilitaryVoices that our team has checked. Check the ones you'd like to work with and <b>Add to a list</b> to keep them together. Open anyone to see their audience, then <b>Request an intro</b>: we put you in touch, with their say-so.</p>
            </div>
            <Discover embedded part="verified" />
          </section>
        ) : screen === "greenroom" ? (
          <>
            <BackToEvent onGo={goTo} />
            <GreenRoomScreen />
          </>
        ) : screen === "promotion" ? (
          <>
            <BackToEvent onGo={goTo} />
            <PromotionScreen contacts={data.contacts} />
          </>
        ) : screen === "events" ? (
          <>
          <EventSettings
            onOpenPromotion={() => goTo("promotion")}
            onOpenGreenRoom={() => goTo("greenroom")}
            profilePhotoUrl={profile?.photoUrl}
            onPickSlot={() => {
              setScreen("dashboard");
              setTimeout(
                () => document.getElementById("pick-slot")?.scrollIntoView({ behavior: "smooth", block: "start" }),
                60,
              );
            }}
          >
            {(entry) => (
              <>
            {/* One long scroll made everything read as the same thing. The work
                actually falls into three moments: before the day, on the day,
                and after — so the dashboard says so. */}
                {profile && entry.slotIndex != null && (
                  <div className="mt-6 flex flex-col gap-4">
                    {/* No wrapper: the panel was titled "Show materials" and
                        the section inside it "Media", which is two names for
                        one thing. ShowMaterials carries its own headings. */}
                    {/* The YouTube row moved out. Whether their slot also goes
                        to their own channel is an Integrations question, and
                        having it here too meant one setting with two homes. */}
                    {/* Their guests: each with their own link into the green room. */}
                    {entry.signupId != null && (entry.show?.showFormat ?? profile.showFormat) !== "prerecorded" && (
                      <section id="your-guests" className="rounded-2xl border border-border bg-card p-5 shadow-sm"><GuestsEditor signupId={entry.signupId} /></section>
                    )}
                    <ShowMaterials profile={profile} showFormat={entry.show?.showFormat} interviewNeed={entry.show?.interviewNeed} />
                  </div>
                )}

                {/* The guide card used to sit here. Two prompts at the foot
                    of the page competed, and the one that matters is the one
                    that moves them on to promotion — /prepare is still linked
                    from the FAQ and the emails. */}
              </>
            )}
          </EventSettings>
          </>
        ) : screen === "claim" && selectedSlot ? (
          <section className="mt-8 max-w-xl">
            <button
              type="button"
              onClick={() => {
                setScreen("dashboard");
                setClaimIndex(null);
                clearPending();
              }}
              className="mb-4 flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
              data-testid="button-back-to-dashboard"
            >
              <ArrowLeft className="h-3.5 w-3.5" /> Back to dashboard
            </button>
            <h2 className="mb-1 flex items-center gap-2 text-lg font-semibold text-foreground">
              <Radio className="h-5 w-5 text-primary" />
              Claim this slot
            </h2>
            <p
              className={`tabular-nums text-sm text-muted-foreground ${
                isLiveOnlyBlock(selectedSlot.start, selectedSlot.end) ? "mb-2" : "mb-6"
              }`}
            >
              {formatDateInZone(selectedSlot.start, zone)}, {formatTimeInZone(selectedSlot.start, zone)}–
              {formatTimeInZone(selectedSlot.end, zone)} · {zoneLabel(zone)}
            </p>
            {isLiveOnlyBlock(selectedSlot.start, selectedSlot.end) && (
              <p className="mb-6 text-sm text-muted-foreground" data-testid="text-live-only-notice">
                This is a daytime slot. Everything between {LIVE_ONLY_LABEL} is broadcast live — a recorded episode
                can only go in an evening or overnight time.
              </p>
            )}

            <div className="rounded-xl border border-border bg-card p-5">
              <div className="flex items-center gap-4">
                {profile?.photoUrl && (
                  <img src={resolveUploadUrl(profile.photoUrl)} alt="" className="h-16 w-16 shrink-0 rounded-full object-cover" />
                )}
                <div>
                  <p className="font-semibold text-card-foreground">{profile?.podcastName}</p>
                  <p className="text-sm text-muted-foreground">{profile?.hostName}</p>
                </div>
              </div>
              {data.mySignups.length > 0 && (
                <p className="mt-4 rounded-lg border border-[#F0A71F]/50 bg-[#F0A71F]/10 p-3 text-sm text-foreground" data-testid="text-swap-notice">
                  You currently hold{" "}
                  {data.mySignups.map((m) => {
                    const st = slotStart(data.event.startAtUtc, data.event.slotMinutes, m.slotIndex);
                    return `${formatDateInZone(st, zone)} · ${formatTimeInZone(st, zone)}`;
                  }).join(", ")}
                  . Confirming moves you to this time and releases that one.
                </p>
              )}
              <p className="mt-4 text-sm text-muted-foreground">
                We'll use the details from your podcaster profile for this slot. Need to change something first?{" "}
                <button type="button" onClick={() => setScreen("editProfile")} className="text-primary underline-offset-2 hover:underline">
                  Open profile settings
                </button>
                .
              </p>
              <Button
                className="mt-5"
                onClick={() => claimIndex !== null && claim.mutate({ slotIndex: claimIndex, eventId: pending?.eventId || undefined })}
                disabled={claim.isPending}
                data-testid="button-confirm-claim"
              >
                {claim.isPending ? "Claiming…" : data.mySignups.length > 0 ? "Move to this slot" : "Confirm & claim slot"}
              </Button>
            </div>
          </section>
        ) : (
          <>
            {path === "brand" ? (
              <BrandHome firstName={(profile?.hostName || "").trim().split(/\s+/)[0] || "there"} goTo={(sc) => goTo(sc)} search={!hidden.has("discovery")} />
            ) : (() => {
              const mySlot = data.mySignups.length > 0
                ? {
                    start: slotStart(data.event.startAtUtc, data.event.slotMinutes, data.mySignups[0].slotIndex),
                    end: slotEnd(data.event.startAtUtc, data.event.slotMinutes, data.mySignups[0].slotIndex),
                  }
                : null;
              // The team and the co-hosts get the door too, slot or not —
              // Riccoh hosts the day without a booking of his own.
              const greenRoomHref = data.mySignups.length > 0 || onTeamForGreenRoom
                ? data.event.isFeatured === false && data.event.slug ? `/event/${data.event.slug}/studio` : "/green-room"
                : null;
              const blocks = cohostBoard?.blocks ?? [];
              const cohost = blocks.length
                ? { open: blocks.filter((b) => !b.takenBy && !b.mine).length, mine: blocks.filter((b) => b.mine).length, total: blocks.length }
                : null;
              return (
                <>
                  {/* The home page, after Clay's (28 Oct): a light greeting with one ask box, the accounts with
                      their faces (Andrew likes them across the top), four doors, then Coming up and Your files as
                      quiet rows. The navy and gold slabs it replaced made every block shout. */}
                  <HomeTour ready name={guideName} />
                  <CommandCenter
                    firstName={(profile?.hostName || "").trim().split(/\s+/)[0] || ""}
                    email={data.email}
                    photoUrl={profile?.photoUrl ?? ""}
                    podcastName={showName}
                  />
                  <div className="mt-5">
                    {/* Nothing connected yet: the networks greyed out in the same row, each one a door to connecting it;
                        the first connection replaces them with what's really connected (Andrew, 21 Nov). The podcast
                        chip opens the podcast itself, not its downloads. */}
                    {/* Free accounts: the 30 days of posting under the header; once they're over, connecting opens the plans
                        (connected accounts still show their numbers). Scale and Pro see none of it. */}
                    <ConnectedAccountsStrip
                      accounts={social?.configured ? social.accounts ?? [] : []}
                      ghosts={social ? ["instagram", "facebook", "youtube", "tiktok", "linkedin"] : undefined}
                      onManage={() => goTo("integrations")}
                      onConnect={socialLocked(social?.trial) ? socialUpgrade.open : undefined}
                      note={<SocialTrialLine trial={social?.trial} onUpgrade={socialUpgrade.open} />}
                      extra={<><PodcastChips onOpen={() => goTo("podcast")} hostName={profile?.hostName} /><ListingChips /></>}
                      extraCount={podcastSources.length + listings.length}
                    />
                    {socialUpgrade.dialog}
                  </div>
                  {/* Someone added them to a brand's, agency's or organizer's team. */}
                  <OrgInvites compact />
                  {/* Shortcuts: their next step in front, then the ones they picked (five by default, five across on a computer). */}
                  {(() => {
                    const step = buildSteps(checklistState, checklistNav).filter((x) => !x.done)[0];
                    const hosted = podcastSources.some((p) => p.source === "militaryvoices");
                    // Shortcuts (Andrew, 24 Nov): Your Discovery, Podcast, Episodes, Go live, Pōstify across the top; SmartLink and
                    // "Add a shortcut" start the second row. The rest of the nav is there to add. Keys are what the server stores, so never rename one.
                    // Episodes says what's waiting (Andrew, 23 Nov: "'to every app' doesn't really make any sense"), with the count on it.
                    const shows = hostingMine?.shows ?? [];
                    const eps = shows.flatMap((x) => x.episodes ?? []);
                    const waiting = eps.filter((e) => e.status === "draft").length;
                    // Their main show (PM, 8 Dec: the lowest id opened Riccoh's Devil Dawg, 8 episodes, not Warriors' Voice, 29),
                    // by the server's mainShowOf rule (server/mainShow.ts), so this tile and the Brands title name one show: shows
                    // in use first (archived and moved-away ones behind, in one step), then the most episodes of any status, then the
                    // latest newest dated episode (none dated goes last), then the higher id. All archived or moved: still one.
                    const newest = (x: (typeof shows)[number]) => Math.max(0, ...(x.episodes ?? []).map((e) => Date.parse(e.publishedAt ?? "") || 0));
                    const aside = (x: (typeof shows)[number]) => Number(!!x.show?.archivedAt || !!x.show?.newFeedUrl);
                    const main = shows.filter((x) => x.show?.id)
                      .sort((a, b) => aside(a) - aside(b) || (b.episodes?.length ?? 0) - (a.episodes?.length ?? 0)
                        || newest(b) - newest(a) || (b.show?.id ?? 0) - (a.show?.id ?? 0))[0]?.show;
                    const showTitle = main?.title || shows.find((x) => x.show?.title)?.show?.title || showName;
                    // Someone with a show we host is a podcaster for these tiles, whatever their sign-up interests say (PM, 7 Dec:
                    // Riccoh runs events too, so he came in as a planner and lost Podcast, Episodes and Brands). Interests never change.
                    const planner = path === "planner";
                    const podcasting = !planner || shows.length > 0;
                    const catalog: Shortcut[] = [
                      ...(planner ? [{ key: "myevents", art: "calendar" as const, title: "My events", hint: "Create and run", go: () => goTo("myevents") }] : []),
                      ...(podcasting ? [{ key: "podcast", art: "headphone" as const, title: "Podcast", hint: hosted && showTitle ? showTitle : "Host it free", go: () => goTo("podcast") }] : []),
                      ...(podcasting ? [{ key: "episode", art: "mic" as const, title: "Episodes", hint: waiting ? `${waiting} to publish` : eps.length ? "All published" : "Add an episode", badge: waiting || undefined, go: () => {
                        // One show with drafts: open it on its episodes. More than one: Your shows, where each card says how many (Andrew, 24 Nov).
                        const withDrafts = shows.filter((x) => (x.episodes ?? []).some((e) => e.status === "draft"));
                        if (withDrafts.length === 1 && withDrafts[0].show?.id) { try { sessionStorage.setItem(OPEN_SHOW_KEY, String(withDrafts[0].show.id)); } catch { /* fine */ } }
                        goTo("podcast");
                      } }] : []),
                      { key: "clips", art: "wand", title: "Pōstify", hint: "Pōstify an episode", phoneHint: "Make clips", go: () => goTo("postify") },
                      { key: "live", art: "video", title: "Go live", hint: "Studio or OBS", go: () => setLiveOpen((v) => !v), active: liveOpen, expands: true },
                      { key: "page", art: "globe", title: "Your Social Bio Link", hint: "Edit your page", go: () => goTo("page") },
                      { key: "downloads", art: "chart", title: "Podcast stats", hint: "Downloads, listens", phoneHint: "Downloads", go: () => goTo("podcaststats") },
                      { key: "library", art: "books", title: "Library", hint: "Your recordings", go: () => goTo("recordings") },
                      { key: "social", art: "megaphone", title: "Social", hint: "Post everywhere", phoneHint: "Write a post", go: () => goTo("social") },
                      { key: "calendar", art: "calendar", title: "Calendar", hint: "Your week of posts", phoneHint: "Your week", go: () => goTo("calendar") },
                      { key: "social-stats", art: "trend", title: "Rate card", hint: "What sponsors see", phoneHint: "For sponsors", go: () => goTo("analytics") },
                      ...(hidden.has("fans") ? [] : [{ key: "email", art: "mail" as const, title: "Audience", hint: "Email your subscribers", phoneHint: "Send email", go: () => goTo("fans") }]),
                      ...(hidden.has("discovery") ? [] : [{ key: "discovery", art: "compass" as const, title: "Search profiles", hint: "Creators, sponsors", phoneHint: "Find people", go: () => goTo("discovery") }]),
                      // Brands (Andrew, 4 Dec: "Add Brands to shortcuts"): Podcast Settings → Sponsors, at "Brands that fit your show".
                      ...(podcasting && brandsFit?.on ? [{ key: "brands", art: "handshake" as const, title: "Brands", hint: "Sponsors that fit your show", phoneHint: "Sponsors that fit", go: () => {
                        const first = main?.id;
                        try {
                          if (first) { sessionStorage.setItem(OPEN_SHOW_KEY, String(first)); sessionStorage.setItem(OPEN_TAB_KEY, "sponsors"); }
                          sessionStorage.setItem(BRANDFIT_SCROLL_KEY, "1");
                        } catch { /* fine */ }
                        goTo("podcast");
                      } }] : []),
                      ...(!planner ? [{ key: "events", art: "party" as const, title: "Events", hint: "Yours and others", phoneHint: "See events", go: () => goTo("myevents") }] : []),
                      { key: "studio", art: "tv", title: "Studios", hint: "Record or go live", phoneHint: "Record, go live", go: () => goTo("studio") },
                    ];
                    const next: Shortcut | null = step ? { key: `todo-${step.key}`, art: "sparkles", title: step.label, tag: step.tag, hint: "Your next step", go: () => goToStep(step) } : null;
                    return (
                      <>
                      <WebsiteReadyCard onOpen={() => goTo("website")} />
                      <Shortcuts catalog={catalog} offer={["brands"]} defaults={[...(planner ? ["myevents"] : []), ...(podcasting ? ["podcast", "episode"] : []), "live", "clips", "page", ...(podcasting && brandsFit?.on ? ["brands"] : [])]} next={next} pinned={yourDiscovery} />
                      <YourDiscoverySheet open={myDiscOpen} onOpenChange={setMyDiscOpen} free={discoverMe?.free} onFind={hidden.has("discovery") ? undefined : () => { setMyDiscOpen(false); goTo("discovery"); }} onConnect={() => { setMyDiscOpen(false); goTo("integrations"); }} />
                      {/* Go live: our room, or their own software with our stream key. Both land in the Library. */}
                      {liveOpen && (
                        <div className="mt-3 rounded-[20px] border border-border bg-card px-5 py-5 shadow-[0_18px_44px_rgba(16,24,40,0.16)] sm:px-8 sm:pb-6 sm:pt-6" data-testid="go-live-panel">
                          <h3 className="text-xl font-bold tracking-tight text-foreground">Where are you going live?</h3>
                          <p className="mt-1 text-sm text-muted-foreground">Either way, the show lands in your Library, ready for clips.</p>
                          <div className="mt-4 grid gap-4 md:grid-cols-2">
                            <div className="flex flex-col gap-2.5 rounded-2xl border border-border p-[18px]">
                              <div className="flex items-center gap-3">
                                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#e8eef7] dark:bg-[#8ab4f8]/15"><Video className="h-[22px] w-[22px] text-[#053877] dark:text-[#8ab4f8]" /></span>
                                <h4 className="text-[17px] font-bold text-foreground">In our studio</h4>
                              </div>
                              <p className="text-sm leading-relaxed text-muted-foreground">Check your camera and mic, invite guests, and go. Nothing else to set up.</p>
                              <a href="/my-studio" className="mt-1.5 self-start rounded-[10px] bg-[#053877] px-[18px] py-[11px] text-sm font-semibold text-white hover:bg-[#022a5c]" data-testid="go-live-room">Open my studio</a>
                            </div>
                            <div className="flex flex-col gap-2.5 rounded-2xl border border-border p-[18px]">
                              <div className="flex items-center gap-3">
                                <BrandGroup brands={["streamyard", "restream", "obs"]} tileClassName="h-11 w-11 rounded-xl" />
                                <h4 className="text-[17px] font-bold text-foreground">From StreamYard, Restream or OBS</h4>
                              </div>
                              <p className="text-sm leading-relaxed text-muted-foreground">Keep producing the way you do. Paste our address and your key into your software, then go live there.</p>
                              <a href="/stream-in" className="mt-1.5 self-start rounded-[10px] border-2 border-[#053877] bg-background px-[18px] py-[9px] text-sm font-semibold text-[#053877] hover:bg-[#053877]/5 dark:border-[#8ab4f8] dark:text-[#8ab4f8]" data-testid="go-live-stream-in">Get my stream key</a>
                            </div>
                          </div>
                        </div>
                      )}
                      </>
                    );
                  })()}
                  {/* Coming up: Radio times, then an event they're booked on, as rows. Nothing coming, nothing here. */}
                  <DxTimes
                    extra={eventOpen && (mySlot || greenRoomHref) ? (
                      <li className="flex flex-wrap items-center gap-3 px-4 py-3" data-testid="section-your-events">
                        <CalendarDays className="h-4 w-4 shrink-0 text-[#053877]" />
                        <span className="min-w-0 flex-1 text-sm">
                          <span className="font-medium text-foreground">{data.event.name.trim()}</span>{" "}
                          <span className="text-muted-foreground">· {mySlot ? `${formatDateInZone(mySlot.start, zone)} · ${formatTimeInZone(mySlot.start, zone)}–${formatTimeInZone(mySlot.end, zone)}` : "On the team for the day"}</span>
                        </span>
                        <span className="flex flex-wrap gap-2">
                          {greenRoomHref && (onTeamForGreenRoom || !!hostEvents?.find((e) => e.slotIndex != null)?.show?.showName) ? (
                            <a href={greenRoomHref} target="_blank" rel="noreferrer" className="inline-flex h-8 items-center gap-1.5 rounded-full border border-emerald-600 bg-background px-3 text-xs font-semibold text-foreground hover:bg-emerald-50" data-testid="link-on-the-day-green-room">
                              <StudioIcon className="h-4 w-4 rounded" tone="green" /> Green room
                            </a>
                          ) : null}
                          {data.mySignups.length > 0 && (
                            <button type="button" onClick={() => goTo("promotion")} className="inline-flex h-8 items-center gap-1.5 rounded-full border border-border bg-background px-3 text-xs font-semibold hover:bg-muted" data-testid="button-event-promote"><Megaphone className="h-3.5 w-3.5" /> Promote it</button>
                          )}
                          <button type="button" onClick={() => goTo("events")} className="inline-flex h-8 items-center gap-1.5 rounded-full border border-border bg-background px-3 text-xs font-semibold hover:bg-muted" data-testid="button-event-details">
                            {hostEvents?.find((e) => e.slotIndex != null)?.show?.showName || onTeamForGreenRoom ? "Event details" : "Set up your show"}
                          </button>
                        </span>
                      </li>
                    ) : undefined}
                  />
                  {/* Your files: shows and SmartLink, episodes, clips and posts, as Clay lists its tables. */}
                  <HomeFiles goTo={(sc) => goTo(sc)} handle={(() => { const pg = (bioMine as { page?: { handle?: string; published?: boolean } } | undefined)?.page; return pg?.published && pg.handle ? pg.handle : ""; })()} />
                </>
              );
            })()}


          </>
        )}
        </div>
        </div>
      </div>

      {/* The same checklist as the section above, following them across every
          screen. The section is read once on the day they sign up and then
          never again — which is how most of the lineup reached three weeks
          out with no link, no media and no YouTube. */}
      {workspace && (
        <>
          {/* Not on the home screen (Next steps is right there; two copies of one list is one ignored),
              nor on the SmartLink builder or in Pōstify, where it sat on the phone preview and the timeline. */}
          {screen !== "dashboard" && screen !== "page" && screen !== "postify" && <FloatingChecklist state={checklistState} {...checklistNav} />}
          <GuideLayer />
        </>
      )}

      {/* Half-finished is the failure mode here: a profile and no show means
          no slot, and nobody chases it. Ask once, with the door open. */}
      <AlertDialog open={remindEventSetup} onOpenChange={setRemindEventSetup}>
        <AlertDialogContent data-testid="dialog-finish-event-setup">
          <AlertDialogHeader>
            <AlertDialogTitle>One more step to get on air</AlertDialogTitle>
            <AlertDialogDescription>
              Your profile is saved. It doesn't hold a time yet — for that, set your show up for an event and pick
              when you want to be on. It takes a minute.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel data-testid="button-remind-later">I'll do it later</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                setRemindEventSetup(false);
                setScreen("events");
              }}
              data-testid="button-remind-go-events"
            >
              Go to Event settings
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

/** Discovery on the free plan (7 Oct): the real page underneath, greyed and still, with the way to it on top. */
function DiscoveryUpgrade({ which, onUpgrade, onPlans = true }: { which: "discovery" | "verified"; onUpgrade: () => void; onPlans?: boolean }) {
  return (
    <section className="relative mt-6" data-testid="discovery-upgrade">
      <div aria-hidden className="pointer-events-none max-h-[78vh] select-none overflow-hidden opacity-45 grayscale-[35%] [mask-image:linear-gradient(to_bottom,black_55%,transparent)]">
        <Discover embedded part={which === "verified" ? "verified" : "search"} />
        {/* A real set of results to look at: our own verified creators, their pictures and numbers, which cost nothing to show. */}
        {which === "discovery" && <div className="mt-6"><Discover embedded part="verified" /></div>}
      </div>
      <div className="absolute inset-x-0 top-24 flex justify-center px-4">
        <div className="max-w-lg rounded-3xl border border-border bg-card/95 p-8 text-center shadow-2xl backdrop-blur">
          <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#F0A71F]/15 text-[#8a5a00] dark:text-[#F0A71F]"><Compass className="h-6 w-6" /></span>
          <h1 className="mt-4 text-2xl font-bold tracking-tight">{onPlans ? "Discovery Pro is included with Pro" : "The Creator directory is $10 a month"}</h1>
          <p className="mx-auto mt-2 text-muted-foreground [text-wrap:pretty]">{onPlans ? "Search military and veteran podcasters and creators by topic, branch and audience, with their real reach on every profile. Find guests for your show, partners to collaborate with, and sponsors who fit. On Scale, Discovery Pro is a $50 a month add‑on." : "Creators who've been on a MilitaryVoices event lineup, with their pictures and real numbers, ready to invite as guests or collaborators. It comes with the Pro plan, and with Discovery Pro ($50 a month, with 100 searches, 25 full profiles and 50 contact emails)."}</p>
          <Button onClick={onUpgrade} className="mt-6 h-11 gap-2 rounded-full bg-[#F0A71F] px-6 font-semibold text-[#1a1200] hover:bg-[#f5b944]" data-testid="discovery-upgrade-go">{onPlans ? "See plans" : "Add it in Plan & billing"}</Button>
        </div>
      </div>
    </section>
  );
}
