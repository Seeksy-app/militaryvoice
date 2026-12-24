import { test } from "node:test";
import assert from "node:assert/strict";
import { NOBODY_HEARD, WORDS_NOT_READ, plainClipError } from "../shared/clipError.js";

const local = "whisper: No live transcript, and WHISPER_MODEL is not set. Point it at a whisper.cpp model file (e.g. ggml-base.en.bin) to transcribe here instead.";
const made = (...why: string[]) => `Couldn't transcribe the speech, so no clips were made. ${why.join(" | ")}`;

test("nobody talking is said in plain words", () => {
  assert.equal(plainClipError(made("Scribe: no words", "Deepgram: no words", local)), NOBODY_HEARD);
  assert.equal(plainClipError(made("Scribe: no words", "Deepgram: no words", local).slice(0, 140)), NOBODY_HEARD, "cut short when it was stored");
});

test("an engine that failed is our trouble, not a quiet recording", () => {
  assert.equal(plainClipError(made("Scribe: 401 quota exceeded", "Deepgram: no words", local)), WORDS_NOT_READ);
  assert.equal(plainClipError(made("Scribe: 500", "Deepgram: timed out", local)), WORDS_NOT_READ);
  assert.equal(plainClipError(made(local)), WORDS_NOT_READ);
});

test("no engine is ever named on their screen, and other reasons read as they did", () => {
  for (const s of [NOBODY_HEARD, WORDS_NOT_READ]) assert.doesNotMatch(s, /scribe|deepgram|whisper|transcri|\|/i);
  assert.equal(plainClipError("That file has no video in it."), "That file has no video in it.");
  assert.equal(plainClipError(""), "Something went wrong.");
  assert.equal(plainClipError(undefined), "Something went wrong.");
});
