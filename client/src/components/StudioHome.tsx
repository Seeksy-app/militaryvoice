import { useEffect, useRef, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Copy, Link2, Loader2, Plus, Radio, X } from "lucide-react";
import { BrandMark, type Brand } from "@/components/BrandMark";
import { Switch } from "@/components/ui/switch";
import { YoutubeKeyForm, useYoutubeKey, youtubeConnectHref } from "@/components/ConnectYoutube";
import { StudiosBoard } from "@/components/StudiosBoard";
import { SITES, brandOf, useDestActions, type KeySite } from "@/components/room/Destinations";
import { apiRequest, resolveUploadUrl } from "@/lib/queryClient";

type Studio = {
  id: number; name: string; showTitle?: string; inviteLink: string;
  recording: { since: string } | null; live: { since: string; watchUrl: string } | null;
  youtube: boolean; youtubeOn: boolean; youtubeKey?: string;
  livePage?: { on: boolean; url: string };
  streams: { id: string; name: string; key: string; on: boolean }[];
  v3?: boolean;
};
const KEY = ["/api/host/my-studio"];
const NAVY = "#053877";
const say = (e: unknown) => ((e as Error).message ?? "").replace(/^\d+:\s*/, "").replace(/^\{"message":"|"\}$/g, "") || "Try again in a moment.";
const bare = (url: string) => url.replace(/^https?:\/\//, "");

/**
 * The dashboard's Studios page (Andrew, 28 Nov: "Yes, build it" to exports/studios-hybrid-mockup). Studios in the menu
 * lands here, and so does leaving a studio. One header row with the dashboard's credits and account: the show's art,
 * "Studios" and the show; Connections (the places switched on, as icons; it opens the switches), Invite (the guest
 * link) and New studio, the one gold button, which takes you to the templates. Below it, StudiosBoard.
 */
export function StudioHome() {
  const q = useQuery<Studio>({ queryKey: KEY, queryFn: async () => (await apiRequest("GET", "/api/host/my-studio")).json() });
  const hosting = useQuery<{ shows: { show: { artworkUrl?: string } }[] }>({ queryKey: ["/api/host/hosting"], queryFn: async () => (await apiRequest("GET", "/api/host/hosting")).json(), staleTime: 60_000, retry: false });
  const setups = useQuery<{ setups: unknown[]; current: { scenes: number } | null }>({ queryKey: ["/api/host/my-studio/setups", "list"], queryFn: async () => (await apiRequest("GET", "/api/host/my-studio/setups")).json(), retry: false, staleTime: 0 });
  const [connections, setConnections] = useState(false);
  const [connAdd, setConnAdd] = useState<Adding>(null);
  const [invite, setInvite] = useState(false);
  const [adding, setAdding] = useState(false);
  // The host's photo for their box in the studio pictures, from the dashboard's own data (no extra request).
  const photoUrl = useQueryClient().getQueryData<{ photoUrl?: string } | null>(["/api/host/profile"])?.photoUrl;
  if (q.isLoading || !q.data) return <div className="flex justify-center py-16"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>;
  const s = q.data;
  const title = s.showTitle || s.name;
  const art = hosting.data?.shows?.find((x) => x.show.artworkUrl)?.show.artworkUrl;
  const initials = title.split(/\s+/).filter((w) => /^[A-Za-z0-9]/.test(w)).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("") || "MV";
  const locked = !!(s.live || s.recording);
  // Before the first studio the templates are the page, so there's no New studio button.
  const none = setups.isSuccess && !setups.data.setups.length && !setups.data.current?.scenes;
  // Every place the Studio can go live to, by its brand mark (Andrew, 17 Dec: "add the possible channels ICONs we can stream to,
  // and make them grey unless they are connected"). In colour when Go live goes there; grey when it's not connected or switched
  // off. Clicking one opens Connections, at that site's add form when it isn't connected yet. Same rule as the Social header.
  const rank = { on: 0, off: 1, none: 2 } as const;
  const places = ([
    { key: "mv", brand: "mv", name: "MilitaryVoices.io", state: s.livePage?.url ? (s.livePage.on ? "on" : "off") : "none" },
    { key: "youtube", brand: "youtube", name: "YouTube", state: s.youtube ? (s.youtubeOn ? "on" : "off") : "none", add: "youtube" },
    ...(["facebook", "linkedin", "twitch", "kick", "x"] as const).map((k) => {
      const mine = s.streams.filter((x) => brandOf(x.name) === k);
      return { key: k, brand: k, name: SITES[k].name, state: mine.some((x) => x.on) ? "on" : mine.length ? "off" : "none", add: k };
    }),
    ...s.streams.filter((x) => !brandOf(x.name)).map((x) => ({ key: x.id, brand: null, name: x.name, state: x.on ? "on" : "off" })),
  ] as { key: string; brand: Brand | "mv" | null; name: string; state: keyof typeof rank; add?: Exclude<Adding, null> }[])
    .map((p, i) => ({ ...p, i })).sort((x, y) => rank[x.state] - rank[y.state] || x.i - y.i);
  const onCount = places.filter((p) => p.state === "on").length;
  const openConn = (add: Adding) => { setInvite(false); setConnAdd(add); setConnections(true); };
  const PHONE = 9; // marks that fit a phone row; past that, "+N"
  const pill = "flex h-10 shrink-0 items-center gap-2 whitespace-nowrap rounded-full border bg-card text-[13.5px] font-semibold hover:bg-muted";

  return (
    <div className="w-full min-w-0" data-testid="studio-home">
      {/* Beside the dashboard's floated credits and account, so the title, the actions and the account share one row. */}
      <header className="flex flex-wrap items-center gap-x-5 gap-y-4">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          {art
            ? <img src={art} alt="" className="h-11 w-11 shrink-0 rounded-[10px] object-cover" />
            : <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[10px] border-2 border-[#F0A71F] bg-[#0b1b3a] text-[13px] font-extrabold text-white" aria-hidden>{initials}</span>}
          <div className="min-w-0">
            <h1 className="flex items-center gap-2 text-[24px] font-extrabold leading-tight tracking-tight">
              Studios
              {s.live ? <span className="rounded-full bg-[#d92d20] px-2 py-0.5 text-[11.5px] font-bold text-white">Live now</span> : s.recording ? <span className="rounded-full bg-[#d92d20] px-2 py-0.5 text-[11.5px] font-bold text-white">Recording</span> : null}
            </h1>
            <p className="truncate text-[13px] text-muted-foreground" data-testid="studio-show-name">{title}</p>
          </div>
        </div>
        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto sm:flex-nowrap">
          <div className="flex h-10 shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-border bg-card px-1" data-testid="studio-places">
            {places.map((p, i) => {
              const tip = p.state === "on" ? `${p.name}: on. Go live goes here.` : p.state === "off" ? `${p.name}: connected, switched off` : `${p.name}: not connected. Click to connect it.`;
              return (
                <button key={p.key} type="button" onClick={() => openConn(p.state === "none" ? p.add ?? null : null)} title={tip} aria-label={tip} data-state={p.state} data-testid={`studio-place-${p.key}`}
                  className={`${i >= PHONE ? "hidden sm:inline-flex" : "inline-flex"} rounded-lg transition hover:scale-110 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#053877] ${p.state === "on" ? "" : "opacity-45 grayscale hover:opacity-90 hover:grayscale-0"}`}>
                  <Mark brand={p.brand} />
                </button>
              );
            })}
            {places.length > PHONE && <button type="button" onClick={() => openConn(null)} className="px-1 text-xs font-semibold text-muted-foreground sm:hidden" aria-label={`${places.length - PHONE} more places`}>+{places.length - PHONE}</button>}
            <button type="button" onClick={() => openConn(null)} className="ml-0.5 hidden h-8 items-center rounded-full px-2.5 text-[13.5px] font-semibold hover:bg-muted sm:flex" aria-label={`Connections: ${onCount} on`} data-testid="studio-connections">Connections</button>
          </div>
          <span className="relative">
            <button type="button" onClick={() => setInvite(!invite)} aria-expanded={invite} className={`${pill} gap-1.5 px-3.5 ${invite ? "border-[#053877] dark:border-white" : "border-border"}`} data-testid="studio-invite-open"><Link2 className="h-4 w-4" aria-hidden />Invite</button>
            {invite && <Invite s={s} onClose={() => setInvite(false)} />}
          </span>
          {!none && (
            <button type="button" onClick={() => setAdding(true)} disabled={locked} title={locked ? "You're live or recording. Start a new studio after the show." : undefined}
              className="ml-auto flex h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-[#F0A71F] px-4 text-[13.5px] font-bold text-[#1a1300] shadow-[0_4px_12px_rgba(240,167,31,0.3)] hover:bg-[#e69a0e] disabled:opacity-50 disabled:shadow-none sm:ml-0" data-testid="studio-new-open">
              <Plus className="h-4 w-4" strokeWidth={2.6} aria-hidden />New studio
            </button>
          )}
        </div>
      </header>

      <div className="mt-[22px] sm:mt-[30px]">
        <StudiosBoard live={!!s.live} recording={!!s.recording} v3={!!s.v3} adding={adding} onAdding={setAdding} photo={photoUrl ? resolveUploadUrl(photoUrl) : undefined} invite={s.inviteLink} />
      </div>
      {connections && <Drawer title="Connections" onClose={() => setConnections(false)}><WhereLive s={s} start={connAdd} /></Drawer>}
    </div>
  );
}

const card = "rounded-[14px] border border-border bg-card";
const Label = ({ children }: { children: ReactNode }) => <p className="mb-1.5 text-xs font-semibold uppercase tracking-[0.06em] text-muted-foreground">{children}</p>;
const LinkBtn = ({ children, ...p }: React.ButtonHTMLAttributes<HTMLButtonElement>) => (
  <button type="button" {...p} className={`flex h-8 shrink-0 items-center gap-1 px-1.5 text-sm font-bold text-[#053877] hover:underline disabled:opacity-50 disabled:no-underline dark:text-white ${p.className ?? ""}`}>{children}</button>
);
const navyBtn = "inline-flex h-10 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-4 text-sm font-bold text-white disabled:opacity-50";

/** Escape or a click outside closes it. */
function useDismiss(ref: React.RefObject<HTMLElement>, onClose: () => void) {
  useEffect(() => {
    const away = (e: PointerEvent) => { if (!(ref.current?.parentElement ?? ref.current)?.contains(e.target as Node)) onClose(); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    const t = window.setTimeout(() => window.addEventListener("pointerdown", away), 0);
    window.addEventListener("keydown", esc);
    return () => { clearTimeout(t); window.removeEventListener("pointerdown", away); window.removeEventListener("keydown", esc); };
  }, [ref, onClose]);
}

function Drawer({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); }; window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k); }, [onClose]);
  return (
    <div className="fixed inset-0 z-[70] flex justify-end bg-[rgba(16,24,40,0.35)]" onClick={onClose}>
      <aside role="dialog" aria-modal aria-label={title} className="flex h-full w-full max-w-[440px] flex-col gap-3 overflow-y-auto bg-background p-4 shadow-xl sm:p-5" onClick={(e) => e.stopPropagation()} data-testid="studio-connections-panel">
        <div className="flex items-center gap-2">
          <h2 className="flex-1 text-lg font-bold">{title}</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="flex h-10 w-10 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted"><X className="h-5 w-5" /></button>
        </div>
        {children}
      </aside>
    </div>
  );
}

