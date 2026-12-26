import { SessionCapture } from "./SessionCapture";
import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Link } from "wouter";
import { StudioConsole } from "@/components/StudioConsole";
import { adminGet, adminSend } from "@/lib/adminApi";
import { useLive } from "./LiveApp";
import { STATUS_LABEL, useRunOfShow, useStages, type Session } from "./api";
import { Btn, C, Card, LinkBtn, Pill, Row } from "./ui";

export function StageStudio({ id }: { id: number }) {
  const { current, isAdmin } = useLive();
  const stages = useStages(isAdmin ? (current?.id ?? null) : null, true);
  const stage = stages.data?.find((s) => s.id === id && s.productionId === current?.id);
  const back = (
    <a className="block p-4 underline" href="/live/control">
      Back to Live Control
    </a>
  );
  if (!stages.isFetchedAfterMount && !stages.isError) return <p>Checking studio…</p>;
  if (!isAdmin || stages.isError || !stage?.studioId || !stage.consoleEventId)
    return <div className="p-6">Studio link unavailable.{back}</div>;
  return (
    <StudioConsole
      key={stage.studioId}
      adminGet={adminGet}
      adminSend={adminSend}
      view="live"
      eventId={stage.consoleEventId}
      fixedStudioId={stage.studioId}
      kind="event"
      simple
      onLeave={() => window.location.assign("/live/control")}
    />
  );
}

function Checklist({ field }: { field: boolean }) {
  const steps = field
    ? [
        "Name and isolate cameras A, B and C • pilot with phone, Mac camera and iPad",
        "Check a clean venue master and monitor for echo",
        "Record and replay a local backup",
        "Confirm the A/V technician and relief handoff",
      ]
    : [
        "Match the approved Run of Show to the stage console",
        "Rehearse Alex’s cues with the field technician",
        "Check program return, audio sync and recording",
        "Confirm each on-air cut with a human operator",
      ];
  const [done, setDone] = useState<string[]>([]);
  return (
    <Card
      className="lg:col-span-2"
      title={field ? "Field checks" : "Producer checks"}
      action={
        <Pill>
          {done.length} / {steps.length}
        </Pill>
      }
    >
      <p className="mb-2 text-sm" style={{ color: C.muted }}>
        Manual rehearsal only. Checks reset when you leave this view. No device telemetry.
      </p>
      <div className="grid gap-x-5 lg:grid-cols-2">
        {steps.map((step) => (
          <label
            key={step}
            className="flex min-h-14 cursor-pointer items-center gap-3 border-t py-3 text-sm"
            style={{ borderColor: C.line }}
          >
            <input
              type="checkbox"
              className="size-5 shrink-0"
              checked={done.includes(step)}
              onChange={() => setDone((prev) => (prev.includes(step) ? prev.filter((x) => x !== step) : [...prev, step]))}
            />
            {step}
          </label>
        ))}
      </div>
      <p className="text-sm" style={{ color: C.muted }}>
        A single mixed feed is fallback only. Independent inputs need a hardware test.
      </p>
    </Card>
  );
}

function Schedule({ sessions, timezone }: { sessions: Session[]; timezone: string }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 15000);
    return () => clearInterval(timer);
  }, []);
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone || "UTC",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  });
  const rows = sessions
    .filter((s) => s.status !== "cancelled" && Date.parse(s.endsAt) > now && Date.parse(s.startsAt) < Date.parse(s.endsAt))
    .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt))
    .slice(0, 4);
  return (
    <Card title="Scheduled now & next">
      <p className="mb-2 text-sm" style={{ color: C.muted }}>
        Working schedule · Confirm on-air status in the studio.
      </p>
      {!rows.length && <p>No upcoming sessions on this stage.</p>}
      {rows.map((s) => (
        <div key={s.id} className="border-t py-3" style={{ borderColor: C.line }}>
          <div className="flex flex-wrap items-center gap-2 text-xs" style={{ color: C.muted }}>
            {Date.parse(s.startsAt) <= now && <Pill tone="gold">Scheduled now</Pill>}
            {fmt.format(Date.parse(s.startsAt))} · {s.durationMinutes} min · {s.status}
          </div>
          <p className="mt-1 break-words font-semibold">{s.title}</p>
        </div>
      ))}
    </Card>
  );
}

