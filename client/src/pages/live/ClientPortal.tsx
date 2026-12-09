import { useState, type ReactNode } from "react";
import { Link } from "wouter";
import { ChevronLeft, LogOut } from "lucide-react";
import { AskHelp, useLive } from "./LiveApp";
import { assignable, HOST_TEAM_ROLES, ROLE_LABEL, sideOf, STATUS_LABEL, useApprovals, useInvite, useMembers, useSponsors, useStages, type MemberRole, type Production } from "./api";
import { ApprovalRow } from "./Approvals";
import { brand, FONT_BODY, FONT_COND, fmtRange, initials } from "./ui";
import { PortalSchedule, PortalSpeakers } from "./PortalProgramme";

/**
 * The client's portal at /live/<client> (plan decision 2): light, the client's name and logo, produced by
 * MilitaryVoices.io. No controls, no crew, no internal notes. MV can open it to see exactly what the client sees.
 */
const TABS: { key: string; label: string; soon?: string }[] = [
  { key: "", label: "Overview" },
  { key: "schedule", label: "Run of show" },
  { key: "speakers", label: "Speakers" },
  { key: "approvals", label: "Approvals" },
  { key: "watch", label: "Watch", soon: "Links to watch on your channels and our watch page, ready to copy." },
  { key: "archive", label: "Archive", soon: "Every recording and clip after the event, by session and speaker." },
  { key: "reports", label: "Reports", soon: "Viewers by channel and session, and sponsor delivery." },
];

const INK = "#0d1b2e", MUTED = "#4f5d72", LINE = "#dde3ec";


