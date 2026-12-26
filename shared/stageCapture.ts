export type CaptureView = {
  state: "idle" | "starting" | "recording" | "finalizing" | "ready" | "failed" | "uncertain";
  attempt?: string;
  sessionId?: number;
  title?: string;
  startedAt?: string;
  endedAt?: string;
  captions?: boolean;
  message?: string;
};
