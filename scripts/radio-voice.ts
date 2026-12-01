// Retired 1 Dec 2026. Radio's spoken clips are made on the Alex VPS now (server/radioVoice.ts + agent/radioVoice.ts),
// over HoliznaCC0 beds from the Studio library (RADIO_BEDS in server/studioLibrary.ts), not ElevenLabs music, and
// never by a local run against production. To remake them, as an admin:
//
//   POST /api/admin/radio/voice/remake {"dryRun":true}   see how many clips (one ElevenLabs voice call each)
//   POST /api/admin/radio/voice/remake {}                arm it; the clip worker makes them one a minute
//   GET  /api/admin/radio/voice                          progress
console.error("scripts/radio-voice.ts is retired: use POST /api/admin/radio/voice/remake (see server/radioVoice.ts).");
process.exit(1);
