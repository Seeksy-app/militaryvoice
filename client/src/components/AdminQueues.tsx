import { Fragment, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Check, ChevronDown, ChevronRight, Loader2 } from "lucide-react";
import { adminGet, adminSend } from "@/lib/adminApi";
import { useToast } from "@/hooks/use-toast";

// Admin → System → Queues (design approved by Andrew via PM, 19 Dec 2026): every queue the site runs, one row each, with
// a red or amber flag and its rule in words, and where it's fixed. A row opens to its 10 oldest or stuck items and the
// podcaster each one belongs to. Read-only: no retry or delete here.

type Link = { label: string; href: string } | null;
type Row = { key: string; group: "worker" | "mail" | "social" | "workers" | "more"; name: string; waiting: number | null; inProgress: number | null; oldestMin: number | null; failed24h: number | null; flag: "ok" | "amber" | "red"; rule: string; link: Link };
type Queues = { checkedAt: string; rows: Row[] };
type Item = { id: string | number; what: string; state: "waiting" | "in progress" | "stuck" | "failed" | "held"; ageMin: number | null; error: string | null; link: Link; account: { email: string; name: string; show: string } | null; note?: string | null };
type Detail = { key: string; name: string; items: Item[] };

const NAVY = "#053877";
const RED = "#b42318";
const AMBER = "#9A6700";
const GROUPS: [Row["group"], string][] = [["worker", "Worker"], ["mail", "Mail and texts"], ["social", "Social"], ["workers", "Workers"]];

/** Minutes as people say them: "6 min", "1 h 12 min", "26 h", "3 d". */
export function mins(m: number | null | undefined): string {
  if (m === null || m === undefined) return "—";
  if (m < 1) return "under 1 min";
  if (m < 60) return `${Math.round(m)} min`;
  if (m < 24 * 60) { const h = Math.floor(m / 60), r = Math.round(m % 60); return r && h < 10 ? `${h} h ${r} min` : `${h} h`; }
  return `${Math.round(m / (24 * 60))} d`;
}
const num = (n: number | null) => (n === null ? "—" : String(n));

function Flag({ r }: { r: Row }) {
  // An OK row's rule says when it would go red: a hover hint (heartbeat rows show theirs in the row instead).
  if (r.flag === "ok") return <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-sm text-[#475467]" title={r.group === "workers" ? undefined : r.rule ? r.rule.charAt(0).toUpperCase() + r.rule.slice(1) : undefined}><Check className="h-4 w-4 text-[#079455]" />OK</span>;
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-sm font-semibold" style={{ color: r.flag === "red" ? RED : AMBER }}>
      <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: r.flag === "red" ? RED : "#DC6803" }} />{r.rule}
    </span>
  );
}

function Go({ link }: { link: Link }) {
  if (!link) return null;
  return <a href={link.href} className="whitespace-nowrap font-semibold hover:underline" style={{ color: NAVY }}>{link.label} →</a>;
}

/** "Open <show>": view the site as that podcaster (the header's view-as; the email goes in the body, never a URL). */
function Who({ a }: { a: Item["account"] }) {
  const { toast } = useToast();
  if (!a) return <span className="text-[#98a2b3]">—</span>;
  const label = a.show || a.name || "Their account";
  const open = async () => {
    try {
      const r = (await (await adminSend("POST", "/api/admin/view-as", { email: a.email })).json()) as { to?: string };
      window.open(r.to || "/host/dashboard", "_blank");
    } catch (e) { toast({ title: "Couldn't open their view", description: (e as Error).message, variant: "destructive" }); }
  };
  return (
    <button type="button" onClick={() => void open()} className="text-left font-semibold hover:underline" style={{ color: NAVY }} title={a.show && a.name ? `${a.name}, ${a.show}` : undefined} data-testid="queue-item-account">
      {label}
    </button>
  );
}

const bad = (s: Item["state"]) => s === "failed" || s === "stuck";
const age = (it: Item) => it.ageMin === null ? it.state : it.state === "waiting" || it.state === "held" ? mins(it.ageMin) : `${it.state} ${mins(it.ageMin)}${it.state === "failed" ? " ago" : ""}`;