export default function StageDesk({ compact = false }: { compact?: boolean }) {
  const { current, side, isAdmin, stagePick, setStage } = useLive();
  const qc = useQueryClient();
  const [field, setField] = useState(side === "crew");
  const stages = useStages(current?.id ?? null);
  const list = stages.data ?? [];
  const stage = list.find((s) => s.id === stagePick) ?? list[0];
  const q = useRunOfShow(current?.id ?? null, stage?.id ?? null);
  const ros = q.isError ? undefined : q.data;
  useEffect(() => {
    if (!stage || compact) return;
    const timer = setInterval(() => {
      if (document.visibilityState === "visible")
        void qc.invalidateQueries({ queryKey: ["/api/production", "productions", current?.id, "ros", stage.id] });
    }, 60000);
    return () => clearInterval(timer);
  }, [stage?.id, current?.id, compact, qc]);
  if (!current) return <Card>Choose a production in Events.</Card>;
  const mv = side === "mv";
  const approved = ros?.approvedVersion;
  const groups = [
    ["Plan", "/run-of-show", "Run of Show"],
    ["Run", "/control", "Live Control"],
    ...(mv ? [["Deliver", "/approvals", "Approvals"]] : []),
  ];
  return (
    <section className="grid min-w-0 gap-3" aria-label="Production workflow">
      <nav className={mv ? "grid grid-cols-3 gap-2" : "grid grid-cols-2 gap-2"} aria-label="Production steps">
        {groups.map(([name, href, label]) => (
          <Link
            key={name}
            href={href}
            className="rounded-lg border p-3"
            style={
              name === "Run" && !compact
                ? { background: C.active, color: C.onActive, borderColor: C.active }
                : { background: C.card, borderColor: C.line }
            }
          >
            <strong className="block text-lg">{name}</strong>
            <span className="text-sm">{label}</span>
          </Link>
        ))}
      </nav>
      <div className="flex flex-wrap items-center gap-3">
        <Pill tone="gold">{STATUS_LABEL[current.status]}</Pill>
        {list.length > 0 && (
          <select
            aria-label="Stage"
            className="min-h-12 max-w-full rounded-md border px-3 font-semibold"
            style={{ background: C.card, borderColor: C.line }}
            value={stage.id}
            onChange={(e) => setStage(Number(e.target.value))}
          >
            {list.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        )}
        {!compact && mv && (
          <div className="flex flex-wrap gap-2 md:ml-auto">
            {["Remote producer", "Field crew"].map((name, i) => (
              <Btn
                key={name}
                className="min-h-12"
                primary={field === !!i}
                aria-pressed={field === !!i}
                onClick={() => setField(!!i)}
              >
                {name}
              </Btn>
            ))}
          </div>
        )}
      </div>
      {stages.isError ? (
        <Card>Stage information unavailable.</Card>
      ) : !stage ? (
        <Card>{stages.isLoading ? "Checking stages…" : "No stage assigned."}</Card>
      ) : (
        <div className="grid min-w-0 gap-3 lg:grid-cols-2">
          <Card title="Stage readiness">
            <Row label="Studio">
              {!stage.studioId ? "Unlinked" : stage.consoleEventId ? "Link verified" : "Assigned · unverified"}
            </Row>
            <Row label="Working plan">
              {ros ? "v" + ros.version + " · " + ros.state.replaceAll("_", " ") : q.isError ? "Unavailable" : "Checking…"}
            </Row>
            <Row label="Approved plan">{!ros ? "Unknown" : approved ? "v" + approved : "None"}</Row>
            {ros && approved !== ros.version && (
              <p className="mt-3 text-sm" style={{ color: C.muted }}>
                {approved ? "The studio follows the last approved version." : "Confirm client approval before running the plan."}
              </p>
            )}
            <div className="mt-4 flex flex-wrap gap-2">
              {mv && (
                <LinkBtn className="min-h-12" href="/ai">
                  Alex cues
                </LinkBtn>
              )}
              {isAdmin && stage.studioId && stage.consoleEventId && !field && (
                <LinkBtn className="min-h-12" primary href={"/control/studio/" + stage.id + "?p=" + current.id}>
                  Open stage studio
                </LinkBtn>
              )}
              <Btn
                className="min-h-12"
                disabled={stages.isFetching || q.isFetching}
                onClick={() => {
                  void qc.invalidateQueries({ queryKey: ["/api/production", "productions"], refetchType: "active" });
                }}
              >
                Refresh
              </Btn>
            </div>
          </Card>
          {ros ? (
            <Schedule sessions={ros.sessions} timezone={ros.timezone} />
          ) : (
            <Card>{q.isError ? "Schedule unavailable. Try Refresh." : "Loading schedule…"}</Card>
          )}
          {!compact && !field && isAdmin && !!stage.studioId && stage.consoleEventId && (
            <SessionCapture key={stage.id} production={current.id} stage={stage.id} studioId={stage.studioId} eventId={stage.consoleEventId} ros={ros} />
          )}
          {!compact && <Checklist key={stage.id + ":" + field} field={field} />}
        </div>
      )}
    </section>
  );
}
