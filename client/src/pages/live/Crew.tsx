import { useState } from "react";
import { X } from "lucide-react";
import { useLive } from "./LiveApp";
import { ALEX_JOB_LABEL, ALEX_JOBS, assignable as rolesFor, canManageAlex, ROLE_LABEL, sideOf, useInvite, useMembers, useOrgs, usePatchMember, useSponsors, type AlexJob, type Member, type MemberRole, type Side } from "./api";
import { Btn, C, Card, Coming, Field, FONT_COND, Input, Pill, Select } from "./ui";

const NEW = "new";

/**
 * Crew & Technical, phase 1: the people on a production and their roles. Invites are stored only: nothing is emailed
 * until Andrew approves the invite text and invites are switched on. Kit and Signal come with phase 3.
 */
const GROUPS: { side: Side; title: string }[] = [
  { side: "mv", title: "MilitaryVoices.ai" },
  { side: "crew", title: "Crew" },
  { side: "client", title: "Client" },
];

export default function Crew() {
  const { current, side, email } = useLive();
  const [tab, setTab] = useState<"crew" | "kit" | "signal">("crew");
  const members = useMembers(current?.id ?? null);
  if (!current) return <p style={{ color: C.muted }}>Pick or create a production first.</p>;
  // Alex stays listed when she's off, so MV can put her back. She leads the MilitaryVoices.ai group.
  const rows = (members.data ?? []).filter((m) => m.status !== "removed" || m.ai).sort((a, b) => Number(!!b.ai) - Number(!!a.ai));
  const assignable = rolesFor(current);
  // Crew see only their own vendor's people; MV see everyone, grouped.
  const groups = side === "mv" ? GROUPS : GROUPS.filter((g) => g.side === side);

  return (
    <div className="flex flex-col gap-3" data-testid="live-crew">
      <div className="flex items-center gap-4">
        <h1 className="text-[24px] font-semibold leading-none" style={{ fontFamily: FONT_COND }}>Crew &amp; Technical</h1>
        <div className="flex gap-1" role="tablist">
          {(["crew", "kit", "signal"] as const).map((t) => (
            <button
              key={t}
              type="button"
              role="tab"
              aria-selected={tab === t}
              onClick={() => setTab(t)}
              className="h-8 rounded-md px-3 text-[13.5px] font-semibold hover:bg-[var(--lv-hover)]"
              style={tab === t ? { background: C.active, color: C.onActive } : { color: C.muted }}
            >
              {t === "crew" ? "People" : t === "kit" ? "Kit" : "Signal"}
            </button>
          ))}
        </div>
      </div>

      {tab === "kit" && <Card><Coming what="Equipment list with owner, serial and spares, made from the single-stage template" phase={3} /></Card>}
      {tab === "signal" && <Card><Coming what="Feed keys, connectivity tests, destinations with backups, escalation phone tree" phase={3} /></Card>}

      {tab === "crew" && (
        <>
          {assignable.length > 0 && <Invite key={current.id} productionId={current.id} roles={assignable} asMv={side === "mv"} />}
          <Card testId="live-people">
            {/* Never "No one yet" before the list has arrived (PM, 27 Nov). */}
            {members.isLoading ? <p className="py-1 text-[13.5px]" style={{ color: C.muted }} data-testid="live-people-loading">Loading…</p>
              : members.isError ? <p className="py-1 text-[13.5px]" style={{ color: C.muted }}>Couldn't load the people just now. Try again in a moment.</p>
              : groups.map((g, i) => {
              const list = rows.filter((m) => sideOf(m.role) === g.side);
              return (
                <div key={g.side} className={i ? "mt-3" : ""} data-testid={`live-group-${g.side}`}>
                  <p className="mb-0.5 text-[13px] font-semibold uppercase" style={{ fontFamily: FONT_COND, letterSpacing: ".08em", color: C.muted }}>{g.title} · {list.length}</p>
                  {list.length ? list.map((m) => m.ai ? <AlexRow key={m.id} m={m} productionId={current.id} canManage={canManageAlex(current)} /> : <MemberRow key={m.id} m={m} roles={assignable} productionId={current.id} self={m.email === email} />) : <p className="py-1 text-[13.5px]" style={{ color: C.muted }}>No one yet.</p>}
                </div>
              );
            })}
            {side === "mv" && <div className="mt-3"><Coming what="Call times, rates, contracts and confirmed, per crew member" phase={3} /></div>}
          </Card>
        </>
      )}
    </div>
  );
}