/** The 10 oldest or stuck items of one queue, fetched when the row opens. */
function Items({ k, phone }: { k: string; phone?: boolean }) {
  const q = useQuery<Detail>({ queryKey: ["/api/admin/queues", k], queryFn: () => adminGet(`/api/admin/queues/${encodeURIComponent(k)}`), refetchInterval: 30_000 });
  if (q.isLoading) return <p className="flex items-center gap-2 py-2 text-[13px] text-[#667085]"><Loader2 className="h-4 w-4 animate-spin" /> Loading the oldest items…</p>;
  if (q.error) return <p className="py-2 text-[13px] font-semibold" style={{ color: RED }}>Couldn't load them: {(q.error as Error).message}</p>;
  const items = q.data?.items ?? [];
  if (!items.length) return <p className="py-2 text-[13px] text-[#667085]">Nothing waiting or stuck.</p>;
  if (phone) {
    return (
      <ul className="mt-2 divide-y divide-[#eaecf0] rounded-lg border border-[#eaecf0] bg-white text-[13px]">
        {items.map((it) => (
          <li key={it.id} className="px-3 py-2">
            <div className="flex items-baseline justify-between gap-2">
              {it.link ? <a href={it.link.href} className="min-w-0 truncate font-semibold hover:underline" style={{ color: NAVY }}>{it.what}</a> : <span className="min-w-0 truncate font-semibold text-[#101828]">{it.what}</span>}
              <span className="shrink-0 tabular-nums" style={{ color: bad(it.state) ? RED : "#475467" }}>{age(it)}</span>
            </div>
            <div className="mt-0.5"><Who a={it.account} /></div>
            {it.error && <p className="mt-0.5 break-words" style={{ color: RED }}>{it.error}</p>}
            {it.note && <p className="mt-0.5 break-words text-[12px] text-[#667085]">{it.note}</p>}
          </li>
        ))}
      </ul>
    );
  }
  return (
    <table className="w-full table-fixed rounded-lg border border-[#eaecf0] bg-white text-[13px]">
      <colgroup><col style={{ width: "30%" }} /><col style={{ width: "22%" }} /><col style={{ width: "16%" }} /><col /></colgroup>
      <thead><tr className="text-left text-xs text-[#667085]">{["Item", "Podcaster", "Age", "Error"].map((t) => <th key={t} className="px-3 py-1.5 font-semibold">{t}</th>)}</tr></thead>
      <tbody>
        {items.map((it) => (
          <tr key={it.id} className="border-t border-[#eaecf0] align-top">
            <td className="px-3 py-1.5">
              <div className="truncate">{it.link ? <a href={it.link.href} className="font-semibold hover:underline" style={{ color: NAVY }}>{it.what}</a> : <span className="font-semibold text-[#101828]">{it.what}</span>}</div>
              {/* What the server knows about why it's waiting (posts: platforms, when, Upload-Post's last word). */}
              {it.note && <p className="mt-0.5 break-words text-[12px] text-[#667085]">{it.note}</p>}
            </td>
            <td className="truncate px-3 py-1.5"><Who a={it.account} /></td>
            <td className="px-3 py-1.5 tabular-nums" style={{ color: bad(it.state) ? RED : "#101828" }}>{age(it)}</td>
            <td className="break-words px-3 py-1.5" style={{ color: it.error ? RED : "#475467" }}>{it.error || "—"}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Table({ rows, beats, open, toggle }: { rows: Row[]; beats: boolean; open: Set<string>; toggle: (k: string) => void }) {
  return (
    <div className="hidden sm:block">
    <table className="w-full table-fixed text-sm">
      <colgroup>{["25%", "9%", "10%", "11%", "10%", "18%", "17%"].map((w, i) => <col key={i} style={{ width: w }} />)}</colgroup>
      <thead>
        <tr className="text-left text-xs font-semibold text-[#667085]">
          {(beats ? ["Worker", "Heartbeat", "", "", "", "Status", ""] : ["Queue", "Waiting", "In progress", "Oldest wait", "Failed 24 h", "Status", ""]).map((t, i) => (
            <th key={i} className={`px-3 py-2 font-semibold ${!beats && i >= 1 && i <= 4 ? "text-right" : ""} ${i === 0 ? "pl-5" : ""}`}>{t}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => {
          const on = open.has(r.key);
          const waitRed = r.flag === "red" && /wait|held|due/i.test(r.rule);
          return (
            <Fragment key={r.key}>
              <tr className={`border-t border-[#eaecf0] ${on ? "bg-[#f9fafb]" : ""}`} data-testid={`queue-${r.key}`}>
                <td className="py-2.5 pl-5 pr-3">
                  {beats ? <span className="font-semibold text-[#101828]">{r.name}</span> : (
                    <button type="button" onClick={() => toggle(r.key)} aria-expanded={on} className="inline-flex items-center gap-1.5 text-left font-semibold text-[#101828]">
                      {on ? <ChevronDown className="h-4 w-4 shrink-0 text-[#667085]" /> : <ChevronRight className="h-4 w-4 shrink-0 text-[#667085]" />}{r.name}
                    </button>
                  )}
                </td>
                {beats ? <td colSpan={4} className="px-3 py-2.5 text-[#475467]">{r.flag === "ok" ? r.rule : ""}</td> : <>
                  <td className="px-3 py-2.5 text-right tabular-nums" style={{ color: r.waiting === null ? "#98a2b3" : "#101828" }}>{num(r.waiting)}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums" style={{ color: r.inProgress === null ? "#98a2b3" : "#101828" }}>{num(r.inProgress)}</td>
                </>}
                {!beats && <td className="px-3 py-2.5 text-right tabular-nums" style={{ color: waitRed ? RED : "#101828" }}>{mins(r.oldestMin)}</td>}
                {!beats && <td className="px-3 py-2.5 text-right tabular-nums" style={{ color: r.failed24h ? RED : r.failed24h === null ? "#98a2b3" : "#101828", fontWeight: r.failed24h ? 600 : 400 }}>{num(r.failed24h)}</td>}
                <td className="px-3 py-2.5"><Flag r={r} /></td>
                <td className="py-2.5 pl-3 pr-5 text-right"><Go link={r.link} /></td>
              </tr>
              {on && (
                <tr className="bg-[#f9fafb]">
                  <td colSpan={7} className="px-5 pb-4 pt-1">
                    <p className="mb-2 text-xs font-semibold text-[#667085]">Oldest and stuck, up to 10</p>
                    <Items k={r.key} />
                  </td>
                </tr>
              )}
            </Fragment>
          );
        })}
      </tbody>
    </table>
    </div>
  );
}

function Cards({ rows, beats, open, toggle }: { rows: Row[]; beats: boolean; open: Set<string>; toggle: (k: string) => void }) {
  return (
    <ul className="sm:hidden">
      {rows.map((r) => {
        const on = open.has(r.key);
        return (
          <li key={r.key} className="border-t border-[#eaecf0] px-4 py-3">
            <div className="flex items-start justify-between gap-2">
              {beats ? <p className="font-semibold text-[#101828]">{r.name}</p> : (
                <button type="button" onClick={() => toggle(r.key)} aria-expanded={on} className="inline-flex items-center gap-1 text-left font-semibold text-[#101828]">
                  {on ? <ChevronDown className="h-4 w-4 shrink-0 text-[#667085]" /> : <ChevronRight className="h-4 w-4 shrink-0 text-[#667085]" />}{r.name}
                </button>
              )}
              <Flag r={r} />
            </div>
            <p className="mt-1 text-[13px] tabular-nums text-[#475467]">
              {beats ? (r.flag === "ok" ? r.rule : "") : [r.waiting !== null && `${r.waiting} waiting`, r.inProgress !== null && `${r.inProgress} in progress`, r.oldestMin !== null && `oldest ${mins(r.oldestMin)}`, r.failed24h !== null && `${r.failed24h} failed`].filter(Boolean).join(" · ")}
            </p>
            {r.link && <div className="mt-1 text-[13px]"><Go link={r.link} /></div>}
            {on && <Items k={r.key} phone />}
          </li>
        );
      })}
    </ul>
  );
}

export function AdminQueues() {
  const q = useQuery<Queues>({ queryKey: ["/api/admin/queues"], queryFn: () => adminGet("/api/admin/queues"), refetchInterval: 30_000 });
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [more, setMore] = useState(false);
  const toggle = (k: string) => setOpen((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  const rows = q.data?.rows ?? [];
  const reds = rows.filter((r) => r.flag === "red");
  const ambers = rows.filter((r) => r.flag === "amber");
  const ago = q.data ? Math.max(0, Math.round((Date.now() - new Date(q.data.checkedAt).getTime()) / 1000)) : 0;
  const extra = rows.filter((r) => r.group === "more");
  const extraBad = extra.filter((r) => r.flag !== "ok");

  return (
    <div className="space-y-4" data-testid="admin-queues">
      <section className="flex flex-wrap items-center gap-3 rounded-2xl border border-[#eaecf0] bg-white p-4">
        <span className="h-3 w-3 shrink-0 rounded-full" style={{ background: !q.data ? "#98a2b3" : reds.length ? RED : ambers.length ? "#DC6803" : "#079455" }} />
        <div className="min-w-0 flex-1">
          <h2 className="text-pretty text-base font-bold text-[#101828]">
            {q.isLoading ? "Counting the queues…" : q.error ? "Couldn't count the queues" : reds.length ? `${reds.length === 1 ? "1 queue needs" : `${reds.length} queues need`} a look: ${reds.map((r) => r.name).join(", ")}` : "All queues are moving"}
          </h2>
          <p className="text-pretty text-[13px] text-[#475467]">
            {q.error ? (q.error as Error).message : `${ambers.length ? `${ambers.length} to watch. ` : ""}Counted ${ago < 60 ? `${ago} seconds` : mins(ago / 60)} ago, every 30 seconds. Red goes to Slack through System health; amber stays here.`}
          </p>
        </div>
        <span className="hidden text-[13px] text-[#475467] sm:inline">Read-only</span>
      </section>

      {GROUPS.map(([g, title]) => {
        const rs = rows.filter((r) => r.group === g);
        if (!rs.length) return null;
        return (
          <section key={g} className="overflow-hidden rounded-2xl border border-[#eaecf0] bg-white">
            <h3 className="px-5 py-3 text-xs font-bold uppercase tracking-[0.14em] text-[#667085]">{title}</h3>
            <Table rows={rs} beats={g === "workers"} open={open} toggle={toggle} />
            <Cards rows={rs} beats={g === "workers"} open={open} toggle={toggle} />
          </section>
        );
      })}

      {extra.length > 0 && (more ? (
        <section className="overflow-hidden rounded-2xl border border-[#eaecf0] bg-white">
          <button type="button" onClick={() => setMore(false)} className="flex w-full items-center gap-1 px-5 py-3 text-left text-xs font-bold uppercase tracking-[0.14em] text-[#667085]"><ChevronDown className="h-4 w-4" /> More</button>
          <Table rows={extra} beats={false} open={open} toggle={toggle} />
          <Cards rows={extra} beats={false} open={open} toggle={toggle} />
        </section>
      ) : (
        <button type="button" onClick={() => setMore(true)} className="flex items-start gap-1 px-1 text-left text-[13px] text-[#475467] hover:text-[#101828]" data-testid="queues-more">
          <ChevronRight className="mt-0.5 h-4 w-4 shrink-0" />
          <span className="text-pretty">More: {extra.map((r) => r.name).join(", ")} {extraBad.length ? <strong style={{ color: extraBad.some((r) => r.flag === "red") ? RED : AMBER }}>({extraBad.length} to look at)</strong> : "(all OK)"}</span>
        </button>
      ))}
    </div>
  );
}
