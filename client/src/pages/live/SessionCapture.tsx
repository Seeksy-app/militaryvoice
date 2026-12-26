import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import type { CaptureView } from "@shared/stageCapture";
import type { RunOfShow } from "./api";
import { Btn, Card, Row } from "./ui";

export function SessionCapture({
  production,
  stage,
  studioId,
  eventId,
  ros,
}: {
  production: number;
  stage: number;
  studioId: number;
  eventId: number;
  ros?: RunOfShow;
}) {
  const path = "/api/production/productions/" + production + "/stages/" + stage + "/capture";
  const [id, select] = useState(0);
  const request = async (body?: object): Promise<CaptureView & { blocked: boolean }> => {
    const response = await fetch(path, {
      method: body ? "POST" : "GET",
      cache: "no-store",
      ...(body ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}),
    });
    const data = await response.json().catch(() => null);
    if (!response.ok || !data?.state)
      throw new Error(data?.message || "Recorder unavailable. Refresh before continuing.");
    return data;
  };
  const q = useQuery({ queryKey: [path, studioId, eventId], queryFn: () => request(), retry: false, staleTime: 0 });
  const write = useMutation({
    mutationFn: (body: object) => request(body),
    retry: false,
    onSettled: async () => {
      await q.refetch();
    },
  });
  const view = q.data;
  const choices = ros?.state === "approved" ? ros.sessions.filter((s) => s.status === "confirmed" && !s.mvOnly) : [];
  const picked = choices.find((s) => s.id === id);
  const busy = q.isFetching || write.isPending;
  const active = view && !["idle", "ready", "failed"].includes(view.state);
  function act(action: "start" | "end" | "check") {
    if (!view || busy) return;
    const start = action === "start";
    if (
      action !== "check" &&
      !window.confirm(
        (start ? "Start a private rehearsal recording for " : "End only the session recording for ") +
          (start ? picked?.title : view.title) +
          "? Confirm the actual cue. The program continues.",
      )
    )
      return;
    write.mutate({
      action,
      studioId,
      eventId,
      sessionId: start ? id : view.sessionId,
      attempt: view.attempt,
      version: ros?.version,
      confirmed: action !== "check",
    });
  }
  return (
    <Card title="Session recording · rehearsal">
      {q.isError || !view ? (
        <p role="status">{q.error?.message || "Checking recorder…"}</p>
      ) : (
        <>
          <Row label="File">{view.state}</Row>
          {view.title && <p className="my-2 font-semibold">{view.title}</p>}
          {view.startedAt && <p>Started {new Date(view.startedAt).toLocaleString()}</p>}
          {view.endedAt && <p>Ended {new Date(view.endedAt).toLocaleString()}</p>}
          {view.state === "ready" && (
            <p>{view.captions ? "Caption lines found · review required" : "Captions unverified"} · Clips held</p>
          )}
          {view.state === "uncertain" && (
            <p role="alert">Recorder outcome unknown. Check the provider before retrying.</p>
          )}
          {view.state === "failed" && (
            <p role="alert">Recording failed. Verify storage and input before another take.</p>
          )}
          {active ? (
            <div className="flex flex-wrap gap-2 mt-3">
              <Btn className="min-h-12" disabled={busy} onClick={() => act("check")}>
                Check recording
              </Btn>
              {view.state === "recording" && (
                <Btn className="min-h-12" disabled={busy} onClick={() => act("end")}>
                  Confirm session end
                </Btn>
              )}
            </div>
          ) : view.blocked ? (
            <p>Requires rehearsal phase and an idle recorder.</p>
          ) : !choices.length ? (
            <p>Waiting for a confirmed session on an approved plan.</p>
          ) : (
            <>
              <select
                aria-label="Session to record"
                className="w-full min-h-12 my-2 border bg-transparent"
                value={picked?.id ?? 0}
                onChange={(e) => select(Number(e.target.value))}
              >
                <option value={0}>Choose a session</option>
                {choices.map((s) => (
                  <option key={s.id} value={s.id}>
                    {new Date(s.startsAt).toLocaleString()} · {s.title}
                  </option>
                ))}
              </select>
              <Btn primary className="min-h-12" disabled={!picked || busy} onClick={() => act("start")}>
                Confirm session start
              </Btn>
            </>
          )}
        </>
      )}
      {write.isError && <p role="alert">{write.error.message}</p>}
    </Card>
  );
}