function Invite({ productionId, roles, asMv }: { productionId: number; roles: MemberRole[]; asMv: boolean }) {
  const [f, setF] = useState({ email: "", name: "", role: roles[0] });
  const [org, setOrg] = useState(""); // an org id, NEW, or ""
  const [orgName, setOrgName] = useState("");
  const [done, setDone] = useState("");
  const [sponsor, setSponsor] = useState("");
  const save = useInvite(productionId);
  // A6: a Sponsor Contact speaks for one sponsor of this production, and sees only that sponsor.
  const isSponsor = f.role === "sponsor_contact";
  const sponsors = useSponsors(isSponsor ? productionId : null);
  const s = sideOf(f.role);
  const kind = s === "crew" ? "vendor" : "client";
  // MV pick the vendor (crew) or client org; Crew Leads and Client Admins always add to their own, so they pick nothing.
  const needsOrg = asMv && s !== "mv";
  const orgs = useOrgs(kind, needsOrg);
  const ok = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(f.email.trim()) && (!needsOrg || (org && (org !== NEW || orgName.trim()))) && (!isSponsor || !!sponsor);
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!ok) return;
    const who = !needsOrg ? {} : org === NEW ? { newOrg: { name: orgName.trim(), kind } as const } : { orgId: Number(org) };
    save.mutate({ email: f.email.trim(), name: f.name.trim() || undefined, role: f.role, ...who, ...(isSponsor ? { sponsorId: Number(sponsor) } : {}) }, {
      onSuccess: (m) => { setDone(`Invite saved for ${m.email}. We'll send it when invites are switched on.`); setF({ ...f, email: "", name: "" }); if (org === NEW) { setOrg(""); setOrgName(""); } },
    });
  };
  return (
    <Card title="Add someone" testId="live-invite">
      <form onSubmit={submit} className={`grid grid-cols-1 items-end gap-2.5 ${isSponsor ? "lg:grid-cols-[minmax(0,1.2fr)_minmax(0,.9fr)_minmax(0,.9fr)_minmax(0,1fr)_minmax(0,1fr)_auto]" : "lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,.9fr)_minmax(0,1.1fr)_auto]"}`}>
        <Field label="Email"><Input type="email" value={f.email} onChange={(e) => { setF({ ...f, email: e.target.value }); setDone(""); }} placeholder="name@company.com" data-testid="live-invite-email" /></Field>
        <Field label="Name"><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Optional" maxLength={80} /></Field>
        <Field label="Role">
          <Select value={f.role} onChange={(e) => { setF({ ...f, role: e.target.value as MemberRole }); setOrg(""); setSponsor(""); }} data-testid="live-invite-role">
            {roles.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
          </Select>
        </Field>
        {needsOrg ? (
          org === NEW ? (
            <Field label={s === "crew" ? "New vendor" : "New client"}>
              <Input value={orgName} onChange={(e) => setOrgName(e.target.value)} placeholder={s === "crew" ? "AV company" : "Client's organisation"} maxLength={120} autoFocus data-testid="live-invite-neworg" />
            </Field>
          ) : (
            <Field label={s === "crew" ? "Vendor" : "Client organisation"}>
              <Select value={org} onChange={(e) => setOrg(e.target.value)} data-testid="live-invite-org">
                <option value="">Pick one</option>
                {(orgs.data ?? []).map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
                <option value={NEW}>{s === "crew" ? "New vendor…" : "New client…"}</option>
              </Select>
            </Field>
          )
        ) : <span className="hidden lg:block" />}
        {isSponsor && (
          <Field label="Sponsor they speak for">
            <SponsorPick value={sponsor} onChange={setSponsor} list={sponsors.data} loading={sponsors.isLoading} testId="live-invite-sponsor" />
          </Field>
        )}
        <Btn primary type="submit" disabled={!ok || save.isPending} data-testid="live-invite-save">{save.isPending ? "Saving…" : "Save invite"}</Btn>
      </form>
      <p className="mt-2 text-[13px]" style={{ color: save.error ? C.bad : done ? C.ok : C.muted }} role="status">
        {save.error?.message ?? (done || (isSponsor ? "A Sponsor Contact sees only their sponsor, and sends the file for their spot. Invites are saved, not emailed." : "Invites are saved, not emailed. We'll send them when invites are switched on."))}
      </p>
    </Card>
  );
}

/**
 * Alex, the AI team member (Andrew, 26 Nov): on every production, never invited, never approves. Her role doesn't
 * change; MV Admin and MV Coordinator pick her jobs or take her off and back on.
 */
function AlexRow({ m, productionId, canManage }: { m: Member; productionId: number; canManage: boolean }) {
  const patch = usePatchMember(productionId, m.id);
  const [editing, setEditing] = useState(false);
  const [jobs, setJobs] = useState<AlexJob[]>(m.jobs ?? []);
  const off = m.status === "removed";
  const has = m.jobs ?? [];
  const toggle = (j: AlexJob) => setJobs((x) => (x.includes(j) ? x.filter((y) => y !== j) : [...x, j]));
  const save = () => patch.mutate({ jobs: ALEX_JOBS.filter((j) => jobs.includes(j)) }, { onSuccess: () => setEditing(false) });
  return (
    <div className="border-b py-1.5 text-[13.5px] last:border-b-0" style={{ borderColor: C.line }} data-testid={`live-member-${m.id}`}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <div className="flex min-w-0 basis-full items-center gap-2.5 sm:basis-0 sm:flex-1">
          <img src="/alex.jpg" alt="" className="h-7 w-7 shrink-0 rounded-full object-cover" style={off ? { filter: "grayscale(1)", opacity: 0.6 } : undefined} />
          <div className="min-w-0">
            <p className="truncate font-semibold">Alex <span className="font-normal" style={{ color: C.muted }}>· AI team member</span></p>
            <p className="text-[12.5px] leading-snug" style={{ color: C.muted }} data-testid="live-alex-jobs">
              {off ? "Off this production. Alex's jobs here wait until Alex is back." : has.length ? has.map((j) => ALEX_JOB_LABEL[j]).join(" · ") : "No jobs on this production"}
            </p>
          </div>
        </div>
        {off ? <Pill>Off</Pill> : <Pill tone="ok">Active</Pill>}
        <span className="w-[150px] text-[13px]" style={{ color: C.muted }}>{ROLE_LABEL.alex}</span>
        {canManage ? (
          off ? (
            <Btn small onClick={() => patch.mutate({ status: "active" })} disabled={patch.isPending} data-testid="live-alex-back">Put back</Btn>
          ) : (
            <>
              <Btn small onClick={() => { setJobs(has); setEditing((e) => !e); }} aria-expanded={editing} data-testid="live-alex-edit">Jobs</Btn>
              <button
                type="button"
                onClick={() => { if (window.confirm("Take Alex off this production? Alex stops doing these jobs here until you put Alex back.")) patch.mutate({ status: "removed" }); }}
                className="flex h-8 w-8 items-center justify-center rounded-md hover:bg-[var(--lv-hover)]"
                style={{ color: C.muted }}
                aria-label="Take Alex off this production"
                title="Take off"
              >
                <X className="h-4 w-4" aria-hidden />
              </button>
            </>
          )
        ) : <span className="w-8" />}
      </div>
      {editing && !off && (
        <div className="mt-2 rounded-md border p-2.5" style={{ borderColor: C.line }} data-testid="live-alex-jobs-edit">
          <div className="grid grid-cols-1 gap-x-4 gap-y-1.5 sm:grid-cols-3">
            {ALEX_JOBS.map((j) => (
              <label key={j} className="flex cursor-pointer items-center gap-2 text-[13px]">
                <input type="checkbox" checked={jobs.includes(j)} onChange={() => toggle(j)} className="h-4 w-4 accent-[var(--lv-accent)]" />
                {ALEX_JOB_LABEL[j]}
              </label>
            ))}
          </div>
          <div className="mt-2.5 flex items-center gap-2">
            <Btn small primary onClick={save} disabled={patch.isPending} data-testid="live-alex-save">{patch.isPending ? "Saving…" : "Save jobs"}</Btn>
            <Btn small onClick={() => setEditing(false)}>Cancel</Btn>
            <span className="text-[12.5px]" style={{ color: C.muted }}>Alex never approves anything: approvals stay with people.</span>
          </div>
        </div>
      )}
      {patch.error && <p className="mt-1 text-[12px] text-[var(--lv-bad)]">{patch.error.message}</p>}
    </div>
  );
}

function MemberRow({ m, roles, productionId, self }: { m: Member; roles: MemberRole[]; productionId: number; self: boolean }) {
  const patch = usePatchMember(productionId, m.id);
  // Nobody changes their own row.
  const canChange = !self && roles.includes(m.role);
  // Becoming a Sponsor Contact needs a sponsor first, so the role waits here until one is picked.
  const [asSponsor, setAsSponsor] = useState(false);
  const isSponsor = m.role === "sponsor_contact" || asSponsor;
  const sponsors = useSponsors(isSponsor ? productionId : null);
  const sponsorName = sponsors.data?.find((x) => x.id === m.sponsorId)?.name;
  const pickRole = (r: MemberRole) => {
    if (r === "sponsor_contact") { setAsSponsor(true); return; }
    setAsSponsor(false);
    patch.mutate({ role: r });
  };
  const pickSponsor = (id: string) => {
    if (!id) return;
    patch.mutate(m.role === "sponsor_contact" ? { sponsorId: Number(id) } : { role: "sponsor_contact", sponsorId: Number(id) }, { onSuccess: () => setAsSponsor(false) });
  };
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b py-1.5 text-[13.5px] last:border-b-0" style={{ borderColor: C.line }} data-testid={`live-member-${m.id}`}>
      <div className="min-w-0 basis-full sm:basis-0 sm:flex-1">
        <p className="truncate font-semibold">{m.name || m.email}</p>
        <p className="truncate text-[12.5px]" style={{ color: C.muted }}>{m.name ? m.email : ""}{m.name && m.org ? " · " : ""}{m.org?.name ?? ""}{m.role === "sponsor_contact" && sponsorName ? ` · Speaks for ${sponsorName}` : ""}{self ? " · You" : ""}</p>
      </div>
      {m.status === "invited" ? <Pill tone="warn">Invite saved</Pill> : <Pill tone="ok">Active</Pill>}
      {canChange ? (
        <select
          value={asSponsor ? "sponsor_contact" : m.role}
          onChange={(e) => pickRole(e.target.value as MemberRole)}
          className="h-8 w-[150px] rounded-md border bg-transparent px-2 text-[13px] outline-none"
          style={{ borderColor: C.line, color: C.ink, colorScheme: C.scheme }}
          aria-label={`Role for ${m.email}`}
        >
          {roles.filter((r) => sideOf(r) === sideOf(m.role)).map((r) => <option key={r} value={r} style={{ background: C.bg }}>{ROLE_LABEL[r]}</option>)}
        </select>
      ) : (
        <span className="w-[150px] text-[13px]" style={{ color: C.muted }}>{ROLE_LABEL[m.role]}</span>
      )}
      {canChange && isSponsor && (
        <span className="w-[170px]">
          <SponsorPick value={asSponsor ? "" : String(m.sponsorId ?? "")} onChange={pickSponsor} list={sponsors.data} loading={sponsors.isLoading} small label={`Sponsor ${m.email} speaks for`} testId={`live-member-sponsor-${m.id}`} />
        </span>
      )}
      {canChange ? (
        <button
          type="button"
          onClick={() => { if (window.confirm(`Take ${m.email} off this production?`)) patch.mutate({ status: "removed" }); }}
          className="flex h-8 w-8 items-center justify-center rounded-md hover:bg-[var(--lv-hover)]"
          style={{ color: C.muted }}
          aria-label={`Remove ${m.email}`}
          title="Remove"
        >
          <X className="h-4 w-4" aria-hidden />
        </button>
      ) : <span className="w-8" />}
      {asSponsor && !patch.error && <span className="basis-full text-[12.5px] sm:text-right" style={{ color: C.muted }}>Pick the sponsor they speak for to make them a Sponsor Contact.</span>}
      {patch.error && <span className="text-[12px] text-[var(--lv-bad)]">{patch.error.message}</span>}
    </div>
  );
}

/** The production's sponsors, for a Sponsor Contact. Says so when there are none yet, rather than an empty list. */
export function SponsorPick({ value, onChange, list, loading, small, label, testId }: { value: string; onChange: (v: string) => void; list?: { id: number; name: string }[]; loading: boolean; small?: boolean; label?: string; testId?: string }) {
  const none = !loading && !(list ?? []).length;
  return (
    <Select value={value} onChange={(e) => onChange(e.target.value)} disabled={loading || none} aria-label={label} className={small ? "!h-8 !text-[13px]" : ""} data-testid={testId}>
      <option value="">{loading ? "Loading…" : none ? "No sponsors yet" : "Pick the sponsor"}</option>
      {(list ?? []).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
    </Select>
  );
}
