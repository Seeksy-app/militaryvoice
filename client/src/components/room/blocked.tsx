// When the browser blocks the camera or mic (PM, 10 Dec: Andrew's Chrome read "Microphone: Automatically blocked" after
// prompts were closed, which is almost certainly what silenced Frank's show). Says exactly how to unblock it, in plain
// words for the browser in use, and in Chrome shows a small picture of the panel to look for.

export type Blocked = { mic: boolean; cam: boolean; system: boolean };
type Browser = "chrome" | "safari" | "firefox" | "iphone" | "android";

function whichBrowser(): Browser {
  const ua = navigator.userAgent;
  if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return "iphone";
  if (/Android/.test(ua)) return "android";
  if (/Firefox\//.test(ua)) return "firefox";
  if (/Chrome\/|Chromium\/|Edg\//.test(ua)) return "chrome";
  if (/Safari\//.test(ua)) return "safari";
  return "chrome";
}

/** True when the computer itself (not the browser) is keeping the browser away from the camera or mic. */
export const blockedBySystem = (e: { name?: string; message?: string }) => e.name === "NotAllowedError" && /system/i.test(e.message ?? "");

/**
 * Which of the asked-for devices the browser has blocked. Browsers that can't say get both marked, the safe reading of a
 * single "not allowed" for a request that asked for both.
 */
export async function blockedKinds(mic: boolean, cam: boolean, e: { name?: string; message?: string }): Promise<Blocked> {
  const ask = async (name: string) => {
    try { return (await navigator.permissions.query({ name } as unknown as PermissionDescriptor)).state; } catch { return "unknown"; }
  };
  const [m, c] = await Promise.all([mic ? ask("microphone") : "granted", cam ? ask("camera") : "granted"]);
  const known = m !== "unknown" && c !== "unknown" && (m === "denied" || c === "denied");
  return { mic: mic && (known ? m === "denied" : true), cam: cam && (known ? c === "denied" : true), system: blockedBySystem(e) };
}

const isMac = () => /Mac/.test(navigator.platform || navigator.userAgent);

/** The one line that says how to unblock it, for this browser. */
export function blockedLine(b: Pick<Blocked, "mic" | "cam" | "system">): string {
  const what = b.mic && b.cam ? "camera and mic" : b.cam ? "camera" : "mic";
  const Names = b.mic && b.cam ? "Camera and Microphone" : b.cam ? "Camera" : "Microphone";
  if (b.system) {
    return isMac()
      ? `Your Mac is keeping your browser away from your ${what}. Open System Settings, then Privacy & Security, then ${b.cam && !b.mic ? "Camera" : "Microphone"}, and turn your browser on. Then quit and reopen the browser.`
      : `Your computer is keeping your browser away from your ${what}. In your computer's privacy settings, let your browser use the ${what}, then press Try again.`;
  }
  switch (whichBrowser()) {
    case "safari": return `Safari is blocking your ${what}. In the menu bar, click Safari, then Settings for This Website, and set ${Names} to Allow. Then press Try again.`;
    case "firefox": return `Firefox is blocking your ${what}. Click the crossed-out icon just left of the web address, clear the block, then press Try again.`;
    case "iphone": return `Your iPhone is blocking your ${what} for this site. Tap the icon at the left of the web address, tap Website Settings, set ${Names} to Allow, then press Try again.`;
    case "android": return `Your phone is blocking your ${what} for this site. Tap the icon just left of the web address, tap Permissions, turn ${Names} on, then press Try again.`;
    default: return `Your browser is blocking your ${what}. Click the icon just left of the web address, turn ${Names} on, then press Try again.`;
  }
}

/** A small drawing of Chrome's site panel: the icon left of the address, and the switch to turn on. */
function ChromePanel({ mic, cam }: { mic: boolean; cam: boolean }) {
  const here = typeof location !== "undefined" ? location.hostname.replace(/^www\./, "") : "";
  const host = here && here.includes(".") ? here : "militaryvoices.io";
  const amber = "#F0A71F";
  const row = (y: number, label: string, glow: boolean) => (
    <g>
      {glow && <rect x="14" y={y - 15} width="232" height="28" rx="7" fill="none" stroke={amber} strokeWidth="2.5" />}
      <text x="26" y={y + 4} fontSize="12.5" fill="#1f1f1f" fontWeight={glow ? 700 : 500}>{label}</text>
      <rect x="204" y={y - 7} width="30" height="15" rx="7.5" fill={glow ? "#0b57d0" : "#c4c7c5"} />
      <circle cx={glow ? 226 : 212} cy={y + 0.5} r="5.5" fill="#fff" />
    </g>
  );
  return (
    <svg viewBox="0 0 260 132" className="mt-2 h-auto w-full max-w-[260px]" role="img" aria-label={`Chrome's site panel with ${mic && cam ? "Camera and Microphone" : mic ? "Microphone" : "Camera"} turned on`} data-testid="blocked-picture">
      <rect x="0.5" y="0.5" width="259" height="131" rx="10" fill="#fff" stroke="#d0d5dd" />
      <rect x="8" y="8" width="244" height="28" rx="14" fill="#e9eef6" />
      <circle cx="24" cy="22" r="11" fill="#fff" stroke={amber} strokeWidth="2.5" />
      <g stroke="#1f1f1f" strokeWidth="1.6" strokeLinecap="round">
        <line x1="18" y1="19" x2="30" y2="19" /><line x1="18" y1="25" x2="30" y2="25" />
      </g>
      <circle cx="21" cy="19" r="2" fill="#fff" stroke="#1f1f1f" strokeWidth="1.4" />
      <circle cx="27" cy="25" r="2" fill="#fff" stroke="#1f1f1f" strokeWidth="1.4" />
      <text x="42" y="26" fontSize="12.5" fill="#444">{host}</text>
      {row(64, "Camera", cam)}
      {row(102, "Microphone", mic)}
    </svg>
  );
}

/** The plain fix, plus the Chrome picture where it helps. */
export function BlockedHelp({ blocked, className = "" }: { blocked: Pick<Blocked, "mic" | "cam" | "system">; className?: string }) {
  const chrome = !blocked.system && whichBrowser() === "chrome";
  return (
    <span className={`block ${className}`} data-testid="blocked-help">
      <span className="block [text-wrap:pretty]">{blockedLine(blocked)}</span>
      {chrome && <ChromePanel mic={blocked.mic} cam={blocked.cam} />}
    </span>
  );
}