/* ── Invite ── */

function Invite({ s, onClose }: { s: Studio; onClose: () => void }) {
  const qc = useQueryClient();
  const box = useRef<HTMLDivElement>(null);
  useDismiss(box, onClose);
  const [copied, setCopied] = useState(false);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const renew = async () => {
    setBusy(true); setError("");
    try { qc.setQueryData(KEY, await (await apiRequest("PATCH", "/api/host/my-studio", { newInvite: true })).json()); setAsking(false); }
    catch (e) { setError(say(e)); }
    finally { setBusy(false); }
  };
  return (
    <div ref={box} className="absolute right-0 top-12 z-30 w-[min(340px,calc(100vw-32px))] rounded-xl border border-border bg-card p-3.5 shadow-[0_12px_24px_rgba(16,24,40,0.16)]" data-testid="studio-invite">
      <p className="text-[13px] text-muted-foreground">Guests type their name and come straight in. No account needed.</p>
      <div className="mt-2.5 flex gap-2">
        <input readOnly value={bare(s.inviteLink)} aria-label="Guest link" onFocus={(e) => e.currentTarget.select()} className="h-10 min-w-0 flex-1 rounded-[10px] border border-border bg-background px-3 font-mono text-xs" />
        <button type="button" onClick={() => void navigator.clipboard.writeText(s.inviteLink).then(() => { setCopied(true); window.setTimeout(() => setCopied(false), 2000); })} className={navyBtn} style={{ background: NAVY }} data-testid="studio-copy-invite">
          {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}{copied ? "Copied" : "Copy"}
        </button>
      </div>
      {error && <p className="mt-2 text-[12.5px] font-medium text-[#b42318]">{error}</p>}
      {asking ? (
        <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px]">
          <span>Make a new link? The old one stops working.</span>
          <LinkBtn onClick={() => void renew()} disabled={busy} data-testid="studio-new-link-yes">{busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}Make a new link</LinkBtn>
          <button type="button" onClick={() => setAsking(false)} className="text-sm font-semibold text-muted-foreground hover:text-foreground">Cancel</button>
        </div>
      ) : (
        <p className="mt-2 text-[12.5px] text-muted-foreground"><button type="button" onClick={() => setAsking(true)} className="font-semibold text-foreground hover:underline" data-testid="studio-new-link">New link</button> · the old one stops working</p>
      )}
    </div>
  );
}