export default function ClientPortal({ slug, tab = "", preview = false }: { slug: string; tab?: string; preview?: boolean }) {
  const { productions, current, email } = useLive();
  const mine = productions.filter((p) => p.org?.slug === slug);
  const p = mine.find((x) => x.id === current?.id) ?? mine[0] ?? (slug === "portal" ? current : null);
  const stageQ = useStages(p?.id ?? null);
  const t = TABS.find((x) => x.key === (tab ?? "")) ?? TABS[0];

  if (!p) {
    return (
      <Frame>
        <div className="pt-16" />
        <div className="mx-auto max-w-sm rounded-xl border bg-white p-5 text-center" style={{ borderColor: LINE }}>
          <p className="text-[17px] font-semibold">This page isn't here.</p>
          <p className="mt-2 text-[13px]" style={{ color: MUTED }}>Questions? Email <a className="font-semibold text-[#1f4f8f] hover:underline" href="mailto:hello@militaryvoices.ai">hello@militaryvoices.ai</a>.</p>
        </div>
      </Frame>
    );
  }
  const client = p.org;
  const accent = brand(client?.brandColor);
  const stages = stageQ.data ?? [];

  return (
    <Frame>
      {preview && (
        <div className="flex h-9 items-center gap-2 bg-[#071a33] px-4 text-[13px] text-white">
          <Link href="/" className="flex items-center gap-1 font-semibold hover:underline"><ChevronLeft className="h-4 w-4" aria-hidden />Production Command</Link>
          <span className="text-[#a9b8cf]">· You're seeing the client's view, as {client?.name ?? "the client"} sees it.</span>
        </div>
      )}
      <header className="border-b border-t-[3px] bg-white" style={{ borderBottomColor: LINE, borderTopColor: accent.bg }}>
        <div className="mx-auto flex max-w-[1120px] items-center gap-3 px-4 py-3">
          {client?.logoUrl
            ? <img src={client.logoUrl} alt="" className="h-10 w-10 rounded-md object-contain" />
            : <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md text-[15px] font-bold text-white" style={{ background: accent.bg, color: accent.fg }} aria-hidden>{initials(client?.name ?? p.name)}</span>}
          <div className="min-w-0">
            <p className="line-clamp-2 text-balance text-[19px] font-semibold leading-tight" style={{ fontFamily: FONT_COND }}>{p.name}</p>
            <p className="text-[12.5px]" style={{ color: MUTED }}>{client?.name ? `${client.name} · ` : ""}Produced by MilitaryVoices.io</p>
          </div>
          <div className="ml-auto flex shrink-0 items-center gap-2">
            {/* Ask Alex in the bar, not floating over Approve (PM, 29 Nov). */}
            <AskHelp line={LINE} ink={INK} />
          {!preview && (
            <>
              <span className="hidden max-w-[220px] truncate text-[12.5px] sm:inline" style={{ color: MUTED }}>{email}</span>
              <button type="button" aria-label="Sign out" title="Sign out" className="flex h-8 w-8 items-center justify-center rounded-md hover:bg-[#f3f5f9]" style={{ color: MUTED }}
                onClick={() => void fetch("/api/host/logout", { method: "POST", credentials: "include" }).finally(() => window.location.reload())}>
                <LogOut className="h-4 w-4" aria-hidden />
              </button>
            </>
          )}
          </div>
        </div>
        <nav className="mx-auto flex max-w-[1120px] gap-1 overflow-x-auto px-3" aria-label="Portal">
          {TABS.map((x) => {
            const on = x.key === t.key;
            return (
              <Link key={x.key} href={`/${slug}${x.key ? `/${x.key}` : ""}`}
                className="whitespace-nowrap border-b-2 px-2.5 py-2 text-[14px] font-semibold"
                style={on ? { borderColor: accent.bg, color: INK } : { borderColor: "transparent", color: MUTED }}
                data-testid={`portal-tab-${x.key || "overview"}`}>
                {x.label}
              </Link>
            );
          })}
        </nav>
      </header>

      <main className="mx-auto max-w-[1120px] px-4 py-4">
        {t.key === "" && (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3" data-testid="portal-overview">
            <Box title="Readiness">
              <p className="mb-1 text-[18px] font-semibold" style={{ fontFamily: FONT_COND }}>{STATUS_LABEL[p.status]}</p>
              <Line k="Dates" v={fmtRange(p.startsOn, p.endsOn)} />
              <Line k={stages.length > 1 ? "Stages" : "Stage"} v={stages.length ? stages.map((s) => s.name + (s.venue ? `, ${s.venue.name}` : "")).join(" · ") : "Being set up"} />
            </Box>
            <NeedsYou productionId={p.id} slug={slug} />
            <Team p={p} />
            <Box title="Watch links"><Soon>Links to watch on your channels and our watch page, ready to copy.</Soon></Box>
            <Box title="Run of show"><p className="text-[13.5px]" style={{ color: MUTED }}>Your day by stage, with each session's speakers. <Link href={`/${slug}/schedule`} className="font-semibold text-[#1f4f8f] hover:underline">Open it</Link></p></Box>
            <Box title="After the event"><Soon>Recordings, clips and reports, delivered here.</Soon></Box>
            <Box title="Message the production team" className="md:col-span-3">
              <p className="text-[14px]" style={{ color: MUTED }}>Email <a className="font-semibold text-[#1f4f8f] hover:underline" href="mailto:hello@militaryvoices.ai">hello@militaryvoices.ai</a> and the MilitaryVoices.io team will get back to you.</p>
            </Box>
          </div>
        )}
        {t.key === "approvals" && <ApprovalsTab productionId={p.id} />}
        {t.key === "schedule" && (
          <div className="grid grid-cols-1 items-start gap-3 lg:grid-cols-[minmax(0,1fr)_300px]">
            <PortalSchedule p={p} />
            <Team p={p} roles />
          </div>
        )}
        {t.key === "speakers" && <PortalSpeakers p={p} />}
        {t.soon && <Box title={t.label}><Soon>{t.soon}</Soon></Box>}
      </main>
    </Frame>
  );
}

function Frame({ children }: { children: ReactNode }) {
  return <div className="flow-root min-h-screen bg-[#f3f5f9]" style={{ color: INK, fontFamily: FONT_BODY }} data-testid="live-portal">{children}</div>;
}

function Box({ title, children, className = "" }: { title: string; children: ReactNode; className?: string }) {
  return (
    <section className={`min-w-0 rounded-lg border bg-white p-3.5 ${className}`} style={{ borderColor: LINE }}>
      <p className="mb-2 text-[13px] font-semibold uppercase" style={{ fontFamily: FONT_COND, letterSpacing: ".08em", color: MUTED }}>{title}</p>
      {children}
    </section>
  );
}
const Soon = ({ children }: { children: ReactNode }) => <p className="text-[13.5px]" style={{ color: MUTED }}>Coming soon. {children}</p>;
const Line = ({ k, v }: { k: string; v: ReactNode }) => (
  <div className="flex justify-between gap-3 border-b py-1.5 text-[13.5px] last:border-b-0" style={{ borderColor: LINE }}>
    <span style={{ color: MUTED }}>{k}</span><span className="min-w-0 truncate text-right font-medium">{v}</span>
  </div>
);

function NeedsYou({ productionId, slug }: { productionId: number; slug: string }) {
  const q = useApprovals(productionId);
  const waiting = (q.data ?? []).filter((a) => a.mine);
  return (
    <Box title="Needs you">
      {waiting.length ? (
        <>
          <p className="text-[14px]">{waiting.length} waiting for your review.</p>
          <Link href={`/${slug}/approvals`} className="mt-2 inline-flex h-8 items-center rounded-md bg-[#0b2447] px-3 text-[13px] font-semibold text-white hover:bg-[#132e57]">Review</Link>
        </>
      ) : <p className="text-[13.5px]" style={{ color: MUTED }}>Nothing needs you right now.</p>}
    </Box>
  );
}

function ApprovalsTab({ productionId }: { productionId: number }) {
  const q = useApprovals(productionId);
  const rows = q.data ?? [];
  return (
    <Box title="Approvals">
      {rows.length ? rows.map((a) => <ApprovalRow key={a.id} a={a} light />) : <p className="text-[13.5px]" style={{ color: MUTED }}>{q.isLoading ? "Loading…" : "Nothing to approve yet. The run of show, speaker bios and clips come here for your OK."}</p>}
    </Box>
  );
}

/** What each host-team role may do, in plain words (the role picker and the roles list). */
const ROLE_DOES: Partial<Record<MemberRole, [string, string]>> = {
  client_admin: ["Can approve and invite", "Approves the run of show, bios and scripts, and adds people"],
  client_reviewer: ["Can approve", "Approves the run of show, bios and scripts for the event"],
  client_contributor: ["Can add", "Adds speakers, sponsors, images and videos. MV approves before air."],
  client_viewer: ["View only", "Sees the run of show"],
  sponsor_contact: ["Speaks for a sponsor", "Sees only their sponsor, and sends the file for their spot"],
};
const roleWord = (r: MemberRole) => ROLE_DOES[r]?.[0] ?? ROLE_LABEL[r];

/** The client's own people. A Client Admin can add people with a role; the server puts them in the admin's own org.
 *  Invites are stored only: nothing is emailed until invites are switched on. */
function Team({ p, roles: showRoles = false }: { p: Production; roles?: boolean }) {
  const q = useMembers(p.id);
  const rows = (q.data ?? []).filter((m) => sideOf(m.role) === "client" && m.status !== "removed");
  const roles = assignable(p).filter((r) => HOST_TEAM_ROLES.includes(r));
  const [open, setOpen] = useState(showRoles);
  const [f, setF] = useState<{ email: string; role: MemberRole }>({ email: "", role: roles.includes("client_contributor") ? "client_contributor" : "client_reviewer" });
  const [done, setDone] = useState("");
  const [sponsor, setSponsor] = useState("");
  const add = useInvite(p.id);
  // A6: a Sponsor Contact speaks for one of the event's sponsors.
  const isSponsor = f.role === "sponsor_contact";
  const sponsors = useSponsors(isSponsor || rows.some((m) => m.role === "sponsor_contact") ? p.id : null);
  const noSponsors = isSponsor && !sponsors.isLoading && !(sponsors.data ?? []).length;
  const ok = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(f.email.trim()) && (!isSponsor || !!sponsor);
  const word = (m: (typeof rows)[number]) => {
    const n = m.role === "sponsor_contact" ? sponsors.data?.find((x) => x.id === m.sponsorId)?.name : "";
    return n ? `Speaks for ${n}` : roleWord(m.role);
  };
  const max = showRoles ? 8 : 4;
  return (
    <Box title="Your team">
      {rows.slice(0, max).map((m) => (
        <div key={m.id} className="flex items-center gap-2 border-b py-1.5 text-[13.5px] last:border-b-0" style={{ borderColor: LINE }}>
          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#0b2447] text-[10.5px] font-bold text-white" aria-hidden>{initials(m.name || m.email)}</span>
          <span className="min-w-0 flex-1 truncate">{m.name || m.email}</span>
          <span className="shrink-0 text-[12.5px]" style={{ color: MUTED }}>{m.status === "invited" ? "Invite saved" : word(m)}</span>
        </div>
      ))}
      {rows.length > max && <p className="pt-1 text-[12.5px]" style={{ color: MUTED }}>and {rows.length - max} more</p>}
      {roles.length > 0 && !open && <button type="button" className="mt-2 text-[13px] font-semibold text-[#1f4f8f] hover:underline" onClick={() => setOpen(true)} data-testid="portal-add-person">Add a person</button>}
      {roles.length > 0 && open && (
        <form className="mt-2 flex flex-col gap-2" onSubmit={(e) => { e.preventDefault(); if (ok) add.mutate({ email: f.email.trim(), role: f.role, ...(isSponsor ? { sponsorId: Number(sponsor) } : {}) }, { onSuccess: (m) => { setDone(`Invite saved for ${m.email}. It's sent once invites are switched on.`); setF({ ...f, email: "" }); setSponsor(""); } }); }}>
          <div className="flex gap-2">
            <input type="email" value={f.email} onChange={(e) => { setF({ ...f, email: e.target.value }); setDone(""); }} placeholder="Team member's email" aria-label="Team member's email" className="h-9 min-w-0 flex-1 rounded-md border px-2.5 text-[14px] outline-none focus:ring-2 focus:ring-[#1f4f8f]/30" style={{ borderColor: LINE }} data-testid="portal-invite-email" />
            <select value={f.role} onChange={(e) => { setF({ ...f, role: e.target.value as MemberRole }); setSponsor(""); }} className="h-9 rounded-md border px-2 text-[13.5px]" style={{ borderColor: LINE }} aria-label="Role" data-testid="portal-invite-role">
              {roles.map((r) => <option key={r} value={r}>{roleWord(r)}</option>)}
            </select>
          </div>
          {isSponsor && (
            <select value={sponsor} onChange={(e) => setSponsor(e.target.value)} disabled={sponsors.isLoading || noSponsors} className="h-9 rounded-md border px-2 text-[13.5px] disabled:opacity-60" style={{ borderColor: LINE }} aria-label="Sponsor they speak for" data-testid="portal-invite-sponsor">
              <option value="">{sponsors.isLoading ? "Loading sponsors…" : noSponsors ? "No sponsors on this event yet" : "Sponsor they speak for"}</option>
              {(sponsors.data ?? []).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
            </select>
          )}
          <button type="submit" disabled={!ok || add.isPending} className="h-9 rounded-md bg-[#0b2447] text-[13.5px] font-semibold text-white hover:bg-[#132e57] disabled:opacity-50" data-testid="portal-invite-save">{add.isPending ? "Saving…" : "Save invite"}</button>
          <p className="text-[12.5px]" style={{ color: add.error ? "#b42318" : done ? "#1d7a46" : MUTED }}>{add.error?.message ?? (done || (isSponsor ? "They see only their sponsor, and send the file for their spot. Invites are saved now and sent once invites are switched on." : "They sign in with a code sent to their email. Invites are saved now and sent once invites are switched on."))}</p>
        </form>
      )}
      {showRoles && roles.length > 0 && (
        <dl className="mt-3 flex flex-col gap-1.5 border-t pt-2.5 text-[12.5px]" style={{ borderColor: LINE }}>
          {roles.map((r) => ROLE_DOES[r] && <div key={r}><dt className="font-semibold">{ROLE_DOES[r]![0]}</dt><dd style={{ color: MUTED }}>{ROLE_DOES[r]![1]}</dd></div>)}
        </dl>
      )}
    </Box>
  );
}
