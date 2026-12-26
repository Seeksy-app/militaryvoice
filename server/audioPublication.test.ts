import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";
import { transformSync } from "esbuild";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import * as schema from "../shared/schema.js";

// Exercise the actual hosting routes without starting the production database,
// media signer, cron jobs, integrations or auth provider.
test("hosted publication boundaries", async (t) => {
  const show = {
    id: 1,
    email: "host@example.test",
    slug: "sample",
    title: "Sample",
    description: "Notes",
    language: "en",
    category: "Arts",
    author: "Sample",
    createdAt: "2025-01-01",
  };
  const episode = {
    id: 7,
    showId: 1,
    title: "Fixture",
    description: "Notes",
    audioKey: "fixture",
    audioUrl: "",
    mime: "audio/mpeg",
    status: "draft",
    publishedAt: "2025-01-01",
    episodeType: "full",
    guid: "sample",
    createdAt: "2025-01-01",
  };
  let user = "",
    signed = 0;
  const db = {
    select: () => ({
      from: (table: unknown) => ({
        where: (predicate: SQL) => {
          const params = new PgDialect().sqlToQuery(predicate).params;
          const rows =
            table === schema.hostedShows
              ? user && !params.includes(show.email)
                ? []
                : [show]
              : table === schema.hostedEpisodes
                ? [episode]
                : [];
          return Object.assign(rows, { limit: async () => rows, orderBy: async () => rows });
        },
      }),
    }),
  };
  const modules: Record<string, unknown> = {
    "../shared/schema.js": schema,
    "./storage.js": { db, schemaIsReady: async () => {}, storage: { getSetting: async () => null } },
    "./session.js": { requireHostSession: () => {}, getSessionEmail: () => user },
    "./recordingStorage.js": {
      signedRecordingUrl: async () => {
        signed++;
        return "https://media.invalid/sample";
      },
    },
    "./origins.js": { SITE_ORIGIN: "https://site.invalid", FEED_ORIGIN: "https://feed.invalid" },
    "./episodePicture.js": { episodePictures: async () => new Map(), registerEpisodePictures: () => {} },
    "./eventCard.js": { registerEventCards: () => {} },
  };
  const load = createRequire(import.meta.url);
  const { code } = transformSync(readFileSync(new URL("./hosting.ts", import.meta.url), "utf8"), {
    loader: "ts",
    format: "cjs",
  });
  const mod = { exports: {} as any };
  new Function("module", "require", "process", code)(
    mod,
    (name: string) => (name.startsWith(".") ? (modules[name] ?? {}) : load(name)),
    { env: { SESSION_SECRET: "synthetic-test-only" } },
  );
  const app = express();
  mod.exports.registerHosting(app, () => {});
  const server = app.listen(0, "127.0.0.1");
  t.after(() => {
    server.close();
  });
  await new Promise((r) => server.once("listening", r));
  const base = "http://127.0.0.1:" + (server.address() as any).port;
  const get = (path: string, init: RequestInit = {}) => fetch(base + path, { ...init, redirect: "manual" });
  const audio = "/e/7.mp3";
  for (const state of ["draft", "unlisted", "withdrawn", "private", "scheduled", "invalid", "published"]) {
    episode.status = ["scheduled", "invalid"].includes(state) ? "published" : state;
    episode.publishedAt = state === "scheduled" ? "2099-01-01" : state === "invalid" ? "invalid" : "2025-01-01";
    const live = state === "published";
    const before = signed;
    const result = await get(audio, { method: "HEAD" });
    assert.equal(result.status, live ? 302 : 404, state);
    assert.equal((await get(audio + "?preview=1", { headers: { Range: "bytes=0-10" } })).status, live ? 302 : 404);
    if (!live) assert.equal(signed, before);
    const rss = await get("/feed/sample?preview=1");
    assert.equal(rss.status, 200);
    assert.equal((await rss.text()).includes("https://feed.invalid/e/7.mp3"), live);
    const page = await get("/api/public/podcast/sample");
    assert.equal((await page.json()).episodes.length, live ? 1 : 0);
  }
  episode.status = "draft";
  const preview = audio + "?preview=1&original=1";
  user = "other@example.test";
  assert.equal((await get(preview)).status, 404);
  user = show.email;
  assert.equal((await get(preview)).status, 302);
  user = "";
  const link = await mod.exports.episodePreviewLink(7);
  const sig = new URL(link.url).searchParams.get("sig");
  const page = await get("/preview/7?sig=" + sig);
  assert.equal(page.status, 200);
  assert.ok((await page.text()).includes("preview=1&amp;sig=" + sig));
  assert.equal((await get(audio + "?preview=1&sig=invalid")).status, 404);
  assert.equal((await get(audio + "?preview=1&sig=" + sig)).status, 302);
  assert.equal((await get(preview + "&sig=" + sig)).status, 404);
  episode.status = "withdrawn";
  assert.equal((await get(audio + "?preview=1&sig=" + sig)).status, 404);
  episode.audioKey = "";
  episode.audioUrl = "https://external.invalid/audio";
  assert.equal((await get(audio)).status, 404);
  episode.status = "published";
  assert.equal((await get(audio, { method: "HEAD" })).headers.get("location"), episode.audioUrl);
});