/* ── Where you go live: every place with its switch, and Add another place inline ── */

const Mark = ({ brand, small }: { brand: Brand | "mv" | null; small?: boolean }) => brand === "mv"
  ? <span className={`flex shrink-0 items-center justify-center font-extrabold text-white ${small ? "h-6 w-6 rounded-md text-[9px]" : "h-8 w-8 rounded-lg text-[11px]"}`} style={{ background: NAVY }}>MV</span>
  : brand
    ? <BrandMark brand={brand} tile className={small ? "h-3.5 w-3.5" : "h-4 w-4"} tileClassName={small ? "h-6 w-6 rounded-md" : "h-8 w-8 rounded-lg"} title="" />
    : <span className={`flex shrink-0 items-center justify-center border border-border bg-white ${small ? "h-6 w-6 rounded-md" : "h-8 w-8 rounded-lg"}`}><Radio className={small ? "h-3.5 w-3.5 text-[#344054]" : "h-4 w-4 text-[#344054]"} aria-hidden /></span>;
const toggle = "data-[state=checked]:bg-[#053877] dark:data-[state=checked]:bg-[#4f8fe0]";

function Place({ mark, name, line, on, disabled, onToggle, extra, testId }: { mark: ReactNode; name: string; line: string; on: boolean; disabled: boolean; onToggle: () => void; extra?: ReactNode; testId: string }) {
  return (
    <div className="flex items-center gap-3 border-b border-border px-3.5 py-2.5 last:border-b-0 sm:px-4" data-testid={testId}>
      {mark}
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold">{name}</p>
        <p className="text-[12.5px] text-muted-foreground [overflow-wrap:anywhere]">{line}</p>
      </div>
      {extra}
      <Switch checked={on} onCheckedChange={onToggle} disabled={disabled} aria-label={`${name}: ${on ? "on" : "off"}`} className={toggle} />
    </div>
  );
}

