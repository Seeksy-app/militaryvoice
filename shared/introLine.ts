// A voiced show's intro words, as the podcaster writes them (Podcast → Settings → Intro & outro, 7 Dec 2026).
// The worker has its own copy of DEFAULT_INTRO and fillIntro in agent/voicedIntro.ts (its build has no shared/):
// keep the two the same.

/** The approved Warriors' Voice line (27 Nov 2026), used when a show has no words of its own. */
export const DEFAULT_INTRO = "Welcome to {show}. Today, {first name} sits down with {guest}, to talk about {topic}. So here's your host, {full name}.";

/** The same line for a solo episode, with no guest (7 Dec 2026, Riccoh's #31). */
export const DEFAULT_SOLO_INTRO = "Welcome to {show}. Today, {first name} shares {topic}. So here's your host, {full name}.";

/**
 * The fill-ins, as the Add row names them. {guest} and {topic} are written for each episode from the conversation.
 * {story} (18 Dec 2026, Andrew for Bounce Back: "custom to the episode") is the whole middle of the intro, written fresh
 * each time: who the guest is and why they matter, and one or two things they actually say, with no stock lines.
 */
export const INTRO_FILLS = [
  { token: "{show}", label: "show name" },
  { token: "{guest}", label: "guest" },
  { token: "{title}", label: "episode title" },
  { token: "{topic}", label: "topic" },
  { token: "{story}", label: "episode story" },
  { token: "{first name}", label: "your first name" },
  { token: "{full name}", label: "your full name" },
] as const;

const FILL = /\{(show|first name|full name|title|guest|topic|story)\}/gi;

export function fillIntro(template: string, v: { show: string; host: string; hostFull: string; title?: string }, guest?: string, topic?: string, story?: string): string {
  const val: Record<string, string | undefined> = { show: v.show, "first name": v.host, "full name": v.hostFull, title: v.title, guest, topic, story };
  return template.replace(FILL, (m, k: string) => val[k.toLowerCase()] ?? m).replace(/\s+/g, " ").trim();
}

/** The guest and topic back out of a line the worker read, given the words it was made from. */
export function splitIntro(template: string, v: { show: string; host: string; hostFull: string; title?: string }, line: string): { guest?: string; topic?: string; story?: string } {
  const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const order: string[] = [];
  let src = "";
  let at = 0;
  const t = template.replace(/\s+/g, " ").trim();
  for (const m of Array.from(t.matchAll(FILL))) {
    const k = m[1].toLowerCase();
    const known = ({ show: v.show, "first name": v.host, "full name": v.hostFull, title: v.title } as Record<string, string | undefined>)[k];
    src += esc(t.slice(at, m.index));
    if (k === "guest" || k === "topic" || k === "story") { order.push(k); src += "(.+?)"; } else src += known != null ? esc(known) : ".*?";
    at = (m.index ?? 0) + m[0].length;
  }
  src += esc(t.slice(at));
  const hit = new RegExp(`^${src}$`, "i").exec(line.replace(/\s+/g, " ").trim());
  if (!hit) return {};
  const out: { guest?: string; topic?: string; story?: string } = {};
  order.forEach((k, i) => { (out as Record<string, string>)[k] = hit[i + 1]; });
  return out;
}

/** Problems with the words, in plain language ("" when fine). */
export function introProblem(template: string): string {
  const t = template.trim();
  if (!t) return "Write the words the voice says.";
  if (t.length > 400) return "Keep it under 400 letters: about 25 seconds read aloud.";
  const odd = Array.from(t.matchAll(/\{([^}]*)\}/g)).map((m) => m[0]).filter((x) => !new RegExp(`^${FILL.source}$`, "i").test(x));
  if (odd.length) return `${odd[0]} isn't one of the fill-ins. Use the Add buttons.`;
  return "";
}
