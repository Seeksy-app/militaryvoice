import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";

// Cloudflare's Turnstile widget. Invisible for nearly everyone; the token it
// hands back goes up with the form and the server checks it. The server also
// decides whether it's on at all — ask it, and render nothing when it says no.

declare global {
  interface Window {
    turnstile?: {
      render: (el: HTMLElement, opts: Record<string, unknown>) => string;
      reset: (id: string) => void;
      remove: (id: string) => void;
    };
    __mvTurnstileReady?: () => void;
  }
}

const SCRIPT = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=__mvTurnstileReady";
let loading: Promise<void> | null = null;

function loadScript(): Promise<void> {
  if (window.turnstile) return Promise.resolve();
  if (loading) return loading;
  loading = new Promise<void>((resolve) => {
    window.__mvTurnstileReady = () => resolve();
    const s = document.createElement("script");
    s.src = SCRIPT;
    s.async = true;
    document.head.appendChild(s);
  });
  return loading;
}

/** null while unknown, "" when off, otherwise the site key. */
export function useTurnstileSiteKey(): string | null {
  const { data } = useQuery<{ siteKey: string | null }>({ queryKey: ["/api/turnstile"], staleTime: Infinity, retry: false });
  if (data === undefined) return null;
  return data.siteKey ?? "";
}

export function Turnstile({
  siteKey,
  onToken,
  resetSignal = 0,
  appearance = "always",
  theme = "auto",
}: {
  siteKey: string;
  onToken: (token: string | null) => void;
  /** Bump after every submit: a token is single-use. */
  resetSignal?: number;
  /** "interaction-only" takes no room unless Cloudflare needs a click (the Black Friday page's phone fold). */
  appearance?: "always" | "execute" | "interaction-only";
  theme?: "auto" | "light" | "dark";
}) {
  const host = useRef<HTMLDivElement>(null);
  const widget = useRef<string | null>(null);
  const latest = useRef(onToken);
  // The widget never drawing after a while usually means a blocker ate the
  // script, and the button just sits grey with no reason given (6 Oct
  // onboarding audit). Once it has drawn, Cloudflare speaks for itself, so
  // the blocker line stays away (PM, 1 Dec: it showed under a loaded check).
  const [slow, setSlow] = useState(false);
  const [failed, setFailed] = useState(false);
  const drawn = useRef(false);
  latest.current = (t: string | null) => { if (t) { setSlow(false); setFailed(false); } onToken(t); };
  useEffect(() => {
    const id = setTimeout(() => { if (!drawn.current) setSlow(true); }, 8000);
    return () => clearTimeout(id);
  }, [siteKey, resetSignal]);

  useEffect(() => {
    let cancelled = false;
    loadScript().then(() => {
      if (cancelled || !host.current || !window.turnstile) return;
      widget.current = window.turnstile.render(host.current, {
        sitekey: siteKey,
        theme,
        appearance,
        size: "flexible",
        callback: (token: string) => latest.current(token),
        "expired-callback": () => latest.current(null),
        "error-callback": () => { setFailed(true); latest.current(null); },
      });
      drawn.current = true;
      setSlow(false);
    });
    return () => {
      cancelled = true;
      if (widget.current && window.turnstile) window.turnstile.remove(widget.current);
      widget.current = null;
    };
  }, [siteKey, appearance, theme]);

  useEffect(() => {
    if (resetSignal > 0 && widget.current && window.turnstile) {
      window.turnstile.reset(widget.current);
      latest.current(null);
    }
  }, [resetSignal]);

  return (
    <div>
      <div ref={host} className={appearance === "interaction-only" ? "" : "min-h-[65px]"} data-testid="turnstile" />
      {slow ? (
        <p className="mt-1 text-xs text-muted-foreground [text-wrap:pretty]" data-testid="turnstile-slow">
          The security check hasn't loaded. If you use an ad or privacy blocker, pause it for this page, or try another browser.
        </p>
      ) : failed ? (
        <p className="mt-1 text-xs text-muted-foreground [text-wrap:pretty]" data-testid="turnstile-failed">
          The security check didn't go through. Reload the page and try again.
        </p>
      ) : null}
    </div>
  );
}
