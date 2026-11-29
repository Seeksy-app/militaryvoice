import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Ban, Check, Loader2, Plus } from "lucide-react";
import { apiRequest } from "@/lib/queryClient";
import type { AiTool } from "@shared/schema";

/**
 * "Do you already use an AI?", the last step for a new account, after Pick your guide (Andrew, 29 Nov: "Build it,
 * but I want to use the actual icons of the platforms… never use pastel colors and generic pills"). Each AI is a real
 * control: its own icon (client/public/logos/ai, sources in logos/SOURCES.json), its name and a check box, with a
 * solid navy selected state. None yet clears the others. Continue saves PATCH /api/host/profile {aiTools}; Skip
 * saves nothing, so the step can come back on a later visit.
 */
const TOOLS: { id: Exclude<AiTool, "none">; name: string; icon?: string; dark?: string }[] = [
  { id: "claude", name: "Claude", icon: "/logos/ai/claude.svg" },
  { id: "chatgpt", name: "ChatGPT", icon: "/logos/ai/chatgpt.svg", dark: "/logos/ai/chatgpt-dark.svg" },
  { id: "perplexity", name: "Perplexity", icon: "/logos/ai/perplexity.svg", dark: "/logos/ai/perplexity-dark.svg" },
  { id: "gemini", name: "Gemini", icon: "/logos/ai/gemini.svg" },
  { id: "copilot", name: "Microsoft Copilot", icon: "/logos/ai/copilot.svg" },
  { id: "other", name: "Other" },
];

/** The check box: empty grey square, or solid navy (white in dark) with a check. */
const Box = ({ on }: { on: boolean }) => (
  <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-[5px] border-2 ${on ? "border-[#053877] bg-[#053877] text-white dark:border-white dark:bg-white dark:text-[#000741]" : "border-[#98a2b3] dark:border-white/40"}`} aria-hidden>
    {on && <Check className="h-3.5 w-3.5" strokeWidth={3.5} />}
  </span>
);

export function AiToolsStep({ onDone }: { onDone: () => void }) {
  const qc = useQueryClient();
  const [picked, setPicked] = useState<AiTool[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const flip = (id: AiTool) => {
    if (id === "none") { setPicked((p) => (p.includes("none") ? [] : ["none"])); return; }
    setPicked((p) => { const rest = p.filter((x) => x !== "none"); return rest.includes(id) ? rest.filter((x) => x !== id) : [...rest, id]; });
  };
  const save = async () => {
    if (!picked.length) { onDone(); return; }
    setBusy(true); setErr("");
    try {
      await apiRequest("PATCH", "/api/host/profile", { aiTools: picked });
      await qc.invalidateQueries({ queryKey: ["/api/host/profile"] });
      onDone();
    } catch { setErr("That didn't save. Try again."); setBusy(false); }
  };
  const none = picked.includes("none");
  return (
    <section className="mx-auto max-w-[1100px] pb-8 pt-2" data-testid="ai-step">
      <p className="text-xs font-bold uppercase tracking-[0.12em] text-[#b36b00] dark:text-[#F0A71F]">Last step</p>
      <h1 className="mt-1.5 text-[28px] font-bold leading-tight text-[#000741] [text-wrap:balance] dark:text-white sm:text-4xl">Do you already use an AI?</h1>
      <p className="mt-1.5 max-w-2xl text-sm text-muted-foreground sm:text-[15px]">Choose all that apply, so we can connect MilitaryVoices to the AI you already use.</p>
      <div role="group" aria-label="AI accounts you have" className="mt-5 grid max-w-[840px] grid-cols-2 gap-2 sm:mt-6 sm:grid-cols-3 sm:gap-2.5">
        {TOOLS.map((t) => {
          const on = picked.includes(t.id);
          return (
            <button key={t.id} type="button" role="checkbox" aria-checked={on} onClick={() => flip(t.id)}
              className={`flex min-h-[56px] items-center gap-2.5 rounded-xl border bg-card px-3 py-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-[#053877]/40 sm:gap-3 sm:px-3.5 ${on ? "border-[#053877] shadow-[inset_0_0_0_1px_#053877] dark:border-white dark:shadow-[inset_0_0_0_1px_#fff]" : "border-border hover:border-[#98a2b3]"}`}
              data-testid={`ai-${t.id}`}>
              {t.icon ? (
                <>
                  <img src={t.icon} alt="" className={`h-6 w-6 shrink-0 sm:h-7 sm:w-7 ${t.dark ? "dark:hidden" : ""}`} />
                  {t.dark && <img src={t.dark} alt="" className="hidden h-6 w-6 shrink-0 sm:h-7 sm:w-7 dark:block" />}
                </>
              ) : (
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-[#475467] text-white sm:h-7 sm:w-7 dark:bg-white/20" aria-hidden><Plus className="h-4 w-4" strokeWidth={2.6} /></span>
              )}
              <span className="min-w-0 flex-1 text-[14.5px] font-semibold leading-tight text-foreground sm:text-[15px]">{t.name}</span>
              <Box on={on} />
            </button>
          );
        })}
      </div>
      <button type="button" role="checkbox" aria-checked={none} onClick={() => flip("none")}
        className="mt-3 inline-flex items-center gap-2.5 rounded-lg py-1.5 pr-2 text-[14.5px] font-semibold text-foreground outline-none focus-visible:ring-2 focus-visible:ring-[#053877]/40"
        data-testid="ai-none">
        <Box on={none} /><Ban className="h-4 w-4 text-muted-foreground" aria-hidden />None yet
      </button>
      <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-2 sm:mt-7">
        <button type="button" disabled={busy} onClick={() => void save()} className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-full bg-[#000741] px-6 text-[15px] font-semibold text-white hover:bg-[#053877] disabled:opacity-60 sm:w-auto dark:bg-white dark:text-[#000741]" data-testid="ai-continue">
          {busy && <Loader2 className="h-4 w-4 animate-spin" />}Continue →
        </button>
        <button type="button" disabled={busy} onClick={onDone} className="text-sm text-muted-foreground underline underline-offset-[3px] hover:text-foreground" data-testid="ai-skip">Skip</button>
      </div>
      {err && <p className="mt-2 text-sm text-[#b42318]" role="alert">{err}</p>}
    </section>
  );
}