type Adding = KeySite | "youtube" | null;

function WhereLive({ s, start = null }: { s: Studio; start?: Adding }) {
  const { busy, patch, page } = useDestActions();
  const [adding, setAdding] = useState<Adding>(start);
  const [removing, setRemoving] = useState("");
  const lock = !!s.live || busy !== "";
  const hasFacebook = s.streams.some((x) => brandOf(x.name) === "facebook");
  const chips: { key: Exclude<Adding, null>; label: string; brand: Brand | null }[] = [
    ...(!s.youtube ? [{ key: "youtube" as const, label: "YouTube", brand: "youtube" as Brand }] : []),
    { key: "linkedin", label: "LinkedIn", brand: "linkedin" },
    { key: "twitch", label: "Twitch", brand: "twitch" },
    { key: "kick", label: "Kick", brand: "kick" },
    { key: "x", label: "X", brand: "x" },
    { key: "facebook", label: hasFacebook ? "Another Facebook page" : "Facebook", brand: "facebook" },
    { key: "other", label: "Somewhere else", brand: null },
  ];
  const any = !!s.livePage?.url || s.youtube || s.streams.length > 0;
  return (
    <section className="space-y-3.5" data-testid="studio-where-live">
      <div>
        <p className="mb-2.5 text-[13px] text-muted-foreground">Go live sends your show to every place switched on.</p>
        {s.live && <p className="mb-2 text-[12.5px] text-muted-foreground">You're live. Change these after the show.</p>}
        <div className={card}>
          {s.livePage?.url && (
            <Place mark={<Mark brand="mv" />}
              name="MilitaryVoices.io" line={`Your live page: ${bare(s.livePage.url)}`} on={!!s.livePage.on} disabled={lock} onToggle={() => void page(!s.livePage!.on)} testId="studio-dest-page" />
          )}
          {s.youtube && (
            <Place mark={<Mark brand="youtube" />} name="YouTube" line={s.youtubeKey ? `Stream key ${s.youtubeKey}` : "Your channel · connected"}
              on={s.youtubeOn} disabled={lock} onToggle={() => void patch("yt", { youtubeOn: !s.youtubeOn })} testId="studio-dest-youtube" />
          )}
          {s.streams.map((x) => (
            <Place key={x.id} mark={<Mark brand={brandOf(x.name)} />} name={x.name}
              line={`Stream key ${x.key || "in the address"}${x.on ? "" : " · off, Go live skips it"}`}
              on={x.on} disabled={lock} onToggle={() => void patch(x.id, { toggleStream: x.id })} testId={`studio-dest-${x.id}`}
              extra={removing === x.id ? (
                <span className="flex shrink-0 items-center gap-2 text-[13px]">
                  <button type="button" onClick={() => { setRemoving(""); void patch(x.id, { removeStream: x.id }, "Couldn't remove it"); }} disabled={lock} className="font-bold text-[#b42318] hover:underline">Remove</button>
                  <button type="button" onClick={() => setRemoving("")} className="font-semibold text-muted-foreground hover:text-foreground">Keep</button>
                </span>
              ) : (
                <button type="button" onClick={() => setRemoving(x.id)} disabled={lock} className="shrink-0 text-[13px] font-semibold text-muted-foreground hover:text-[#b42318] disabled:opacity-50" data-testid={`studio-dest-remove-${x.id}`}>Remove</button>
              )} />
          ))}
          {!any && <p className="px-4 py-3.5 text-sm text-muted-foreground">Nowhere yet. Add a place below and Go live goes there.</p>}
        </div>
      </div>

      {!s.live && (
        <div>
          <Label>Add another place</Label>
          <div className={card}>
            <div className="flex flex-wrap gap-2 p-3 sm:px-4">
              {chips.map((c) => (
                <button key={c.key} type="button" onClick={() => setAdding(adding === c.key ? null : c.key)} aria-pressed={adding === c.key}
                  className={`inline-flex h-[38px] items-center gap-2 rounded-[10px] border bg-card pl-1.5 pr-3 text-[13.5px] font-semibold ${adding === c.key ? "border-[#053877] shadow-[0_0_0_2px_rgba(5,56,119,0.15)] dark:border-white" : "border-border hover:bg-muted"}`} data-testid={`studio-add-${c.key}`}>
                  {c.brand ? <BrandMark brand={c.brand} tile className="h-3.5 w-3.5" tileClassName="h-6 w-6 rounded-md" title="" /> : <span className="flex h-6 w-6 items-center justify-center rounded-md border border-border bg-white"><Radio className="h-3.5 w-3.5 text-[#344054]" aria-hidden /></span>}
                  {c.label}
                </button>
              ))}
            </div>
            {adding === "youtube" ? <AddYoutube s={s} onDone={() => setAdding(null)} /> : adding ? <AddKey key={adding} site={adding} onDone={() => setAdding(null)} /> : null}
          </div>
        </div>
      )}
    </section>
  );
}

const field = "h-10 w-full rounded-[9px] border border-[#d0d5dd] bg-white px-3 text-sm text-[#101828] outline-none focus:border-[#053877] focus:ring-2 focus:ring-[#053877]/15";

function Steps({ site }: { site: KeySite }) {
  const info = SITES[site];
  return (
    <ol className="space-y-1 text-[12.5px] text-muted-foreground">
      {info.steps.map((x, i) => <li key={i}><span className="font-semibold text-foreground">{i + 1}.</span> {x}{i === 0 && info.link && <> <a href={info.link.href} target="_blank" rel="noreferrer" className="font-semibold text-[#053877] underline underline-offset-2 dark:text-white">{info.link.text}</a></>}</li>)}
    </ol>
  );
}

function AddKey({ site, onDone }: { site: KeySite; onDone: () => void }) {
  const info = SITES[site];
  const { busy, patch } = useDestActions();
  const [name, setName] = useState("");
  const [url, setUrl] = useState(info.server);
  const [key, setKey] = useState("");
  const cta = site === "other" ? "Add it" : `Add ${info.name}`;
  const save = async () => {
    const ok = await patch("add", { addStream: { name: site === "other" ? name.trim() || "Custom" : info.name, url: url.trim(), key: key.trim() } }, "Couldn't add it");
    if (ok) onDone();
  };
  return (
    <form onSubmit={(e) => { e.preventDefault(); void save(); }} className="space-y-3 rounded-b-[14px] border-t border-border bg-muted/40 p-3 sm:px-4" data-testid={`studio-add-form-${site}`}>
      <Steps site={site} />
      <div className={`grid items-end gap-2 ${site === "other" ? "sm:grid-cols-[160px_1fr_1fr_auto]" : "sm:grid-cols-[1fr_1fr_auto]"}`}>
        {site === "other" && (
          <label className="block text-xs font-semibold text-muted-foreground">Name it
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} placeholder="The site's name" className={`${field} mt-1`} required />
          </label>
        )}
        <label className="block text-xs font-semibold text-muted-foreground">Server address
          <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="rtmps://…" className={`${field} mt-1`} required autoComplete="off" spellCheck={false} data-testid="studio-add-url" />
        </label>
        <label className="block text-xs font-semibold text-muted-foreground">Stream key
          <input value={key} onChange={(e) => setKey(e.target.value)} type="password" placeholder="Paste it here" className={`${field} mt-1`} required autoComplete="off" data-testid="studio-add-key" />
        </label>
        <div className="flex gap-1">
          <button type="submit" disabled={busy !== "" || !url.trim() || !key.trim()} className={navyBtn} style={{ background: NAVY }} data-testid="studio-add-save">{busy === "add" && <Loader2 className="h-4 w-4 animate-spin" />}{cta}</button>
          <button type="button" onClick={onDone} className="h-10 px-3 text-sm font-semibold text-muted-foreground hover:text-foreground">Cancel</button>
        </div>
      </div>
      <p className="text-[12px] text-muted-foreground">The key is kept private and only used to send your show there. It goes on as soon as it's added.</p>
    </form>
  );
}

