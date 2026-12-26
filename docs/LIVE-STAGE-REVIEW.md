# LIVE stage review

Open /live, choose a production and a stage. Plan opens the existing Run of Show, Run opens /live/control and Deliver opens approvals for MV staff. A crew login gets the field checklist and schedule. Client logins stay in the client portal. The event badge reflects the saved production status. Session times describe the working schedule. They cannot prove airtime. Live Control refreshes its schedule each minute while visible. Refresh reloads production data. Manual rehearsal ticks stay in this view only.

## Access and studio

The live:on gate and active production memberships in server/live/access.ts still apply, including existing platform admin and test exceptions. Only the matching platform admin session gets the linked console event ID. The stages response joins the assigned studio to its actual event. The console route rechecks that mapping and supplies the exact studio and event to StudioConsole. Existing console endpoints retain authorization. A verified relationship cannot establish feed health, rehearsal success or a current scene sync. Check the stage assignment, live:console setting and approved scene rail before a pilot. Never substitute the featured event.

## Local browser regression

With the repository dependencies and Playwright plus Chrome already installed, run these commands from the root. The test uses the app entry point and intercepts network requests. The DEV switch enables the repository's synthetic role fixtures only in this temporary bundle.

```sh
out=$(mktemp -d)
node_modules/.bin/esbuild client/src/main.tsx --bundle --jsx=automatic --outfile="$out/live.js" --define:import.meta.env='{"DEV":true}' --define:process.env.NODE_ENV='"production"' --loader:.css=empty --loader:.svg=dataurl --loader:.png=dataurl
node_modules/.bin/tailwindcss -i client/src/index.css -o "$out/live.css"
node scripts/live-stage-review.cjs "$out/live.js" "$out/live.css"
```

## Next pilot and delivery boundaries

- Rehearse a phone, Mac camera and iPad as three individually identifiable sources. Confirm independent selection, a clean venue audio master, monitoring and local backup with one on-site technician plus relief. A mixed feed is fallback only. Verify actual inputs before claiming ingest support.
- Reuse Alex and server/live/approve.ts refreshConsole for the approved plan. server/stageConsole.ts maps live rows to scenes. The existing stage tick asks for confirmation. Keep all cuts and segment boundaries under producer control.
- For a separate recording slice, trace startSegmentRecording in server/livekit.ts and the existing recording routes through egress_ended and failure reconciliation. Keep program output uninterrupted. Confirm exactly one finalized recording per session, including retries, before clipping. Audit existing automatic queue and Library notification paths before any hardware test that records.
- Reuse server/liveCaptions.ts, agent/liveCaptions.ts and agent/clipper.ts. Verify recording-relative timing, caption consent, worker availability and missing transcript handling. Check the existing short-recording exclusions. Require rights and approval before privately delivering 3–4 captioned clips to the intended guest. No automatic release.
- Measure from confirmed session end to finalized recording, captioned candidates and private delivery. Two minutes, three to five minutes and ten minutes respectively are unvalidated pilot targets. Review the Media Library and Reports phases after measuring.
