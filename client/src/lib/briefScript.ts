import type { BriefView } from "@shared/guestBrief";

/** Words to be read out: no links, no source numbers in brackets. */
const spoken = (t: string) => t
  .replace(/\[([^\]]+)\]\((?:https?:)?\/\/[^)\s]*\)/g, "$1")
  .replace(/\(https?:\/\/[^\s)]+\)|\bhttps?:\/\/[^\s)]*[^\s).,;:?!]/g, "")
  .replace(/\s*[[(]\d{1,2}(?:\s*[,–-]\s*\d{1,2})*[\])]/g, "")
  .replace(/[ \t]+([.,;:?!])/g, "$1").replace(/[ \t]{2,}/g, " ").trim();

/**
 * A guest brief as a teleprompter script (Andrew's picks via PM, 23 Dec 2026): the host's own notes as they wrote them,
 * else the looked-up intro and the suggested questions. "" when there's nothing to read.
 */
export function briefScript(v: BriefView | null | undefined): string {
  if (!v || v.status !== "done") return "";
  if (v.notes?.trim()) return v.notes.trim();
  const b = v.result;
  if (!b) return "";
  const questions = (b.questions ?? []).map(spoken).filter(Boolean);
  return [spoken(b.summary ?? ""), questions.length ? `Questions:\n\n${questions.map((q, i) => `${i + 1}. ${q}`).join("\n\n")}` : ""].filter(Boolean).join("\n\n");
}
