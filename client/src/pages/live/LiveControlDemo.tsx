import { useEffect, useRef } from "react";
import html from "./control-demo.html?raw";
import type { Theme } from "./ui";

/**
 * Live Control (phase 3) as a static, sample-data screen for demos (Andrew, 1 Dec: "please make this live"). It is
 * the approved mockup (claude.ai/artifact/AEGjWyWbyccQp2aFPGfq4H) inside a shadow root, so its styles stay apart
 * from the shell's. No API calls, no writes; every button shows "Coming in phase 3". Camera stills are in
 * client/public/live-demo (generated, fictional people). Replace this with the real screen when phase 3 is built.
 */
export default function LiveControlDemo({ theme }: { theme: Theme }) {
  const host = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const root = el.shadowRoot ?? el.attachShadow({ mode: "open" });
    root.innerHTML = html;
    let timer: number | undefined;
    const onClick = (e: Event) => {
      const t = e.target as HTMLElement;
      if (!t.closest("button, a")) return;
      e.preventDefault();
      root.querySelector(".toast")?.remove();
      const toast = document.createElement("div");
      toast.className = "toast";
      toast.setAttribute("role", "status");
      toast.textContent = "Coming in phase 3";
      root.appendChild(toast);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => toast.remove(), 1800);
    };
    root.addEventListener("click", onClick);
    return () => { root.removeEventListener("click", onClick); window.clearTimeout(timer); };
  }, []);

  useEffect(() => { host.current?.classList.toggle("night", theme === "night"); }, [theme]);

  return <div ref={host} data-testid="live-control-demo" />;
}
