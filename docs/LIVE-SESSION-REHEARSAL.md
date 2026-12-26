# Session file rehearsal

Stacked on the LIVE stage desk. This is a development pilot with no production recording control. No environment changes are part of the PR.

## Boundaries

- Existing platform admin, matching account, LIVE production role and assigned studio are required. Only an isolated development server with LIVE_CAPTURE_REHEARSAL matching one production ID and stage ID separated by a colon, an explicit PUBLIC_ORIGIN matching the browser, configured LiveKit and private R2 can use this path. Never use shared production resources. Keep disabled pending separate rehearsal approval.
- In /live → Run → Remote producer, select a confirmed, client-visible session from the current approved plan. A rehearsal production, unique studio assignment and idle legacy recorder are required. Confirm actual start and end cues manually. No clock action. Do not use the legacy recorder simultaneously.
- Check recording reads the provider state. A file-only room composite must match the stored ID, studio room and exact private path. Session end requests stop only for that file. The continuous program, studio recorder pointer, scenes and destinations are untouched. Check again until the provider confirms completion with actual start/end and a nonempty matching storage object. This is file evidence only. Playback and sync still require review.
- The studio slot in site_settings uses compare-and-swap. The next take archives the previous terminal record by attempt. API responses omit storage paths and provider IDs. Unknown outcomes, missing provider metadata or a stalled start require operator reconciliation in the isolated environment. Never retry blindly or stop the program. Disabling the flag does not stop a running recorder.

## Before enabling a rehearsal

Use a disposable event with synthetic content and separate test infrastructure. Establish that the private composite URL is reachable by the recorder. Verify that the provider returns the room-composite request and exact file path, and that the private bucket supports listing the exact key. Check continuous playback and program ID across two consecutive manual takes. Include disconnect, unexpected file termination and failed storage checks. Monitor the provider directly throughout. Prove recovery from an interrupted start before considering real events.

The legacy recordings table triggers automatic clip jobs and possible mail on finalization. Pilot takes stay outside that table. The transcript check reports only whether lines exist in the event, studio and actual time window. It cannot establish consent, track identity, complete coverage or sync. No clip jobs or guest delivery are enabled. A separate reviewed adapter needs to bind finalized files and validated timed lines to the existing clipper with publication and messaging held until approval. Three to four captioned clips and 2 / 3–5 / 10 minutes remain pilot targets only.

## Regression

Run `node_modules/.bin/tsx --test server/live/captureCore.test.ts` and the browser procedure in LIVE-STAGE-REVIEW.md. Browser mocks test the /live flow and confirmation cancellation. Core fakes exercise file lifecycle, scope, stale commands, uncertainty and stop isolation. Neither test provisions infrastructure or validates provider calls, SQL, media quality or real sessions.
