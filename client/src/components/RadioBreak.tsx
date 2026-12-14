import { useRef, type ReactNode } from "react";
import { NavBar } from "@/components/NavBar";
import { SiteFooter } from "@/components/SiteFooter";
import { useRadioSwitch } from "@/lib/radioSwitch";

/** What every Radio page says while the station is off (Andrew, 14 Dec). No return date, on purpose. */
function Words({ href, label }: { href?: string; label?: string }) {
  return (
    <div className="text-center" data-testid="radio-break">
      <img src="/logo-wave.png" alt="" className="mx-auto h-9 w-auto" />
      <h1 className="mx-auto mt-6 max-w-xl text-balance text-3xl font-black leading-tight tracking-[-0.02em] sm:text-5xl">MilitaryVoices Radio is taking a&nbsp;break.</h1>
      {href && <a href={href} className="mt-8 inline-flex h-11 items-center rounded-lg bg-white px-6 text-sm font-bold text-[#000741] hover:bg-white/90" data-testid="radio-break-out">{label}</a>}
    </div>
  );
}

/**
 * Wraps a Radio page: the page itself while Radio is on, the break screen while it's off.
 *  - "page": the site's own bar and footer around it; "booth": the whole window; "embed": the small player on other sites.
 * Someone already in a booth when the switch is flipped keeps the page: the server takes them out of the room, and the
 * booth's own "left" screen says Radio is on a break.
 */
export function RadioGate({ kind = "page", children }: { kind?: "page" | "booth" | "embed"; children: ReactNode }) {
  const state = useRadioSwitch();
  const inside = useRef(false);
  if (state === "on") inside.current = true;
  if (state === "on" || (kind === "booth" && inside.current)) return <>{children}</>;
  if (state === "loading") return <div className={`min-h-screen ${kind === "page" ? "bg-background" : "bg-[#000741]"}`} />;
  if (kind === "page") {
    return (
      <div className="flex min-h-screen flex-col bg-background">
        <NavBar />
        <main className="grid flex-1 place-items-center bg-[#000741] px-6 py-24 text-white"><Words href="/" label="Go to the homepage" /></main>
        <SiteFooter />
      </div>
    );
  }
  return (
    <div className="grid min-h-screen place-items-center bg-[#000741] p-6 text-white">
      <Words {...(kind === "booth" ? { href: "/host/dashboard", label: "Go to my dashboard" } : {})} />
    </div>
  );
}