function AddYoutube({ s, onDone }: { s: Studio; onDone: () => void }) {
  // Connect YouTube is the main way in (Google approved the app, 11 Dec); the stream key is the small backup under it.
  const canConnect = !!useYoutubeKey().data?.canConnect;
  const [pasting, setPasting] = useState(false);
  const { patch } = useDestActions();
  return (
    <div className="space-y-3 rounded-b-[14px] border-t border-border bg-muted/40 p-3 sm:px-4" data-testid="studio-add-form-youtube">
      {canConnect && (
        <div className="flex flex-col items-start gap-1.5">
          <a href={youtubeConnectHref("studio")} className={`${navyBtn} w-full sm:w-auto`} style={{ background: NAVY }} data-testid="studio-youtube-connect">Connect YouTube</a>
          {!pasting && <button type="button" onClick={() => setPasting(true)} className="text-[13px] font-semibold text-[#053877] underline decoration-[#98a2b3] underline-offset-2 dark:text-white" data-testid="studio-youtube-paste">or paste a stream key</button>}
        </div>
      )}
      {(!canConnect || pasting) && <YoutubeKeyForm compact autoFocus={pasting} onSaved={() => { void (s.youtubeOn ? Promise.resolve(true) : patch("yt", { youtubeOn: true })).then(onDone); }} />}
    </div>
  );
}
