/**
 * Backstage (My Studio: stage "off") or waiting in an event's green room (state not "On stage"): private, never sent
 * to viewers (PM for Andrew, 19 Dec). Anyone else may be on air in a moment, so the watch pages and the recorder stay
 * subscribed to them and a scene switch is instant; which of them is drawn and heard is still the stage's own pick.
 */
export function isOffStage(attrs: Record<string, string> | undefined): boolean {
  const a = attrs ?? {};
  if (a.stage !== undefined) return a.stage === "off";
  if (a.state !== undefined) return a.state !== "On stage";
  return false;
}
